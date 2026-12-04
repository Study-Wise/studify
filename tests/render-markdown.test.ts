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
