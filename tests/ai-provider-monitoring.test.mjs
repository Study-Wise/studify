import * as Sentry from '@sentry/astro';
import { MockImageModelV3, MockLanguageModelV3, simulateReadableStream } from 'ai/test';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { generateImage, generateText, isProviderCreditError, streamText } from '../src/lib/ai-provider-monitoring.ts';

test('distinguishes credit exhaustion from a temporary 429 or an unrelated failure', function () {
    assert.equal(isProviderCreditError({
        lastError: {
            statusCode: 429,
            responseBody: '{"error":{"code":"insufficient_quota"}}',
        },
    }), true);
    assert.equal(isProviderCreditError({ statusCode: 402 }), true);
    assert.equal(isProviderCreditError({ cause: new Error('There are no credits remaining') }), true);
    assert.equal(isProviderCreditError({ statusCode: 429, message: 'Requests per minute limit reached' }), false);
    assert.equal(isProviderCreditError({ statusCode: 500, responseBody: 'not JSON' }), false);
    const circular = { cause: null };
    circular.cause = circular;
    assert.equal(isProviderCreditError(circular), false);
});

test('reports SDK text, image and stream failures without sending sensitive context', async function () {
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

        const model = new MockLanguageModelV3({
            async doGenerate() {
                throw error;
            },
            async doStream() {
                return { stream: simulateReadableStream({ chunks: [{ type: 'error', error }] }) };
            },
        });
        const imageModel = new MockImageModelV3({
            async doGenerate() {
                throw error;
            },
        });
        await assert.rejects(generateText({ model, prompt: 'Example', maxRetries: 0 }), observed => observed === error);
        await assert.rejects(generateImage({ model: imageModel, prompt: 'Example', maxRetries: 0 }), observed => observed === error);
        const errors = [];
        const stream = streamText({ model, prompt: 'Example', onError: ({ error }) => { errors.push(error); } });
        for await (const part of stream.fullStream) if (part.type === 'error') assert.equal(part.error, error);
        assert.deepEqual(errors, [error]);

        const unavailableModel = new MockLanguageModelV3({
            async doStream() {
                throw error;
            },
        });
        const unavailable = streamText({ model: unavailableModel, prompt: 'Example', maxRetries: 0, onError: ({ error }) => { errors.push(error); } });
        for await (const part of unavailable.fullStream) if (part.type === 'error') assert.equal(part.error, error);
        assert.deepEqual(errors, [error, error]);

        const throttledModel = new MockLanguageModelV3({
            async doGenerate() {
                throw rateLimit;
            },
        });
        await assert.rejects(generateText({ model: throttledModel, prompt: 'Example', maxRetries: 0 }), observed => observed === rateLimit);
    });
    await Sentry.flush(1000);

    const creditEnvelopes = envelopes.filter(([, items]) => items.some(([header, event]) => header.type === 'event' && event.message === 'AI provider credits exhausted'));
    assert.equal(creditEnvelopes.length, 4);
    for (const envelope of creditEnvelopes) {
        assert.doesNotMatch(JSON.stringify(envelope), /confidential|private@example/);
        assert.equal(envelope[0].trace, undefined);
        assert.deepEqual(envelope[1].map(([header]) => header.type), ['event']);
    }
    const events = creditEnvelopes.flatMap(([, items]) => items.filter(([header]) => header.type === 'event').map(([, event]) => event));
    assert.equal(events.length, 4);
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
