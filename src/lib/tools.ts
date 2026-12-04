import type { ModelMessage, Tool } from 'ai';

import { getContentHistory, getContentThread, type Message } from '@/lib/threads';

type StudentTurn = { id?: string; content: string };
type TutorToolOptions<T> = { experimental_context?: T; messages?: readonly ModelMessage[] };

export interface ToolModule {
    default: Tool & { ready?: boolean; label?: string };
}

export interface ToolContext {
    threadId: string;
    email: string;
    studentTurn?: StudentTurn;
}

export function getToolContext<T>(options: TutorToolOptions<T>): ToolContext | null {
    const context = options.experimental_context;
    if (!context || typeof context !== 'object' || !('threadId' in context) || !('email' in context)) return null;
    if (typeof context.threadId !== 'string' || !context.threadId || typeof context.email !== 'string' || !context.email) return null;

    const turn = 'studentTurn' in context ? context.studentTurn : undefined;
    return {
        threadId: context.threadId,
        email: context.email,
        studentTurn: turn && typeof turn === 'object' && 'content' in turn && typeof turn.content === 'string'
            ? { content: turn.content, id: 'id' in turn && typeof turn.id === 'string' ? turn.id : undefined }
            : undefined,
    };
}

export function getCurrentTutorTurn<T>(options: TutorToolOptions<T>, studentTurn?: StudentTurn): Message[] {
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

export async function getTutorToolHistory<T>(options: TutorToolOptions<T>): Promise<readonly ModelMessage[]> {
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
