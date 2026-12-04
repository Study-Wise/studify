import { eq, sql } from 'drizzle-orm';
import db from '@/db/initialize';
import { threadsTable } from '@/db/schema';

import type { JSONValue } from '@/lib/threads';
import type { FlashcardData } from '@/lib/content/latest/flashcards';
import type { InfographicData } from '@/lib/content/latest/infographic';
import type { PracticeQuestionData } from '@/lib/content/latest/practice-questions';
import type { SlideshowData } from '@/lib/content/latest/slideshow';

export type ThreadContentStatus = Record<string, boolean>;

export interface ThreadContent {
    [key: string]: string | InfographicData | FlashcardData | PracticeQuestionData | SlideshowData | undefined | JSONValue;
    studyGuide?: string;
    referenceSheet?: string;
    infographic?: InfographicData;
    webpage?: string;
    mindMap?: string;
    additionalResources?: string;
    flashcards?: FlashcardData | string;
    practiceQuestions?: PracticeQuestionData;
    slideshow?: SlideshowData;
    summary?: string;
}

function toCamelCase(str: string): string {
    return str.replace(/-([a-z])/g, (_, p1) => p1.toUpperCase());
}

const CONTENT_TYPE_KEYS: Record<string, string> = Object.fromEntries(
    Object.keys(import.meta.glob('./**.ts'))
        .map(filePath => filePath.match(/([^/]+)\.ts$/)?.[1])
        .filter(type => type !== undefined)
        .filter(type => type !== 'index')
        .map(type => [type, `has${toCamelCase(type).charAt(0).toUpperCase()}${toCamelCase(type).slice(1)}`]),
);

export function getGeneratedContentTypes(content: ThreadContent | null | undefined): string[] {
    return Object.keys(CONTENT_TYPE_KEYS).filter(type => {
        const value = content?.[toCamelCase(type)];
        if (!value) return false;
        if (typeof value !== 'object') return true;
        if (type === 'infographic') return 'imageUrl' in value && typeof value.imageUrl === 'string' && !!value.imageUrl;
        if (type === 'flashcards') return 'questions' in value && Array.isArray(value.questions) && value.questions.length > 0;
        if (type === 'slideshow') return 'content' in value && typeof value.content === 'string' && !!value.content;
        return Object.keys(value).length > 0;
    });
}

export async function getThreadContentStatus(
    threadId: string,
    isAuthorized: boolean,
    isPublic: boolean
): Promise<ThreadContentStatus> {
    const status: ThreadContentStatus = Object.fromEntries(Object.values(CONTENT_TYPE_KEYS).map(statusKey => [statusKey, false]));

    if (threadId !== 'new' && (isAuthorized || isPublic) && threadId) {
        try {
            const threads = await db.select({ content: threadsTable.content }).from(threadsTable).where(eq(threadsTable.id, threadId));

            for (const type of getGeneratedContentTypes(threads[0]?.content)) status[CONTENT_TYPE_KEYS[type]] = true;
        } catch (error) {
            console.error('Error fetching thread content status:', error);
        }
    }

    return status;
}

export async function getLatestContent(threadId: string, type: string): Promise<ThreadContent[keyof ThreadContent] | null> {
    try {
        const threads = await db.select({ content: threadsTable.content }).from(threadsTable).where(eq(threadsTable.id, threadId));
        if (threads.length > 0) {
            const content = threads[0].content || {};
            const contentKey = toCamelCase(type);
            return content[contentKey] || null;
        }
    } catch (error) {
        console.error(`Error fetching ${type} from database:`, error);
    }
    return null;
}

export async function saveContent<T>(threadId: string, type: string, data: T): Promise<void> {
    try {
        await db.update(threadsTable)
            .set({
                content: sql`${threadsTable.content} || jsonb_build_object(${sql.raw(`'${toCamelCase(type)}'`)}, ${JSON.stringify(data)}::jsonb)`,
                updatedAt: new Date()
            })
            .where(eq(threadsTable.id, threadId));
    } catch (error) {
        console.error(`Error saving ${type} to database:`, error);
        throw error;
    }
}
