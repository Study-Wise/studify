const creditCodes = new Set([
    'insufficient_quota',
    'insufficient_credits',
    'credit_balance_too_low',
    'billing_hard_limit_reached',
    'quota_for_entity_exceeded',
]);

const creditMessage = /\b(?:insufficient credits|(?:no|not (?:have )?enough) (?:remaining )?credits|credit balance (?:is )?too low|(?:out of|ran out of) credits|(?:zero|0) credits (?:remaining|left))\b/i;

function readProviderErrorField(details: object, field: string): string | number | object | undefined {
    const value = Reflect.get(details, field);
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'object' && value !== null) return value;
}

export function isProviderCreditError<T>(error: T): boolean {
    if (!error || typeof error !== 'object') return false;

    const pending: object[] = [error];
    const seen = new Set<object>();
    while (pending.length > 0 && seen.size < 20) {
        const details = pending.pop();
        if (!details || seen.has(details)) continue;
        seen.add(details);

        const [statusCode, status, code, type, message, responseBody] = ['statusCode', 'status', 'code', 'type', 'message', 'responseBody'].map(field => readProviderErrorField(details, field));
        if ([statusCode, status].includes(402)) return true;
        if ([code, type].some(value => typeof value === 'string' && creditCodes.has(value.toLowerCase()))) return true;
        if (typeof message === 'string' && creditMessage.test(message)) return true;

        const nested = ['cause', 'lastError', 'data', 'error', 'response'].map(field => readProviderErrorField(details, field));
        pending.push(...nested.filter(value => typeof value === 'object'));
        if (typeof responseBody === 'string' && responseBody.length <= 65536) {
            try {
                const response = JSON.parse(responseBody);
                if (response && typeof response === 'object') pending.push(response);
            } catch {
                // A non-JSON upstream response has no structured quota codes.
            }
        }
    }
    return false;
}

// A third-party failure. Users see the vendor name (for support requests), never the raw message
export class VendorError extends Error {
    constructor(public vendor: string, message: string, options?: ErrorOptions, public reason?: string) {
        super(message, options);
    }
}

// User-safe message for any error; the request ID matches the full error in the server logs
export function getUserErrorMessage<T>(error: T, action: string, requestId: string): string {
    return `Sorry, we couldn't ${action}${error instanceof VendorError ? ` because ${error.reason ?? `our ${error.vendor} service is having problems`}` : ''}. Please try again later. (Ref: ${requestId})`;
}

export const THREAD_NOT_FOUND_MESSAGE = "We couldn't find this chat. If it's a new chat, send a message first, then try again.";
