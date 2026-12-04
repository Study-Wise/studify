import { fromHtml } from 'hast-util-from-html';
import { defaultSchema, sanitize, type Schema } from 'hast-util-sanitize';
import { toHtml } from 'hast-util-to-html';
import { marked, type TokenizerAndRendererExtension } from 'marked';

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

const studentRenderer = new marked.Renderer();
studentRenderer.html = function ({ text }) {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
};

const convertingStudentFormatting = new WeakSet<object>();

const studentFormatting: TokenizerAndRendererExtension = {
    name: 'studentFormatting',
    level: 'inline',
    start(src) {
        if (this.lexer.options.renderer !== studentRenderer || convertingStudentFormatting.has(this.lexer)) return undefined;
        const index = src.search(/<(?:strong|b|em|i|del|s)(?=[\s>])/i);
        return index === -1 ? undefined : index;
    },
    tokenizer(src) {
        if (this.lexer.options.renderer !== studentRenderer || convertingStudentFormatting.has(this.lexer)) return undefined;
        const opening = /^<(strong|b|em|i|del|s)(?=[\s>])/i.exec(src);
        if (!opening) return undefined;

        let quote = '';
        let openingEnd = -1;
        const limit = Math.min(src.length, opening[0].length + 256);
        for (let index = opening[0].length; index < limit; index++) {
            const character = src[index];
            if (quote) {
                if (character === quote) quote = '';
            }
            else if (character === '"' || character === "'") quote = character;
            else if (character === '>') {
                openingEnd = index + 1;
                break;
            }
            else if (character === '<' || character === '\n') break;
        }
        if (openingEnd < 0) return undefined;
        const tag = opening[1].toLowerCase();
        const closing = new RegExp('</' + tag + '\\s*>', 'i').exec(src.slice(openingEnd, openingEnd + 4096));
        if (!closing?.index) return undefined;
        const text = src.slice(openingEnd, openingEnd + closing.index);
        if (text.includes('\n')) return undefined;

        const type = tag === 'strong' || tag === 'b' ? 'strong' : tag === 'em' || tag === 'i' ? 'em' : 'del';
        // Convert allowlisted formatting names to Markdown tokens; no source tag or attribute is rendered.
        convertingStudentFormatting.add(this.lexer);
        try {
            return { type, raw: src.slice(0, openingEnd + closing.index + closing[0].length), text, tokens: this.lexer.inlineTokens(text) };
        } finally {
            convertingStudentFormatting.delete(this.lexer);
        }
    },
};

marked.setOptions({ breaks: true, gfm: true });
marked.use({ extensions: [math, studentFormatting] });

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
