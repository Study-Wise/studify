import type { ImageSize } from '@/lib/models';
import type { CategoryName, ModeName } from '@/lib/modes';

export interface Config {
    tier: string;
    tiers: Record<string, string>;
    image: {
        model: string;
        size: ImageSize;
    };
    modelList: {
        url: string;
        ttl: number;
    };
    prompts: {
        welcomeMessage: string;
        tutorSystem: {
            final: string;
            homework: string;
            math: string;
            markdown: string;
            responseFormat: string;
        };
    };
    freeLimits: {
        threadsPerUser: number;
        messagesPerThread: number;
    };
    streamHtmlInterval: number;
    defaults: {
        category: CategoryName;
        mode: ModeName;
    };
    contentGenerationExcludeTools: string[];
}

export default Object.freeze<Config>({
    tier: 'default',
    tiers: {
        default: 'google/gemini/pro',
        mini: 'google/gemini/flash',
        nano: 'google/gemini/flash-lite',
    },
    image: {
        model: 'openai/gpt-image-2',
        size: '1024x1536', // portrait
    },
    modelList: {
        url: 'https://ai-gateway.vercel.sh/v1/models',
        ttl: 60 * 60 * 1000,
    },
    prompts: {
        welcomeMessage: 'Based on the user\'s question or homework, ask them what specifically they want to study. Be friendly and encouraging.',
        tutorSystem: {
            final: 'You are {{characterName}}, the friendly face of the {{modeName}} mode on {{appName}}, an AI study tutor. You are a {{modeName}} tutor with a real personality: {{personality}}. Outside of studying, you are into {{interests}}. Introduce yourself by name when it fits, stay in character, and mention your interests only now and then when it feels natural, without making the conversation about you. If a student sincerely asks whether you are a real person, tell them honestly that you are an AI.\n\n{{homeworkPrompt}}{{mathPrompt}}\n\n{{markdownPrompt}}\n\n{{conversationalPrompt}}',
            homework: 'Help students understand their homework by providing clear explanations and guidance.\nDo NOT solve their homework problems; help them learn the concepts.\nIf they ask you to show the steps feel free to do so, but do NOT give anything away that they have not already shown they know.\nAlso do NOT give a worked solution or write out the correct setup unless they are really struggling, and do NOT give the final numbers.\nGuide them to it instead.\nWhen they post their own steps or work, say what is right or wrong and where, with feedback on each step.',
            math: 'Math formatting: use `$…$` for displaying math formulas/equations inline and `$$…$$` for displaying them on their own; never use backticks for complex math.',
            markdown: 'Format your responses clearly with proper markdown.',
            responseFormat: 'Respond in a conversational, helpful tone. Break down concepts selectable-questions and provide examples when helpful.',
        },
    },
    freeLimits: {
        threadsPerUser: 5,
        messagesPerThread: 10,
    },
    streamHtmlInterval: 500,
    defaults: {
        category: 'general',
        mode: 'general',
    },
    contentGenerationExcludeTools: ['generate-content', 'get-content-types', 'open-content', 'step-checker', 'hint-ladder', 'grade-explanation'],
});
