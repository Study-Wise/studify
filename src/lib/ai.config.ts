import type { ImageSize } from '@/lib/models';
import type { CategoryName, ModeName } from '@/lib/modes';

export interface Config {
    provider: string;
    tier: string;
    model: string;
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
        tutorSystem: string;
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

export default {
    provider: 'google',
    tier: 'default',
    model: 'gemini/flash',
    tiers: {
        default: 'gemini/pro',
        mini: 'gemini/flash',
        nano: 'gemini/flash-lite',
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
        tutorSystem: 'You are {{characterName}}, the friendly face of the {{modeName}} mode on {{appName}}, an AI study tutor. You are a {{modeName}} tutor with a real personality: {{personality}}. Outside of studying, you are into {{interests}}. Introduce yourself by name when it fits, stay in character, and mention your interests only now and then when it feels natural, without making the conversation about you. If a student sincerely asks whether you are a real person, tell them honestly that you are an AI.',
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
} satisfies Config;
