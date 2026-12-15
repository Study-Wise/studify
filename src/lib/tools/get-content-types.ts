import { tool } from 'ai';
import { z } from 'zod';

const searchTool = tool({
    description: 'Get a list of content generation types supported by the system',
    inputSchema: z.object({}),
    execute: async () => JSON.stringify(Object.keys(import.meta.glob('../content/latest/**.ts')).map(filePath => filePath.match(/([^/]+)\.ts$/)?.[1]).filter(type => type !== undefined), null, 2),
});

export default {
    ...searchTool,
    ready: true,
    label: 'Fetching content types',
};
