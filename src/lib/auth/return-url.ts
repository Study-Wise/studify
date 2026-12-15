import appConfig from '@/lib/app.config';

// Accept only same-site paths after sign-in or sign-up.
export function getSafeReturnBackUrl(returnBackUrl: string | null | undefined): string {
    if (!returnBackUrl || !returnBackUrl.startsWith('/')) return '/';

    try {
        const url = new URL(returnBackUrl, appConfig.siteUrl);
        if (url.origin !== new URL(appConfig.siteUrl).origin) return '/';

        // Check what we actually return too: dot segments can normalize to a protocol-relative path (/.//evil.com → //evil.com) that would leave the site.
        if (new URL(`${url.pathname}${url.search}${url.hash}`, appConfig.siteUrl).origin !== url.origin) return '/';

        return `${url.pathname}${url.search}${url.hash}`;
    } catch {
        return '/';
    }
}

// Keep ?returnBackUrl= when switching between sign-in and sign-up.
export function withReturnBackUrl(path: string, returnBackUrl: string): string {
    return returnBackUrl === '/' ? path : `${path}?returnBackUrl=${encodeURIComponent(returnBackUrl)}`;
}
