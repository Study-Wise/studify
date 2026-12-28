import * as Sentry from '@sentry/astro';
import { MockImageModelV3, MockLanguageModelV3, simulateReadableStream } from 'ai/test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { z } from 'zod';

import { PgDialect } from 'drizzle-orm/pg-core';

import config from '../src/lib/ai.config.ts';
import { VendorError } from '../src/lib/user-errors.ts';

const toolModule = new URL('../src/lib/tools.ts', import.meta.url).href;
const mocks = new Map([
    ['@/db', `export const queries = [];
        let rows = [{ id: 'example-thread', category: 'general', mode: 'general', email: 'owner@example.invalid', thread: { messages: [{ role: 'user', content: 'Example' }] } }];
        export const setThreadRows = next => { rows = next; };
        export default { select(selection) { return { from() { return this; }, where(where) {
            queries.push({ selection, where });
            return rows;
        } };
        } };`],
    ['@/db/schema', 'export const threadsTable = { id: "id", category: "category", mode: "mode", email: "email", thread: "thread" };'],
    ['@/lib/content', 'export function buildContentSystemPrompt() { return "Example system prompt"; }'],
    ['@/lib/content/latest', 'export const savedContent = []; export function saveContent(...args) { savedContent.push(args); }'],
    ['@/lib/content/uploaded-files-context', 'export function buildUploadedFilesContext() { return ""; }'],
    ['@/lib/models', 'export const resolvedModels = []; export function resolveModel(model) { resolvedModels.push(model); return model; }'],
    ['@/lib/uploadthing', 'export function uploadFile() { throw new Error("Unexpected upload"); }'],
]);
const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
        const mock = mocks.get(specifier);
        if (mock) return { url: `data:text/javascript,${encodeURIComponent(mock)}`, shortCircuit: true };
        if (specifier.startsWith('@/')) return nextResolve(new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url).href, context);
        return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
        const loaded = nextLoad(url, context);
        return url === toolModule ? { ...loaded, source: `import.meta.glob = () => ({ './tools/unready.ts': { default: { ready: false, default: false } } });\n${loaded.source.toString()}` } : loaded;
    },
});
const { generateImage, generateObject, generateText, generateTitle, isProviderCreditError, paraphraseQuestion, streamText } = await import('../src/lib/ai-service.ts');
const { generateMindMap } = await import('../src/lib/content/generate/mind-map.ts');
const { generateWebpage } = await import('../src/lib/content/generate/webpage.ts');
const { generateReferenceSheet } = await import('../src/lib/content/generate/reference-sheet.ts');
const { getContentHistory, getCurrentTutorTurn } = await import('../src/lib/threads.ts');
const { savedContent } = await import('@/lib/content/latest');
const { resolvedModels } = await import('@/lib/models');
const { queries, setThreadRows } = await import('@/db');
const { defaultTools, getTutorToolHistory, tools } = await import('@/lib/tools');
const { default: generateContentTool } = await import('../src/lib/tools/generate-content.ts');
const { default: gradeExplanation } = await import('../src/lib/tools/grade-explanation.ts');
const { default: hintLadder } = await import('../src/lib/tools/hint-ladder.ts');
const { default: stepChecker } = await import('../src/lib/tools/step-checker.ts');
test.after(() => hooks.deregister());

const thread = {
    id: 'example-thread',
    category: 'general',
    mode: 'general',
    email: 'owner@example.invalid',
    thread: { messages: [{ role: 'user', content: 'Example' }] },
};

test('only identifies billing-specific SDK errors as credit exhaustion', function () {
    assert.equal(isProviderCreditError({ statusCode: 402 }), true);
    assert.equal(isProviderCreditError({ response: { status: 402 } }), true);
    assert.equal(isProviderCreditError({ error: { type: 'BILLING_HARD_LIMIT_REACHED' } }), true);
    assert.equal(isProviderCreditError({ cause: new Error('There are no credits remaining') }), true);
    assert.equal(isProviderCreditError({ statusCode: 429, message: 'You exceeded your current quota for requests per minute' }), false);
    assert.equal(isProviderCreditError({ statusCode: '402', code: 402, message: {} }), false);
    assert.equal(isProviderCreditError({ statusCode: 500, responseBody: 'not JSON' }), false);
});

