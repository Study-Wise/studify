import { fromHtml } from 'hast-util-from-html';
import { defaultSchema, sanitize, type Schema } from 'hast-util-sanitize';
import { toHtml } from 'hast-util-to-html';
import { Marked, type TokenizerAndRendererExtension } from 'marked';

const math: TokenizerAndRendererExtension = {
    name: 'math',
    level: 'inline',
    start(src) {
        const index = src.search(/\$|\\[([]/);
        return index === -1 ? undefined : index;
    },
    tokenizer(src) {
        const match = /^(?:\$\$[\s\S]+?\$\$|\$[^$\n]+?\$|\\\([\s\S]+?\\\)|\\\[[\s\S]+?\\\])/.exec(src);
        return match ? { type: 'math', raw: match[0] } : undefined;
    },
    renderer(token) {
        return token.raw.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    },
};

const markdown = new Marked({ breaks: true, gfm: true, extensions: [math] });
// Chat displays raw HTML as text; study material HTML is allowlisted after parsing.
const chatMarkdown = new Marked({ breaks: true, gfm: true, extensions: [math], renderer: {
    html: ({ text }) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
} });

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

export function renderMarkdown(value: string, mode: 'material' | 'inline' | 'chat' = 'material'): string {
    const parser = mode === 'chat' ? chatMarkdown : markdown;
    return toHtml(sanitize(
        fromHtml(
            mode === 'inline' ? parser.parseInline(value, { async: false }) : parser.parse(value, { async: false }),
            { fragment: true },
        ),
        mode === 'inline' ? inlineSchema : materialSchema,
    ));
}
