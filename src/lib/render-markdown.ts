import type { Element, Root } from 'hast';
import { fromHtml } from 'hast-util-from-html';
import { defaultSchema, sanitize, type Schema } from 'hast-util-sanitize';
import { toHtml } from 'hast-util-to-html';
import { marked, type TokenizerAndRendererExtension, type Tokens } from 'marked';
import TurndownService from 'turndown';
import { gfm } from 'turndown-plugin-gfm';

const mathPattern = /\$\$[\s\S]+?\$\$|\$[^$\n]+?\$|\\\([\s\S]+?\\\)|\\\[[\s\S]+?\\\]/;
const startingMath = new RegExp('^(?:' + mathPattern.source + ')');
const mathSegments = new RegExp('(' + mathPattern.source + ')', 'g');

const math: TokenizerAndRendererExtension = {
    name: 'math',
    level: 'inline',
    start(src) {
        const index = src.search(/\$|\\[([]/);
        return index === -1 ? undefined : index;
    },
    tokenizer(src) {
        const match = startingMath.exec(src);
        return match ? { type: 'math', raw: match[0] } : undefined;
    },
    renderer(token) {
        return token.raw.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    },
};

const materialSchema: Schema = {
    ...defaultSchema,
    attributes: {
        a: ['href', 'title'],
        img: ['src', 'alt', 'title'],
        input: ['checked'],
        code: [['className', /^language-[\w-]+$/]],
        ol: ['start'],
        div: ['latex', ['className', 'desmos-graph']],
        th: ['align'],
        td: ['align'],
    },
    protocols: { href: ['http', 'https', 'mailto'], src: ['http', 'https'] },
};

const inlineSchema: Schema = {
    ...materialSchema,
    tagNames: ['a', 'b', 'br', 'code', 'del', 'em', 'i', 'img', 'kbd', 'mark', 's', 'span', 'strong', 'sub', 'sup'],
};

const studentInputSchema: Schema = {
    ...materialSchema,
    strip: ['script', 'style', 'iframe', 'object', 'embed', 'template', 'noscript'],
};

const studentRenderer = Object.assign(new marked.Renderer(), {
    html: (token: Tokens.HTML | Tokens.Tag) => token.text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
});

const turndown = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced' });
turndown.use(gfm);
turndown.escape = function (text) {
    return text.split(mathSegments).map((part, index) => index % 2 ? part : TurndownService.prototype.escape(part)).join('');
};

marked.setOptions({ breaks: true, gfm: true });
marked.use({ extensions: [math] });

function normalizeStudentTables(parent: Root | Element) {
    for (let index = parent.children.length - 1; index >= 0; index--) {
        const table = parent.children[index];
        if (table.type !== 'element') continue;
        normalizeStudentTables(table);
        if (table.tagName !== 'table') continue;

        let width = 0;
        let hasHeader: boolean | undefined;
        function collectRows(section: Element) {
            section.children = section.children.filter(node => {
                if (node.type !== 'element') return true;
                if (['thead', 'tbody', 'tfoot'].includes(node.tagName)) {
                    collectRows(node);
                    return node.children.some(child => child.type === 'element' && child.tagName === 'tr');
                }
                if (node.tagName !== 'tr') return true;

                const cells = node.children.filter(child => child.type === 'element' && ['td', 'th'].includes(child.tagName));
                if (!cells.length) return false;
                hasHeader ??= section.tagName === 'thead' || cells.every(cell => cell.type === 'element' && cell.tagName === 'th');
                width = Math.max(width, cells.length);
                return true;
            });
        }

        collectRows(table);
        if (!width) parent.children.splice(index, 1);
        else if (!hasHeader) {
            // GFM needs a header; add a blank one so the first data row stays in the body.
            table.children.unshift({
                type: 'element', tagName: 'thead', properties: {}, children: [{
                    type: 'element', tagName: 'tr', properties: {},
                    children: Array.from({ length: width }, () => ({
                        type: 'element', tagName: 'th', properties: {}, children: [],
                    })),
                }],
            });
        }
    }
}

type RenderMode = 'material' | 'inline' | 'student';

function renderSanitizedMarkdown(value: string, mode: RenderMode): string {
    return toHtml(sanitize(
        fromHtml(
            marked[`parse${mode === 'inline' ? 'Inline' : ''}`](value, {
                async: false,
                ...(mode === 'student' ? { renderer: studentRenderer } : {}),
            }),
            { fragment: true },
        ),
        mode === 'inline' ? inlineSchema : materialSchema,
    ));
}

export default function renderMarkdown(value: string, mode: RenderMode = 'material'): string {
    if (mode === 'student') {
        const tokens = marked.lexer(value);
        let containsHtml = false;
        marked.walkTokens(tokens, token => { containsHtml ||= token.type === 'html'; });
        if (containsHtml) {
            try {
                const fragment = sanitize(fromHtml(marked.parser(tokens), { fragment: true }), studentInputSchema);
                if (fragment.type === 'root') normalizeStudentTables(fragment);
                value = turndown.turndown(toHtml(fragment));
            } catch {
                return renderSanitizedMarkdown(value, mode);
            }
        }
    }
    return renderSanitizedMarkdown(value, mode);
}
