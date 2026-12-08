import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../src/accessibility/TouchGestures.astro', import.meta.url), 'utf8');
const script = stripTypeScriptTypes(source.split('<script>')[1].split('</script>')[0]);

function setup(userAgent, maxTouchPoints, standalone = false, displayMode = false) {
    const handlers = new Map();
    let reloads = 0;
    class Element {
        style = {};

        closest() {
            return null;
        }

        querySelector() {
            return null;
        }
    }
    runInNewContext(script, {
        Element,
        document: {
            addEventListener: (type, handler) => handlers.set(type, handler),
            createElement: () => new Element(),
            body: { appendChild() {} },
        },
        window: {
            navigator: { userAgent, maxTouchPoints, standalone },
            location: { reload: () => reloads++ },
            matchMedia: query => ({ matches: displayMode && query === '(display-mode: standalone)' }),
            scrollY: 0,
        },
        setTimeout: callback => callback(),
    });
    handlers.get('DOMContentLoaded')();
    return {
        active: handlers.has('touchmove'),
        reloads: () => reloads,
        touch(type, x, y, hasElementTarget = true) {
            let prevented = false;
            handlers.get(type)?.({
                target: hasElementTarget ? new Element() : null,
                touches: [{ clientX: x, clientY: y }],
                cancelable: true,
                preventDefault: () => { prevented = true; },
            });
            return prevented;
        },
    };
}

test('only installed iPhones and iPads attach the custom gesture', () => {
    assert.equal(setup('iPhone', 5, true).active, true);
    assert.equal(setup('iPad', 5, false, true).active, true);
    assert.equal(setup('Macintosh', 5, false, true).active, true);
    assert.equal(setup('iPhone', 5).active, false);
    assert.equal(setup('iPad', 5).active, false);
    assert.equal(setup('Macintosh', 0, false, true).active, false);
    assert.equal(setup('Android', 5, false, true).active, false);
    assert.equal(setup('iPod', 5, true).active, false);
});

test('chat routes exclude the handler at render time', () => {
    const layout = readFileSync(new URL('../src/layouts/Layout.astro', import.meta.url), 'utf8');
    const chat = readFileSync(new URL('../src/pages/[category]/[mode]/chat/[id].astro', import.meta.url), 'utf8');
    assert.match(layout, /\{!isChatArea && <TouchGestures \/>\}/);
    assert.match(chat, /<Layout [^\n]*isChatArea=\{true\}/);
});

test('an eligible downward gesture refreshes, while sideways and canceled gestures do not', () => {
    const page = setup('iPhone', 5, true);
    page.touch('touchstart', 0, 100);
    assert.equal(page.touch('touchmove', 100, 115), false);
    page.touch('touchend', 100, 115);
    page.touch('touchstart', 0, 100);
    assert.equal(page.touch('touchmove', 0, 210), true);
    page.touch('touchcancel', 0, 210);
    page.touch('touchstart', 0, 100);
    page.touch('touchend', 0, 100);
    assert.equal(page.reloads(), 0);
    page.touch('touchstart', 0, 100);
    assert.equal(page.touch('touchmove', 0, 210), true);
    page.touch('touchend', 0, 210);
    assert.equal(page.reloads(), 1);
});

test('a gesture without an element target cannot refresh', () => {
    const page = setup('iPhone', 5, true);
    page.touch('touchstart', 0, 100, false);
    assert.equal(page.touch('touchmove', 0, 210, false), false);
    page.touch('touchend', 0, 210, false);
    assert.equal(page.reloads(), 0);
});
