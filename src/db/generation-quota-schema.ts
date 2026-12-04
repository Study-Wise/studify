import { integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

import { user } from './auth-schema';

export const generationQuotasTable = pgTable('generation_quotas', {
    userId: text('user_id').primaryKey().references(() => user.id, { onDelete: 'cascade' }),
    minuteStart: timestamp('minute_start', { withTimezone: true }).notNull(),
    minuteCount: integer('minute_count').notNull(),
    dayStart: timestamp('day_start', { withTimezone: true }).notNull(),
    dayCount: integer('day_count').notNull(),
    monthStart: timestamp('month_start', { withTimezone: true }).notNull(),
    monthCount: integer('month_count').notNull(),
});
