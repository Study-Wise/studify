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

export default function renderMarkdown(value: string, mode: 'material' | 'inline' | 'student' = 'material'): string {
    if (mode === 'student') {
        const tokens = marked.lexer(value);
        // Ordinary Markdown, including code that demonstrates HTML, does not need conversion.
        let containsHtml = false;
        marked.walkTokens(tokens, token => {
            if (token.type === 'html') containsHtml = true;
        });
        if (containsHtml) {
            try {
                value = turndown.turndown(toHtml(sanitize(fromHtml(marked.parser(tokens), { fragment: true }), studentInputSchema)));
            } catch {
                // The student renderer below treats raw HTML as text if conversion fails.
            }
        }
    }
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
