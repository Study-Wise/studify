import { fromHtml } from 'hast-util-from-html';
import { defaultSchema, sanitize, type Schema } from 'hast-util-sanitize';
import { toHtml } from 'hast-util-to-html';
import { Marked, type TokenizerAndRendererExtension } from 'marked';

const mathPattern = /\$\$[\s\S]+?\$\$|\$[^$\n]+?\$|\\\([\s\S]+?\\\)|\\\[[\s\S]+?\\\]/;
const startingMath = new RegExp('^(?:' + mathPattern.source + ')');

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

const marked = new Marked({ breaks: true, gfm: true, extensions: [math] });

export default function renderMarkdown(value: string, mode: 'material' | 'inline' = 'material'): string {
    return toHtml(sanitize(
        fromHtml(
            marked[`parse${mode === 'inline' ? 'Inline' : ''}`](value, { async: false }),
            { fragment: true },
        ),
        mode === 'inline' ? inlineSchema : materialSchema,
    ));
}