test('reports generation billing failures without sending sensitive context or changing error handling', async function () {
    const envelopes = [];
    Sentry.init({
        dsn: 'https://examplekey@example.invalid/1',
        defaultIntegrations: false,
        transport() {
            return {
                async send(envelope) {
                    envelopes.push(envelope);
                    return { statusCode: 200 };
                },
                async flush() {
                    return true;
                },
            };
        },
    });

    const error = Object.assign(new Error('No credits. Provider response contains fake confidential data.'), {
        statusCode: 429,
    });
    const rateLimit = Object.assign(new Error('Requests per minute limit reached'), { statusCode: 429 });

    await Sentry.withScope(async scope => {
        scope.setUser({ email: 'private@example.invalid' });
        scope.setExtra('prompt', 'confidential prompt');
        scope.addBreadcrumb({ message: 'confidential breadcrumb' });
        scope.addAttachment({ filename: 'example.txt', data: 'confidential scope attachment' });
        scope.addEventProcessor(event => ({ ...event, request: { headers: { Authorization: 'confidential token' } } }));
        Sentry.captureMessage('Ordinary synthetic event');

        let textFailure = error;
        let imageFailure = error;
        const model = new MockLanguageModelV3({
            async doGenerate() {
                throw textFailure;
            },
            async doStream() {
                return { stream: simulateReadableStream({ chunks: [{ type: 'error', error }] }) };
            },
        });
        const imageModel = new MockImageModelV3({
            async doGenerate() {
                throw imageFailure;
            },
        });
        const unavailableModel = new MockLanguageModelV3({
            async doStream() {
                throw error;
            },
        });
        globalThis.AI_SDK_DEFAULT_PROVIDER = {
            languageModel: modelId => modelId === 'unavailable' ? unavailableModel : model,
            imageModel: () => imageModel,
        };

        const nestedQuotaCode = Object.assign(new Error('Provider returned 429'), {
            lastError: { statusCode: 429, responseBody: '{"error":{"code":"insufficient_quota"}}' },
        });
        const gatewayBudget = Object.assign(new Error('Payment required'), { statusCode: 402 });
        const minuteQuota = Object.assign(new Error('You exceeded your current quota for requests per minute'), { statusCode: 429 });
        const circular = new Error('Unexpected failure');
        circular.cause = circular;

        try {
            for (const failure of [error, rateLimit]) {
                imageFailure = failure;
                await assert.rejects(
                    generateImage('Example', 'example-thread'),
                    observed => observed instanceof VendorError && observed.cause === failure && observed.vendor === 'Vercel AI Gateway',
                );
            }
            for (const modelId of ['mock-stream', 'unavailable']) {
                const stream = await streamText('Example system prompt', 'Example', [], modelId);
                const errors = [];
                for await (const part of stream.fullStream) if (part.type === 'error') errors.push(part.error);
                assert.deepEqual(errors, [error]);
            }
            for (const failure of [nestedQuotaCode, gatewayBudget, rateLimit, minuteQuota, circular]) {
                textFailure = failure;
                await assert.rejects(
                    generateText('Example system prompt', 'Example', [], 'mock-provider/mock-text'),
                    observed => observed instanceof VendorError && observed.cause === failure && observed.vendor === 'mock-provider',
                );
            }
            textFailure = error;
            await assert.rejects(generateTitle([], 'mock-provider/mock-text'), observed => observed === error);
            await assert.rejects(generateObject('Example system prompt', 'Example', [], 'mock-provider/mock-text', z.object({ title: z.string() })), observed => observed === error);
            assert.equal(await paraphraseQuestion('Example question', 'general', 'general'), 'Example question');
            await assert.rejects(generateMindMap(thread.id), observed => observed instanceof VendorError && observed.cause === error);
            await assert.rejects(generateWebpage(thread.id), observed => observed instanceof VendorError && observed.cause === error);
            const grading = await gradeExplanation.execute({ concept: 'Example', explanation: 'Example explanation' }, {});
            const hint = await hintLadder.execute({ problem: 'Example', level: 1 }, {});
            const step = await stepChecker.execute({ problem: 'Example', studentWork: 'Example work' }, {});
            for (const result of [grading, hint, step]) assert.equal(JSON.parse(result).error, true);
        } finally {
            delete globalThis.AI_SDK_DEFAULT_PROVIDER;
        }
    });
    await Sentry.flush(1000);

    const creditEnvelopes = envelopes.filter(([, items]) => items.some(([header, event]) => header.type === 'event' && event.message === 'AI provider credits exhausted'));
    assert.equal(creditEnvelopes.length, 13);
    for (const envelope of creditEnvelopes) {
        assert.doesNotMatch(JSON.stringify(envelope), /confidential|private@example/);
        assert.equal(envelope[0].trace, undefined);
        assert.deepEqual(envelope[1].map(([header]) => header.type), ['event']);
    }
    const events = creditEnvelopes.flatMap(([, items]) => items.filter(([header]) => header.type === 'event').map(([, event]) => event));
    assert.equal(events.length, 13);
    for (const event of events) {
        assert.equal(event.message, 'AI provider credits exhausted');
        assert.deepEqual(event.tags, { ai_provider_credits: 'exhausted' });
        assert.deepEqual(event.fingerprint, ['ai_provider_credits', 'exhausted']);
        for (const property of ['user', 'request', 'breadcrumbs', 'extra', 'contexts', 'exception']) assert.equal(event[property], undefined);
        assert.doesNotMatch(JSON.stringify(event), /confidential|private@example/);
    }
    const ordinaryEnvelope = envelopes.find(([, items]) => items.some(([header, event]) => header.type === 'event' && event.message === 'Ordinary synthetic event'));
    assert.match(JSON.stringify(ordinaryEnvelope), /private@example|confidential token/);
    assert.ok(ordinaryEnvelope[1].some(([header]) => header.type === 'attachment' && header.filename === 'example.txt'));
    await Sentry.close(1000);
});

