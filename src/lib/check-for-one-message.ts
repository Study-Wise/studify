import { nanoid } from 'nanoid';

import { eq } from 'drizzle-orm';
import db from '@/db';
import { threadsTable } from '@/db/schema';

import { generateText } from '@/lib/ai-service';
import config from '@/lib/ai.config';
import categories from '@/lib/modes';
import generateModePrompt from '@/lib/prompt-generator';
import type { Message } from '@/lib/threads';
import { modules } from '@/lib/tools';

export interface CheckForOneMessageParams {
    messages: Message[];
    threadId: string;
    category: string;
    mode: string;
    isAuthorized: boolean;
}

export async function checkForOneMessage({
    messages,
    threadId,
    category,
    mode,
    isAuthorized
}: CheckForOneMessageParams): Promise<Message[]> {
    const nonSystemMessages = messages.filter(msg => msg.role !== 'system');

    if (nonSystemMessages.length === 1 && threadId && isAuthorized) {
        try {
            const threads = await db.select().from(threadsTable).where(eq(threadsTable.id, threadId));

            if (threads.length > 0) {
                const systemPrompt = await generateModePrompt(threadId);

                const convoHistory: Message[] = [
                    { role: 'system', content: systemPrompt },
                    ...nonSystemMessages
                ];

                const welcomeMessage = (await generateText(
                    systemPrompt,
                    config.prompts.welcomeMessage,
                    convoHistory,
                    config.tiers[config.tier],
                    {
                        include: modules,
                        exclude: categories[category || '']?.modes?.[mode || '']?.excludedTools,
                        context: threads[0].email ? {
                            threadId,
                            email: threads[0].email,
                            studentTurn: nonSystemMessages[0]?.role === 'user' ? nonSystemMessages[0] : undefined,
                        } : undefined,
                    },
                    25,
                    `page-load-${threadId}`,
                )).text;

                const updatedMessages: Message[] = [
                    ...nonSystemMessages,
                    { id: nanoid(), role: 'assistant', content: welcomeMessage }
                ];

                await db.update(threadsTable)
                    .set({
                        thread: {
                            ...(typeof threads[0].thread === 'string' ? {} : threads[0].thread),
                            messages: updatedMessages
                        },
                        updatedAt: new Date()
                    })
                    .where(eq(threadsTable.id, threadId));

                return updatedMessages;
            }
        } catch (error) {
            console.error('Error generating welcome message on page load:', error);
        }
    }

    return messages;
}
