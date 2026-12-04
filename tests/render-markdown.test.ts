import { expect, test } from '@playwright/test';
import { fromHtml } from 'hast-util-from-html';

import renderMarkdown from '../src/lib/render-markdown';

test('tutor replies keep Markdown, approved HTML and math', () => {
    const html = renderMarkdown('**Example**\n\n<strong data-extra="ignore">Tutor note</strong>\n\n$1 < 2$ and \\(x\\,y\\)');
    const paragraphs = fromHtml(html, { fragment: true }).children
        .filter(node => node.type === 'element' && node.tagName === 'p');

    expect(html).toContain('<strong>Example</strong>');
    expect(html).toContain('<strong>Tutor note</strong>');
    expect(html).not.toContain('data-extra');
    expect(paragraphs[2]).toMatchObject({ children: [{ type: 'text', value: '$1 < 2$ and \\(x\\,y\\)' }] });
});

test('rendered materials keep only approved tags and attributes', () => {
    const html = renderMarkdown([
        '[Resource](https://example.com/source)',
        '',
        '<div class="desmos-graph extra" latex=\'["y=x"]\' data-extra="ignore"></div>',
        '',
        '<section id="notes"><strong>Notes</strong><canvas>Fallback</canvas></section>',
    ].join('\n'));

    expect(html).toContain('<a href="https://example.com/source">Resource</a>');
    expect(html).toContain('class="desmos-graph"');
    expect(html).toContain('latex=');
    expect(html).toContain('<strong>Notes</strong>');
    expect(html).not.toMatch(/canvas|id="notes"|data-extra|desmos-graph extra/);
});

test('inline practice question formatting does not create block elements', () => {
    const html = renderMarkdown('<div>Use **two** steps.</div>', 'inline');

    expect(html).toBe('Use <strong>two</strong> steps.');
});

test('student messages drop unsupported wrappers and keep readable text', () => {
    const html = renderMarkdown('**Student note** and <span>extra context</span>\n\n<div>Pasted block</div>', 'student');

    expect(html).toContain('<strong>Student note</strong> and extra context');
    expect(html).toContain('<p>Pasted block</p>');
    expect(html).not.toMatch(/<span>|<div>/);
});

test('student messages convert pasted emphasis to Markdown formatting and preserve code', () => {
    const html = renderMarkdown([
        '<strong class="clipboard">Hello</strong> and <i>world</i>.',
        '',
        '**Markdown** and ' + '\x60<strong>inline code</strong>\x60',
        '',
        '\x60\x60\x60html\n<strong>fenced code</strong>\n\x60\x60\x60',
    ].join('\n'), 'student');

    const fragment = fromHtml(html, { fragment: true });
    expect(html).toContain('<strong>Hello</strong> and <em>world</em>.');
    expect(html).toContain('<strong>Markdown</strong>');
    expect(html).not.toContain('clipboard');
    expect(fragment.children).toContainEqual(expect.objectContaining({
        type: 'element',
        tagName: 'p',
        children: expect.arrayContaining([expect.objectContaining({
            type: 'element',
            tagName: 'code',
            children: [expect.objectContaining({ type: 'text', value: '<strong>inline code</strong>' })],
        })]),
    }));
    expect(fragment.children).toContainEqual(expect.objectContaining({
        type: 'element',
        tagName: 'pre',
        children: [expect.objectContaining({
            type: 'element',
            tagName: 'code',
            children: [expect.objectContaining({ type: 'text', value: '<strong>fenced code</strong>\n' })],
        })],
    }));
});

test('student HTML conversion preserves nested formatting, Markdown tables, tasks and math', () => {
    const html = renderMarkdown([
        '<p><b title="x > y">Hello</b> and <em>world</em></p>',
        '',
        '| A | B |\n| -- | -- |\n| C | D |',
        '',
        '- [x] Done',
        '',
        '$x_1 < 2$ and \\(x\\,y\\)',
    ].join('\n'), 'student');

    expect(html).toContain('<strong>Hello</strong> and <em>world</em>');
    expect(html).toContain('<table>');
    expect(html).toContain('<input checked disabled type="checkbox">');
    expect(html).toContain('$x_1 &#x3C; 2$ and \\(x\\,y\\)');
});

test('pasted tables without headers keep every data row', () => {
    const html = renderMarkdown([
        '<table><tbody><tr><td>Factor</td><td>Value</td></tr>',
        '<tr><td>Width</td><td>12</td></tr></tbody></table>',
    ].join('\n'), 'student');

    expect(html).toContain('<thead>');
    expect(html).toContain('<th></th>');
    expect(html).toMatch(/<tbody>\s*<tr>\s*<td>Factor<\/td>\s*<td>Value<\/td>/);
    expect(html).toMatch(/<tr>\s*<td>Width<\/td>\s*<td>12<\/td>/);
});

test('empty pasted tables and rows do not disrupt the rest of the message', () => {
    const html = renderMarkdown([
        '<p><b>Before</b></p>',
        '<table></table><table><thead><tr></tr></thead></table>',
        '<table><tbody><tr></tr><tr><td>Still here</td><td>7</td></tr></tbody></table>',
        '<p><i>After</i></p>',
    ].join('\n'), 'student');

    expect(html.match(/<table>/g)).toHaveLength(1);
    expect(html).toContain('<strong>Before</strong>');
    expect(html).toContain('<td>Still here</td>');
    expect(html).toContain('<em>After</em>');
});

test('existing pasted table headers are kept', () => {
    const html = renderMarkdown('<table><tr><th>Name</th><th>Value</th></tr><tr><td>Width</td><td>12</td></tr></table>', 'student');

    expect(html).toMatch(/<thead>\s*<tr>\s*<th>Name<\/th>\s*<th>Value<\/th>/);
    expect(html).toContain('<td>Width</td>');
});

test('only supported link schemes are kept', () => {
    const html = renderMarkdown('[local](/guide) [external](https://example.com) [file](file:///tmp/example.txt)');

    expect(html).toContain('href="/guide"');
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain('<a>file</a>');
});

test('Markdown tasks remain checked but not interactive', () => {
    const html = renderMarkdown('- [x] Read chapter one');

    expect(html).toContain('<input checked disabled type="checkbox">');
});
