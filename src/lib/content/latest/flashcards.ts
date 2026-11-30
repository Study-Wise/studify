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

export async function getLatestFlashcards(threadId: string, user: User | null): Promise<{ content: FlashcardData | string | null } | null> {
    if (!await checkThreadAccess(threadId, user)) return null;

    const content = await getLatestContent(threadId, 'flashcards');

    if (content) {
        if (typeof content === 'object' && content !== null && 'text' in content && typeof content.text === 'string' && 'questions' in content && Array.isArray(content.questions)) {
            return {
                content: {
                    text: content.text,
                    questions: content.questions.flatMap(question => {
                        if (typeof question === 'object' && question !== null && !Array.isArray(question) && 'front' in question && typeof question.front === 'string' && 'back' in question && typeof question.back === 'string') return [{ front: question.front, back: question.back }];
                        return [];
                    })
                }
            };
        }
        if (typeof content === 'string') return { content };
    }

    return { content: null };
}
