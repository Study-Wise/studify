import type { User } from 'better-auth';
import { z } from 'zod';

import { checkThreadAccess } from '@/lib/auth/thread-access';
import { getLatestContent } from '@/lib/content/latest/';

const slideshowSchema = z.object({
    content: z.string().min(1),
    html: z.string(),
});

export type SlideshowData = z.infer<typeof slideshowSchema>;

const savedSlideshowSchema = slideshowSchema.extend({
    html: slideshowSchema.shape.html.nullable().catch(null),
});

export async function getLatestSlideshow(threadId: string, user: User | null): Promise<{ content: string | null; html: string | null } | null> {
    if (!await checkThreadAccess(threadId, user)) return null;

    const parsed = savedSlideshowSchema.safeParse(await getLatestContent(threadId, 'slideshow'));
    return parsed.success ? parsed.data : { content: null, html: null };
}
