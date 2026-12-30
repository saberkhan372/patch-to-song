import { test as base, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

export { expect };
export async function loadApp(page, url) {
  await page.route('https://fonts.googleapis.com/**', (route) => route.abort());
  await page.goto(url);
  await page.waitForFunction(() => window.app?.ui.ready);
}

export const test = base.extend({
  appURL: [
    async ({}, use) => {
      const files = new Map();
      for (const name of ['index.html', 'theme.css', 'engine.js', 'project-file.js', 'drum-voices.js', 'live-wire.mjs', 'train-rows.mjs', 'perform-yard.mjs', 'app.js', 'remote-host.mjs', 'remote-client.mjs', 'remote-panel.mjs', 'controller.html', 'stage.html', 'stage.mjs', 'track-diagram.mjs', 'marey-score.mjs', 'movement.mjs', 'movement-ribbon.mjs']) {
        files.set('/' + name, await readFile(new URL('../' + name, import.meta.url)));
      }
      const server = createServer((req, res) => {
        const path = new URL(req.url, 'http://localhost').pathname;
        const key = path === '/' ? '/index.html' : path;
        if (!files.has(key)) return res.writeHead(404).end();
        res.setHeader('Content-Type', key.endsWith('js') ? 'text/javascript' : key.endsWith('css') ? 'text/css' : 'text/html');
        res.end(files.get(key));
      });
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      try {
        await use('http://127.0.0.1:' + server.address().port + '/');
      } finally {
        server.closeAllConnections?.();
        server.close();
      }
    },
    { scope: 'worker' },
  ],
  page: async ({ page, appURL }, use) => {
    await loadApp(page, appURL);
    await use(page);
    expect(await page.pageErrors()).toEqual([]);
  },
});
