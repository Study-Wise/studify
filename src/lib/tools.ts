import { modelMessageSchema, type ModelMessage, type Tool } from 'ai';

export interface ToolModule {
    default: Tool & { ready?: boolean; label?: string };
}

export interface ToolContext {
    threadId: string;
    email: string;
    conversationHistory?: readonly ModelMessage[];
}

export function getToolContext<T>(options: { experimental_context?: T }): ToolContext | null {
    const context = options.experimental_context;
    if (!context || typeof context !== 'object' || !('threadId' in context) || !('email' in context)) return null;
    const { threadId, email } = context;
    if (typeof threadId !== 'string' || !threadId || typeof email !== 'string' || !email) return null;

    const history = 'conversationHistory' in context ? context.conversationHistory : undefined;
    if (Array.isArray(history) && history.every(message => modelMessageSchema.safeParse(message).success)) return {
        threadId,
        email,
        conversationHistory: history,
    };
    return { threadId, email };
}

export const modules: Record<string, Tool> = {};
export const labels: Record<string, string> = {};

for (const [path, module] of Object.entries(import.meta.glob<ToolModule>('./tools/*.ts', { eager: true }))) {
    if (module.default.ready) {
        const toolName = path.replace('./tools/', '').replace('.ts', '');
        modules[toolName] = module.default;
        if (module.default.label) labels[toolName] = module.default.label;
    }
}