test('HTML generators pass the current tutor history without saving the request or result to chat', async function () {
    const html = '<!DOCTYPE html><html><body>Example study material</body></html>';
    const history = Object.freeze([
        { role: 'user', content: 'Earlier student message' },
        { role: 'assistant', content: 'Earlier tutor answer' },
        { role: 'user', content: 'Current unsaved student message' },
    ]);
    let selectedModel;
    const model = new MockLanguageModelV3({
        async doGenerate() {
            return {
                content: [{ type: 'text', text: html }],
                finishReason: { unified: 'stop' },
                usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } },
            };
        },
    });
    const resolvedCount = resolvedModels.length;
    globalThis.AI_SDK_DEFAULT_PROVIDER = {
        languageModel(modelId) {
            selectedModel = modelId;
            return model;
        },
    };

    try {
        for (const generate of [generateMindMap, generateWebpage]) {
            assert.equal(await generate(thread.id, 'Use simple examples', history), html);
            assert.equal(selectedModel, config.tiers[config.tier]);
            const call = model.doGenerateCalls.at(-1);
            assert.equal(call.temperature, 0.7);
            assert.equal(call.providerOptions?.gateway, undefined);
            assert.match(call.prompt[0].content, /Use simple examples/);
            assert.deepEqual(call.prompt.slice(1, 5).map(message => [message.role, message.content[0].text]), [
                ['user', 'Example'],
                ...history.map(message => [message.role, message.content]),
            ]);
            assert.equal(call.prompt.at(-1).role, 'user');
            assert.match(call.prompt.at(-1).content[0].text, /^Now generate/);
        }
        assert.equal(await generateMindMap(thread.id), html);
        assert.equal(model.doGenerateCalls.at(-1).prompt[1].content[0].text, 'Example');
    } finally {
        delete globalThis.AI_SDK_DEFAULT_PROVIDER;
    }

    assert.deepEqual(resolvedModels.slice(resolvedCount), Array(3).fill(config.tiers[config.tier]));
    assert.equal(history.length, 3);
    assert.deepEqual(savedContent, [
        ['example-thread', 'mind-map', html],
        ['example-thread', 'webpage', html],
        ['example-thread', 'mind-map', html],
    ]);
});

