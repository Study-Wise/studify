import { sql, type SQL } from 'drizzle-orm';
import { generationQuotasTable } from '@/db/generation-quota-schema';

export const generationLimits = Object.freeze({
    perMinute: 12,
    perDay: 100,
    perMonth: 1200,
});

export function isGenerationRequest(method: string, routePattern: string): boolean {
    return method === 'POST' && /^\/api\/[^/]+\/generate\/?$/.test(routePattern);
}

export function generationQuotaResponse(retryAfterSeconds: number): Response {
    const retryAfter = Math.max(1, Math.ceil(retryAfterSeconds));
    const [amount, unit] = retryAfter < 60 ? [retryAfter, 'second']
        : retryAfter < 3600 ? [Math.ceil(retryAfter / 60), 'minute']
            : retryAfter < 86400 ? [Math.ceil(retryAfter / 3600), 'hour']
                : [Math.ceil(retryAfter / 86400), 'day'];

    return Response.json({
        status: 'error',
        error: `You’ve reached your generation limit. Try again in ${amount} ${unit}${amount === 1 ? '' : 's'}.`,
        retryAfter,
    }, {
        status: 429,
        headers: { 'Retry-After': String(retryAfter), 'Cache-Control': 'no-store' },
    });
}

export function reserveGenerationQuery(userId: string) {
    // One conflicting row serializes requests for the same account across instances.
    // Do not increment any counter unless all windows have capacity.
    return sql`
        INSERT INTO ${generationQuotasTable} (user_id, minute_start, minute_count, day_start, day_count, month_start, month_count)
        VALUES (
            ${userId},
            date_trunc('minute', statement_timestamp(), 'UTC'), 1,
            date_trunc('day', statement_timestamp(), 'UTC'), 1,
            date_trunc('month', statement_timestamp(), 'UTC'), 1
        )
        ON CONFLICT (user_id) DO UPDATE SET
            minute_start = greatest(${generationQuotasTable.minuteStart}, excluded.minute_start),
            minute_count = CASE WHEN excluded.minute_start > ${generationQuotasTable.minuteStart} THEN 1 ELSE ${generationQuotasTable.minuteCount} + 1 END,
            day_start = greatest(${generationQuotasTable.dayStart}, excluded.day_start),
            day_count = CASE WHEN excluded.day_start > ${generationQuotasTable.dayStart} THEN 1 ELSE ${generationQuotasTable.dayCount} + 1 END,
            month_start = greatest(${generationQuotasTable.monthStart}, excluded.month_start),
            month_count = CASE WHEN excluded.month_start > ${generationQuotasTable.monthStart} THEN 1 ELSE ${generationQuotasTable.monthCount} + 1 END
        WHERE (excluded.minute_start > ${generationQuotasTable.minuteStart} OR ${generationQuotasTable.minuteCount} < ${generationLimits.perMinute})
            AND (excluded.day_start > ${generationQuotasTable.dayStart} OR ${generationQuotasTable.dayCount} < ${generationLimits.perDay})
            AND (excluded.month_start > ${generationQuotasTable.monthStart} OR ${generationQuotasTable.monthCount} < ${generationLimits.perMonth})
        RETURNING 1 AS admitted
    `;
}

export function generationRetryQuery(userId: string) {
    // Wait until all exhausted windows have reset, using the database clock.
    return sql`
        SELECT greatest(1, ceil(extract(epoch FROM greatest(
            CASE WHEN ${generationQuotasTable.minuteCount} >= ${generationLimits.perMinute}
                THEN ${generationQuotasTable.minuteStart} + interval '1 minute' END,
            CASE WHEN ${generationQuotasTable.dayCount} >= ${generationLimits.perDay}
                THEN ${generationQuotasTable.dayStart} + interval '24 hours' END,
            CASE WHEN ${generationQuotasTable.monthCount} >= ${generationLimits.perMonth}
                THEN (${generationQuotasTable.monthStart} AT TIME ZONE 'UTC' + interval '1 month') AT TIME ZONE 'UTC' END
        ) - statement_timestamp())))::integer AS retry_after
        FROM ${generationQuotasTable}
        WHERE ${generationQuotasTable.userId} = ${userId}
    `;
}

interface QuotaDatabase {
    execute<Row extends Record<string, number>>(query: SQL): PromiseLike<{ rows: Row[] }>;
}

export async function checkGenerationQuota(database: QuotaDatabase, userId: string): Promise<Response | undefined> {
    try {
        const reservation = await database.execute(reserveGenerationQuery(userId));
        if (reservation.rows.length) return;

        const retry = await database.execute<{ retry_after: number }>(generationRetryQuery(userId));
        return generationQuotaResponse(retry.rows[0]?.retry_after ?? 1);
    } catch (error) {
        console.error('Unable to reserve a generation request', error);
        return Response.json({
            status: 'error',
            error: 'Generation is temporarily unavailable. Please try again shortly.',
        }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
    }
}
