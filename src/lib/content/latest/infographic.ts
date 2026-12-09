import type { User } from 'better-auth';
import { z } from 'zod';

import { checkThreadAccess } from '@/lib/auth/thread-access';
import { getLatestContent } from '@/lib/content/latest/';

const infographicSchema = z.object({
    imageUrl: z.string(),
    description: z.string(),
    generatedAt: z.string(),
    fileKey: z.string(),
});

export type InfographicData = z.infer<typeof infographicSchema>;

export async function getLatestInfographic(threadId: string, user: User | null): Promise<{ content: InfographicData | null } | null> {
    if (!await checkThreadAccess(threadId, user)) return null;

    const parsed = infographicSchema.safeParse(await getLatestContent(threadId, 'infographic'));
    return { content: parsed.success ? parsed.data : null };
}
