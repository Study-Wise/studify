import { RuleTester } from 'eslint';
import { describe, it } from 'node:test';

import parsers from '../eslint/custom-parsers.js';
import rule from '../eslint/rules/brace-block-standards.js';

RuleTester.describe = describe;
RuleTester.it = it;

new RuleTester().run('brace-block-standards', rule, {
    valid: [
        'if (ready) { const value = snapshot(); }',
        'if (ready) { first(); second(); }',
        'if (ready) { render(format(parse(input))); }',
        'if (ready) { /* Keep this note. */ render(); }',
        'if (outer) { if (inner) proceed(); }\nelse recover();',
        'function run() { const value = snapshot(); return value; }',
        'if (ready) render({\n    foo: bar,\n});',
        'if (validate({\n    foo: bar,\n})) proceed();',
        'if (\n    first ||\n    second ||\n    ((third || fourth) && check(value))\n) returnValue();',
        'if (\n    ready() && allowed()\n) {\n    reset();\n    returnValue();\n}',
        'if (\n    check(format(parse(input)))\n) returnValue();',
        'if (\n    /* preserve this comment */ ready()\n) returnValue();',
        'if (ready) {\n    render(format(parse(input)));\n}',
        'if (ready) {\n    render(\n        format(parse(input))\n    );\n}',
        'while (ready) {\n    source.load().parse().render();\n}',
        'if (ready) render(format(parse(input)));',
        'if (ready) {\n    run(() => { first()\n        second() });\n}',
        'if (ready) {\n    source?.load()?.parse()?.render();\n}',
        'if (ready) {\n    render(\n        /* keep this */ format(input)\n    );\n}',
        'if (ready) {\n    render(`first\nsecond`);\n}',
        'register(value => {\n    return render(format(parse(value)));\n});',
        {
            filename: 'example.astro',
            languageOptions: { parser: parsers.astroParser },
            code: '<script>\nif (ready) {\n    render(format(parse(input)));\n}\n</script>',
        },
    ],
    invalid: [
        {
            code: 'if (ready) proceed();\nelse { recover(); }',
            output: 'if (ready) proceed();\nelse recover();',
            errors: [{ message: 'Single statement in a block found', line: 2 }],
        },
        {
            code: 'if (ready) {\n    render(\n        {\n            // Keep this with the property.\n            foo: bar,\n        }\n    );\n}',
            output: 'if (ready) render({\n            // Keep this with the property.\n            foo: bar,\n        });',
            errors: [{ message: 'Single statement in a block found' }],
        },
        {
            code: 'function run() {\n    if (ready) {\n        return {\n            foo: bar,\n        };\n    }\n}',
            output: 'function run() {\n    if (ready) return {\n            foo: bar,\n        };\n}',
            errors: [{ message: 'Single statement in a block found' }],
        },
        {
            code: 'if (\n    validate({\n        foo: bar,\n    })\n) proceed();',
            output: 'if (validate({\n        foo: bar,\n    })) proceed();',
            errors: [{ message: 'Wrapped condition with a single-statement body found' }],
        },
        {
            filename: 'mixed-scripts.astro',
            languageOptions: { parser: parsers.astroParser },
            code: '<script>\nif (first) { start(); }\n</script>\n<script type="speculationrules">{"prerender": []}</script>\n<script TYPE=module>\nif (last) { finish(); }\n</script>',
            output: '<script>\nif (first) start();\n</script>\n<script type="speculationrules">{"prerender": []}</script>\n<script TYPE=module>\nif (last) finish();\n</script>',
            errors: [{ message: 'Single statement in a block found', line: 2 }, { message: 'Single statement in a block found', line: 6 }],
        },
        {
            filename: 'data-scripts.astro',
            languageOptions: { parser: parsers.astroParser },
            code: '<script type="application/ld+json" set:html={structuredData} />\n<script type="importmap">{"imports": {}}</script>\n<script type="text/JavaScript">\nif (ready) { render(); }\n</script>',
            output: '<script type="application/ld+json" set:html={structuredData} />\n<script type="importmap">{"imports": {}}</script>\n<script type="text/JavaScript">\nif (ready) render();\n</script>',
            errors: [{ message: 'Single statement in a block found', line: 4 }],
        },
        {
            filename: 'script-offset.astro',
            languageOptions: { parser: parsers.astroParser },
            code: '<p>É 🐈</p>\r\n<script data-example="type=speculationrules > text">\r\nif (ready) { render(); }\r\n</script>',
            output: '<p>É 🐈</p>\r\n<script data-example="type=speculationrules > text">\r\nif (ready) render();\r\n</script>',
            errors: [{ message: 'Single statement in a block found', line: 3 }],
        },
        {
            code: 'if (\n    ready() &&\n    allowed()\n) returnValue();',
            output: 'if (ready() && allowed()) returnValue();',
            errors: [{ message: 'Wrapped condition with a single-statement body found' }],
        },
        {
            code: 'while (\n    check(\n        parse(input)\n    )\n) step();',
            output: 'while (check(parse(input))) step();',
            errors: [{ message: 'Wrapped condition with a single-statement body found' }],
        },
        {
            code: 'if (\n    a || (b && ready())\n) {\n    const a = snapshot();\n}',
            output: 'if (a || (b && ready())) {\n    const a = snapshot();\n}',
            errors: [{ message: 'Wrapped condition with a single-statement body found' }],
        },
        {
            code: 'if (ready) {\n    values = [\n        one,\n        two\n    ];\n}',
            output: 'if (ready) values = [one, two];',
            errors: [{ message: 'Single statement in a block found' }],
        },
        {
            code: 'if (ready) {\n    run(() => render(format(parse(input))));\n}',
            output: 'if (ready) run(() => render(format(parse(input))));',
            errors: [{ message: 'Single statement in a block found' }],
        },
        {
            code: 'if (ready) {\n    render(\n        format(input)\n    );\n}',
            output: 'if (ready) render(format(input));',
            errors: [{ message: 'Single statement in a block found' }],
        },
        {
            code: 'if (ready) {\n    render(\n        format(input),\n        parse(input)\n    );\n}',
            output: 'if (ready) render(format(input), parse(input));',
            errors: [{ message: 'Single statement in a block found' }],
        },
        {
            code: 'while (ready) {\n    source.load()\n        .render();\n}',
            output: 'while (ready) source.load().render();',
            errors: [{ message: 'Single statement in a block found' }],
        },
        {
            code: "if (ready) {\n    render('" + 'x'.repeat(240) + "');\n}",
            output: "if (ready) render('" + 'x'.repeat(240) + "');",
            errors: [{ message: 'Single statement in a block found' }],
        },
        {
            filename: 'example.astro',
            languageOptions: { parser: parsers.astroParser },
            code: '<script>\nif (ready) {\n    render(\n        format(input)\n    );\n}\n</script>',
            output: '<script>\nif (ready) render(format(input));\n</script>',
            errors: [{ message: 'Single statement in a block found' }],
        },
    ],
});
