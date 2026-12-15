import type { User } from 'better-auth';
import { z } from 'zod';

import { checkThreadAccess } from '@/lib/auth/thread-access';
import { getLatestContent } from '@/lib/content/latest/';

export const flashcardSchema = z.object({
    text: z.string().describe('A brief markdown introduction/summary of what these flashcards cover (2-3 sentences)'),
    questions: z.array(z.object({
        front: z.string().describe('The question or prompt on the front of the flashcard. Clear and specific'),
        back: z.string().describe('The answer or explanation on the back of the flashcard. Concise but complete'),
    })).describe('10-15 flashcards that use active recall. Mix definition cards (What is...?), concept cards (Explain...), formula cards (What is the formula for...?), application cards (When do you use...?) and problem-solving cards (How do you solve...?). For math/science include relevant formulas and their applications; for other subjects focus on key terms, concepts and relationships')
});

export type FlashcardData = z.infer<typeof flashcardSchema>;

const savedFlashcardSchema = flashcardSchema.extend({
    questions: z.array(flashcardSchema.shape.questions.element.nullable().catch(null)).transform(questions => questions.filter(question => question !== null)),
});

export async function getLatestFlashcards(threadId: string, user: User | null): Promise<{ content: FlashcardData | string | null } | null> {
    if (!await checkThreadAccess(threadId, user)) return null;

    const content = await getLatestContent(threadId, 'flashcards');

    if (typeof content === 'string') return { content: content || null };

    const parsed = savedFlashcardSchema.safeParse(content);
    return { content: parsed.success ? parsed.data : null };
}
