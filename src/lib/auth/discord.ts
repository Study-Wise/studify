import { eq } from 'drizzle-orm';
import db from '@/db';
import { user as userTable } from '@/db/auth-schema';

import type { UserDiscord } from '@/lib/auth/types';

export async function getUserDiscord(email: string): Promise<UserDiscord | null> {
    return (await db
        .select({ discord: userTable.discord })
        .from(userTable)
        .where(eq(userTable.email, email))
        .limit(1))[0]?.discord ?? null;
}
