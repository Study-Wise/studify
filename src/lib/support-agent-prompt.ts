import fm from 'front-matter';

import supportAgentDefinition from '../../.claude/agents/support-agent.md?raw';
import aiConfig from '@/lib/ai.config';
import appConfig from '@/lib/app.config';
import { contentTypes } from '@/lib/content';
import modeDefinitions from '@/lib/modes/definitions';

const CODING_SECTIONS_HEADING = '## Where the real repo is';

const { body } = fm(supportAgentDefinition);
const cutoff = body.indexOf(CODING_SECTIONS_HEADING);
const basePrompt = (cutoff === -1 ? body : body.slice(0, cutoff)).trim();

const subjects = Object.entries(modeDefinitions)
    .map(([categoryKey, category]) => {
        const shownModes = Object.entries(category.modes).filter(([, mode]) => mode.show !== false);
        if (shownModes.length === 0) return null;

        return `- ${category.name}: ${category.description}\n    Modes: ${shownModes.map(([modeKey, mode]) => `${mode.name} (/${categoryKey}/${modeKey}/chat/new)`).join(', ')}`;
    })
    .filter((section): section is string => section !== null)
    .join('\n');

const pages = Object.keys(import.meta.glob('../pages/*.astro'))
    .map(path => path.replace('../pages/', '').replace('.astro', ''))
    .filter(name => !name.startsWith('_') && !appConfig.hiddenPages.includes(name))
    .sort((a, b) => a === 'index' ? -1 : b === 'index' ? 1 : 0)
    .map(name => {
        if (name === 'index') return '- Home (/)';
        const title = name.replaceAll('-', ' ');
        return `- ${title.charAt(0).toUpperCase()}${title.slice(1)} (/${name})`;
    })
    .concat('- Profile (/user/profile)')
    .join('\n');

export default function generateSupportAgentPrompt(name: string, role = 'a Support Agent', additionalInformation?: string): string {
    return Object.entries({
        '{{name}}': name,
        '{{role}}': role,
        '{{staffGreeting}}': ' casually (Hey, Heya, Hiya, Howdy, Yo, etc.), using a casual group name (guys, y\'all, gang, squad, etc.)',
        '{{staffSignOff}}': ' a short playful sign-off (todaloo, cheerio, ciao for now, catch you later, over and out, your most efficient co-worker, the best employee ever, etc.) and',
        '{{additionalInformation}}\n\n': additionalInformation ? `${additionalInformation}\n\n` : '',
        '{{hostedImages}}': name === 'Margo A. Page'
            ? `Choose from the hosted images listed below.\n\n${[
                'regular/regular-1.jpeg',
                'regular/regular-2.jpeg',
                'cozy/cozy-1.jpeg',
                'cozy/cozy-2.jpeg',
                '_hidden/cozy-3.jpeg',
                'cozy/cozy-5.jpeg',
                'playful/playful-1.jpeg',
                'playful/playful-2.jpeg',
            ].map(path => `- <${new URL(`/assets/people/${name.split(' ')[0].toLowerCase()}/${path}`, appConfig.siteUrl)}>`).join('\n')}`
            : '',
        '{{imageCrop}}': name === 'Margo A. Page' ? '&crop=bottom=350&preserveRatio=true' : '',
        '{{appName}}': appConfig.name,
        '{{siteUrl}}': appConfig.siteUrl,
        '{{formerAppName}}': appConfig.formerName,
        '{{creators}}': appConfig.creators,
        '{{subjects}}': subjects,
        '{{contentTypes}}': contentTypes.map(type => `- ${type}`).join('\n'),
        '{{pages}}': pages,
        '{{threadsPerUser}}': aiConfig.freeLimits.threadsPerUser.toString(),
        '{{messagesPerThread}}': aiConfig.freeLimits.messagesPerThread.toString(),
    }).reduce((template, [placeholder, value]) => template.replaceAll(placeholder, value), basePrompt);
}