test('shared text generation uses the default temperature', async function () {
    const model = new MockLanguageModelV3({
        async doGenerate() {
            return {
                content: [{ type: 'text', text: 'Example' }],
                finishReason: { unified: 'stop' },
                usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } },
            };
        },
    });
    globalThis.AI_SDK_DEFAULT_PROVIDER = { languageModel: () => model };
    try {
        assert.equal((await generateText('Example system prompt', 'Example', [], 'mock-provider/mock-text')).text, 'Example');
        assert.equal(model.doGenerateCalls.length, 1);
        assert.equal(model.doGenerateCalls[0].temperature, 0.7);
    } finally {
        delete globalThis.AI_SDK_DEFAULT_PROVIDER;
    }
});

test('text and streaming generation share tool selection and execution context', async function () {
    const context = { threadId: thread.id, email: thread.email, studentTurn: { id: 'turn', content: 'Example' } };
    const observed = [];
    const include = {
        allowed: {
            inputSchema: z.object({}),
            async execute(_input, options) {
                observed.push(options.experimental_context);
                return 'Allowed tool result';
            },
        },
        excluded: {
            inputSchema: z.object({}),
            async execute() { throw new Error('Excluded tool executed'); },
        },
        optIn: {
            default: false,
            inputSchema: z.object({}),
            async execute(_input, options) {
                observed.push(options.experimental_context);
                return 'Opt-in tool result';
            },
        },
    };
    const toolCall = { type: 'tool-call', toolCallId: 'call', toolName: 'allowed', input: '{}' };
    const finish = {
        usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } },
        finishReason: { unified: 'tool-calls' },
    };
    const model = new MockLanguageModelV3({
        async doGenerate(options) {
            return options.tools?.length ? { content: [{ ...toolCall, toolName: options.tools.find(tool => tool.name === 'optIn')?.name ?? options.tools[0].name }], ...finish } : {
                content: [{ type: 'text', text: 'Tool-free answer' }],
                usage: finish.usage,
                finishReason: { unified: 'stop' },
            };
        },
        async doStream(options) {
            return {
                stream: simulateReadableStream({ chunks: options.tools?.length ? [{ ...toolCall, toolName: options.tools.find(tool => tool.name === 'optIn')?.name ?? options.tools[0].name }, { type: 'finish', ...finish }] : [
                    { type: 'text-start', id: 'text' },
                    { type: 'text-delta', id: 'text', delta: 'Tool-free answer' },
                    { type: 'text-end', id: 'text' },
                    { type: 'finish', usage: finish.usage, finishReason: { unified: 'stop' } },
                ] }),
            };
        },
    });
    Object.assign(tools, include);
    defaultTools.push('allowed', 'excluded');
    globalThis.AI_SDK_DEFAULT_PROVIDER = { languageModel: () => model };
    try {
        for (const [selection, expected] of [
            [{ type: 'include', tools: ['allowed'], context }, 'allowed'],
            [{ type: 'exclude', tools: ['excluded'], context }, 'allowed'],
            [{ type: 'include', tools: ['optIn'], context }, 'optIn'],
        ]) {
            Object.freeze(selection.tools);
            Object.freeze(selection);
            const result = await generateText('Example system prompt', 'Example', [], 'mock-provider/mock-text', selection, 1, 'text-test');
            assert.equal(result.toolCallLog[0].toolName, expected);
            const stream = await streamText('Example system prompt', 'Example', [], 'mock-provider/mock-text', selection, 1, 'stream-test');
            for await (const part of stream.fullStream) assert.notEqual(part.type, 'error');
        }
        assert.equal(model.doGenerateCalls.length, 3);
        assert.equal(model.doStreamCalls.length, 3);
        for (const calls of [model.doGenerateCalls, model.doStreamCalls]) assert.deepEqual(calls.map(call => call.tools.map(tool => tool.name)), [['allowed'], ['allowed'], ['optIn']]);
        assert.deepEqual(observed, [context, context, context, context, context, context]);
        assert.deepEqual(Object.keys(include), ['allowed', 'excluded', 'optIn']);
        const unavailable = { type: 'include', tools: ['unknown', 'unready', '__proto__', 'constructor', 'allowed.execute'] };
        await assert.rejects(generateText('Example system prompt', 'Example', [], 'mock-provider/mock-text', unavailable), /AI generation failed/);
        await assert.rejects(async () => await (await streamText('Example system prompt', 'Example', [], 'mock-provider/mock-text', unavailable)).text);
        assert.equal(model.doGenerateCalls.length, 3);
        assert.equal(model.doStreamCalls.length, 3);
        assert.equal((await generateText('Example system prompt', 'Example', [], 'mock-provider/mock-text', { type: 'include', tools: [] })).text, 'Tool-free answer');
        assert.equal(await (await streamText('Example system prompt', 'Example', [], 'mock-provider/mock-text', { type: 'include', tools: [] })).text, 'Tool-free answer');
        assert.equal((await generateText('Example system prompt', 'Example', [], 'mock-provider/mock-text', 'none')).text, 'Tool-free answer');
        assert.equal(await (await streamText('Example system prompt', 'Example', [], 'mock-provider/mock-text', 'none')).text, 'Tool-free answer');
        assert.equal(await generateReferenceSheet(thread.id), 'Tool-free answer');
        assert.ok(model.doGenerateCalls.slice(3).every(call => !call.tools?.length));
        assert.ok(model.doStreamCalls.slice(3).every(call => !call.tools?.length));
        for (const selection of [undefined, Object.freeze({}), Object.freeze({ context }), { type: 'exclude', tools: ['optIn'] }]) {
            const result = await generateText('Example system prompt', 'Example', [], 'mock-provider/mock-text', selection, 1);
            assert.equal(result.toolCallLog[0].toolName, 'allowed');
            const stream = await streamText('Example system prompt', 'Example', [], 'mock-provider/mock-text', selection, 1);
            for await (const part of stream.fullStream) assert.notEqual(part.type, 'error');
        }
        for (const calls of [model.doGenerateCalls, model.doStreamCalls]) assert.ok(calls.slice(-4).every(call => JSON.stringify(call.tools.map(tool => tool.name)) === JSON.stringify(['allowed', 'excluded'])));
        const additional = Object.freeze({ tools: Object.freeze(['allowed', 'optIn']), context });
        const result = await generateText('Example system prompt', 'Example', [], 'mock-provider/mock-text', additional, 1);
        assert.equal(result.toolCallLog[0].toolName, 'optIn');
        const stream = await streamText('Example system prompt', 'Example', [], 'mock-provider/mock-text', additional, 1);
        for await (const part of stream.fullStream) assert.notEqual(part.type, 'error');
        for (const calls of [model.doGenerateCalls, model.doStreamCalls]) assert.deepEqual(calls.at(-1).tools.map(tool => tool.name), ['allowed', 'optIn', 'excluded']);
        assert.deepEqual(observed.slice(-2), [context, context]);
    } finally {
        delete tools.allowed;
        delete tools.excluded;
        delete tools.optIn;
        defaultTools.length = 0;
        delete globalThis.AI_SDK_DEFAULT_PROVIDER;
    }
});

