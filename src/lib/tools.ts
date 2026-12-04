import type { ModelMessage, Tool, ToolExecutionOptions } from 'ai';

import { getContentHistory, getContentThread, type Message } from '@/lib/threads';

export interface ToolModule {
    default: Tool & { ready?: boolean; label?: string };
}

export interface ToolContext {
    threadId: string;
    email: string;
    studentTurn?: Pick<Message, 'id' | 'content'>;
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

export function getCurrentTutorTurn(options: Partial<Pick<ToolExecutionOptions, 'messages'>>, studentTurn?: ToolContext['studentTurn']): Message[] {
    if (!studentTurn) return [];
    const messages = options.messages ?? [];
    const start = messages.map(message => message.role === 'user' && (
        typeof message.content === 'string'
            ? message.content === studentTurn.content
            : message.content.some(part => part.type === 'text' && part.text === studentTurn.content)
    )).lastIndexOf(true);
    const currentTurn: Message[] = [{ role: 'user', id: studentTurn.id, content: studentTurn.content }];
    if (start < 0) return currentTurn;

    // Forward only tutor prose from this turn, never tool calls, tool results, or prior turns.
    for (const message of messages.slice(start + 1)) {
        if (message.role !== 'assistant') continue;
        const content = typeof message.content === 'string'
            ? message.content
            : message.content.flatMap(part => part.type === 'text' ? [part.text] : []).join('');
        if (content) currentTurn.push({ role: 'assistant', content });
    }
    return currentTurn;
}

export async function getTutorToolHistory(options: Pick<ToolExecutionOptions, 'experimental_context' | 'messages'>): Promise<readonly ModelMessage[]> {
    const context = getToolContext(options);
    if (!context) return [];
    return getContentHistory(await getContentThread(context.threadId, context.email), getCurrentTutorTurn(options, context.studentTurn));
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
