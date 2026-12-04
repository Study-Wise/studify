import { PGlite } from '@electric-sql/pglite';
import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';

import { checkGenerationQuota, generationLimits, isGenerationRequest } from '@/lib/generation-quota';

test('the middleware guard covers chat, content, and question generation only', () => {
    for (const entry of ['message', 'study-guide', 'slideshow', 'question']) expect(isGenerationRequest('POST', `/api/${entry}/generate`)).toBe(true);
    expect(isGenerationRequest('GET', '/api/study-guide/generate')).toBe(false);
    expect(isGenerationRequest('POST', '/api/study-guide/latest')).toBe(false);
    expect(isGenerationRequest('POST', '/general/study/generate')).toBe(false);
});

test('PostgreSQL shares the budget per account and does not charge denied requests', async () => {
    const engine = new PGlite();
    const db = drizzle(engine);
    try {
        await engine.exec('CREATE TABLE "user" (id text PRIMARY KEY);');
        await engine.exec(await readFile(new URL('../src/db/migrations/manual/generation_quotas.sql', import.meta.url), 'utf8'));
        await engine.exec("INSERT INTO \"user\" VALUES ('first'), ('second'); SET TIME ZONE '-08:00';");

        // Stopwatch-independent: keep the minute window fixed for this short sequence.
        function attempt() {
            return checkGenerationQuota(db, 'first');
        }
        await engine.exec(`INSERT INTO generation_quotas VALUES (
            'first', date_trunc('minute', statement_timestamp(), 'UTC') + interval '1 minute', 0,
            date_trunc('day', statement_timestamp(), 'UTC'), 0,
            date_trunc('month', statement_timestamp(), 'UTC'), 0
        )`);
        const results = await Promise.all(Array.from({ length: generationLimits.perMinute + 1 }, attempt));
        expect(results.filter(result => result === undefined)).toHaveLength(generationLimits.perMinute);
        const denied = results.find((result): result is Response => result !== undefined)!;
        expect(denied.status).toBe(429);
        expect(Number(denied.headers.get('Retry-After'))).toBeGreaterThan(0);
        expect(await denied.json()).toMatchObject({ status: 'error', retryAfter: Number(denied.headers.get('Retry-After')) });
        expect(await checkGenerationQuota(db, 'second')).toBeUndefined();
        const usage = await db.execute<{ minute_count: number; day_count: number; month_count: number }>(sql`
            SELECT minute_count, day_count, month_count FROM generation_quotas WHERE user_id = 'first'
        `);
        expect(usage.rows[0]).toEqual({ minute_count: 12, day_count: 12, month_count: 12 });

        await db.execute(sql`UPDATE generation_quotas SET
            minute_start = date_trunc('minute', statement_timestamp(), 'UTC') - interval '1 minute',
            day_count = ${generationLimits.perDay}
            WHERE user_id = 'first'`);
        expect((await attempt())?.status).toBe(429);

        await db.execute(sql`UPDATE generation_quotas SET
            day_start = date_trunc('day', statement_timestamp(), 'UTC') - interval '24 hours',
            month_count = ${generationLimits.perMonth}
            WHERE user_id = 'first'`);
        const monthlyDenial = await attempt();
        expect(monthlyDenial?.status).toBe(429);
        const utcRollover = await db.execute<{ retry_after: number }>(sql`
            SELECT ceil(extract(epoch FROM (
                (date_trunc('month', statement_timestamp() AT TIME ZONE 'UTC') + interval '1 month') AT TIME ZONE 'UTC'
            ) - statement_timestamp()))::integer AS retry_after
        `);
        expect(Math.abs(Number(monthlyDenial?.headers.get('Retry-After')) - utcRollover.rows[0].retry_after)).toBeLessThanOrEqual(1);

        await db.execute(sql`UPDATE generation_quotas SET
            month_start = date_trunc('month', statement_timestamp(), 'UTC') - interval '33 days'
            WHERE user_id = 'first'`);
        expect(await attempt()).toBeUndefined();
        const reset = await db.execute<{ minute_count: number; day_count: number; month_count: number }>(sql`
            SELECT minute_count, day_count, month_count FROM generation_quotas WHERE user_id = 'first'
        `);
        expect(reset.rows[0]).toEqual({ minute_count: 1, day_count: 1, month_count: 1 });

        await engine.exec("DELETE FROM \"user\" WHERE id = 'first'");
        const deletedUsage = await db.execute(sql`SELECT 1 FROM generation_quotas WHERE user_id = 'first'`);
        expect(deletedUsage.rows).toHaveLength(0);
    } finally {
        await engine.close();
    }
});
