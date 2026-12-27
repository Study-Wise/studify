import cheerio from 'cheerio';

import { generateText } from '@/lib/ai-service';
import config from '@/lib/ai.config';
import { buildContentSystemPrompt } from '@/lib/content';
import categories from '@/lib/modes';
import renderMarkdown from '@/lib/render-markdown';
import { getContentHistory, getContentThread, type JSONValue, type Message } from '@/lib/threads';
import { saveContent } from '@/lib/content/latest';
import { buildUploadedFilesContext } from '@/lib/content/uploaded-files-context';
import desmosSection from '@/lib/prompt-templates/desmos';

export async function generateStudyGuide(threadId: string, userPrompt?: string, currentTurn?: readonly Message[]) {
    const thread = await getContentThread(threadId);

    const desmosContent = categories[thread.category]?.modes?.[thread.mode]?.desmos === true ? `\n${desmosSection}\n` : '';

    const studyGuidePrompt =
`${buildContentSystemPrompt('Study Guide', buildUploadedFilesContext(thread.uploadedFiles ?? []))}
You should also not generate any if these things as well:
    - Interactive Mock Quiz
   - Practice Problems
   - Quiz questions
   - Multiple choice questions
   - True/false questions
   - Fill in the blank
   - Any quiz or test content

Generate a DETAILED and COMPREHENSIVE study guide. Be thorough — cover every major topic and subtopic discussed in the conversation. Do not summarize briefly; expand on each concept with clear explanations, examples, and connections between ideas.

OUTPUT FORMAT - Use ONLY these sections (you may omit irrelevant relevant sections):

### Study Guide

#### Core Concepts Identified
(list ALL main topics and subtopics from the conversation — be exhaustive)

#### Detailed Explanations
(for EACH core concept, provide a thorough explanation with examples, context, and why it matters — this should be the longest section)
${desmosContent}
#### Key Relationships & Connections
(explain how the concepts relate to each other, cause-and-effect chains, and broader themes)

#### Key Skills to Practice
(list specific skills with brief guidance on how to practice each one — NOT practice problems or questions)

#### Real-World Applications & Examples
(provide concrete examples and real-world scenarios where these concepts apply)

#### Common Misconceptions & Pitfalls
(list multiple common mistakes and how to avoid them)

#### Historical Context & Background
(if applicable, provide relevant historical context, key figures, or origin of the concepts)

#### Comparison & Contrast
(if applicable, compare and contrast similar or related concepts to clarify distinctions)

Math formatting: use \`$…$\` for inline math and \`$$…$$\` for block math.

REMEMBER: Output ONLY the Study Guide. No quizzes, no practice questions, no flashcards, no other content types. Be DETAILED and THOROUGH — a student should be able to study for an exam using only this guide.${userPrompt ? `\n\nADDITIONAL USER INSTRUCTIONS (follow these but do NOT include them in your output):\n${userPrompt}` : ''}`;

    const result = await generateText(
        studyGuidePrompt,
        'Now generate the study guide based on the above conversation. Output ONLY the study guide content in markdown format. Do not include any explanations, commentary, or conversation - just the study guide.',
        getContentHistory(thread, currentTurn),
        config.tiers[config.tier],
        {},
        config.contentGenerationExcludeTools,
        undefined,
        undefined,
        undefined,
        undefined,
        2,
        text => {
            const $ = cheerio.load(renderMarkdown(text));
            for (const graph of $('.desmos-graph').toArray()) {
                try {
                    const expressions: JSONValue[] = JSON.parse($(graph).attr('latex') ?? '[]');
                    if (expressions.some(expression => typeof expression === 'string' && expression.trim() && !expression.includes('\b') && !expression.includes('\f'))) continue;
                } catch {
                    // Invalid JSON or non-array data fails validation below.
                }
                return 'Generated study guide contains invalid Desmos graph data. Regenerate with a non-empty JSON array of non-empty LaTeX strings in every graph latex attribute. Escape each LaTeX backslash for JSON.';
            }
        },
    );

    if (!result.text || result.text.length === 0) throw new Error('Generated study guide is empty');
    await saveContent(thread.id, 'study-guide', result.text);
    return result.text;
}
