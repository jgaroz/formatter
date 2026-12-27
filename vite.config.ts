import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vite';

const TEXT_TYPES = {
  'application/json': ['.json', '.jsonl'],
  'application/xml': ['.xml'],
  'application/yaml': ['.yaml', '.yml'],
  'text/markdown': ['.md'],
  'text/csv': ['.csv', '.tsv'],
  'text/plain': ['.txt', '.log', '.ini', '.toml', '.env'],
};

export default defineConfig({
  // Rutas relativas: funciona en la raíz, en GitHub Pages o en cualquier subcarpeta.
  base: './',
  build: {
    chunkSizeWarningLimit: 700,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'editor', test: /node_modules[\\/](@codemirror|@lezer|codemirror)/ },
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
          ],
        },
      },
    },
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'icon-192.png'],
      manifest: {
        name: 'Formatter',
        short_name: 'Formatter',
        description: 'Formatea, valida, convierte y aprende formatos de fichero.',
        lang: 'es',
        start_url: '.',
        scope: '.',
        display: 'standalone',
        background_color: '#0e1018',
        theme_color: '#5b4ee6',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml' },
        ],
        file_handlers: [{ action: '.', accept: TEXT_TYPES }],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
      },
    }),
  ],
});
