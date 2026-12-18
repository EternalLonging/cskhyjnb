const assert = require('node:assert/strict');
const { once } = require('node:events');
const { before, after, test } = require('node:test');
const { chromium } = require('playwright');
const { startServer } = require('../server');

let browser;
let server;
let url;
before(async () => {
  server = startServer({ port: 0, logger() {} });
  await once(server, 'listening');
  url = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.close(); });

function createCloud() {
  return { rows: new Map(), revision: 0, offline: false, delayWrite: null, denySettings: false };
}

async function createDevice(t, cloud, viewport = { width: 1440, height: 900 }, legacySettings = null) {
  const context = await browser.newContext({ viewport, serviceWorkers: 'block' });
  t.after(() => context.close());
  await context.route('https://**/*', route => route.abort());
  await context.route('https://*.supabase.co/rest/v1/**', async route => {
    if (cloud.offline) return route.abort();
    const request = route.request();
    const target = new URL(request.url());
    if (!target.pathname.endsWith('/study_progress')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: 'null' });
    }
    const syncKey = Buffer.from(request.headers()['x-quiz-sync-key'] || '', 'base64').toString();
    if (cloud.denySettings && (target.searchParams.get('deck_key')?.includes('settings:') ||
        (request.method() === 'POST' && request.postData().includes('settings:')))) {
      return route.fulfill({ status: 403, contentType: 'application/json', body: '{"message":"RLS denied"}' });
    }
    if (request.method() === 'POST') {
      const body = request.postDataJSON();
      const rows = Array.isArray(body) ? body : [body];
      if (rows.some(row => row.sync_key !== syncKey || syncKey.startsWith('__'))) {
        return route.fulfill({ status: 403, contentType: 'application/json', body: '{"message":"RLS denied"}' });
      }
      if (cloud.delayWrite) await cloud.delayWrite(rows);
      for (const row of rows) {
        cloud.rows.set(`${row.sync_key}/${row.deck_key}`, {
          ...row, updated_at: new Date(Date.UTC(2026, 11, 18) + ++cloud.revision).toISOString(),
        });
      }
      return route.fulfill({ status: 201, contentType: 'application/json', body: 'null' });
    }
    let rows = [...cloud.rows.values()].filter(row => row.sync_key === syncKey);
    for (const field of ['sync_key', 'deck_key']) {
      const filter = target.searchParams.get(field);
      if (filter?.startsWith('eq.')) rows = rows.filter(row => row[field] === filter.slice(3));
      if (filter?.startsWith('like.')) rows = rows.filter(row => row[field].startsWith(filter.slice(5, -1)));
    }
    const single = request.headers().accept?.includes('application/vnd.pgrst.object+json');
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(single ? rows[0] || null : rows) });
  });
  await context.addInitScript(legacySettings => {
    if (!localStorage.getItem('quiz_access_mode_v1')) {
      localStorage.setItem('quiz_access_mode_v1', 'sync');
      localStorage.setItem('quiz_sync_key_v1', 'preferences-test-code');
      if (legacySettings) localStorage.setItem('quiz_settings_v2', JSON.stringify(legacySettings));
    }
  }, legacySettings);
  const page = await context.newPage();
  await page.goto(url);
  await page.locator('.topic-course-favorite').first().waitFor();
  await page.evaluate(() => refreshPersonalPreferences());
  return page;
}

test('homepage selections, course favorites, and options transfer using the real Supabase client', async t => {
  const cloud = createCloud();
  const computer = await createDevice(t, cloud);
  const tablet = await createDevice(t, cloud, { width: 820, height: 1180 });
  await computer.locator('.topic-course-favorite').first().click();
  await computer.locator('#countInput').fill('17');
  await computer.locator('#countInput').dispatchEvent('change');
  const expected = await computer.evaluate(() => {
    const settings = readSettings();
    settings.topics = allTopicKeys().slice(1, 4);
    saveSettings(settings);
    return settings;
  });
  await computer.waitForFunction(() => typeof flushSettingsToCloud === 'function', null, { timeout: 1000 });
  await computer.evaluate(() => flushSettingsToCloud());
  await tablet.reload();
  await tablet.waitForFunction(() => readSettings().count === 17, null, { timeout: 3000 });
  const actual = await tablet.evaluate(() => readSettings());
  assert.deepEqual(actual.topics, expected.topics);
  assert.deepEqual(actual.favoriteCourses, expected.favoriteCourses);
  assert.equal(await tablet.locator('#countInput').inputValue(), '17');
  assert.equal(await tablet.locator('.topic-course-favorite[aria-pressed="true"]').count(), 1);
});

