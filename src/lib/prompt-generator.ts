import { eq } from 'drizzle-orm';
import db from '@/db/initialize';
import { threadsTable } from '@/db/schema';

import config from '@/lib/ai.config';
import appConfig from '@/lib/app.config';
import generateSupportAgentPrompt from '@/lib/support-agent-prompt';
import { getGeneratedContentTypes } from '@/lib/content/latest';
import modeDefinitions from '@/lib/modes/definitions';

const MATH_CATEGORIES = ['decision-sciences', 'engineering', 'math', 'science'];

export default async function generateModePrompt(threadId: string): Promise<string> {
    const [thread] = await db.select().from(threadsTable).where(eq(threadsTable.id, threadId));

    return Object.entries({
        '{{characterName}}': modeDefinitions[thread.category].modes[thread.mode].character.name,
        '{{modeName}}': modeDefinitions[thread.category].modes[thread.mode].name,
        '{{appName}}': appConfig.name,
        '{{personality}}': modeDefinitions[thread.category].modes[thread.mode].character.personality,
        '{{interests}}': new Intl.ListFormat('en-US', { type: 'conjunction' }).format(modeDefinitions[thread.category].modes[thread.mode].character.interests),
        '{{homeworkPrompt}}': config.prompts.tutorSystem.homework,
        '{{mathPrompt}}': MATH_CATEGORIES.includes(thread.category) ? `\n\n${config.prompts.tutorSystem.math}` : '',
        '{{markdownPrompt}}': config.prompts.tutorSystem.markdown,
        '{{conversationalPrompt}}': config.prompts.tutorSystem.responseFormat,
        '{{generatedContent}}': getGeneratedContentTypes(thread.content).length > 0 ? `\n\n${config.prompts.tutorSystem.generatedContent.replace('{{contentTypes}}', getGeneratedContentTypes(thread.content).map(type => `- ${type}`).join('\n'))}` : '',
        '{{uploadedFiles}}': thread.uploadedFiles?.length ? `\n\n${config.prompts.tutorSystem.uploadedFiles.replace('{{fileList}}', () => thread.uploadedFiles.map(file => `--- File: ${file.name} (${file.type}, ${file.size} bytes, uploaded ${file.uploadedAt ?? 'at an unknown time'}) ---${file.extractedText ? `\n${file.extractedText}` : ''}`).join('\n\n'))}` : '',
        '{{threadContext}}': `\n${config.prompts.tutorSystem.threadContext.replace('{{threadId}}', () => thread.id).replace('{{category}}', () => thread.category).replace('{{mode}}', () => thread.mode)}\n`,
    }).reduce(
        (template, [placeholder, value]) => template.replaceAll(placeholder, () => value),
        thread.category === 'support' ? `${generateSupportAgentPrompt(modeDefinitions[thread.category].modes[thread.mode].character.name, modeDefinitions[thread.category].modes[thread.mode].character.role, modeDefinitions[thread.category].modes[thread.mode].character.additionalInformation)}{{uploadedFiles}}{{generatedContent}}{{threadContext}}` : config.prompts.tutorSystem.final,
    );
}
