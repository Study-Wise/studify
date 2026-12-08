import tsParser from '@typescript-eslint/parser';

import { parse as parseAstro } from '@astrojs/compiler/sync';

// Parser for .astro files that extracts and parses frontmatter and script contents
export default function parse(code) {
    const parsedCode = code.split('').map(char => char === '\n' || char === '\r' ? char : ' ');
    const frontmatter = code.match(/^---\r?\n([\s\S]*?)\r?\n---/);

    if (frontmatter) for (let index = 0; index < frontmatter[1].length; index++) parsedCode[frontmatter[0].indexOf(frontmatter[1]) + index] = frontmatter[1][index];

    try {
        const bytes = Buffer.from(code);
        const nodes = [parseAstro(code, { position: true }).ast];

        for (let index = 0; index < nodes.length; index++) {
            const node = nodes[index];
            if (node.name?.toLowerCase() !== 'script') {
                if (node.children) nodes.push(...node.children);
                continue;
            }

            const type = node.attributes.find(attribute => attribute.name.toLowerCase() === 'type');
            // JSON data scripts aren't executable JavaScript.
            if (type?.kind === 'quoted' && !/^(?:|module|application\/(?:x-)?(?:java|ecma)script|text\/(?:(?:x-)?(?:java|ecma)script|javascript1\.[0-5]|jscript|livescript))$/i.test(type.value.trim())) continue;

            for (const child of node.children) {
                if (child.type !== 'text' || !child.position) continue;

                // Astro offsets are UTF-8 bytes; ESLint expects JavaScript string offsets.
                const start = bytes.subarray(0, child.position.start.offset).toString().length;
                const script = bytes.subarray(child.position.start.offset, child.position.end.offset).toString();
                for (let offset = 0; offset < script.length; offset++) parsedCode[start + offset] = script[offset];
            }
        }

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