test('unselected and unready tool calls are not executed even if the provider requests them', async function () {
    const executed = [];
    const requests = ['excluded', 'unready', 'optional'].map(toolName => ({ type: 'tool-call', toolCallId: toolName, toolName, input: '{}' }));
    const finish = { usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } }, finishReason: { unified: 'tool-calls' } };
    const model = new MockLanguageModelV3({
        async doGenerate() { return { content: requests, ...finish }; },
        async doStream() { return { stream: simulateReadableStream({ chunks: [...requests, { type: 'finish', ...finish }] }) }; },
    });
    for (const name of ['allowed', 'excluded', 'optional']) tools[name] = {
        default: name !== 'optional',
        inputSchema: z.object({}),
        async execute() { executed.push(name); return 'Tool result'; },
    };
    defaultTools.push('allowed', 'excluded');
    globalThis.AI_SDK_DEFAULT_PROVIDER = { languageModel: () => model };
    try {
        const selection = { type: 'exclude', tools: ['excluded'] };
        await generateText('Example system prompt', 'Example', [], 'mock-provider/mock-text', selection, 1);
        const stream = await streamText('Example system prompt', 'Example', [], 'mock-provider/mock-text', selection, 1);
        await stream.consumeStream();
        assert.deepEqual(executed, []);
        for (const call of [...model.doGenerateCalls, ...model.doStreamCalls]) assert.deepEqual(call.tools.map(tool => tool.name), ['allowed']);
    } finally {
        for (const name of ['allowed', 'excluded', 'optional']) delete tools[name];
        defaultTools.length = 0;
        delete globalThis.AI_SDK_DEFAULT_PROVIDER;
    }
});

