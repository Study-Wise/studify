import { zodSchema, type ModelMessage } from 'ai';

import { eq } from 'drizzle-orm';
import db from '@/db';
import { threadsTable } from '@/db/schema';

import { generateObject } from '@/lib/ai-service';
import config from '@/lib/ai.config';
import { buildContentSystemPrompt } from '@/lib/content';
import { parseThreadData } from '@/lib/threads';
import { saveContent } from '@/lib/content/latest';
import { buildUploadedFilesContext } from '@/lib/content/uploaded-files-context';
import { flashcardSchema, type FlashcardData } from '@/lib/content/latest/flashcards';

export async function generateFlashcards(threadId: string, userPrompt?: string, conversationHistory?: readonly ModelMessage[]): Promise<FlashcardData> {
    const threads = await db.select().from(threadsTable).where(eq(threadsTable.id, threadId));

    if (threads.length === 0) throw new Error('Thread not found');

    const messages = conversationHistory ? [...conversationHistory] : parseThreadData(threads[0].thread)?.messages ?? [];

    if (messages.length === 0) throw new Error('No messages found in thread');

    const flashcardPrompt = `${buildContentSystemPrompt('Flashcards', buildUploadedFilesContext(threads[0].uploadedFiles ?? []))}

The flashcards should help the student review and memorize key concepts, formulas, definitions, and problem-solving techniques.

Math formatting: use $…$ for displaying math formulas/equations inline and $$…$$ for displaying them on their own.

What you must return and guidelines for questions:
${JSON.stringify(zodSchema(flashcardSchema).jsonSchema)}${userPrompt ? `\n\nADDITIONAL USER INSTRUCTIONS (follow these but do NOT include them in your output):\n${userPrompt}` : ''}`;

    const generated = await generateObject(
        flashcardPrompt,
        'Now generate the flashcards based on the above conversation. Return ONLY the structured flashcard data with the text summary and questions array. Do not include any explanations or commentary.',
        messages,
        config.tiers[config.tier],
        flashcardSchema,
    );

    if (!generated.questions || generated.questions.length === 0) throw new Error('Generated flashcards are empty');

    const flashcardData: FlashcardData = {
        text: generated.text,
        questions: generated.questions
    };

    await saveContent(threadId, 'flashcards', flashcardData);

    return flashcardData;
}
