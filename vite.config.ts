import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { VitePWA } from 'vite-plugin-pwa';
import pkg from './package.json' with { type: 'json' };

// Versão do cache em um só lugar: a versão do package.json (seção 10).
export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [
    preact(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['icons/*', 'fonts/*'],
      manifest: {
        id: './', name: 'Controle Financeiro', short_name: 'Controle', lang: 'pt-BR', dir: 'ltr',
        description: 'Controle financeiro pessoal e da casa: extratos, faturas de cartão, orçamento e despesas comuns.',
        start_url: './', scope: './', display: 'standalone', orientation: 'any',
        background_color: '#F3F4F7', theme_color: '#2455C3', categories: ['finance', 'productivity'],
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        cacheId: `cf-${pkg.version}`,
        globPatterns: ['**/*.{js,css,html,woff2,png,svg,webmanifest}'],
        cleanupOutdatedCaches: true,
      },
    }),
  ],
});
