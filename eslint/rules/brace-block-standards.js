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

function getInlineBlockStatement(node, blockNode, context) {
    if (blockNode?.type !== 'BlockStatement' || blockNode.body.length !== 1) return null;
    if (context.sourceCode.getTokenBefore(blockNode).loc.end.line !== blockNode.loc.start.line) return null;
    if (['ClassDeclaration', 'FunctionDeclaration', 'TryStatement'].includes(blockNode.body[0].type)) return null;
    if (blockNode.body[0].type === 'VariableDeclaration' && blockNode.body[0].kind !== 'var') return null;
    if (context.sourceCode.getCommentsInside(blockNode).some(comment => comment.range[0] < blockNode.body[0].range[0] || comment.range[1] > blockNode.body[0].range[1])) return null;
    if (node.type === 'IfStatement' && node.consequent === blockNode && node.alternate && blockNode.body[0].type === 'IfStatement' && !blockNode.body[0].alternate) return null;

    if (hasDeepChain(blockNode.body[0], context.sourceCode.visitorKeys)) return null;
    if (blockNode.body[0].loc.start.line === blockNode.body[0].loc.end.line) return context.sourceCode.getText(blockNode.body[0]);

    return getCompactCode(context.sourceCode.getTokens(blockNode.body[0], { includeComments: true }), context.sourceCode);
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
                // Check 3: Single statement blocks and multi-line conditions in if/else and loops
                for (const [owner, body] of [[node, node.consequent ?? node.body], [node.alternate, node.alternate]]) {
                    if (!body || (owner !== node && body.type === 'IfStatement')) continue;

                    const inline = getInlineBlockStatement(owner, body, context);
                    if (!inline) continue;

                    context.report({
                        node: owner,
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
            BlockStatement(node) {
                // Check 4: Blocks that need their braces must not sit on a single line
                if (node.body.length === 0 || node.loc.start.line !== node.loc.end.line || context.sourceCode.getCommentsInside(node).length > 0) return;
                if (['IfStatement', 'ForStatement', 'ForInStatement', 'ForOfStatement', 'WhileStatement'].includes(node.parent.type) && getInlineBlockStatement(node.parent.type === 'IfStatement' && node.parent.alternate === node ? node : node.parent, node, context)) return;
                if (node.parent.type === 'ArrowFunctionExpression' && node.body.length === 1 && (node.body[0].type === 'ExpressionStatement' || (node.body[0].type === 'ReturnStatement' && node.body[0].argument))) return;

                context.report({
                    node,
                    message: 'Single-line block with required braces found',
                    fix: fixer => {
                        const indentation = context.sourceCode.lines[node.loc.start.line - 1].match(/^\s*/)[0];

                        return fixer.replaceTextRange(
                            [node.range[0] + 1, node.range[1] - 1],
                            `\n${indentation}    ${node.body.map(statement => context.sourceCode.getText(statement)).join(`\n${indentation}    `)}\n${indentation}`
                        );
                    }
                });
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