test('question favorites refresh while both devices stay on the homepage', async t => {
  const cloud = createCloud();
  const computer = await createDevice(t, cloud);
  const tablet = await createDevice(t, cloud, { width: 820, height: 1180 });
  await computer.locator('.topic-course-favorite').first().click();
  await computer.locator('#countInput').fill('23');
  const question = await computer.evaluate(async () => {
    const question = questions[0];
    await setQuestionFavorite(question.id, true);
    return { id: question.id, course: questionCourse(question) };
  });
  await tablet.waitForFunction(id => getFavoriteIds().has(id), question.id, { timeout: 13000 });
  assert.equal(await tablet.locator('.course-book-button[data-book="favorite"]')
    .filter({ hasText: '收藏夹（1）' }).count(), 1);
  await tablet.waitForFunction(() => readSettings().count === 23 && readSettings().favoriteCourses.length === 1);
  assert.equal(await tablet.locator('#countInput').inputValue(), '23');
  assert.equal(await tablet.locator('.topic-course-favorite[aria-pressed="true"]').count(), 1);
});

test('offline settings survive navigation and retry without clearing an empty topic selection', async t => {
  const cloud = createCloud();
  const computer = await createDevice(t, cloud);
  cloud.offline = true;
  await computer.evaluate(async () => {
    saveSettings({ ...readSettings(), count: 29, topics: [], favoriteCourses: [] });
    await flushSettingsToCloud();
  });
  await computer.reload();
  await computer.locator('.topic-course-favorite').first().waitFor();
  assert.deepEqual(await computer.evaluate(() => readSettings().topics), []);
  cloud.offline = false;
  await computer.evaluate(() => refreshPersonalPreferences());
  const tablet = await createDevice(t, cloud);
  assert.equal(await tablet.locator('#countInput').inputValue(), '29');
  assert.deepEqual(await tablet.evaluate(() => readSettings().topics), []);
});

test('two devices changing different options preserve both changes', async t => {
  const cloud = createCloud();
  const computer = await createDevice(t, cloud);
  const tablet = await createDevice(t, cloud);
  await Promise.all([
    computer.evaluate(async () => {
      saveSettings({ ...readSettings(), count: 21 });
      await flushSettingsToCloud();
    }),
    tablet.evaluate(async () => {
      saveSettings({ ...readSettings(), order: 'sequential' });
      await flushSettingsToCloud();
    }),
  ]);
  await Promise.all([computer, tablet].map(page => page.evaluate(() => refreshPersonalPreferences())));
  for (const page of [computer, tablet]) {
    assert.equal(await page.locator('#countInput').inputValue(), '21');
    assert.equal(await page.locator('#orderSelect').inputValue(), 'sequential');
  }
});

test('joining from an older device uses existing cloud choices and migrates missing options', async t => {
  const cloud = createCloud();
  const computer = await createDevice(t, cloud);
  const expected = await computer.evaluate(async () => {
    const settings = { ...readSettings(), count: 19, favoriteCourses: [buildTopicHierarchy()[0][0]] };
    saveSettings(settings);
    await flushSettingsToCloud();
    return settings;
  });
  const tablet = await createDevice(t, cloud, undefined, { ...expected, count: 30, favoriteCourses: [], order: 'sequential' });
  await tablet.evaluate(() => flushSettingsToCloud());
  assert.equal(await tablet.locator('#countInput').inputValue(), '19');
  assert.deepEqual(await tablet.evaluate(() => readSettings().favoriteCourses), expected.favoriteCourses);
  await computer.evaluate(() => refreshPersonalPreferences());
  assert.equal(await computer.locator('#orderSelect').inputValue(), 'sequential');
});

test('homepage settings and pending changes are isolated when switching sync codes', async t => {
  const cloud = createCloud();
  const page = await createDevice(t, cloud);
  await page.evaluate(async () => {
    saveSettings({ ...readSettings(), count: 24 });
    await flushSettingsToCloud();
    await initSync('second-preferences-code');
    await refreshPersonalPreferences();
  });
  assert.equal(await page.evaluate(() => readSettings().count), 30);
  await page.evaluate(async () => {
    saveSettings({ ...readSettings(), count: 36 });
    await flushSettingsToCloud();
    await initSync('preferences-test-code');
    await refreshPersonalPreferences();
  });
  assert.equal(await page.evaluate(() => readSettings().count), 24);
  assert.equal(cloud.rows.get('second-preferences-code/settings:count').state.value, 36);
});

