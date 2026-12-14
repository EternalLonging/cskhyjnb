const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test, before, after } = require('node:test');
const { chromium } = require('playwright');
const { startServer } = require('../server');

let server;
let browser;
let appUrl;

before(async () => {
  server = startServer({ port: 0, logger: () => {} });
  await once(server, 'listening');
  appUrl = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  server?.close();
});

async function openHome(t, serviceWorkers = 'block') {
  const context = await browser.newContext({ serviceWorkers });
  t.after(() => context.close());
  await context.addInitScript(() => localStorage.setItem('quiz_access_mode_v1', 'single'));
  await context.route('https://**/*', route => route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  await page.goto(appUrl);
  await page.locator('.topicCheck').first().waitFor({ state: 'attached' });
  return page;
}

const checkedTopics = page => page.locator('.topicCheck:checked').evaluateAll(inputs =>
  inputs.map(input => input.value));

const xiCourse = '习近平新时代中国特色社会主义思想概论';
const otherCourse = '专业外语';

test('Q and E navigate the round and R toggles the current favorite', async t => {
  const page = await openHome(t);
  await page.setViewportSize({ width: 1365, height: 900 });
  await page.locator('#typeSelect').selectOption('single');
  await page.locator('#countInput').fill('2');
  await page.locator('#restartHomeBtn').click();
  await page.waitForURL('**/practice.html');
  const meta = page.locator('#questionMeta');
  const favorite = meta.locator('.question-favorite');
  await favorite.waitFor();
  await page.keyboard.press('q');
  assert.match(await meta.innerText(), /第 1 \/ 2 题/);

  await page.locator('#optionsBox input').first().click();
  await page.locator('#optionsBox input').first().focus();
  await page.keyboard.press('r');
  assert.equal(await favorite.getAttribute('aria-pressed'), 'true');
  await page.keyboard.press('e');
  assert.match(await meta.innerText(), /第 2 \/ 2 题/);
  await page.keyboard.press('e');
  assert.match(await meta.innerText(), /第 2 \/ 2 题/);
  await page.keyboard.press('q');
  assert.match(await meta.innerText(), /第 1 \/ 2 题/);
  assert.equal(await page.locator('#optionsBox input').first().isChecked(), true);
  assert.equal(await favorite.getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('#historyPanel').isVisible(), false);

  await page.keyboard.press('r');
  assert.equal(await favorite.getAttribute('aria-pressed'), 'false');
  await page.keyboard.press('e');
  await page.reload();
  await favorite.waitFor();
  assert.match(await meta.innerText(), /第 2 \/ 2 题/);
});

test('Linux review questions load through the course and retain references and code', async t => {
  const page = await openHome(t, 'allow');
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  const course = page.locator('.topic-course-card[data-course="Linux 操作系统"]');
  assert.match(await course.innerText(), /共 194 题，单选 138/);
  await page.locator('#modeSelect').selectOption('review');
  await course.locator('.course-name-click').click();
  await page.locator('.detail-start-btn').click();
  await page.waitForURL('**/practice.html');

  const items = page.locator('#reviewList .review-item');
  await items.first().waitFor();
  assert.equal(await items.count(), 194);
  const vi = items.filter({ hasText: '使用vi编辑完某文件后' });
  assert.match(await vi.locator('.review-answer').innerText(), /教材第1部分 §4\.2\.3/);
  const make = items.filter({ hasText: '有4个以C语言编写的源代码文件' });
  assert.equal(await make.locator('.review-answer pre code').count(), 2);
  assert.match(await make.locator('.review-answer pre code').first().textContent(), /\n\tgcc -o main/);
  const cmake = items.filter({ hasText: '逐句分析下列 CMakeLists.txt' });
  assert.equal(await cmake.locator('h3 pre code').count(), 7);
  const regexQuestion = items.filter({ hasText: '^\\d+$' }).first();
  assert.equal(await regexQuestion.locator('h3 code').first().textContent(), '^\\d+$');
});

test('old type quotas no longer filter Xi practice unless explicitly enabled', async t => {
  const page = await openHome(t);
  await page.evaluate(() => {
    const { useTypeCounts, ...legacy } = readSettings();
    saveSettings({ ...legacy, count: 7, fillCount: 5 });
  });
  await page.reload();
  assert.equal(await page.locator('#useTypeCounts').isChecked(), false);
  assert.equal(await page.locator('#typeCountGrid').isVisible(), false);
  assert.equal(await page.locator('#fillCountInput').inputValue(), '5');

  const course = page.locator('.topic-course-card').filter({ hasText: xiCourse }).first();
  await course.locator('.course-name-click').click();
  await page.locator('.topic-detail-overlay .detail-start-btn').click();
  await page.waitForURL('**/practice.html');
  await page.locator('#questionCard').waitFor();
  assert.deepEqual(await page.evaluate(courseName => ({
    count: state.pool.length,
    onlyXi: state.pool.every(q => questionCourse(q) === courseName),
  }), xiCourse), { count: 7, onlyXi: true });
});

test('Xi practice can recover when enabled quotas request only unavailable types', async t => {
  const page = await openHome(t);
  await page.locator('#countInput').fill('7');
  await page.locator('#useTypeCounts').check();
  await page.locator('#fillCountInput').fill('5');
  assert.equal(await page.locator('#countInput').isDisabled(), true);
  await page.reload();
  assert.equal(await page.locator('#useTypeCounts').isChecked(), true);
  assert.equal(await page.locator('#fillCountInput').inputValue(), '5');

  const course = page.locator('.topic-course-card').filter({ hasText: xiCourse }).first();
  await course.locator('.course-name-click').click();
  await page.locator('.topic-detail-overlay .detail-start-btn').click();
  await page.waitForURL('**/practice.html');
  const empty = page.locator('#emptyState');
  await empty.waitFor();
  assert.match(await page.locator('#practiceSub').innerText(), /全部题型.*36 个小专题/);
  assert.match(await empty.innerText(), /所选小专题中没有符合分题型数量设置的题目/);
  await empty.getByRole('button', { name: '按本轮题数抽题' }).click();
  await page.locator('#questionCard').waitFor();
  const round = () => page.evaluate(() => ({
    count: state.pool.length,
    onlyXi: state.pool.every(q => questionCourse(q) === '习近平新时代中国特色社会主义思想概论'),
    homeUsesTypeCounts: readSettings().useTypeCounts,
    roundUsesTypeCounts: state.settings.useTypeCounts,
  }));
  const expected = { count: 7, onlyXi: true, homeUsesTypeCounts: true, roundUsesTypeCounts: false };
  assert.deepEqual(await round(), expected);
  await page.reload();
  await page.locator('#questionCard').waitFor();
  assert.deepEqual(await round(), expected);
});

test('the Xi course dialog keeps the title and actions compact and inside the card', async t => {
  const page = await openHome(t);
  const course = page.locator('.topic-course-card[data-course="' + xiCourse + '"]');
  for (const width of [840, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await course.locator('.course-name-click').click();
    const card = page.locator('.topic-detail-card');
    const layout = await card.evaluate(element => {
      const header = element.querySelector('.topic-detail-header');
      const title = header.querySelector('h2');
      const cardBounds = element.getBoundingClientRect();
      return {
        titleHeight: title.getBoundingClientRect().height,
        lineHeight: parseFloat(getComputedStyle(title).lineHeight) || parseFloat(getComputedStyle(title).fontSize) * 1.25,
        overflowing: [...header.querySelectorAll('button')].filter(button =>
          button.getBoundingClientRect().right > cardBounds.right).map(button => button.textContent),
      };
    });
    assert.ok(layout.titleHeight <= 2 * layout.lineHeight, `Title is ${layout.titleHeight}px tall at ${width}px`);
    assert.deepEqual(layout.overflowing, [], `Actions overflow at ${width}px`);
    await card.locator('.topic-detail-close').click();
  }
});

test('course cards keep both books below the title and counts at desktop and mobile widths', async t => {
  const page = await openHome(t);
  for (const width of [1365, 1140, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const overlapping = await page.locator('.course-book-button').evaluateAll(buttons =>
      buttons.flatMap(button => {
        const card = button.closest('.topic-course-summary');
        const stats = card.querySelector('.topic-summary-main small').getBoundingClientRect();
        const bounds = button.getBoundingClientRect();
        const cardBounds = card.getBoundingClientRect();
        return bounds.top < stats.bottom || bounds.right > cardBounds.right
          ? [button.dataset.course] : [];
      }));
    assert.deepEqual(overlapping, [], `Overlapping course cards at ${width}px`);
  }
});

test('favorites persist, stay in their course, and can be practiced or removed', async t => {
  const page = await openHome(t);
  const openCourse = course => page.locator('.topic-course-card').filter({ hasText: course })
    .first().locator('.course-name-click').click();
  const favoriteBook = course => page.getByRole('button', { name: new RegExp('^' + course + '收藏夹') });

  await page.locator('#typeSelect').selectOption('single');
  await openCourse(xiCourse);
  await page.locator('.detail-start-btn').click();
  await page.waitForURL('**/practice.html');
  const favorite = page.getByRole('button', { name: '收藏本题' });
  await favorite.click();
  const question = await page.evaluate(() => ({ id: state.current.id, answer: state.current.answer }));
  await page.reload();
  assert.equal(await favorite.getAttribute('aria-pressed'), 'true');
  await favorite.click();
  assert.equal(await favorite.getAttribute('aria-pressed'), 'false');
  await favorite.click();

  await page.locator('#backHomeBtn').click();
  await page.waitForURL('**/index.html');
  assert.match(await favoriteBook(xiCourse).innerText(), /1/);
  assert.match(await favoriteBook(otherCourse).innerText(), /0/);
  await favoriteBook(xiCourse).click();
  const book = page.getByRole('dialog');
  assert.equal(await book.locator('li').count(), 1);
  await book.getByRole('button', { name: '练习收藏题' }).click();
  await page.waitForURL('**/practice.html');
  await favorite.waitFor();
  assert.match(await page.locator('#practiceSub').innerText(), /收藏练习/);
  assert.deepEqual(await page.evaluate(() => state.pool.map(q => q.id)), [question.id]);
  const answer = await page.evaluate(() => state.current.answer);
  await page.locator('.option[data-label="' + answer + '"]').click();
  await page.locator('#submitBtn').click();
  assert.equal(await favorite.getAttribute('aria-pressed'), 'true');
  await page.locator('#backHomeBtn').click();
  await page.waitForURL('**/index.html');
  await favoriteBook(xiCourse).click();
  await book.getByRole('button', { name: '取消收藏' }).click();
  assert.equal(await book.locator('.course-book-empty').isVisible(), true);
  assert.equal(await book.getByRole('button', { name: '练习收藏题' }).isDisabled(), true);
  await page.reload();
  assert.match(await favoriteBook(xiCourse).innerText(), /0/);
});

test('answers review supports favoriting questions', async t => {
  const page = await openHome(t);
  await page.locator('#modeSelect').selectOption('review');
  await page.locator('.topic-course-card').filter({ hasText: otherCourse }).first().locator('.course-name-click').click();
  await page.locator('.detail-start-btn').click();
  await page.waitForURL('**/practice.html');
  const favorite = page.locator('#reviewList').getByRole('button', { name: '收藏本题' }).first();
  await favorite.click();
  await page.reload();
  assert.equal(await favorite.getAttribute('aria-pressed'), 'true');
});

test('course wrong books separate old entries and only retry or clear their own questions', async t => {
  const page = await openHome(t);
  const { xiIds, otherId } = await page.evaluate(({ xiCourse, otherCourse }) => {
    const xiIds = questions.filter(q => questionCourse(q) === xiCourse && q.type === 'single')
      .slice(0, 2).map(q => q.id);
    const otherId = questions.find(q => questionCourse(q) === otherCourse).id;
    localStorage.setItem(WRONG_KEY, JSON.stringify([...xiIds, otherId]));
    saveSettings({ ...readSettings(), mode: 'wrong', type: 'multiple', count: 1, autoNextCorrect: false });
    return { xiIds, otherId };
  }, { xiCourse, otherCourse });
  assert.equal(xiIds.length, 2);
  await page.reload();

  const bookFor = course => page.getByRole('button', { name: new RegExp('^' + course + '错题本') });
  const dialog = page.getByRole('dialog');
  assert.equal(await page.locator('#modeSelect').inputValue(), 'practice');
  assert.match(await bookFor(xiCourse).innerText(), /2/);
  assert.match(await bookFor(otherCourse).innerText(), /1/);
  await bookFor(xiCourse).click();
  assert.equal(await dialog.locator('li').count(), 2);
  await dialog.getByRole('button', { name: '重做错题' }).click();
  await page.waitForURL('**/practice.html');
  await page.locator('#questionCard').waitFor();
  const roundIds = () => page.evaluate(() => state.pool.map(q => q.id));
  assert.deepEqual((await roundIds()).sort(), xiIds.sort());
  assert.match(await page.locator('#practiceSub').innerText(), new RegExp(xiCourse));
  await page.reload();
  await page.locator('#questionCard').waitFor();
  assert.deepEqual((await roundIds()).sort(), xiIds);
  const answered = await page.evaluate(() => ({ id: state.current.id, answer: state.current.answer }));
  await page.locator('.option[data-label="' + answered.answer + '"]').click();
  await page.locator('#submitBtn').click();
  const remainingXi = xiIds.filter(id => id !== answered.id);
  assert.deepEqual((await page.evaluate(() => getWrongIds())).sort(), [...remainingXi, otherId].sort());

  await page.locator('#backHomeBtn').click();
  await page.waitForURL('**/index.html');
  assert.equal(await page.locator('#typeSelect').inputValue(), 'multiple');
  assert.equal(await page.locator('#countInput').inputValue(), '1');
  assert.match(await bookFor(xiCourse).innerText(), /1/);
  await page.setViewportSize({ width: 390, height: 844 });
  await bookFor(xiCourse).click();
  const bounds = await dialog.boundingBox();
  assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 390);
  page.once('dialog', confirm => confirm.accept());
  await dialog.getByRole('button', { name: '清空本错题本' }).click();
  assert.equal(await dialog.locator('.course-book-empty').isVisible(), true);
  assert.equal(await dialog.getByRole('button', { name: '重做错题' }).isDisabled(), true);
  assert.deepEqual(await page.evaluate(() => getWrongIds()), [otherId]);
  await dialog.getByRole('button', { name: '关闭' }).click();
  await bookFor(otherCourse).click();
  assert.equal(await dialog.locator('li').count(), 1);
});

test('a reload keeps the exact units left after selecting all and unchecking two', async t => {
  const page = await openHome(t, 'allow');
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  const courseCard = page.locator('.topic-course-card').filter({ hasText: xiCourse }).first();
  const dialog = page.locator('.topic-detail-overlay');
  const openCourse = () => courseCard.locator('.course-name-click').click();
  await openCourse();
  await dialog.locator('.detail-toggle-all-btn').click();
  await dialog.locator('.detail-toggle-all-btn').click();
  const unchecked = [];
  const chapters = await dialog.locator('.topic-detail-topic').all();
  for (const chapter of chapters.slice(0, 2)) {
    await chapter.locator('.topic-detail-topic-info').click();
    const unit = chapter.locator('.detail-sub-check').first();
    unchecked.push(await unit.inputValue());
    await unit.uncheck();
  }
  await page.reload();
  await openCourse();
  const actual = await dialog.locator('.detail-sub-check:not(:checked)').evaluateAll(inputs =>
    inputs.map(input => input.value));
  assert.deepEqual(actual, unchecked);
});

test('an online refresh replaces an outdated cached homepage', async t => {
  const page = await openHome(t, 'allow');
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await page.evaluate(async () => {
    const [cacheName] = (await caches.keys()).filter(name => name.startsWith('quiz-v'));
    const cache = await caches.open(cacheName);
    const home = await cache.match(location.href);
    const staleHtml = (await home.text()).replace('<body ', '<body data-stale-home="true" ');
    await cache.put(location.href, new Response(staleHtml, { headers: home.headers }));
  });
  await page.reload();
  assert.equal(await page.locator('body').getAttribute('data-stale-home'), null);
  await page.context().setOffline(true);
  await page.reload();
  await page.locator('.topicCheck').first().waitFor({ state: 'attached' });
  assert.equal(await page.locator('body').getAttribute('data-stale-home'), null);
});

test('partially selected Xi course units survive a reload from the course dialog', async t => {
  const page = await openHome(t, 'allow');
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  const otherTopics = (await checkedTopics(page)).filter(key => !key.startsWith(xiCourse + '|||'));
  const courseCard = page.locator('.topic-course-card').filter({ hasText: xiCourse }).first();
  const dialog = page.locator('.topic-detail-overlay');
  const chapters = dialog.locator('.topic-detail-topic');
  const openCourse = () => courseCard.locator('.course-name-click').click();
  await openCourse();
  await dialog.locator('.detail-toggle-all-btn').click();
  await chapters.first().locator('.topic-detail-topic-info').click();
  await chapters.first().locator('.detail-sub-check').first().check();
  await chapters.nth(1).locator('.topic-detail-topic-info').click();
  await chapters.nth(1).locator('.detail-sub-check').last().check();
  const checkedUnits = () => dialog.locator('.detail-sub-check:checked').evaluateAll(inputs =>
    inputs.map(input => input.value));
  const selected = await checkedUnits();
  assert.equal(selected.length, 2);
  await page.reload();
  await openCourse();
  assert.equal((await checkedUnits()).length, 2);
  assert.deepEqual(await checkedUnits(), selected);
  assert.equal(await chapters.first().locator('.detail-topic-check').evaluate(input => input.indeterminate), true);
  await dialog.locator('.topic-detail-close').click();
  assert.deepEqual((await checkedTopics(page)).sort(), [...otherTopics, ...selected].sort());
});

test('partially selected Xi course units survive a reload from the homepage list', async t => {
  const page = await openHome(t);
  await page.locator('#toggleTopics').click();
  await page.locator('#topicSearchInput').fill(xiCourse);
  const courseCard = page.locator('.topic-course-card').filter({ hasText: xiCourse }).first();
  await courseCard.locator('.topicCheck').first().check();
  const selected = await checkedTopics(page);
  assert.equal(await courseCard.locator('.topicCheck:checked').count(), 1);
  await page.reload();
  assert.deepEqual(await checkedTopics(page), selected);
});

test('clearing all topics and editing the count survive a reload', async t => {
  const page = await openHome(t);
  await page.locator('#toggleTopics').click();
  await page.locator('#countInput').fill('12');
  assert.equal((await checkedTopics(page)).length, 0);
  await page.reload();
  assert.equal((await checkedTopics(page)).length, 0);
  assert.equal(await page.locator('#countInput').inputValue(), '12');
});

test('searching and editing preferences preserve hidden topic choices', async t => {
  const page = await openHome(t);
  const initial = await checkedTopics(page);
  const search = page.locator('#topicSearchInput');
  await search.fill('专业外语');
  await page.waitForFunction(() => document.querySelectorAll('.topicCheck').length > 0 &&
    [...document.querySelectorAll('.topicCheck')].every(input => input.dataset.course === '专业外语'));
  const visible = await checkedTopics(page);
  await page.locator('#toggleTopics').click();
  await page.locator('#orderSelect').selectOption('sequential');
  await page.reload();
  assert.deepEqual(await checkedTopics(page), initial.filter(key => !visible.includes(key)));
  assert.equal(await page.locator('#orderSelect').inputValue(), 'sequential');
});

test('CET-6 paper and section choices survive a reload', async t => {
  const page = await openHome(t);
  const paper = page.locator('#cet6Paper');
  const section = page.locator('#cet6Section');
  const anotherPaper = await paper.locator('option').evaluateAll(options =>
    options.slice(1).find(option => option.value.endsWith('-01')).value);
  await paper.selectOption(anotherPaper);
  await section.selectOption('listening');
  await page.reload();
  assert.equal(await paper.inputValue(), anotherPaper);
  assert.equal(await section.inputValue(), 'listening');
  const paperWithoutAudio = await paper.locator('option').evaluateAll(options =>
    options.find(option => option.value.endsWith('-03')).value);
  await paper.selectOption(paperWithoutAudio);
  await page.reload();
  assert.equal(await paper.inputValue(), paperWithoutAudio);
  assert.equal(await section.inputValue(), 'reading');
  assert.equal(await section.locator('[value="listening"]').isDisabled(), true);
});

test('launching and reloading a CET-6 round preserve the round and home settings', async t => {
  const page = await openHome(t);
  await page.locator('#orderSelect').selectOption('sequential');
  await page.locator('#countInput').fill('11');
  await page.locator('#typeSelect').selectOption('single');
  const paper = page.locator('#cet6Paper');
  const paperId = await paper.locator('option').evaluateAll(options =>
    options.find(option => option.value.endsWith('-01')).value);
  await paper.selectOption(paperId);
  await page.locator('#cet6Section').selectOption('listening');
  await page.locator('#cet6Start').click();
  await page.waitForURL('**/practice.html');
  await page.locator('#questionCard').waitFor();
  const round = () => page.evaluate(() => ({
    id: state.roundId,
    settings: state.settings,
    questionIds: state.pool.map(question => question.id),
  }));
  const initial = await round();
  assert.deepEqual(initial.settings._cet6, { paperId, section: 'listening' });
  await page.reload();
  await page.locator('#questionCard').waitFor();
  assert.deepEqual(await round(), initial);
  await page.locator('#restartBtn').click();
  await page.waitForFunction(previous => state.roundId !== previous, initial.id);
  const restarted = await round();
  assert.deepEqual(restarted.settings, initial.settings);
  assert.deepEqual(restarted.questionIds, initial.questionIds);
  await page.locator('#backHomeBtn').click();
  await page.waitForURL('**/index.html');
  assert.equal(await page.locator('#typeSelect').inputValue(), 'single');
  assert.equal(await page.locator('#countInput').inputValue(), '11');
});

test('a running round retains its settings after the home preferences are edited', async t => {
  const page = await openHome(t);
  await page.locator('#typeSelect').selectOption('single');
  await page.locator('#orderSelect').selectOption('sequential');
  await page.locator('#countInput').fill('8');
  await page.locator('#restartHomeBtn').click();
  await page.waitForURL('**/practice.html');
  await page.locator('#questionCard').waitFor();
  const readRound = () => page.evaluate(() => ({
    mode: state.settings.mode,
    type: state.settings.type,
    count: state.settings.count,
    questionIds: state.pool.map(question => question.id),
  }));
  const initial = await readRound();
  assert.equal(initial.mode, 'practice');
  assert.equal(initial.type, 'single');
  assert.equal(initial.count, 8);

  const home = await page.context().newPage();
  await home.goto(appUrl);
  await home.locator('#modeSelect').selectOption('review');
  await home.locator('#countInput').fill('17');

  await page.reload();
  await page.locator('#questionCard').waitFor();
  assert.deepEqual(await readRound(), initial);
});
