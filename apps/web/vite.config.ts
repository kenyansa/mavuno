import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// The browser tests set these, so they can run beside "npm run dev".
const server = {
  port: Number(process.env.WEB_PORT ?? 5180),
  strictPort: true,
  proxy: { '/api': `http://127.0.0.1:${process.env.PORT ?? '4200'}` },
};

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'Mavuno',
        short_name: 'Mavuno',
        description: 'Uza mavuno yako kabla hayajawa tayari. Sell your harvest before it is ready.',
        lang: 'sw',
        theme_color: '#14452f',
        background_color: '#f6f8f3',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      // Answers from the API are never kept by the service worker.
      workbox: {
        navigateFallbackDenylist: [/^\/api\//],
        // Maps are large, and useless without a connection. They are fetched when one is opened.
        globIgnores: ['**/{base,farm,places}-map-*'],
      },
    }),
  ],
  server,
  preview: server,
});