test('validation retries preserve the named tool configuration and stop at the attempt limit', async function () {
    const context = { threadId: thread.id, email: thread.email };
    const model = new MockLanguageModelV3({
        async doGenerate() {
            return {
                content: [{ type: 'text', text: 'Invalid' }],
                usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } },
                finishReason: { unified: 'stop' },
            };
        },
    });
    tools.optional = { default: false, inputSchema: z.object({}) };
    tools.standard = { inputSchema: z.object({}) };
    tools.other = { inputSchema: z.object({}) };
    defaultTools.push('standard', 'other');
    globalThis.AI_SDK_DEFAULT_PROVIDER = { languageModel: () => model };
    try {
        await assert.rejects(generateText('Example system prompt', 'Example', [], 'mock-provider/mock-text',
            { type: 'include', tools: ['optional'], context }, 1, 'retry-test', [], 2, () => 'Invalid response'), /Invalid response/);
        assert.equal(model.doGenerateCalls.length, 2);
        for (const call of model.doGenerateCalls) assert.deepEqual(call.tools.map(tool => tool.name), ['optional']);
        assert.deepEqual(model.doGenerateCalls[0].prompt.at(-1), model.doGenerateCalls[1].prompt.at(-1));
        assert.match(model.doGenerateCalls[1].prompt[0].content, /Invalid response/);
        await assert.rejects(generateText('Example system prompt', 'Example', [], 'mock-provider/mock-text',
            { type: 'exclude', tools: ['other'], context }, 1, 'retry-exclude-test', [], 2, () => 'Invalid response'), /Invalid response/);
        assert.equal(model.doGenerateCalls.length, 4);
        for (const call of model.doGenerateCalls.slice(2)) assert.deepEqual(call.tools.map(tool => tool.name), ['standard']);
        await assert.rejects(generateText('Example system prompt', 'Example', [], 'mock-provider/mock-text',
            { tools: ['optional'], context }, 1, 'retry-default-test', [], 2, () => 'Invalid response'), /Invalid response/);
        assert.equal(model.doGenerateCalls.length, 6);
        for (const call of model.doGenerateCalls.slice(4)) assert.deepEqual(call.tools.map(tool => tool.name), ['optional', 'standard', 'other']);
    } finally {
        delete tools.optional;
        delete tools.standard;
        delete tools.other;
        defaultTools.length = 0;
        delete globalThis.AI_SDK_DEFAULT_PROVIDER;
    }
});

