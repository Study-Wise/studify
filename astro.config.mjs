import sentryAstro from '@sentry/astro';
import AstroPWA from '@vite-pwa/astro';
import fs from 'fs-extra';

import sitemap from '@astrojs/sitemap';
import vercel from '@astrojs/vercel';
import { defineConfig } from 'astro/config';

import appConfig from './src/lib/app.config.ts';
import runtimeCaching from './src/lib/cache.config.ts';

const contentTypes = fs.readdirSync('src/lib/content/latest')
    .filter(file => file.endsWith('.ts') && file !== 'index.ts')
    .map(file => file.slice(0, -'.ts'.length));

const manifest = {
    name: appConfig.name,
    short_name: appConfig.name,
    description: appConfig.subtitle,
    start_url: '/',
    display: 'standalone',
    theme_color: '#2a74f4',
    orientation: 'portrait-primary',
    icons: [
        {
            src: '/assets/logos/favicon.png',
            sizes: '1024x1024',
            type: 'image/png'
        },
        ...[512, 192, 64, 32].map(size => ({
            src: `/assets/logos/pwa-${size}x${size}.png`,
            sizes: `${size}x${size}`,
            type: 'image/png',
            purpose: 'any maskable'
        }))
    ]
};

fs.writeJSONSync('public/manifest.webmanifest', manifest, { spaces: 4 });

// https://astro.build/config
export default defineConfig({
    site: appConfig.siteUrl,
    output: 'server',
    adapter: vercel({ maxDuration: 300 }),
    security: {
        checkOrigin: false,
        allowedDomains: [
            {
                hostname: new URL(appConfig.siteUrl).hostname,
                protocol: 'https',
            },
        ],
    },
    integrations: [
        AstroPWA({
            registerType: 'autoUpdate',
            includeAssets: [
                '/favicon.svg',
                '/favicon.ico',
                '/assets/logos/logo.png',
                '/assets/logos/logo.svg'
            ],
            manifest,
            workbox: {
                globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
                globIgnores: ['**/node_modules/**/*', 'assets/people/**/_hidden/**/*', 'assets/people/**/_for-brand/**/*'],
                navigateFallback: null,
                runtimeCaching,
                skipWaiting: true,
                clientsClaim: true
            },
            devOptions: {
                enabled: true
            }
        }),
        sentryAstro({
            sourcemaps: {
                filesToDeleteAfterUpload: ['./dist/**/client/**/*.map']
            }
        }),
        sitemap({
            filter: page => !['api', 'chat', 'user', ...contentTypes].some(route => page.includes(`/${route}/`)),
            changefreq: 'weekly',
            priority: 0.7,
            lastmod: new Date(),
        }),
    ],
});
