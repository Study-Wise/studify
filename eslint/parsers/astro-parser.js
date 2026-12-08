import tsParser from '@typescript-eslint/parser';

import { parse } from '@astrojs/compiler/sync';

// Parser for .astro files that extracts and parses frontmatter and script contents
export default function parseAstro(code) {
    const parsedCode = code.split('').map(char => char === '\n' || char === '\r' ? char : ' ');
    const frontmatter = code.match(/^---\r?\n([\s\S]*?)\r?\n---/);

    if (frontmatter) for (let index = 0; index < frontmatter[1].length; index++) parsedCode[frontmatter[0].indexOf(frontmatter[1]) + index] = frontmatter[1][index];

    try {
        function visit(node) {
            if (node.name?.toLowerCase() !== 'script') {
                node.children?.forEach(visit);
                return;
            }

            const type = node.attributes.find(attribute => attribute.name.toLowerCase() === 'type');
            // JSON data scripts aren't executable JavaScript.
            if (type?.kind === 'quoted' && !/^(?:|module|application\/(?:x-)?(?:java|ecma)script|text\/(?:(?:x-)?(?:java|ecma)script|javascript1\.[0-5]|jscript|livescript))$/i.test(type.value.trim())) return;

            node.children.forEach(child => {
                if (child.type !== 'text' || !child.position) return;

                // Astro offsets are UTF-8 bytes; ESLint expects JavaScript string offsets.
                const start = Buffer.from(code).subarray(0, child.position.start.offset).toString().length;
                for (let offset = 0; offset < child.value.length; offset++) parsedCode[start + offset] = child.value[offset];
            });
        }

        visit(parse(code, { position: true }).ast);

        const result = tsParser.parseForESLint(parsedCode.join(''), {
            ecmaVersion: 'latest',
            sourceType: 'module',
            ecmaFeatures: {
                jsx: true
            }
        });

        // Create a new visitorKeys object with additional keys
        const visitorKeys = {
            ...result.visitorKeys,
            ImportDeclaration: ['specifiers', 'source'],
            ExportNamedDeclaration: ['declaration', 'specifiers', 'source'],
            ExportAllDeclaration: ['source']
        };

        return {
            ...result,
            visitorKeys
        };
    } catch {
        const lines = code.split('\n');
        return {
            ast: {
                type: 'Program',
                body: [],
                sourceType: 'module',
                range: [0, code.length],
                loc: {
                    start: { line: 1, column: 0 },
                    end: { line: lines.length, column: lines[lines.length - 1].length }
                },
                tokens: [],
                comments: []
            },
            visitorKeys: {
                Program: ['body'],
                ImportDeclaration: ['specifiers', 'source'],
                ExportNamedDeclaration: ['declaration', 'specifiers', 'source'],
                ExportAllDeclaration: ['source']
            },
            scopeManager: null
        };
    }
}
