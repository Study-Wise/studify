import { expect, test } from '@playwright/test';
import { fromHtml } from 'hast-util-from-html';

import { renderMarkdown } from '../src/lib/render-markdown';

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

test('student messages render Markdown but display unsupported pasted HTML literally', () => {
    const pasted = '<span>Literal tag</span>';
    const html = renderMarkdown('**Student note** and ' + pasted + '\n\n<div>Pasted block</div>', 'student');
    const fragment = fromHtml(html, { fragment: true });

    expect(html).toContain('<strong>Student note</strong>');
    expect(html).not.toContain(pasted);
    expect(html).not.toContain('<div>');
    expect(fragment.children).toContainEqual(expect.objectContaining({
        type: 'element',
        tagName: 'p',
        children: expect.arrayContaining([expect.objectContaining({ type: 'text', value: ' and ' + pasted })]),
    }));
    expect(fragment.children).toContainEqual(expect.objectContaining({
        type: 'text',
        value: expect.stringContaining('<div>Pasted block</div>'),
    }));
    expect(renderMarkdown(pasted)).toContain(pasted);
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

test('student formatting tolerates quoted brackets and leaves oversized opening tags literal', () => {
    const quoted = renderMarkdown('<b title="x > y">Hello</b>', 'student');
    const oversized = renderMarkdown('<b title="' + 'x'.repeat(260) + '">Hello</b>', 'student');

    expect(quoted).toContain('<strong>Hello</strong>');
    expect(oversized).not.toContain('<strong>Hello</strong>');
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
