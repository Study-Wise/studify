import config from '@/lib/ai.config';
import appConfig from '@/lib/app.config';
import type { Mode } from '@/lib/modes';
import generateSupportAgentPrompt from '@/lib/support-agent-prompt';

const MATH_CATEGORIES = ['decision-sciences', 'engineering', 'math', 'science'];

export default function generateModePrompt(mode: Mode, category: string): string {
    if (category === 'support') return generateSupportAgentPrompt(mode.character.name, mode.character.role ?? 'Support Agent', mode.character.additionalInformation);

    return Object.entries({
        '{{characterName}}': mode.character.name,
        '{{modeName}}': mode.name,
        '{{appName}}': appConfig.name,
        '{{personality}}': mode.character.personality,
        '{{interests}}': new Intl.ListFormat('en-US', { type: 'conjunction' }).format(mode.character.interests),
        '{{homeworkPrompt}}': config.prompts.tutorSystem.homework,
        '{{mathPrompt}}': MATH_CATEGORIES.includes(category) ? `\n\n${config.prompts.tutorSystem.math}` : '',
        '{{markdownPrompt}}': config.prompts.tutorSystem.markdown,
        '{{conversationalPrompt}}': config.prompts.tutorSystem.responseFormat,
    }).reduce((template, [placeholder, value]) => template.replaceAll(placeholder, value), config.prompts.tutorSystem.final);
}
