import * as Sentry from '@sentry/astro';
import * as ai from 'ai';
import { randomUUID } from 'node:crypto';

import { CREDIT_ALERT_MESSAGE, CREDIT_ALERT_TAG, CREDIT_ALERT_VALUE } from './sentry.ts';

const creditCodes = new Set([
    'insufficient_quota',
    'insufficient_credits',
    'credit_balance_too_low',
    'billing_hard_limit_reached',
    'quota_for_entity_exceeded',
]);

const creditMessage = /\b(?:insufficient (?:quota|credits)|(?:no|not (?:have )?enough) (?:remaining )?credits|credit balance (?:is )?too low|exceeded your current quota|(?:out of|ran out of) credits|(?:zero|0) credits (?:remaining|left))\b/i;

type Failure = Parameters<typeof Sentry.captureException>[0];

export function isProviderCreditError(error: Failure): boolean {
    const pending = [error];
    const seen = new Set<object>();
    while (pending.length > 0 && seen.size < 20) {
        const details = pending.pop();
        if (!details || typeof details !== 'object' || seen.has(details)) continue;
        seen.add(details);

        if ('statusCode' in details && details.statusCode === 402 || 'status' in details && details.status === 402) return true;
        if ('code' in details && typeof details.code === 'string' && creditCodes.has(details.code.toLowerCase())) return true;
        if ('type' in details && typeof details.type === 'string' && creditCodes.has(details.type.toLowerCase())) return true;
        if ('message' in details && typeof details.message === 'string' && creditMessage.test(details.message)) return true;

        if ('cause' in details) pending.push(details.cause);
        if ('lastError' in details) pending.push(details.lastError);
        if ('data' in details) pending.push(details.data);
        if ('error' in details) pending.push(details.error);
        if ('response' in details) pending.push(details.response);
        if ('responseBody' in details && typeof details.responseBody === 'string' && details.responseBody.length <= 65536) {
            try {
                const response: Failure = JSON.parse(details.responseBody);
                pending.push(response);
            } catch {
                // A non-JSON upstream response has no structured quota codes.
            }
        }
    }
    return false;
}

function reportProviderCreditError(error: Failure) {
    if (!isProviderCreditError(error)) return false;
    const client = Sentry.getClient();
    if (!client) return true;

    // Use a prebuilt event so request scope, provider errors, traces and attachments are never copied.
    const { environment, release } = client.getOptions();
    client.sendEvent({
        type: undefined,
        event_id: randomUUID().replaceAll('-', ''),
        timestamp: Date.now() / 1000,
        platform: 'node',
        environment: environment ?? 'production',
        release,
        message: CREDIT_ALERT_MESSAGE,
        level: 'error',
        tags: { [CREDIT_ALERT_TAG]: CREDIT_ALERT_VALUE },
        fingerprint: [CREDIT_ALERT_TAG, CREDIT_ALERT_VALUE],
    });
    return true;
}

async function monitorProviderCredits<T>(request: () => Promise<T>): Promise<T> {
    try {
        return await request();
    } catch (error) {
        reportProviderCreditError(error);
        throw error;
    }
}

export const generateText: typeof ai.generateText = function (options) {
    return monitorProviderCredits(() => ai.generateText(options));
};

export const generateImage: typeof ai.generateImage = function (options) {
    return monitorProviderCredits(() => ai.generateImage(options));
};

export const streamText: typeof ai.streamText = function (options) {
    return ai.streamText({
        ...options,
        onError: event => {
            const creditExhausted = reportProviderCreditError(event.error);
            if (options.onError) return options.onError(event);
            // Preserve the SDK's default diagnostic, without writing the provider response to logs here.
            if (!creditExhausted) console.error(event.error);
        },
    });
};