test('CET-6 paper and section selection follow the same sync code', async t => {
  const cloud = createCloud();
  const computer = await createDevice(t, cloud);
  const tablet = await createDevice(t, cloud);
  const paperId = await computer.locator('#cet6Paper option').nth(2).getAttribute('value');
  await computer.locator('#cet6Paper').selectOption(paperId);
  await computer.locator('#cet6Section').selectOption('reading');
  await computer.evaluate(() => flushSettingsToCloud());
  await tablet.evaluate(() => refreshPersonalPreferences());
  assert.equal(await tablet.locator('#cet6Paper').inputValue(), paperId);
  assert.equal(await tablet.locator('#cet6Section').inputValue(), 'reading');
});

test('a newer local setting survives an in-flight upload of the same option', async t => {
  const cloud = createCloud();
  const page = await createDevice(t, cloud);
  let release;
  let started;
  const held = new Promise(resolve => { release = resolve; });
  const uploadStarted = new Promise(resolve => { started = resolve; });
  cloud.delayWrite = async rows => {
    if (rows.some(row => row.deck_key === 'settings:count' && row.state.value === 11)) {
      started();
      await held;
    }
  };
  await page.evaluate(() => saveSettings({ ...readSettings(), count: 11 }));
  await uploadStarted;
  await page.evaluate(() => saveSettings({ ...readSettings(), count: 12 }));
  release();
  await page.evaluate(() => flushSettingsToCloud());
  assert.equal(cloud.rows.get('preferences-test-code/settings:count').state.value, 12);
  assert.equal(await page.evaluate(() => readSettings().count), 12);
});

test('missing database permissions remain visible and pending settings retry after recovery', async t => {
  const cloud = createCloud();
  cloud.denySettings = true;
  const page = await createDevice(t, cloud);
  await page.evaluate(async () => {
    saveSettings({ ...readSettings(), count: 27 });
    await flushSettingsToCloud();
    await loadFavoritesFromCloud();
  });
  assert.match(await page.locator('#syncBadge').innerText(), /首页配置同步失败/);
  cloud.denySettings = false;
  await page.evaluate(() => refreshPersonalPreferences());
  assert.equal(cloud.rows.get('preferences-test-code/settings:count').state.value, 27);
  assert.doesNotMatch(await page.locator('#syncBadge').innerText(), /同步失败/);
});

test('resuming historical settings preserves the synchronized homepage preferences', async t => {
  const cloud = createCloud();
  const computer = await createDevice(t, cloud);
  const tablet = await createDevice(t, cloud);
  await computer.locator('.topic-course-favorite').first().click();
  await computer.locator('#countInput').fill('25');
  const expected = await computer.evaluate(async () => {
    const settings = { ...readSettings(), topics: allTopicKeys().slice(1, 3) };
    saveSettings(settings);
    await flushSettingsToCloud();
    return settings;
  });
  await computer.evaluate(async () => {
    const question = questions[0];
    const settings = { ...readSettings(), count: 1, topics: [questionPathKey(question)], favoriteCourses: [] };
    await resumeFromHistory(buildHistoryRecord({
      roundId: Date.now() - 10000, savedAt: Date.now(), settings,
      pool: [prepareQuestion(question, settings)], currentIndex: 0, history: [], drafts: {},
    }, false));
  });
  await computer.waitForURL('**/practice.html');
  await computer.locator('#questionMeta .question-favorite').waitFor();
  assert.equal(await computer.evaluate(() => state.settings.count), 1);
  await computer.locator('#backHomeBtn').click();
  await computer.waitForURL('**/index.html');
  await computer.locator('.topic-course-favorite').first().waitFor();
  await computer.evaluate(() => refreshPersonalPreferences());
  await tablet.evaluate(() => refreshPersonalPreferences());
  for (const page of [computer, tablet]) {
    const settings = await page.evaluate(() => readSettings());
    assert.equal(settings.count, 25);
    assert.deepEqual(settings.topics, expected.topics);
    assert.deepEqual(settings.favoriteCourses, expected.favoriteCourses);
  }
});
