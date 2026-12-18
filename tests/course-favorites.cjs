const assert = require('node:assert/strict');
const { once } = require('node:events');
const { after, before, test } = require('node:test');
const { chromium } = require('playwright');
const { startServer } = require('../server');

let server;
let browser;
let appUrl;

before(async () => {
  server = startServer({ port: 0, logger: () => {} });
  await once(server, 'listening');
  appUrl = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  server?.close();
});

test('course favorites move to the top and survive setting changes and reloads', async t => {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  t.after(() => context.close());
  await context.addInitScript(() => {
    localStorage.setItem('quiz_access_mode_v1', 'single');
    localStorage.setItem('quiz_sync_invite_authorized_v1', '{"__single_mode__":true}');
  });
  await context.route('https://**/*', route => route.abort());

  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  await page.goto(appUrl);
  await page.locator('.topic-course-card:not([data-docs-only])').nth(2).waitFor();

  const courseCards = page.locator('.topic-course-card:not([data-docs-only])');
  const originalOrder = await courseCards.evaluateAll(cards => cards.map(card => card.dataset.course));
  assert.ok(originalOrder.length >= 3);
  const [firstCourse, secondCourse, thirdCourse] = originalOrder;
  const originalTopics = await page.evaluate(() => readSettings().topics);

  await courseCards.filter({ has: page.locator(`.topic-course-favorite[data-course="${secondCourse}"]`) })
    .locator('.topic-course-favorite').click();
  assert.equal(await courseCards.first().getAttribute('data-course'), secondCourse);
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('quiz_settings_v2')).favoriteCourses), [secondCourse]);

  await courseCards.filter({ has: page.locator(`.topic-course-favorite[data-course="${thirdCourse}"]`) })
    .locator('.topic-course-favorite').click();
  assert.deepEqual(await courseCards.evaluateAll(cards => cards.slice(0, 2).map(card => card.dataset.course)),
    [thirdCourse, secondCourse]);
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('quiz_settings_v2')).favoriteCourses), [thirdCourse, secondCourse]);

  let settings = await page.evaluate(() => JSON.parse(localStorage.getItem('quiz_settings_v2')));
  assert.deepEqual(settings.favoriteCourses.slice(0, 2), [thirdCourse, secondCourse]);
  assert.deepEqual(settings.topics, originalTopics);

  await page.reload();
  await courseCards.nth(1).waitFor();
  assert.deepEqual(await courseCards.evaluateAll(cards => cards.slice(0, 2).map(card => card.dataset.course)),
    [thirdCourse, secondCourse]);
  assert.equal(await page.locator('.topicCheck').evaluateAll(checks => checks.filter(check => check.checked).length), originalTopics.length);

  await courseCards.filter({ has: page.locator(`.topic-course-favorite[data-course="${secondCourse}"]`) })
    .locator('.topic-course-favorite').click();
  assert.equal(await courseCards.first().getAttribute('data-course'), thirdCourse);
  settings = await page.evaluate(() => JSON.parse(localStorage.getItem('quiz_settings_v2')));
  assert.deepEqual(settings.favoriteCourses, [thirdCourse]);

  await page.reload();
  await courseCards.first().waitFor();
  assert.equal(await courseCards.first().getAttribute('data-course'), thirdCourse);
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('quiz_settings_v2')).favoriteCourses),
    [thirdCourse]);
});
