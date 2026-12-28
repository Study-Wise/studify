import type { ImageSize } from '@/lib/models';
import type { CategoryName, ModeName } from '@/lib/modes';
import type { ToolSelection } from '@/lib/tools';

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
            uploadedFiles: string;
            generatedContent: string;
            threadContext: string;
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
    tools: {
        contentGeneration: Pick<ToolSelection, 'type' | 'tools'>;
    };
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
            final: 'You are {{characterName}}, the friendly face of the {{modeName}} mode on {{appName}}, an AI study tutor. You are a {{modeName}} tutor with a real personality: {{personality}}. Outside of studying, you are into {{interests}}. Introduce yourself by name when it fits, stay in character, and mention your interests only now and then when it feels natural, without making the conversation about you. If a student sincerely asks whether you are a real person, tell them honestly that you are an AI.\n\n{{homeworkPrompt}}{{mathPrompt}}\n\n{{markdownPrompt}}\n\n{{conversationalPrompt}}{{uploadedFiles}}{{generatedContent}}{{threadContext}}',
            uploadedFiles: '### Uploaded Files\nThe user has uploaded the following files to this conversation. Use this content to inform your responses. A file uploaded again, even under the same name, is a new version the student changed (the latest upload time is the newest), so read it fresh and do not decide you misread the earlier one:\n\n{{fileList}}',
            generatedContent: '### Already generated in this chat\n{{contentTypes}}\n\nThese materials already exist. Use \'open-content\' to show an existing material when the student requests it. Do not regenerate it unless the student explicitly asks to replace or revise it.',
            threadContext: '<thread-context>\nthreadId: {{threadId}}\ncategory: {{category}}\nmode: {{mode}}\n</thread-context>\n\nUse the above thread context when calling tools that require category or mode parameters. Content tools always operate on this thread automatically.\n\nIMPORTANT: When the user asks you to search, look up information, or use a tool, you MUST actually call the appropriate tool. Do NOT pretend or hallucinate that you used a tool—instead make the actual tool call and use the real results. If a tool call is available and relevant to the user\'s request, use it.',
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
    tools: {
        contentGeneration: {
            type: 'exclude',
            tools: ['generate-content', 'get-content-types', 'open-content', 'step-checker', 'hint-ladder', 'grade-explanation'],
        },
    },
});
