import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

test('the chat passes only the in-progress student turn without saving raw generator output', async function () {
    const state = {
        messages: [
            { role: 'user', content: 'Let x be 4.' },
            { role: 'assistant', content: 'We can use x in the next step.' },
        ],
        saved: [],
    };
    globalThis.studifyChatHistoryTest = state;
    const route = new URL('../src/pages/api/message/generate.ts', import.meta.url).href;
    const mocks = new Map([
        ['@/db', `const state = globalThis.studifyChatHistoryTest;
            export default {
                select() { return this; },
                from() { return this; },
                where() { return [{ email: 'student@example.com', title: 'Algebra', thread: { messages: state.messages } }]; },
                update() { return { set(values) { state.saved.push(values); return { where: async () => {} }; } }; },
            };`],
        ['@/db/schema', 'export const threadsTable = { id: "id" };'],
        ['@/lib/ai-service', `const state = globalThis.studifyChatHistoryTest;
            export function generateText() { throw new Error('Unexpected first message'); }
            export function generateTitle() { throw new Error('Unexpected title'); }
            export async function streamText(...args) {
                state.toolContext = args[4].context;
                state.toolSelection = { type: args[4].type, tools: args[4].tools };
                return {
                    fullStream: (async function* () { yield { type: 'text-delta', text: 'The working is correct.' }; })(),
                    text: Promise.resolve('The working is correct.'),
                    steps: Promise.resolve([]),
                };
            }
            export function extractToolData() {
                return {
                    clientToolCalls: [],
                    toolCallLog: [
                        { toolName: 'step-checker', args: {}, result: 'standalone working', status: 'success' },
                        { toolName: 'generate-content', args: {}, result: 'standalone artifact', status: 'success' },
                        { toolName: 'search', args: {}, result: 'search output', status: 'success' },
                    ],
                };
            }`],
        ['@/lib/ai.config', 'export default { defaults: { category: "math", mode: "algebra" }, tiers: { sample: "example/model" }, tier: "sample" };'],
        ['@/lib/app.config', 'export default { adminRole: "admin" };'],
        ['@/lib/modes', 'export default { math: { modes: { algebra: { tools: { type: "exclude", tools: ["generate-content"] } } } } };'],
        ['@/lib/prompt-generator', 'export default () => "Tutor system prompt";'],
        ['@/lib/threads', 'export function parseThreadData(data) { return structuredClone(data); }'],
        ['@/lib/auth', 'export const getUserRole = () => "admin";'],
        ['@/lib/validation', 'export default () => true;'],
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
            if (url !== route) return loaded;
            return { ...loaded, source: `import.meta.env = {};\n${loaded.source.toString()}` };
        },
    });

    try {
        const { POST } = await import(route);
        const response = await POST({
            request: new globalThis.Request('https://example.invalid/api/message/generate', {
                method: 'POST',
                body: JSON.stringify({ id: 'thread', text: 'Check my next line.' }),
            }),
            locals: { user: { email: 'student@example.com' } },
        });
        assert.equal(response.status, 200);
        const events = await response.text();
        assert.match(events, /"type":"done"/);
        assert.doesNotMatch(events, /standalone working|standalone artifact/);
        assert.equal(state.toolContext.studentTurn.content, 'Check my next line.');
        assert.deepEqual(state.toolSelection, { type: 'exclude', tools: ['generate-content'] });
        assert.equal(state.toolContext.conversationHistory, undefined);
        const saved = state.saved[0].thread.messages;
        assert.equal(state.toolContext.studentTurn.id, saved[2].id);
        assert.deepEqual(saved.map(message => message.content), [
            'Let x be 4.', 'We can use x in the next step.', 'Check my next line.', 'The working is correct.',
        ]);
        assert.deepEqual(saved.at(-1).toolCallLog.map(entry => [entry.toolName, entry.result]), [
            ['step-checker', ''], ['generate-content', ''], ['search', 'search output'],
        ]);
    } finally {
        hooks.deregister();
        delete globalThis.studifyChatHistoryTest;
    }
});
