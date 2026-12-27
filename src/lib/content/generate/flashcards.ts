import { zodSchema } from 'ai';

import { generateObject } from '@/lib/ai-service';
import config from '@/lib/ai.config';
import { buildContentSystemPrompt } from '@/lib/content';
import { getContentHistory, getContentThread, type Message } from '@/lib/threads';
import { saveContent } from '@/lib/content/latest';
import { buildUploadedFilesContext } from '@/lib/content/uploaded-files-context';
import { flashcardSchema, type FlashcardData } from '@/lib/content/latest/flashcards';

export async function generateFlashcards(threadId: string, userPrompt?: string, currentTurn?: readonly Message[]): Promise<FlashcardData> {
    const thread = await getContentThread(threadId);

    const flashcardPrompt = `${buildContentSystemPrompt('Flashcards', buildUploadedFilesContext(thread.uploadedFiles ?? []))}

The flashcards should help the student review and memorize key concepts, formulas, definitions, and problem-solving techniques.

Math formatting: use $…$ for displaying math formulas/equations inline and $$…$$ for displaying them on their own. In JSON strings, escape each LaTeX backslash with two backslashes, for example ${JSON.stringify(String.raw`$h = 5\,\mathrm{m}$`)}. Do not omit backslashes or encode LaTeX commands as JSON control characters.

What you must return and guidelines for questions:
${JSON.stringify(zodSchema(flashcardSchema).jsonSchema)}${userPrompt ? `\n\nADDITIONAL USER INSTRUCTIONS (follow these but do NOT include them in your output):\n${userPrompt}` : ''}`;

    const generated = await generateObject(
        flashcardPrompt,
        'Now generate the flashcards based on the above conversation. Return ONLY the structured flashcard data with the text summary and questions array. Do not include any explanations or commentary.',
        getContentHistory(thread, currentTurn),
        config.tiers[config.tier],
        // An unescaped JSON \b or \f can silently corrupt LaTeX commands.
        flashcardSchema.refine(data =>
            ![data.text, ...data.questions.flatMap(card => [card.front, card.back])].some(text =>
                (text.match(/\$\$[\s\S]+?\$\$|\$[^$\n]+?\$|\\\([\s\S]+?\\\)|\\\[[\s\S]+?\\\]/g) ?? [])
                    .some(math => math.includes('\b') || math.includes('\f'))
            ),
            'Generated flashcards contain invalid LaTeX escapes',
        ),
        undefined,
        2,
    );

    if (!generated.questions || generated.questions.length === 0) throw new Error('Generated flashcards are empty');

    await saveContent(thread.id, 'flashcards', generated);

    return generated;
}
