function hasDeepChain(node, visitorKeys, type = 'CallExpression') {
    const pending = [[node, 0]];
    while (pending.length > 0) {
        const [current, depth] = pending.pop();
        if (!current || ['ArrowFunctionExpression', 'FunctionExpression', 'FunctionDeclaration'].includes(current.type)) continue;
        if (type === 'LogicalExpression' && current.type !== type) continue;
        if (current.type === type && depth === 2) return true;

        for (const key of visitorKeys[current.type] ?? []) for (const child of Array.isArray(current[key]) ? current[key] : [current[key]]) pending.push([child, depth + (current.type === type ? 1 : 0)]);
    }

    return false;
}

function getCompactCode(tokens, sourceCode) {
    if (tokens.length === 0) return null;
    let compact = '';

    for (let index = 0; index < tokens.length; index++) {
        if (tokens[index].type === 'Line' || tokens[index].type === 'Block') return null;

        if (index > 0) {
            const gap = sourceCode.text.slice(tokens[index - 1].range[1], tokens[index].range[0]);
            if (!gap.includes('\n')) compact += gap;
            else if (!['(', '[', '.', '?.'].includes(tokens[index - 1].value) && ![')', ']', ',', '.', '?.'].includes(tokens[index].value)) {
                // Keep line breaks that could affect automatic semicolon insertion.
                if (!['{', ',', '&&', '||', '??'].includes(tokens[index - 1].value) && !['}', '&&', '||', '??'].includes(tokens[index].value)) return null;
                compact += ' ';
            }
        }

        if (tokens[index].value === '{') {
            const object = sourceCode.getNodeByRangeIndex(tokens[index].range[0]);
            if (object?.type === 'ObjectExpression' && object.range[0] === tokens[index].range[0]) {
                compact += sourceCode.getText(object);
                while (tokens[index].range[1] < object.range[1]) index++;
                continue;
            }
        }

        if (/[\r\n]/.test(sourceCode.getText(tokens[index]))) return null;
        compact += sourceCode.getText(tokens[index]);
    }

    return compact;
}

