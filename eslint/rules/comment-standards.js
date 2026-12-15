export default {
    meta: {
        type: 'problem',
        docs: {
            description: 'Comment standards',
            category: 'Stylistic Issues'
        },
        fixable: 'code',
        schema: []
    },
    create(context) {
        return {
            Program(node) {
                // Check 1: Block comment formatting
                const comments = context.sourceCode.getAllComments?.() || context.sourceCode.getComments?.() || [];
                const jsDocTag = /^\s*\*?\s*@(param|returns?|example|deprecated|throws?|see|author|version|since|async|yields?|access|readonly|private|protected|static|abstract|type|enum|callback|template|typedef|implements|interface|extends|class|function|const|var|let|ignore|preserve|preserve-indent|pre|code|literal|external|link)(?=\s|$)|\{@(?:link|linkcode|linkplain|tutorial)\s+[^\s}][^}]*\}/m;

                comments.forEach(comment => {
                    if (/(eslint-disable|eslint-enable|eslint-ignore|stylelint-disable|stylelint-enable|@ts-ignore|@ts-nocheck|@ts-expect-error)/.test(comment.value)) {
                        context.report({
                            node: node,
                            loc: comment.loc,
                            message: 'eslint comment found.'
                        });
                        return;
                    }

                    if (comment.type !== 'Block') return;

                    if (comment.value[0] === '*' ? jsDocTag.test(comment.value) : comment.loc.start.line === comment.loc.end.line) return;

                    const text = comment.value.split('\n').map(line => line.trim().replace(/^\*\s?/, '').trim()).filter(Boolean).join(' ');

                    context.report({
                        node: node,
                        loc: comment.loc,
                        message: 'Use a line comment for prose without JSDoc tags.',
                        fix(fixer) {
                            if (context.sourceCode.lines[comment.loc.end.line - 1].slice(comment.loc.end.column).trim()) return null;
                            return fixer.replaceText(comment, text ? `// ${text}` : '//');
                        }
                    });
                });

                // Check 2: Duplicate consecutive comments
                for (let i = 0; i < comments.length - 1; i++) {
                    if (context.sourceCode.getText().substring(comments[i].range[1], comments[i + 1].range[0]).trim() === '') if (comments[i].value === comments[i + 1].value) context.report({
                                node: node,
                                loc: comments[i + 1].loc,
                                message: 'Duplicate consecutive comment found.',
                            });
                }

                // Check 3: Hard line breaks in single-line comments. A comment must not wrap across several // lines. Adjacent lines count as one wrapped-up comment, unless the first one ends a sentence or introduces a list (.!? :), which makes them separate comments
                const TERMINATOR = /[.!?:]$/;
                const CODE_LIKE = /^(?:console\.\w+\(|await\b|return\b|const\b|let\b|var\b|function\b|import\b|export\b)|[;{}]$|=>|^[\w$.]+\s*:\s*.+,\s*$/;

                for (let i = 0; i < comments.length - 1; i++) {
                    if (comments[i].type !== 'Line' || comments[i + 1].type !== 'Line') continue;
                    if (comments[i + 1].loc.start.line !== comments[i].loc.start.line + 1) continue;
                    if ([comments[i], comments[i + 1]].some(c => context.sourceCode.lines[c.loc.start.line - 1].slice(0, c.loc.start.column).trim() !== '')) continue;

                    if (CODE_LIKE.test(comments[i].value.trim()) || CODE_LIKE.test(comments[i + 1].value.trim())) continue;
                    if (TERMINATOR.test(comments[i].value.trim())) continue;
                    if (!comments[i].value.trim().endsWith(',') && !/^[a-z]/.test(comments[i + 1].value.trim())) continue;

                    context.report({
                        node: node,
                        loc: comments[i + 1].loc,
                        message: 'Hard line break in single-line comment found.',
                        fix(fixer) {
                            return fixer.replaceTextRange([comments[i].range[0], comments[i + 1].range[1]], `// ${comments[i].value.trim()} ${comments[i + 1].value.trim()}`);
                        }
                    });
                }
            }
        };
    }
};
