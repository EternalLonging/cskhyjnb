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

for (const { resume, legacy } of [
  { resume: false, legacy: true },
  { resume: true, legacy: true },
  { resume: true, legacy: false },
]) {
  test(`${resume ? 'resuming then deleting' : 'deleting'} a ${legacy ? 'legacy' : 'recent'} history record preserves homepage topic preferences`, async t => {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    t.after(() => context.close());
    await context.route('https://**/*', route => route.abort());
    await context.addInitScript(() => {
      localStorage.setItem('quiz_access_mode_v1', 'single');
      localStorage.setItem('quiz_sync_invite_authorized_v1', '{"__single_mode__":true}');
    });
    const page = await context.newPage();
    page.on('dialog', dialog => dialog.accept());
    await page.goto(url);
    await page.locator('.topic-course-favorite').first().waitFor();
    const expected = await page.evaluate(legacy => {
      const settings = readSettings();
      const question = questions[0];
      const historic = { ...settings, topics: [questionPathKey(question)], count: 1 };
      if (legacy) delete historic.favoriteCourses;
      else historic.favoriteCourses = [questionCourse(question)];
      const roundId = Date.now() - 10000;
      archiveRoundLocal(buildHistoryRecord({
        roundId, savedAt: roundId, settings: historic, pool: [prepareQuestion(question, historic)],
        currentIndex: 0, history: [], drafts: {},
      }, false));
      settings.topics = allTopicKeys().slice(2, 5);
      settings.favoriteCourses = buildTopicHierarchy().slice(1, 3).map(([course]) => course);
      settings.type = 'fill';
      saveSettings(settings);
      initTopics();
      return {
        topics: settings.topics, favoriteCourses: settings.favoriteCourses,
        raw: localStorage.getItem(SETTINGS_KEY), historicTopics: historic.topics,
      };
    }, legacy);
    await page.locator('#historyRecordsBtn').click();
    if (resume) {
      await page.locator('.history-resume').click();
      await page.waitForURL('**/practice.html');
      await page.locator('#questionMeta .question-favorite').waitFor();
      assert.equal(await page.evaluate(() => state.pool.length), 1);
      assert.deepEqual(await page.evaluate(() => state.settings.topics), expected.historicTopics);
      assert.equal(await page.evaluate(() => state.settings.type), 'all');
      assert.equal(await page.evaluate(() => localStorage.getItem(SETTINGS_KEY)), expected.raw);
      await page.locator('#backHomeBtn').click();
      await page.waitForURL('**/index.html');
      await page.locator('#historyRecordsBtn').click();
    }
    await page.locator('.history-delete').click();
    await page.locator('.history-record-item').waitFor({ state: 'detached' });
    await page.locator('#historyRecordsClose').click();
    await page.reload();
    await page.locator('.topic-course-favorite').first().waitFor();
    const actual = await page.evaluate(() => ({
      topics: readSettings().topics,
      favoriteCourses: readSettings().favoriteCourses,
      selected: [...document.querySelectorAll('.topicCheck:checked')].map(input => input.value),
      favorites: [...document.querySelectorAll('.topic-course-favorite[aria-pressed="true"]')]
        .map(button => button.dataset.course),
    }));
    assert.deepEqual(actual.topics, expected.topics);
    assert.deepEqual(actual.favoriteCourses, expected.favoriteCourses);
    assert.deepEqual(actual.selected.sort(), [...expected.topics].sort());
    assert.deepEqual(actual.favorites, expected.favoriteCourses);
    assert.equal(await page.evaluate(() => localStorage.getItem(SETTINGS_KEY)), expected.raw);
  });
}