export default {
    meta: {
        type: 'problem',
        docs: {
            description: 'Brace placement and block statement standards',
            category: 'Stylistic Issues'
        },
        fixable: 'code',
        schema: []
    },
    create(context) {
        return {
            IfStatement(node) {
                // Check 1: If/else brace placement
                if (node.alternate) {
                    const elseToken = context.sourceCode.getTokenAfter(context.sourceCode.getLastToken(node.consequent));

                    if (elseToken && elseToken.value === 'else' && context.sourceCode.getLastToken(node.consequent).loc.end.line === elseToken.loc.start.line) context.report({ node: elseToken, message: 'Closing curly brace on the same line as the subsequent else block found', fix: fixer => fixer.replaceTextRange([context.sourceCode.getLastToken(node.consequent).range[1], elseToken.range[0]], '\n') });
                }
            },
            'IfStatement, WhileStatement'(node) {
                const open = context.sourceCode.getTokenAfter(context.sourceCode.getFirstToken(node));
                const close = context.sourceCode.getTokenBefore(node.consequent ?? node.body);

                if (
                    open.loc.start.line !== close.loc.end.line &&
                    (node.consequent ?? node.body).type !== 'EmptyStatement' &&
                    ((node.consequent ?? node.body).type !== 'BlockStatement' || (node.consequent ?? node.body).body.length === 1) &&
                    !hasDeepChain(node.test, context.sourceCode.visitorKeys) &&
                    !hasDeepChain(node.test, context.sourceCode.visitorKeys, 'LogicalExpression')
                ) {
                    const inline = getCompactCode(context.sourceCode.getTokensBetween(open, close, { includeComments: true }), context.sourceCode);
                    if (inline !== null) {
                        if (inline !== context.sourceCode.text.slice(open.range[1], close.range[0])) context.report({
                            node,
                            message: 'Wrapped condition with a single-statement body found',
                            fix: fixer => fixer.replaceTextRange([open.range[1], close.range[0]], inline)
                        });
                        return;
                    }
                }
                // Check 5: A condition spanning several lines starts on its own line after "(" and closes on its own line before ")"
                if (node.test.loc.start.line === node.test.loc.end.line) return;

                const openParenEnd = context.sourceCode.getTokenBefore(node.test).range[1];
                const closeParenStart = context.sourceCode.getTokenAfter(node.test).range[0];

                if (context.sourceCode.getTokenBefore(node.test).loc.end.line !== node.test.loc.start.line && context.sourceCode.getTokenAfter(node.test).loc.start.line !== node.test.loc.end.line) return;

                context.report({
                    node,
                    message: 'Multi-line condition not on its own lines inside the parentheses found',
                    fix: fixer => {
                        const indentation = context.sourceCode.lines[node.loc.start.line - 1].match(/^\s*/)[0];
                        const lines = context.sourceCode.text.slice(openParenEnd, closeParenStart).trim().split(/\r?\n/).filter(line => line.trim());

                        return fixer.replaceTextRange(
                            [openParenEnd, closeParenStart],
                            `\n${indentation}    ${lines[0].trim()}${lines.slice(1).map(line => `\n${indentation}    ${' '.repeat(line.match(/^\s*/)[0].length - Math.min(...lines.slice(1).map(entry => entry.match(/^\s*/)[0].length)))}${line.trim()}`).join('')}\n${indentation}`
                        );
                    }
                });
            },
            'IfStatement, ForStatement, ForInStatement, ForOfStatement, WhileStatement'(node) {
                // Check 3: Remove optional braces from single-statement if/else and loop bodies
                for (const body of [node.consequent ?? node.body, node.alternate]) {
                    if (body?.type !== 'BlockStatement' || body.body.length !== 1) continue;
                    if (context.sourceCode.getTokenBefore(body).loc.end.line !== body.loc.start.line) continue;

                    const statement = body.body[0];
                    if (['ClassDeclaration', 'FunctionDeclaration', 'TryStatement'].includes(statement.type)) continue;
                    if (statement.type === 'VariableDeclaration' && statement.kind !== 'var') continue;
                    if (context.sourceCode.getCommentsInside(body).some(comment => comment.range[0] < statement.range[0] || comment.range[1] > statement.range[1])) continue;
                    if (node.consequent === body && node.alternate && statement.type === 'IfStatement' && !statement.alternate) continue;
                    if (hasDeepChain(statement, context.sourceCode.visitorKeys)) continue;

                    const inline = statement.loc.start.line === statement.loc.end.line
                        ? context.sourceCode.getText(statement)
                        : getCompactCode(context.sourceCode.getTokens(statement, { includeComments: true }), context.sourceCode);
                    if (!inline) continue;

                    context.report({
                        node: body === node.alternate ? body : node,
                        message: 'Single statement in a block found',
                        fix: fixer => {
                            const beforeBrace = context.sourceCode.text[context.sourceCode.getFirstToken(body).range[0] - 1];
                            return fixer.replaceTextRange(
                                [context.sourceCode.getFirstToken(body).range[0], context.sourceCode.getLastToken(body).range[1]],
                                `${beforeBrace !== ' ' && beforeBrace !== '\t' && beforeBrace !== '\n' ? ' ' : ''}${inline}`
                            );
                        }
                    });
                }
            },
            TryStatement(node) {
                // Check 2: Try/catch/finally must stay on same line
                if (node.handler) {
                    const catchToken = context.sourceCode.getTokenAfter(context.sourceCode.getLastToken(node.block));

                    if (catchToken && catchToken.value === 'catch' && context.sourceCode.getLastToken(node.block).loc.end.line !== catchToken.loc.start.line) context.report({ node: catchToken, message: 'Catch block on a different line from the closing brace found', fix: fixer => fixer.replaceTextRange([context.sourceCode.getLastToken(node.block).range[1], catchToken.range[0]], ' ') });

                    if (node.finalizer) {
                        const finallyToken = context.sourceCode.getTokenAfter(context.sourceCode.getLastToken(node.handler.body));

                        if (finallyToken && finallyToken.value === 'finally' && context.sourceCode.getLastToken(node.handler.body).loc.end.line !== finallyToken.loc.start.line) context.report({ node: finallyToken, message: 'Finally block on a different line from the closing brace found', fix: fixer => fixer.replaceTextRange([context.sourceCode.getLastToken(node.handler.body).range[1], finallyToken.range[0]], ' ') });
                    }
                }
                else if (node.finalizer) {
                    const finallyToken = context.sourceCode.getTokenAfter(context.sourceCode.getLastToken(node.block));

                    if (finallyToken && finallyToken.value === 'finally' && context.sourceCode.getLastToken(node.block).loc.end.line !== finallyToken.loc.start.line) context.report({ node: finallyToken, message: 'Finally block on a different line from the closing brace found', fix: fixer => fixer.replaceTextRange([context.sourceCode.getLastToken(node.block).range[1], finallyToken.range[0]], ' ') });
                }
            },
            ArrowFunctionExpression(node) {
                if (!node.body || node.body.type !== 'BlockStatement' || node.body.body.length !== 1) return;
                if (node.body.loc?.start?.line === node.body.loc?.end?.line) return;
                if (context.sourceCode.getCommentsInside(node.body).length > 0) return;
                if (!node.body.body[0].loc || node.body.body[0].loc.start.line !== node.body.body[0].loc.end.line) return;
                if (hasDeepChain(node.body.body[0], context.sourceCode.visitorKeys)) return;

                let replacement;
                if (node.body.body[0].type === 'ExpressionStatement') replacement = context.sourceCode.getText(node.body.body[0].expression);
                else if (node.body.body[0].type === 'ReturnStatement' && node.body.body[0].argument) replacement = context.sourceCode.getText(node.body.body[0].argument);
                else return;

                context.report({
                    node,
                    message: 'Block around a single statement found',
                    fix: fixer => fixer.replaceTextRange([node.body.range[0], node.body.range[1]], replacement)
                });
            }
        };
    }
};
