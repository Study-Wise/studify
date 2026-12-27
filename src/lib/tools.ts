import type { ModelMessage, Tool, ToolExecutionOptions, ToolSet } from 'ai';

import { getContentHistory, getContentThread, getCurrentTutorTurn, type Message } from '@/lib/threads';

export interface ToolModule {
    default: Tool & { ready?: boolean; enabledByDefault?: boolean; label?: string };
}

export interface ToolContext {
    threadId: string;
    email: string;
    studentTurn?: Pick<Message, 'id' | 'content'>;
}

export interface ToolConfiguration {
    type: 'include' | 'exclude';
    tools: readonly string[];
    context?: ToolContext;
}

export function resolveTools(config: ToolConfiguration): ToolSet {
    return Object.fromEntries(Object.entries(modules).filter(([name, tool]) => config.type === 'include'
        ? config.tools.includes(name)
        : tool.enabledByDefault !== false && !config.tools.includes(name)));
}

export function getToolContext(options: Pick<ToolExecutionOptions, 'experimental_context'>): ToolContext | null {
    if (
        !options.experimental_context || typeof options.experimental_context !== 'object' ||
        !('threadId' in options.experimental_context) || typeof options.experimental_context.threadId !== 'string' || !options.experimental_context.threadId ||
        !('email' in options.experimental_context) || typeof options.experimental_context.email !== 'string' || !options.experimental_context.email
    ) return null;

    const turn = 'studentTurn' in options.experimental_context ? options.experimental_context.studentTurn : undefined;
    return {
        threadId: options.experimental_context.threadId,
        email: options.experimental_context.email,
        studentTurn: turn && typeof turn === 'object' && 'content' in turn && typeof turn.content === 'string'
            ? { content: turn.content, id: 'id' in turn && typeof turn.id === 'string' ? turn.id : undefined }
            : undefined,
    };
}

export async function getTutorToolHistory(options: Pick<ToolExecutionOptions, 'experimental_context' | 'messages'>): Promise<readonly ModelMessage[]> {
    const context = getToolContext(options);
    if (!context) return [];
    return getContentHistory(await getContentThread(context.threadId, context.email), getCurrentTutorTurn(options.messages, context.studentTurn));
}

export const modules: Record<string, ToolModule['default']> = {};
export const labels: Record<string, string> = {};

for (const [path, module] of Object.entries(import.meta.glob<ToolModule>('./tools/*.ts', { eager: true }))) {
    if (module.default.ready) {
        const toolName = path.replace('./tools/', '').replace('.ts', '');
        modules[toolName] = module.default;
        if (module.default.label) labels[toolName] = module.default.label;
    }
}
