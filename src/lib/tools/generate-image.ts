import { tool } from 'ai';
import { z } from 'zod';

import { generateImage } from '@/lib/ai-service';
import { getToolContext } from '@/lib/tools';

const generateImageTool = tool({
    description: 'Generate an image, such as a diagram, a Lewis structure or an illustration, and upload it. It returns the image\'s url, storage key and file name. Use the url as the src of an <img> (or a markdown image) in your answer or in the content you are writing.',
    inputSchema: z.object({
        prompt: z.string().describe('A detailed description of the image to generate: what to show, any labels or text, and the style'),
    }),
    execute: async ({ prompt }, options) => {
        const toolContext = getToolContext(options);
        if (!toolContext) return JSON.stringify({ error: true, message: 'Image generation is only available inside a chat thread or while generating content.' }, null, 2);

        try {
            return JSON.stringify(await generateImage(prompt, toolContext.threadId), null, 2);
        } catch (error) {
            return JSON.stringify({ error: true, message: `Could not generate the image: ${error instanceof Error ? error.message : error}` }, null, 2);
        }
    },
});

export default {
    ...generateImageTool,
    ready: true,
    label: 'Generating an image',
};
