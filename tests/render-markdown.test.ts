import { expect, test } from '@playwright/test';
import { fromHtml } from 'hast-util-from-html';

import { renderChatMarkdown, renderInlineMarkdown, renderMarkdown } from '../src/lib/render-markdown';

test('chat keeps formatting and math while treating literal tags as text', () => {
    const html = renderChatMarkdown('**Example**\n\n<span>literal</span>\n\n$1 < 2$ and \\(x\\,y\\)');
    const paragraphs = fromHtml(html, { fragment: true }).children
        .filter(node => node.type === 'element' && node.tagName === 'p');

    expect(html).toContain('<strong>Example</strong>');
    expect(paragraphs[1]).toMatchObject({ children: [{ type: 'text', value: '<span>literal</span>' }] });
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
    const html = renderInlineMarkdown('<div>Use **two** steps.</div>');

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
