const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const { chromium } = require('playwright');
const { startServer } = require('../server');

test('computer and tablet update question buttons and course books after favorites sync', async t => {
  const server = startServer({ port: 0, logger: () => {} });
  t.after(() => server.close());
  await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const rows = new Map();
  const pages = [];
  const errors = [];
  for (const viewport of [{ width: 1440, height: 900 }, { width: 820, height: 1180 }]) {
    const context = await browser.newContext({ viewport, serviceWorkers: 'block' });
    await context.route('https://**/*', route => route.abort());
    await context.route('**/assets/vendor/supabase.js', route => route.abort());
    await context.exposeFunction('queryTestCloud', ({ filters, row, range, single }) => {
      if (row) {
        for (const entry of Array.isArray(row) ? row : [row]) {
          rows.set(`${entry.sync_key}/${entry.deck_key}`, structuredClone(entry));
        }
        return { data: null, error: null };
      }
      let data = [...rows.values()].filter(value => filters.every(([key, expected, prefix]) =>
        prefix ? value[key].startsWith(expected) : value[key] === expected));
      if (range) data = data.slice(range[0], range[1] + 1);
      return { data: single ? data[0] || null : data, error: null };
    });
    await context.addInitScript(() => {
      localStorage.setItem('quiz_access_mode_v1', 'sync');
      localStorage.setItem('quiz_sync_key_v1', 'browser-test-code');
      window.supabase = { createClient: () => ({
        rpc: async () => ({ data: null, error: null }),
        from() {
          const query = { filters: [] };
          const chain = {
            select() { return chain; },
            eq(key, value) { query.filters.push([key, value, false]); return chain; },
            like(key, value) { query.filters.push([key, value.slice(0, -1), true]); return chain; },
            order() { return chain; },
            limit(count) { query.range = [0, count - 1]; return chain; },
            range(start, end) { query.range = [start, end]; return chain; },
            upsert(row) { query.row = row; return chain; },
            maybeSingle() { query.single = true; return window.queryTestCloud(query); },
            then(resolve, reject) { return window.queryTestCloud(query).then(resolve, reject); },
          };
          return chain;
        },
      }) };
    });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(10000);
    await page.goto(url);
    await page.locator('.topicCheck').first().waitFor({ state: 'attached' });
    pages.push(page);
  }
  const [computer, tablet] = pages;
  await computer.locator('#restartHomeBtn').click();
  await computer.waitForURL('**/practice.html');
  const favorite = computer.locator('#questionMeta .question-favorite');
  await favorite.waitFor();
  const id = await favorite.getAttribute('data-question-id');
  const course = await computer.evaluate(() => questionCourse(state.current));
  await favorite.click();
  await computer.evaluate(() => flushFavoritesToCloud());
  await tablet.reload();
  await tablet.waitForFunction(questionId => getFavoriteIds().has(questionId), id);
  const courseBook = tablet.locator(`.course-book-button[data-book="favorite"][data-course="${course}"]`);
  await courseBook.click();
  await tablet.locator('.course-book-remove').click();
  await tablet.evaluate(() => flushFavoritesToCloud());
  await computer.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await computer.waitForFunction(questionId => !getFavoriteIds().has(questionId), id);
  assert.equal(await favorite.getAttribute('aria-pressed'), 'false');
  assert.equal(await courseBook.textContent(), '收藏夹（0）');
  assert.deepEqual(errors, []);
});
