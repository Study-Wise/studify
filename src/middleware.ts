import db from '@/db';

import type { MiddlewareHandler } from 'astro';

import { auth } from '@/lib/auth';
import { checkGenerationQuota, isGenerationRequest } from '@/lib/generation-quota';
import { SENTRY_TUNNEL_PATH } from '@/lib/sentry';
import { getUserRole } from '@/lib/auth/admin';
import { isDev, getDevUser } from '@/lib/auth/dev';
import { getUserDiscord } from '@/lib/auth/discord';
import { getSafeReturnBackUrl } from '@/lib/auth/return-url';

const protectedRoutes = [
    /^\/[^/]+\/[^/]+\/chat\/.*/,
    // Material pages require sign-in even for public threads, like the chat page (#342).
    // Signed-in non-owners still get the read-only public view via checkThreadAccess.
    new RegExp(`^/[^/]+/[^/]+/(${Object.keys(import.meta.glob('./lib/content/latest/**.ts')).map(filePath => filePath.match(/([^/]+)\.ts$/)?.[1]).filter(type => type !== 'index').join('|')})/.*`),
    /^\/settings.*/,
    /^\/admin.*/,
    /^\/user\/profile.*/,
    /^\/user\/my-chats.*/,
];

const authRoutes = [
    /^\/user\/sign-in.*/,
    /^\/user\/sign-up.*/,
];

const formContentTypes = ['application/x-www-form-urlencoded', 'multipart/form-data', 'text/plain'];

export const onRequest: MiddlewareHandler = async function onRequest(context, next) {
    if (context.request.method === 'HEAD') {
        return new Response(null, {
            status: 200,
            headers: {
                'Content-Type': 'text/html',
            },
        });
    }

    if (!['GET', 'OPTIONS'].includes(context.request.method)) {
        const origin = context.request.headers.get('origin');
        const contentType = context.request.headers.get('content-type');
        if (origin !== context.url.origin && (!contentType || formContentTypes.some(type => contentType.toLowerCase().includes(type)))) {
            if (context.url.pathname.startsWith('/api/files/')) {
                console.error('🚫 File upload rejected as cross-site', {
                    path: context.url.pathname,
                    origin,
                    expectedOrigin: context.url.origin,
                    host: context.request.headers.get('host'),
                    contentLength: context.request.headers.get('content-length'),
                });
            }
            return new Response(`Cross-site ${context.request.method} form submissions are forbidden`, { status: 403 });
        }
    }

    // Error reports don't need a session, and must still go through when the database is down
    if (context.url.pathname === SENTRY_TUNNEL_PATH) {
        context.locals.user = null;
        context.locals.session = null;
        return next();
    }

    context.locals.user = null;
    context.locals.session = null;

    const { user, session } = (await auth.api.getSession({ headers: context.request.headers })) || { user: null, session: null };
    if (user && session) {
        context.locals.user = user;
        context.locals.session = session;

        if (!context.locals.user.role && user.email) context.locals.user.role = await getUserRole(user.email);

        if (context.locals.user.role === 'banned') return new Response(`Access Denied: Your account has been ${context.locals.user.role}.`, { status: 403 });

        if (context.locals.user.discord === undefined && context.locals.user.email) context.locals.user.discord = await getUserDiscord(context.locals.user.email);
    }
    else if (isDev) {
        const devUser = await getDevUser();
        context.locals.session = null; // No actual session, but user is authenticated via token
        if (devUser) context.locals.user = devUser;
    }

    if (context.locals.user && authRoutes.some(route => route.test(context.url.pathname))) return context.redirect(getSafeReturnBackUrl(context.url.searchParams.get('returnBackUrl')));

    if (protectedRoutes.some(route => route.test(context.url.pathname)) && !context.locals.user) return context.redirect(`/user/sign-in?returnBackUrl=${encodeURIComponent(context.url.pathname + context.url.search)}`);

    if (isGenerationRequest(context.request.method, context.routePattern)) {
        if (!context.locals.user) return Response.json({ status: 'error', error: 'Authentication required' }, { status: 401 });

        const rejection = await checkGenerationQuota(db, context.locals.user.id);
        if (rejection) return rejection;
    }

    return next();
};
