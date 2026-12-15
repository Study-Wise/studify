// Node types whose initializer marks a variable as deliberately computed rather than disposable
const COMPLEX_TYPES = new Set([
    'AwaitExpression',
    'CallExpression',
    'NewExpression',
    'ImportExpression',
    'ArrowFunctionExpression',
    'FunctionExpression',
    'ClassExpression',
    'TaggedTemplateExpression',
    'ArrayExpression',
    'ObjectExpression'
]);

// Checks whether an expression at any depth contains a deliberately computed construct
function isComplexExpression(node) {
    if (!node || typeof node.type !== 'string') return false;

    if (COMPLEX_TYPES.has(node.type)) return true;
    if (node.type === 'TemplateLiteral' && node.expressions.length > 0) return true;
    if (node.type === 'Literal' && node.regex) return true;

    for (const key of Object.keys(node)) {
        if (key === 'parent') continue;
        if (Array.isArray(node[key]) && node[key].some(isComplexExpression)) return true;
        else if (isComplexExpression(node[key])) return true;
    }

    return false;
}

export default {
    meta: {
        type: 'problem',
        docs: {
            description: 'Unused and low-use variable/import standards',
            category: 'Stylistic Issues'
        },
        fixable: 'code',
        schema: []
    },
    create(context) {
        return {
            VariableDeclarator(node) {
                if (node.init?.type !== 'MemberExpression') return;
                if (
                    !context.sourceCode.getTokens(node.init).every((token, index, tokens) => {
                        if (token.type === 'Identifier') return index === 0 || ['.', '('].includes(tokens[index - 1].value);
                        if (token.type === 'PrivateIdentifier') return tokens[index - 1]?.value === '.';
                        if (token.type === 'Keyword') return ['this', 'super'].includes(token.value) || tokens[index - 1]?.value === '.';
                        if (token.value === '(') return index === 0 || tokens[index - 1].value === '(';
                        return token.value === '.' || token.value === ')';
                    })
                ) return;

                if (node.parent.kind === 'const' && node.id.type === 'ObjectPattern') {
                    if (node.init.object.type === 'Identifier' && node.init.object.name === 'Astro' && node.init.property.type === 'Identifier' && ['props', 'params'].includes(node.init.property.name)) return;
                    context.report({
                        node: node.id,
                        message: 'Const object destructuring from simple property access found.'
                    });
                    return;
                }

                if (node.parent.kind !== 'let' || node.id.type !== 'Identifier') return;
                if (
                    node.parent.parent?.type === 'ForStatement' &&
                    node.parent.parent.init === node.parent &&
                    node.parent.parent.update?.type === 'AssignmentExpression' &&
                    node.parent.parent.update.operator === '=' &&
                    node.parent.parent.update.left.type === 'Identifier' &&
                    node.parent.parent.update.left.name === node.id.name &&
                    node.parent.parent.update.right.type === 'MemberExpression' &&
                    node.parent.parent.update.right.object.type === 'Identifier' &&
                    node.parent.parent.update.right.object.name === node.id.name
                ) return;
                context.report({
                    node: node.id,
                    message: 'Let alias of simple property access found.'
                });
            },
            Program(node) {
                // Collect names re-exported through a separate `export { ... }` list, whose usage lives in other files
                const exportNames = new Set();
                for (const statement of node.body) if (statement.type === 'ExportNamedDeclaration') for (const specifier of statement.specifiers) if (specifier.local) exportNames.add(specifier.local.name);

                // Check for unused variables and imports (Astro files only)
                if (context.filename.endsWith('.astro')) {
                    if (context.sourceCode.scopeManager?.acquire?.(node)) context.sourceCode.scopeManager?.acquire?.(node).variables.forEach(variable => { if (variable.defs.length > 0 && variable.references.length === 0 && !variable.name.startsWith('_')) context.report({
                                    node: variable.defs[0].name,
                                    message: `Variable '${variable.name}' defined without being used found. Prefix with '_' to ignore.`
                                }); });

                    // Check for unused type imports
                    for (const match of context.sourceCode.getText().matchAll(/import\s+type\s+\{([^}]+)\}\s+from/g)) {
                        match[1].split(',').map(s => s.trim()).forEach(importName => {
                            if (importName.split(/\s+as\s+/)[0].trim().startsWith('_')) return;
                            if (!new RegExp(`\\b${importName.split(/\s+as\s+/)[0].trim()}\\b`).test(context.sourceCode.getText().replace(/import\s+type\s+\{([^}]+)\}\s+from/g, ''))) {
                                context.report({
                                    loc: { line: context.sourceCode.getText().substring(0, match.index).split('\n').length, column: 1 },
                                    message: `Type '${importName.split(/\s+as\s+/)[0].trim()}' imported without being used found. Prefix with '_' to ignore.`
                                });
                            }
                        });
                    }
                }

                // Variables used only once or twice are not allowed
                if (!context.sourceCode.scopeManager) return;
                if (context.filename.endsWith('.d.ts')) return;

                context.sourceCode.scopeManager.scopes.forEach(scope => {
                    scope.variables.forEach(variable => {
                        if (!variable.defs[0]) return;
                        if (variable.defs[0].type !== 'Variable' && variable.defs[0].type !== 'FunctionName') return;

                        if (/^[A-Z][A-Z0-9]*(_[A-Z0-9]+)*$/.test(variable.name)) return;
                        if (
                            variable.defs[0].parent?.type?.startsWith('Export') ||
                            variable.defs[0].parent?.parent?.type?.startsWith('Export') ||
                            variable.defs[0].node.parent?.type?.startsWith('Export') ||
                            variable.defs[0].node.parent?.parent?.type?.startsWith('Export') ||
                            exportNames.has(variable.name)
                        ) return;
                        if (variable.defs[0].parent?.parent?.type === 'ForOfStatement' || variable.defs[0].parent?.parent?.type === 'ForInStatement') return;
                        if (variable.defs[0].parent?.parent?.type === 'ForStatement') return;

                        // Allow variables that get reassigned (e.g. state accumulators or mutable trackers)
                        if (variable.references.some(ref => ref.isWrite())) return;

                        // A binding that only copies one element or property out of an already named value is pointless at any usage count
                        if (
                            variable.defs[0].node.init &&
                            variable.defs[0].node.id.type !== 'ObjectPattern' &&
                            (
                                (
                                    variable.defs[0].node.init.type === 'MemberExpression' &&
                                    !isComplexExpression(variable.defs[0].node.init.object) &&
                                    (
                                        (!variable.defs[0].node.init.computed && variable.defs[0].node.id.type === 'Identifier') ||
                                        (
                                            variable.defs[0].node.init.computed && (
                                                variable.defs[0].node.init.property.type === 'Literal' ||
                                                (variable.defs[0].node.init.property.type === 'UnaryExpression' && variable.defs[0].node.init.property.operator === '-')
                                            )
                                        )
                                    )
                                ) ||
                                (
                                    variable.defs[0].node.init.type === 'Identifier' &&
                                    variable.defs[0].node.id.type === 'ArrayPattern' &&
                                    variable.defs[0].node.id.elements.length === 1 &&
                                    variable.defs[0].node.id.elements[0] !== null
                                )
                            )
                        ) {
                            context.report({
                                node: variable.defs[0].name,
                                message: `Variable '${variable.name}' is a needless alias of '${context.sourceCode.getText(variable.defs[0].node.init)}' found.`
                            });
                            return;
                        }

                        const reads = variable.references.filter(ref => ref.isReadOnly() || ref.isReadWrite()).length;
                        if (variable.defs[0].type === 'FunctionName' && reads !== 1) return;
                        if (variable.defs[0].type !== 'FunctionName' && reads !== 1 && reads !== 2) return;

                        // A variable read exactly once is always flagged. Reading it twice is allowed for a deliberately computed initializer (call, await, function, collection, long expression) and for a type annotation (not a cast) on the variable, a parameter or the return type
                        if (reads !== 1 && isComplexExpression(variable.defs[0].node.init)) return;
                        if (reads !== 1 && variable.defs[0].node.init && context.sourceCode.getText(variable.defs[0].node.init).length >= 80) return;
                        if (reads !== 1 && (variable.defs[0].node.id?.typeAnnotation || variable.defs[0].node.returnType || variable.defs[0].node.params?.some(param => param.typeAnnotation || param.left?.typeAnnotation))) return;

                        context.report({
                            node: variable.defs[0].name,
                            message: variable.defs[0].type === 'FunctionName'
                                ? `Function '${variable.name}' called only 1 time found.`
                                : `Variable '${variable.name}' used only ${reads} time${reads === 1 ? '' : 's'} found.`
                        });
                    });
                });
            }
        };
    }
};
