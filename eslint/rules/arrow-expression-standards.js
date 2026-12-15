function hasAwaitOrAsync(node) {
    if (!node) return false;
    if (node.type === 'AwaitExpression') return true;
    if (node.type === 'ArrowFunctionExpression' || node.type === 'FunctionExpression') return node.async || hasAwaitOrAsync(node.body);
    if (node.type === 'CallExpression') return hasAwaitOrAsync(node.callee);
    if (node.type === 'MemberExpression') return hasAwaitOrAsync(node.object) || hasAwaitOrAsync(node.property);
    if (node.type === 'BinaryExpression' || node.type === 'LogicalExpression') return hasAwaitOrAsync(node.left) || hasAwaitOrAsync(node.right);
    if (node.type === 'UnaryExpression') return hasAwaitOrAsync(node.argument);
    if (node.type === 'ConditionalExpression') return hasAwaitOrAsync(node.test) || hasAwaitOrAsync(node.consequent) || hasAwaitOrAsync(node.alternate);
    if (node.type === 'SequenceExpression') return node.expressions.some(expr => hasAwaitOrAsync(expr));
    return false;
}

export default {
    meta: {
        type: 'problem',
        docs: {
            description: 'Arrow function and expression standards',
            category: 'Stylistic Issues'
        },
        fixable: 'code',
        schema: []
    },
    create(context) {
        return {
            CallExpression(node) {
                if (node.callee.type !== 'ArrowFunctionExpression' && node.callee.type !== 'FunctionExpression') return;
                if (node.callee.async) {
                    if (context.sourceCode.ast.sourceType !== 'module' || /\.(?:cjs|cts)$/.test(context.filename)) return;
                    if (
                        context.filename.endsWith('.astro') &&
                        [...context.sourceCode.text.matchAll(/<!--[\s\S]*?-->|<script\b((?:[^"'>{]|"[^"]*"|'[^']*'|\{[^}]*\})*)>[\s\S]*?<\/script\s*>/gi)].some(match => {
                            if (!match[1] || node.range[0] < match.index || node.range[1] > match.index + match[0].length) return false;
                            return !/^\s*src\s*=\s*(?:"[^"]*"|'[^']*'|[^\s]+)\s*$/i.test(match[1]) &&
                                !/\s+type\s*=\s*(?:"\s*module\s*"|'\s*module\s*'|module(?=\s|$)|\{)/i.test(match[1]) &&
                                match[1].trim() !== '';
                        })
                    ) return;
                }
                context.report({
                    node,
                    message: node.callee.async
                        ? 'Immediately invoked async function expression found in code that supports top-level await.'
                        : 'Immediately invoked synchronous function expression found.'
                });
            },
            Program() {
                if (!context.filename.endsWith('.astro')) return;

                // Check 1: Unnecessary parentheses around a single arrow parameter across the whole file, covering frontmatter, scripts and markup in one pass
                for (const match of context.sourceCode.getText().matchAll(/\(\s*[\w$]+\s*\)\s*=>/g)) context.report({
                    loc: context.sourceCode.getLocFromIndex(match.index),
                    message: 'Parentheses around a single arrow function parameter found',
                    fix: fixer => fixer.replaceTextRange([match.index, match.index + match[0].length], match[0].replace(/\(\s*([\w$]+)\s*\)/, '$1'))
                });
            },
            ArrowFunctionExpression(node) {
                // Check 2: Arrow function definitions
                switch (node.parent?.type) {
                case 'CallExpression':
                    if (node.parent.callee === node) return;
                    // falls through
                case 'NewExpression':
                    if (node.parent.arguments.includes(node)) return;
                    break;
                case 'VariableDeclarator':
                    if (context.filename.includes('/pages/api/') && ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS'].includes(node.parent.id?.name)) return;
                    break;
                case 'Property':
                case 'PropertyDefinition':
                    return;
                case 'AssignmentExpression':
                    if (node.parent.right === node && node.parent.left.type === 'MemberExpression' && node.parent.left.object.type === 'Identifier' && node.parent.left.object.name === 'window') return;
                    break;
                }

                if (/\b(this|arguments|super)\b/.test(context.sourceCode.getText(node))) return;

                context.report({
                    node,
                    fix: fixer => {
                        const params = context.sourceCode.getText().slice(node.range[0], context.sourceCode.getTokenBefore(node.body, { filter: token => token.value === '=>' }).range[0]).trim().replace(/^async\s+/, '');
                        const definition = `${node.async ? 'async ' : ''}function ${params.startsWith('(') ? params : `(${params})`} ${node.body.type === 'BlockStatement' ? context.sourceCode.getText(node.body) : `{ return ${context.sourceCode.getText(node.body)} }`}`;

                        if (node.parent.type === 'VariableDeclarator' && node.parent.id.type === 'Identifier' && !node.parent.id.typeAnnotation && node.parent.parent.declarations.length === 1) return fixer.replaceText(node.parent.parent, definition.replace('function ', `function ${node.parent.id.name}`));

                        return fixer.replaceText(node, definition);
                    },
                    message: `Arrow function definition '${!node.parent ? 'anonymous' : node.parent.type === 'VariableDeclarator' && node.parent.id.type === 'Identifier' ? node.parent.id.name : node.parent.type === 'AssignmentExpression' && node.parent.left.type === 'Identifier' ? node.parent.left.name : node.parent.type === 'Property' && node.parent.key.type === 'Identifier' ? node.parent.key.name : 'anonymous'}' found.`,
                });
            },
            ConditionalExpression(node) {
                // Check 3: Unnecessary parentheses around ternary condition test
                if (!node.test) return;

                const tokenBeforeTestStart = context.sourceCode.getTokenBefore(node.test)?.range[0];
                const tokenBeforeTestEnd = context.sourceCode.getTokenBefore(node.test)?.range[1];
                const tokenAfterTestStart = context.sourceCode.getTokenAfter(node.test)?.range[0];
                const tokenAfterTestEnd = context.sourceCode.getTokenAfter(node.test)?.range[1];

                if (
                    context.sourceCode.text.slice(tokenBeforeTestStart, tokenBeforeTestEnd) === '(' &&
                    context.sourceCode.text.slice(tokenAfterTestStart, tokenAfterTestEnd) === ')' &&
                    tokenBeforeTestEnd === node.test.range[0] &&
                    tokenAfterTestStart === node.test.range[1]
                ) if (!hasAwaitOrAsync(node.test) && !(node.test.type !== 'Identifier' && node.test.type !== 'Literal' && node.test.type !== 'TemplateLiteral' && node.test.type !== 'MemberExpression')) context.report({
                            node,
                            message: 'Parentheses around a simple ternary condition found',
                            fix: fixer => fixer.replaceTextRange(
                                    [tokenBeforeTestStart, tokenAfterTestEnd],
                                    context.sourceCode.getText(node.test)
                                )
                        });
            }
        };
    }
};
