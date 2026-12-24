import { expect, test } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import { compileString } from 'sass';

const styles = compileString([
    '@use "globals";',
    '@use "components/header";',
    '@use "components/chat/header" as chatHeader;',
    '@use "components/chat/sidebar";',
    '@use "components/chat/toolbar";',
    '@use "components/character-image";',
    '@use "components/footer";',
    '@use "accessibility/globals" as accessibility;',
    '@use "pages/chat";'
].join('\n'), {
    loadPaths: ['src/styles', 'node_modules'],
    importers: [{
        findFileUrl: url => url === 'open-props/easings' ? pathToFileURL(process.cwd() + '/node_modules/open-props/easings.min.css') : null
    }]
}).css;

for (const viewport of [{ width: 320, height: 568 }, { width: 375, height: 667 }, { width: 390, height: 844 }, { width: 768, height: 600 }, { width: 1024, height: 600 }, { width: 1100, height: 480 }, { width: 1440, height: 900 }]) {
    test(`chat layout at ${viewport.width}×${viewport.height}`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.setContent(`<!doctype html><html><head><style>${styles}</style></head>
            <body data-hide-copyright="true">
                <header class="header"><a class="header__logo-link" href="#"><img class="header__logo" alt="Studify"></a>
                    <div class="header__content"><div class="header__text"><h1>Studify</h1><p class="header__tagline">Your AI-Powered Study Partner - By Adarsh R. Kumar and Rien Gupta</p></div><label class="header__nav-label">☰</label></div>
                </header>
                <main class="chat-page">
                    <header class="chat-header"><div class="chat-header__title-container"><nav class="chat-header__breadcrumb"><ol><li>Math</li><li>Algebra</li><li aria-current="page"><h2><button class="chat-title__text chat-title__button">Factoring quadratic expressions</button></h2></li></ol></nav></div></header>
                    <input type="radio" name="sidebar-drawer" id="sidebar-drawer-closed" class="sidebar-drawer__input sr-only" checked>
                    <div class="sidebar-drawer__toggles"><label class="sidebar-drawer__toggle" for="sidebar-drawer-left">Files &amp; Sharing</label><label class="sidebar-drawer__toggle" for="sidebar-drawer-right">Study Materials</label></div>
                    <label class="sidebar-drawer__backdrop" for="sidebar-drawer-closed"></label>
                    <section class="chat-container">
                        <input type="radio" name="sidebar-drawer" id="sidebar-drawer-left" class="sidebar-drawer__input sr-only" data-side="left">
                        <aside class="chat-sidebar" data-side="left"><div class="chat-sidebar__content">Files</div></aside>
                        <section class="chat-section">
                            <div class="chat-messages">
                                <div class="empty-state"><div class="character-image-wrapper"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="12" fill="blue"/></svg></div><div class="empty-state__name">Xavier Pell</div><h3>Let's study Algebra!</h3><p>Learn how to solve equations and factor expressions with step-by-step explanations.</p></div>
                                <div class="message" data-role="user"><div class="message__content">Please factor x² + 5x + 6 and explain the steps.</div></div>
                                <div class="message" data-role="assistant"><div class="message__content">${'<p>Find two numbers whose sum is five and whose product is six. The numbers are two and three.</p>'.repeat(5)}<p>(x + 2)(x + 3)</p></div></div>
                            </div>
                            <div class="chat-toolbar"><div class="chat-toolbar__container"><div class="chat-toolbar__field"><textarea class="chat-toolbar__input" rows="1"></textarea><button class="chat-toolbar__send" aria-label="Send message">→</button></div></div></div>
                            <footer class="footer"><div class="footer__content"><small>Disclaimer: AI-generated content may contain inaccuracies. Always verify critical information.</small></div></footer>
                        </section>
                        <input type="radio" name="sidebar-drawer" id="sidebar-drawer-right" class="sidebar-drawer__input sr-only" data-side="right">
                        <aside class="chat-sidebar" data-side="right"><div class="chat-sidebar__content">Study Materials</div></aside>
                    </section>
                </main>
            </body></html>`);

        await expect(page.locator('.character-image-wrapper')).toHaveCSS('height', '96px');
        await expect(page.locator('.character-image-wrapper')).toHaveCSS('width', '96px');
        await expect(page.locator('.header__tagline')).toBeVisible();
        expect(await page.locator('.chat-messages').evaluate(element => element.clientHeight)).toBeGreaterThanOrEqual(192);
        expect(await page.locator('.chat-messages').evaluate(element => element.scrollHeight)).toBeGreaterThan(await page.locator('.chat-messages').evaluate(element => element.clientHeight));
        expect(await page.locator('.empty-state').evaluate(element => element.scrollHeight)).toBeLessThanOrEqual(await page.locator('.empty-state').evaluate(element => element.clientHeight) + 1);
        await page.locator('.chat-messages').evaluate(element => { element.scrollTop = 0; });
        await page.locator('.empty-state__name').scrollIntoViewIfNeeded();
        await expect(page.locator('.empty-state__name')).toBeInViewport({ ratio: 0.98 });
        await page.locator('.empty-state h3').scrollIntoViewIfNeeded();
        await expect(page.locator('.empty-state h3')).toBeInViewport({ ratio: 0.98 });
        await page.locator('.empty-state p').scrollIntoViewIfNeeded();
        await expect(page.locator('.empty-state p')).toBeInViewport({ ratio: 0.98 });
        await page.locator('.chat-messages').evaluate(element => { element.scrollTop = element.scrollHeight; });
        await page.locator('.message').last().locator('p').last().scrollIntoViewIfNeeded();
        await expect(page.locator('.message').last().locator('p').last()).toBeInViewport({ ratio: 0.98 });
        await page.getByRole('button', { name: 'Send message' }).scrollIntoViewIfNeeded();
        await expect(page.getByRole('button', { name: 'Send message' })).toBeInViewport();
        if (viewport.width <= 1024) {
            await page.locator('label[for="sidebar-drawer-right"]').click();
            await expect(page.locator('.chat-sidebar[data-side="right"]')).toBeVisible();
            await page.locator('.sidebar-drawer__backdrop').click({ position: { x: 5, y: 5 } });
            await expect(page.locator('.chat-sidebar[data-side="right"]')).toBeHidden();
        }
        else await expect(page.locator('.chat-sidebar[data-side="right"]')).toBeVisible();
        await expect(page.getByRole('button', { name: 'Send message' })).toBeInViewport();
    });
}
