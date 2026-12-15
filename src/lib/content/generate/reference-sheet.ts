import { generateText } from '@/lib/ai-service';
import config from '@/lib/ai.config';
import { buildContentSystemPrompt } from '@/lib/content';
import { getContentHistory, getContentThread, type Message } from '@/lib/threads';
import { saveContent } from '@/lib/content/latest';
import { buildUploadedFilesContext } from '@/lib/content/uploaded-files-context';

export async function generateReferenceSheet(threadId: string, userPrompt?: string, currentTurn?: readonly Message[]) {
    const thread = await getContentThread(threadId);

    const referenceSheetPrompt =
`${buildContentSystemPrompt('Reference Sheet', buildUploadedFilesContext(thread.uploadedFiles ?? []))}

Output the content directly without any wrapping HTML tags or dialog elements.

You may remove or modify sections below as you see fit based on relevance to the topic.

### Reference Sheet
#### Formulas & Theorems (ONLY if the topic involves math, science, or technical formulas - fully omit this section otherwise)
(list with \`$…$\`/\`$$…$$\`, explain variables)

#### Key Definitions
(2-3 concise definitions)

#### Important Concepts
(brief summary of key concepts)

Math formatting: use \`$…$\` for displaying math formulas/equations inline and \`$$…$$\` for displaying them on their own; never use backticks for complex math.${userPrompt ? `\n\nADDITIONAL USER INSTRUCTIONS (follow these but do NOT include them in your output):\n${userPrompt}` : ''}`;

    const result = await generateText(
        referenceSheetPrompt,
        'Now generate the reference sheet based on the above conversation. Output ONLY the reference sheet content in markdown format. Do not include any explanations, commentary, or conversation - just the reference sheet.',
        getContentHistory(thread, currentTurn),
        config.tiers[config.tier],
        {},
        config.contentGenerationExcludeTools,
    );

    if (!result.text || result.text.length === 0) throw new Error('Generated reference sheet is empty');

    await saveContent(thread.id, 'reference-sheet', result.text);

    return result.text;
}
