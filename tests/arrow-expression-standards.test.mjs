import { RuleTester } from 'eslint';
import { describe, it } from 'node:test';

import rule from '../eslint/rules/arrow-expression-standards.js';

RuleTester.describe = describe;
RuleTester.it = it;

new RuleTester().run('arrow-expression-standards', rule, {
    valid: [
        'class Example { handler = () => 1; }',
        'class Example { static handler = () => 1; }',
        'class Example { #handler = () => 1; }',
        'const callbacks = { ready: () => notify() };',
        'document.addEventListener("click", () => notify());',
    ],
    invalid: [
        {
            code: 'class Example { method() { const handler = () => 1; return handler; } }',
            output: 'class Example { method() { function handler() { return 1 } return handler; } }',
            errors: [{ message: "Arrow function definition 'handler' found." }],
        },
    ],
});
