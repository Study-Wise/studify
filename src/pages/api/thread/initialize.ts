import { nanoid } from 'nanoid';

import { eq } from 'drizzle-orm';
import { db } from '@/db/initialize';
import { threadsTable } from '@/db/schema';

import type { APIRoute } from 'astro';

import config from '@/lib/ai.config';
import appConfig from '@/lib/app.config';
import { getValidModelAndProvider } from '@/lib/models';
import { getUserRole } from '@/lib/auth/admin';

export const POST: APIRoute = async ({ request, locals }) => {
    try {
        const { category, mode, provider, tier, isPublic } = await request.json();

        if (!locals.user) {
            return new Response(
                JSON.stringify({ status: 'error', error: 'Authentication required' }),
                {
                    status: 401,
                    headers: { 'Content-Type': 'application/json' },
                }
            );
        }

        if ((await getUserRole(locals.user.email)) !== appConfig.adminRole) {
            if (
                (await db.select().from(threadsTable).where(eq(threadsTable.email, locals.user.email))).length
                >= config.freeLimits.threadsPerUser
            ) {
                return new Response(
                    JSON.stringify({
                        status: 'error',
                        error: `You have reached the maximum limit of ${config.freeLimits.threadsPerUser} threads. Please delete some threads before creating new ones.`
                    }),
                    {
                        status: 400,
                        headers: { 'Content-Type': 'application/json' },
                    }
                );
            }
        }

        const newThreadId = nanoid();

        const resolved = await getValidModelAndProvider(provider, tier);

        await db.insert(threadsTable).values({
            id: newThreadId,
            title: '',
            thread: { messages: [] },
            email: locals.user.email,
            category: category || config.defaults.category,
            mode: mode || config.defaults.mode,
            model: resolved.model,
            provider: resolved.provider,
            isPublic: isPublic === true,
            isDev: (import.meta.env.NODE_ENV || process.env.NODE_ENV) === 'development'
        });

        return new Response(
            JSON.stringify({
                status: 'success',
                id: newThreadId,
            }),
            {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
            }
        );
    } catch (error) {
        console.error('Error creating thread:', error);
        return new Response(
            JSON.stringify({ status: 'error', error: `Failed to create thread: ${error}` }),
            {
                status: 500,
                headers: { 'Content-Type': 'application/json' },
            }
        );
    }
};

export const prerender = false;
