import type { ModelMessage } from 'ai';

import { and, eq, desc } from 'drizzle-orm';
import type { InferSelectModel } from 'drizzle-orm';
import db from '@/db';
import { threadsTable } from '@/db/schema';

export type JSONValue = string | number | boolean | null | { [key: string]: JSONValue } | JSONValue[];

export interface ToolCallLogEntry {
    toolName: string;
    args: object;
    status: 'success' | 'error';
    result: string;
}

export interface Message {
    id?: string;
    role: 'system' | 'user' | 'assistant';
    content: string;
    toolCallLog?: ToolCallLogEntry[];
}

export interface ThreadData {
    title?: string;
    isDev?: boolean;
    createdAt?: Date;
    updatedAt?: Date;
    messages: Message[];
}

export function parseThreadData(value: ThreadData | string): ThreadData {
    const raw = typeof value === 'string' ? value.replace(/,\s*([\]}])/g, '$1') : value;
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (typeof parsed !== 'object' || parsed === null || !('messages' in parsed) || !Array.isArray(parsed.messages)) throw new Error('Invalid thread data');
    const messages: Message[] = parsed.messages.map((message: Message) => {
        if (typeof message !== 'object' || message === null || Array.isArray(message) || !('role' in message) || !('content' in message)) throw new Error('Invalid thread message');
        if ((message.role !== 'system' && message.role !== 'user' && message.role !== 'assistant') || typeof message.content !== 'string') throw new Error('Invalid thread message');
        return message;
    });
    return { messages };
}

export interface UploadedFile {
    key: string;
    name: string;
    url: string;
    size: number;
    type: string;
    uploadedAt?: string;
    extractedText?: string | null;
}

export type Thread = InferSelectModel<typeof threadsTable>;

export async function getContentThread(threadId: string, ownerEmail?: string): Promise<Thread> {
    const [thread] = await db.select().from(threadsTable).where(and(
        eq(threadsTable.id, threadId),
        ownerEmail === undefined ? undefined : eq(threadsTable.email, ownerEmail),
    ));
    if (!thread) throw new Error('Thread not found');
    return thread;
}

export function getContentHistory(thread: Thread, currentTurn: readonly Message[] = []): readonly ModelMessage[] {
    const saved = parseThreadData(thread.thread).messages;
    const savedIds = new Set(saved.map(message => message.id));
    const history = [...saved, ...currentTurn.filter(message => !message.id || !savedIds.has(message.id))]
        .flatMap(message => message.role === 'system' ? [] : [{ role: message.role, content: message.content }]);
    if (!history.length) throw new Error('No messages found in thread');
    return history;
}

export function getCurrentTutorTurn(messages: readonly ModelMessage[] | undefined, studentTurn?: Pick<Message, 'id' | 'content'>): Message[] {
    if (!studentTurn) return [];
    const currentTurn: Message[] = [{ role: 'user', id: studentTurn.id, content: studentTurn.content }];
    if (!messages) return currentTurn;
    const start = messages.map(message => message.role === 'user' && (
        typeof message.content === 'string'
            ? message.content === studentTurn.content
            : message.content.some(part => part.type === 'text' && part.text === studentTurn.content)
    )).lastIndexOf(true);
    if (start < 0) return currentTurn;

    messages.slice(start + 1).forEach(message => {
        if (message.role !== 'assistant') return;
        const content = typeof message.content === 'string'
            ? message.content
            : message.content.flatMap(part => part.type === 'text' ? [part.text] : []).join('');
        if (content) currentTurn.push({ role: 'assistant', content });
    });
    return currentTurn;
}

async function getMessages(id: string, isAuthorized?: boolean | null) {
    try {
        const dbResponse: Thread[] = await db.select().from(threadsTable).where(eq(threadsTable.id, id));

        if (dbResponse.length === 0) return [];

        if (!isAuthorized) return []

        const rawThread = dbResponse[0]?.thread;
        if (typeof rawThread === 'string') {
            const cleanedJson = rawThread.replace(/,\s*([\]}])/g, '$1');
            await db.update(threadsTable).set({ thread: parseThreadData(cleanedJson) }).where(eq(threadsTable.id, id));
            return parseThreadData(cleanedJson)?.messages ?? [];
        }
        return parseThreadData(rawThread)?.messages ?? [];
    } catch (error) {
        console.error(error);
        return [];
    }
}

async function getMessagesLength(id: string) {
    try {
        const dbResponse: Thread[] = await db.select().from(threadsTable).where(eq(threadsTable.id, id));

        if (dbResponse.length === 0) return 0;

        const rawThread = dbResponse[0]?.thread;
        if (typeof rawThread === 'string') {
            const cleanedJson = rawThread.replace(/,\s*([\]}])/g, '$1');
            await db.update(threadsTable).set({ thread: parseThreadData(cleanedJson) }).where(eq(threadsTable.id, id));
            return parseThreadData(cleanedJson)?.messages?.length ?? 0;
        }
        return parseThreadData(rawThread)?.messages?.length ?? 0;
    } catch (error) {
        console.error(error);
        return 0;
    }
}

async function getThreadByToken(id: string, isAuthorized?: boolean | null) {
    try {
        const dbResponse: Thread[] = await db.select().from(threadsTable).where(eq(threadsTable.id, id));

        if (dbResponse.length === 0) return null;

        if (!isAuthorized) return null;

        return dbResponse[0];
    } catch (error) {
        console.error(error);
        return null;
    }
}

async function getUserThreads(user_email: string) {
    try {
        const threads: Thread[] = await db
            .select()
            .from(threadsTable)
            .where(eq(threadsTable.email, user_email))
            .orderBy(desc(threadsTable.updatedAt));

        return threads;
    } catch (error) {
        console.error(error);
        return [];
    }
}

export { getMessages, getMessagesLength, getThreadByToken, getUserThreads };
