import { defineConfig, type Plugin } from 'vitest/config';
import react from '@vitejs/plugin-react';

/** A stylesheet in the head holds up the first paint. After the splash, the splash shows while it loads. */
const splashFirst: Plugin = {
  name: 'splash-first',
  transformIndexHtml: {
    order: 'post',
    handler(html) {
      const sheets = html.match(/[ \t]*<link rel="stylesheet"[^>]*>\n?/g) ?? [];
      const bare = sheets.reduce((page, sheet) => page.replace(sheet, ''), html);
      return bare.replace('<div id="root">', () => `${sheets.map((s) => s.trim()).join('')}<div id="root">`);
    },
  },
};

export default defineConfig({ base: './', plugins: [react(), splashFirst], test: { environment: 'node' } });
