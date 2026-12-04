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

test('student messages render Markdown but display pasted HTML literally', () => {
    const pasted = '<strong>Literal tag</strong>';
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

test('student Markdown preserves literal HTML in code fences', () => {
    const source = '<strong>Sample</strong>';
    const fragment = fromHtml(renderMarkdown('\x60\x60\x60html\n' + source + '\n\x60\x60\x60', 'student'), { fragment: true });

    expect(fragment.children[0]).toMatchObject({
        type: 'element',
        tagName: 'pre',
        children: [{
            type: 'element',
            tagName: 'code',
            children: [{ type: 'text', value: source + '\n' }],
        }],
    });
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
