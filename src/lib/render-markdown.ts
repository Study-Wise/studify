import { fromHtml } from 'hast-util-from-html';
import { defaultSchema, sanitize, type Schema } from 'hast-util-sanitize';
import { toHtml } from 'hast-util-to-html';
import { marked, type TokenizerAndRendererExtension, type Tokens } from 'marked';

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

const studentRenderer = Object.assign(new marked.Renderer(), {
    html: (token: Tokens.HTML | Tokens.Tag) => token.text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
});

marked.setOptions({ breaks: true, gfm: true });
marked.use({ extensions: [math] });

export default function renderMarkdown(value: string, mode: 'material' | 'inline' | 'student' = 'material'): string {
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
