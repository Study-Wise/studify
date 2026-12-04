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

export const GENERATION_RATE_LIMIT_MESSAGE = 'There are too many generation requests from your network right now. Wait a moment, then try again.';
