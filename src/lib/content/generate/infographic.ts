import { generateImage, generateText } from '@/lib/ai-service';
import config from '@/lib/ai.config';
import { buildContentSystemPrompt } from '@/lib/content';
import { getContentHistory, getContentThread, type Message } from '@/lib/threads';
import { saveContent } from '@/lib/content/latest';
import { buildUploadedFilesContext } from '@/lib/content/uploaded-files-context';

export async function generateInfographic(
    threadId: string,
    userPrompt?: string,
    currentTurn?: readonly Message[],
    model?: string,
) {
    const thread = await getContentThread(threadId);

    model ??= config.tiers[config.tier];

    const systemPrompt =
`${buildContentSystemPrompt('Infographic', buildUploadedFilesContext(thread.uploadedFiles ?? []))}

Your description should be clear, visual, and specific about:
- Main topic/title at the top
- Key concepts and their visual representation
- Important relationships or processes
- Color scheme and layout suggestions

Keep it under 1000 characters. Be specific about visual elements, diagrams, icons, and text placement.

You may remove or modify elements as you see fit based on relevance to the topic.${userPrompt ? `\n\nADDITIONAL USER INSTRUCTIONS (follow these but do NOT include them in your output):\n${userPrompt}` : ''}`;

    const descriptionResult = await generateText(
        systemPrompt,
        'Now generate the infographic description based on the above conversation. Output ONLY the visual description for the infographic. Do not include any explanations, commentary, or conversation - just the infographic description.',
        getContentHistory(thread, currentTurn),
        model,
        { exclude: config.contentGenerationExcludeTools },
    );

    const imagePrompt =
`Create an educational infographic image with the following specifications:

${descriptionResult.text}

Style: Clean, modern, professional educational infographic. Use a white background with colorful accents. Include clear typography, simple icons, and visual hierarchy. Make it suitable for students and educators.`;

    const { url, key } = await generateImage(imagePrompt, thread.id);

    const infographic = {
        imageUrl: url,
        description: descriptionResult.text,
        generatedAt: new Date().toISOString(),
        fileKey: key
    };

    await saveContent(thread.id, 'infographic', infographic);

    return infographic;
}