test('only the current tutor turn is added to stored history', async function () {
    const studentTurn = { id: 'new-turn', content: 'Live student turn' };
    const options = {
        experimental_context: { threadId: thread.id, email: thread.email, studentTurn },
        messages: [
            { role: 'assistant', content: 'Prior assistant text already stored' },
            { role: 'user', content: studentTurn.content },
            { role: 'assistant', content: [
                { type: 'text', text: 'Tutor text from this turn' },
                { type: 'tool-call', toolCallId: 'check', toolName: 'example', input: {} },
            ] },
            { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'check', toolName: 'example', output: { type: 'text', value: 'Raw tool output' } }] },
        ],
    };
    assert.deepEqual(getCurrentTutorTurn(options.messages, studentTurn), [
        { role: 'user', id: studentTurn.id, content: studentTurn.content },
        { role: 'assistant', content: 'Tutor text from this turn' },
    ]);
    const startsAt = queries.length;
    const history = await getTutorToolHistory(options);
    assert.deepEqual(history, [
        { role: 'user', content: 'Example' },
        { role: 'user', content: studentTurn.content },
        { role: 'assistant', content: 'Tutor text from this turn' },
    ]);
    assert.equal(queries.length, startsAt + 1);
    assert.deepEqual(new PgDialect().sqlToQuery(queries[startsAt].where).params, ['id', thread.id, 'email', thread.email]);
    const saved = { ...thread, thread: { messages: [{ role: 'user', ...studentTurn }] } };
    assert.deepEqual(getContentHistory(saved, getCurrentTutorTurn(options.messages, studentTurn)), history.slice(1));
});

test('content generation still verifies thread ownership before generating', async function () {
    const model = new MockLanguageModelV3({
        async doGenerate() {
            return {
                content: [{ type: 'text', text: '<!DOCTYPE html><html><body>Example</body></html>' }],
                finishReason: { unified: 'stop' },
                usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } },
            };
        },
    });
    globalThis.AI_SDK_DEFAULT_PROVIDER = { languageModel: () => model };
    const startsAt = queries.length;
    const options = { experimental_context: { threadId: thread.id, email: thread.email } };
    try {
        setThreadRows([]);
        const result = await generateContentTool.execute({ type: 'mind-map', regenerate: true }, options);
        assert.equal(result.status, 'error');
        assert.match(result.message, /Thread not found/);
        assert.equal(model.doGenerateCalls.length, 0);
        assert.deepEqual(queries[startsAt].selection, { id: 'id' });
        assert.deepEqual(new PgDialect().sqlToQuery(queries[startsAt].where).params, ['id', thread.id, 'email', thread.email]);

        setThreadRows([thread]);
        const allowed = await generateContentTool.execute({ type: 'mind-map', regenerate: true }, options);
        assert.equal(allowed.status, 'success');
        assert.equal(model.doGenerateCalls.length, 1);
        assert.equal(model.doGenerateCalls[0].prompt[1].content[0].text, 'Example');
        assert.deepEqual(new PgDialect().sqlToQuery(queries[startsAt + 2].where).params, ['id', thread.id]);
        assert.deepEqual(savedContent.at(-1), [thread.id, 'mind-map', allowed.content]);
    } finally {
        setThreadRows([thread]);
        delete globalThis.AI_SDK_DEFAULT_PROVIDER;
    }
});
