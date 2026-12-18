const assert = require('node:assert/strict');
const { once } = require('node:events');
const { before, after, test } = require('node:test');
const { chromium } = require('playwright');
const { startServer } = require('../server');

let server;
let browser;
let url;
before(async () => {
  server = startServer({ port: 0, logger() {} });
  await once(server, 'listening');
  url = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.close(); });

async function createContext(t, viewport = { width: 1440, height: 900 }) {
  const context = await browser.newContext({ serviceWorkers: 'block', viewport });
  t.after(() => context.close());
  await context.addInitScript(() => {
    if (!localStorage.getItem('quiz_access_mode_v1')) localStorage.setItem('quiz_access_mode_v1', 'single');
    localStorage.setItem('quiz_sync_invite_authorized_v1', '{"__single_mode__":true}');
  });
  return context;
}

test('tablet can use the homepage while third-party CDN requests are stalled', async t => {
  const context = await createContext(t, { width: 820, height: 1180 });
  const pendingRoutes = [];
  await context.route('https://**/*', route => { pendingRoutes.push(route); });
  t.after(async () => { await Promise.allSettled(pendingRoutes.map(route => route.abort())); });
  const page = await context.newPage();
  const session = await context.newCDPSession(page);
  await session.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const started = performance.now();
  await page.goto(url, { waitUntil: 'commit' });
  await page.locator('.topic-course-favorite').first().waitFor({ timeout: 2000 });
  t.diagnostic(`Homepage interactive with 4x CPU slowdown: ${Math.round(performance.now() - started)} ms`);
  const libraryRequests = [];
  page.on('request', request => {
    if (request.url().includes('mammoth.browser.min.js')) libraryRequests.push(request.url());
  });
  await page.evaluate(() => Promise.all([loadWordImportLibrary(), loadWordImportLibrary()]));
  assert.equal(libraryRequests.length, 1);
  assert.equal(await page.evaluate(() => typeof mammoth.extractRawText), 'function');
  await page.evaluate(() => {
    const math = document.createElement('div');
    math.innerHTML = katex.renderToString('x^2 + \\frac{1}{2}');
    document.body.appendChild(math);
  });
  await page.evaluate(() => document.fonts.ready);
  assert.equal(await page.locator('#restartHomeBtn').isEnabled(), true);
});

test('returning home durably archives the round while cloud upload is stalled', async t => {
  const context = await createContext(t);
  await context.route('https://**/*', route => route.abort());
  const page = await context.newPage();
  await page.goto(url);
  await page.locator('#restartHomeBtn').click();
  await page.waitForURL('**/practice.html');
  await page.locator('#questionMeta .question-favorite').waitFor();
  const roundId = await page.evaluate(() => {
    state.history = [{ id: state.current.id, roundIndex: 0, result: 'right', selected: state.current.answer }];
    saveProgress();
    // Only the return operation uses cloud mode. The next page reads the local
    // queue, with its actual upload held to prove navigation is independent.
    syncState.accessMode = 'sync';
    syncState.enabled = true;
    syncState.key = 'performance-test-code';
    localStorage.setItem(ACCESS_MODE_STORAGE, 'sync');
    localStorage.setItem(SYNC_KEY_STORAGE, syncState.key);
    return state.roundId;
  });
  const pendingRoutes = [];
  await context.route('**/rest/v1/study_progress**', route => {
    if (route.request().method() === 'POST') pendingRoutes.push(route);
    else route.fulfill({ status: 200, contentType: 'application/json', body: 'null' });
  });
  t.after(async () => { await Promise.allSettled(pendingRoutes.map(route => route.abort())); });
  const started = performance.now();
  await page.locator('#backHomeBtn').click({ noWaitAfter: true });
  await page.waitForURL('**/index.html', { timeout: 1000, waitUntil: 'domcontentloaded' });
  await page.locator('.topic-course-favorite').first().waitFor({ timeout: 1000 });
  t.diagnostic(`Back home with cloud POST requests stalled: ${Math.round(performance.now() - started)} ms`);
  const pending = await page.evaluate(() => JSON.parse(localStorage.getItem('quiz_pending_history_archive_v1')));
  assert.equal(pending.entries[0].record.roundId, roundId);
  assert.equal(pending.entries[0].record.history[0].result, 'right');
});

test('homepage updates each topic once and keeps saved checkbox selections', async t => {
  const context = await createContext(t);
  await context.route('https://**/*', route => route.abort());
  const page = await context.newPage();
  await page.goto(url);
  await page.locator('.topic-course-favorite').first().waitFor();
  const result = await page.evaluate(() => {
    const oldUpdate = setTopicMidState;
    const updates = new Map();
    setTopicMidState = element => {
      updates.set(element, (updates.get(element) || 0) + 1);
      return oldUpdate(element);
    };
    const settings = readSettings();
    settings.topics = settings.topics.slice(1);
    saveSettings(settings);
    initTopics();
    return {
      topics: document.querySelectorAll('.topic-topic-card').length,
      updateCounts: [...updates.values()],
      expected: settings.topics,
      selected: [...document.querySelectorAll('.topicCheck:checked')].map(input => input.value),
    };
  });
  assert.equal(result.updateCounts.length, result.topics);
  assert.ok(result.updateCounts.every(count => count === 1));
  assert.deepEqual(result.selected.sort(), result.expected.sort());
});
