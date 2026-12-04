import * as Sentry from '@sentry/astro';
import { MockImageModelV3, MockLanguageModelV3, simulateReadableStream } from 'ai/test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { z } from 'zod';

import { VendorError } from '../src/lib/user-errors.ts';

const mocks = new Map([
    ['@/db', 'export default { select() { return this; }, from() { return this; }, where() { return [{ category: "general", mode: "general" }]; } };'],
    ['@/db/schema', 'export const threadsTable = { id: "id", category: "category", mode: "mode" };'],
    ['@/lib/content', 'export function buildContentSystemPrompt() { return "Example system prompt"; }'],
    ['@/lib/content/latest', 'export function saveContent() { throw new Error("Unexpected save"); }'],
    ['@/lib/content/uploaded-files-context', 'export function buildUploadedFilesContext() { return ""; }'],
    ['@/lib/models', 'export function resolveModel(model) { return model; }'],
    ['@/lib/threads', 'export function parseThreadData() { return { messages: [{ role: "user", content: "Example" }] }; }'],
    ['@/lib/tools', 'export const modules = {};'],
    ['@/lib/uploadthing', 'export function uploadFile() { throw new Error("Unexpected upload"); }'],
]);
const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
        const mock = mocks.get(specifier);
        if (mock) return { url: `data:text/javascript,${encodeURIComponent(mock)}`, shortCircuit: true };
        if (specifier.startsWith('@/')) return nextResolve(new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url).href, context);
        return nextResolve(specifier, context);
    },
});
const { generateImage, generateObject, generateText, generateTitle, isProviderCreditError, paraphraseQuestion, streamText } = await import('../src/lib/ai-service.ts');
const { generateMindMap } = await import('../src/lib/content/generate/mind-map.ts');
const { generateWebpage } = await import('../src/lib/content/generate/webpage.ts');
const { default: gradeExplanation } = await import('../src/lib/tools/grade-explanation.ts');
const { default: hintLadder } = await import('../src/lib/tools/hint-ladder.ts');
const { default: stepChecker } = await import('../src/lib/tools/step-checker.ts');
hooks.deregister();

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
            await assert.rejects(generateMindMap('example-thread'), observed => observed instanceof VendorError && observed.cause === error);
            await assert.rejects(generateWebpage('example-thread'), observed => observed instanceof VendorError && observed.cause === error);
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
