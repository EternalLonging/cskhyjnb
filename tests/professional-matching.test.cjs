const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { once } = require('node:events');
const { after, before, test } = require('node:test');
const { chromium } = require('playwright');
const { startServer } = require('../server');

const root = path.resolve(__dirname, '..');
const storage = new Map();
const context = vm.createContext({
  window: {}, location: { hostname: 'localhost', origin: 'http://localhost' },
  localStorage: {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, String(value)),
  },
});
for (const file of ['questions_professional_english_matching.js', 'config.js', 'utils.js', 'data.js', 'state.js', 'ui.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
}

test('matching bank contains 24 complete groups and 160 pairs with corrected terminology', () => {
  const bank = context.window.QUESTION_BANK;
  assert.equal(bank.length, 24);
  assert.equal(new Set(bank.map(q => q.id)).size, 24);
  assert.equal(bank.reduce((count, q) => count + q.matchingPairs.length, 0), 160);
  assert.equal(bank[1].matchingPairs[0].answer, 'program');
  assert.equal(bank[1].matchingPairs[1].answer, 'software');
  assert.equal(bank[11].matchingPairs[1].answer, 'power supply unit');
  assert.ok(!bank[11].matchingOptions.includes('slate'));
  for (const question of bank) {
    const normalized = context.normalizeQuestion(question);
    assert.equal(normalized.type, 'matching');
    assert.equal(normalized.course, '专业外语');
    assert.equal(context.questionHasValidAnswer(normalized), true);
    for (const pair of normalized.matchingPairs) assert.ok(normalized.matchingOptions.includes(pair.answer));
  }
  assert.equal(vm.runInContext('questions.length', context), 24);
  assert.equal(context.buildTopicHierarchy()[0][1].matching, 24);
});

test('matching grading rejects missing, swapped, repeated and malformed answers', () => {
  for (const question of context.window.QUESTION_BANK) {
    const answers = question.matchingPairs.map(pair => pair.answer);
    assert.equal(context.isTextAnswerCorrect(question, JSON.stringify(answers)), true);
    assert.equal(context.isTextAnswerCorrect(question, JSON.stringify(answers.map(answer => answer.toUpperCase()))), true);
    assert.equal(context.isTextAnswerCorrect(question, JSON.stringify(answers.slice(1))), false);
    assert.equal(context.isTextAnswerCorrect(question, JSON.stringify(['', ...answers.slice(1)])), false);
    assert.equal(context.isTextAnswerCorrect(question, JSON.stringify([answers[1], answers[0], ...answers.slice(2)])), false);
    assert.equal(context.isTextAnswerCorrect(question, JSON.stringify(answers.map(() => answers[0]))), false);
    for (const invalid of ['', 'null', '{}', '"text"', 'broken json']) {
      assert.equal(context.isTextAnswerCorrect(question, invalid), false);
    }
  }
});

test('shuffling matching options preserves answer relationships and source data', () => {
  const question = context.window.QUESTION_BANK[11];
  const original = JSON.stringify(question);
  const prepared = context.prepareQuestion(question, { shuffleOptions: true });
  assert.notEqual(prepared.matchingOptions, question.matchingOptions);
  assert.deepEqual([...prepared.matchingOptions].sort(), [...question.matchingOptions].sort());
  assert.equal(JSON.stringify(prepared.matchingPairs), JSON.stringify(question.matchingPairs));
  assert.equal(JSON.stringify(question), original);
  assert.equal(context.questionHasValidAnswer(prepared), true);
});

let server;
let browser;
let appUrl;

before(async () => {
  server = startServer({ port: 0, logger: () => {} });
  await once(server, 'listening');
  appUrl = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch({ headless: true });
});

after(async () => {
  await browser?.close();
  server?.close();
});

async function openHome(t, serviceWorkers = 'block') {
  const browserContext = await browser.newContext({ serviceWorkers });
  t.after(() => browserContext.close());
  await browserContext.addInitScript(() => {
    localStorage.setItem('quiz_access_mode_v1', 'single');
  });
  await browserContext.route('https://**/*', route => route.abort());
  const page = await browserContext.newPage();
  page.setDefaultTimeout(10000);
  await page.goto(appUrl);
  await page.locator('.topicCheck').first().waitFor({ state: 'attached' });
  return page;
}

async function startMatching(page) {
  await page.locator('#typeSelect').selectOption('matching');
  await page.locator('#orderSelect').selectOption('sequential');
  await page.locator('#countInput').fill('24');
  await page.evaluate(() => saveSettings({ ...readSettings(), autoNextCorrect: false }));
  await page.reload();
  await page.locator('#restartHomeBtn').click();
  await page.waitForURL('**/practice.html');
  await page.locator('.matching-select').first().waitFor();
}

test('matching practice persists drafts and grades correct, wrong and retry answers', async t => {
  const page = await openHome(t);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const matchingTopic = page.locator('.topicCheck[value="专业外语|||匹配题|||CH1~CH9练习"]');
  assert.equal(await matchingTopic.count(), 1);
  assert.equal(await page.evaluate(() => questions.filter(q => q.type === 'matching').length), 24);
  await startMatching(page);
  assert.equal(await page.evaluate(() => state.pool.length), 24);
  const answers = await page.evaluate(() => state.current.matchingPairs.map(pair => pair.answer));
  const selects = page.locator('.matching-select');
  await selects.first().selectOption(answers[0]);
  await page.reload();
  await selects.first().waitFor();
  assert.equal(await selects.first().inputValue(), answers[0]);
  for (let i = 0; i < answers.length; i++) await selects.nth(i).selectOption(answers[i]);
  await page.locator('#submitBtn').click();
  assert.match(await page.locator('#answerBox').innerText(), /回答正确/);
  assert.equal(await selects.first().isDisabled(), true);
  await page.reload();
  await selects.first().waitFor();
  assert.equal(await selects.first().inputValue(), answers[0]);
  assert.equal(await selects.first().isDisabled(), true);
  assert.match(await page.locator('#answerBox').innerText(), /回答正确/);

  await page.locator('#nextBtn').click();
  const nextAnswers = await page.evaluate(() => state.current.matchingPairs.map(pair => pair.answer));
  for (let i = 0; i < nextAnswers.length; i++) await selects.nth(i).selectOption(nextAnswers[0]);
  await page.locator('#submitBtn').click();
  assert.match(await page.locator('#answerBox').innerText(), /回答错误/);
  assert.ok((await page.evaluate(() => getWrongIds())).includes('professional-english-matching-02'));
  await page.locator('#retryWrongBtn').click();
  assert.equal(await selects.first().inputValue(), '');
  assert.equal(await selects.first().isDisabled(), false);
  for (let i = 0; i < nextAnswers.length; i++) await selects.nth(i).selectOption(nextAnswers[i]);
  await page.locator('#submitBtn').click();
  assert.match(await page.locator('#answerBox').innerText(), /回答正确/);
  assert.ok(!(await page.evaluate(() => getWrongIds())).includes('professional-english-matching-02'));

  await page.evaluate(() => { state.currentIndex = 11; renderQuestion(); });
  assert.equal(await selects.nth(1).locator('option[value="power supply unit"]').count(), 1);
  await selects.nth(1).selectOption('power supply unit');
  for (const width of [1365, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const overflow = await page.locator('.matching-row').evaluateAll(rows => rows.some(row => {
      const bounds = row.getBoundingClientRect();
      return bounds.left < 0 || bounds.right > innerWidth || row.scrollWidth > row.clientWidth + 1;
    }));
    assert.equal(overflow, false, `matching layout overflows at ${width}px`);
  }
  await page.locator('#backHomeBtn').click();
  await page.waitForURL('**/index.html');
  await page.locator('#historyRecordsBtn').click();
  await page.locator('.history-resume').first().click();
  await page.waitForURL('**/practice.html');
  await page.locator('.matching-answer-button').first().waitFor();
  assert.equal(await selects.nth(1).inputValue(), 'power supply unit');
  assert.deepEqual(errors, []);
});

test('matching questions survive editor saves and JSON import', async t => {
  const page = await openHome(t);
  const result = await page.evaluate(() => {
    const original = questions.find(q => q.type === 'matching');
    renderQuestionManager(original.id);
    const overlay = document.querySelector('.admin-manager-overlay');
    const saved = collectAdminQuestionForm(overlay);
    importQuestionsIntoEdits([{ ...saved, id: 'matching-import-regression' }]);
    return {
      type: saved.type, pairs: saved.matchingPairs, options: saved.matchingOptions,
      originalPairs: original.matchingPairs, originalOptions: original.matchingOptions,
      imported: questionById('matching-import-regression')?.type,
    };
  });
  assert.equal(result.type, 'matching');
  assert.deepEqual(result.pairs, result.originalPairs);
  assert.deepEqual(result.options, result.originalOptions);
  assert.equal(result.imported, 'matching');
});

test('matching type counts build a matching pool and review displays all pairs', async t => {
  const page = await openHome(t);
  await page.locator('#useTypeCounts').check();
  await page.locator('#matchingCountInput').fill('3');
  await page.reload();
  assert.equal(await page.locator('#matchingCountInput').inputValue(), '3');
  await page.locator('#restartHomeBtn').click();
  await page.waitForURL('**/practice.html');
  await page.locator('.matching-select').first().waitFor();
  assert.deepEqual(await page.evaluate(() => state.pool.map(q => q.type)), ['matching', 'matching', 'matching']);
  await page.locator('#backHomeBtn').click();
  await page.waitForURL('**/index.html');
  await page.locator('#modeSelect').selectOption('review');
  await page.locator('#typeSelect').selectOption('matching');
  await page.locator('#restartHomeBtn').click();
  await page.waitForURL('**/practice.html');
  await page.locator('.review-matching-list').first().waitFor();
  assert.equal(await page.locator('.review-matching-list').count(), 24);
  assert.equal(await page.locator('.review-matching-list li').count(), 160);
});

test('service worker precaches matching data for offline practice', async t => {
  const page = await openHome(t, 'allow');
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  assert.equal(await page.evaluate(async () => Boolean(await caches.match('questions_professional_english_matching.js?v=1'))), true);
  await page.context().setOffline(true);
  await startMatching(page);
  assert.equal(await page.evaluate(() => state.pool.length), 24);
});

test('matching results identify each correct, wrong and unanswered item after submission and reload', async t => {
  const page = await openHome(t);
  await startMatching(page);
  const answers = await page.evaluate(() => state.current.matchingPairs.map(pair => pair.answer));
  const selects = page.locator('.matching-select');
  await selects.nth(0).selectOption(answers[0]);
  await selects.nth(1).selectOption(answers[0]);
  assert.equal(await page.locator('.matching-feedback:visible').count(), 0);
  assert.equal(await page.locator('#matchingSummary').innerText(), '已选 2 / 10 项');
  await page.locator('#submitBtn').click();
  const verifyFeedback = async () => {
    assert.equal(await page.locator('.matching-row[data-result="correct"]').count(), 1);
    assert.equal(await page.locator('.matching-row[data-result="wrong"]').count(), 1);
    assert.equal(await page.locator('.matching-row[data-result="unanswered"]').count(), 8);
    assert.match(await page.locator('.matching-feedback').nth(0).innerText(), /正确/);
    assert.match(await page.locator('.matching-feedback').nth(1).innerText(), new RegExp(answers[1]));
    assert.match(await page.locator('.matching-feedback').nth(2).innerText(), /未作答/);
    assert.equal(await page.locator('#matchingSummary').innerText(), '正确 1 · 错误 1 · 未答 8');
    assert.match(await page.locator('#answerBox').innerText(), /答对 1 \/ 10 项/);
    assert.equal(await selects.nth(1).getAttribute('aria-invalid'), 'true');
  };
  await verifyFeedback();
  await page.reload();
  await selects.first().waitFor();
  await verifyFeedback();
  await page.locator('#nextBtn').click();
  assert.equal(await page.locator('.matching-row[data-result]').count(), 0);
  await page.evaluate(() => jumpToHistoryQuestion(0));
  await verifyFeedback();
  await page.locator('#retryWrongBtn').click();
  assert.equal(await page.locator('.matching-row[data-result]').count(), 0);
  assert.equal(await page.locator('.matching-feedback:visible').count(), 0);
  assert.equal(await selects.nth(1).getAttribute('aria-invalid'), null);
  assert.equal(await page.locator('#matchingSummary').innerText(), '已选 0 / 10 项');
});

test('viewing matching reference answers labels items without grading them', async t => {
  const page = await openHome(t);
  await startMatching(page);
  await page.locator('#showBtn').click();
  assert.equal(await page.locator('.matching-row[data-result="reference"]').count(), 10);
  assert.equal(await page.locator('.matching-row[data-result="wrong"]').count(), 0);
  assert.match(await page.locator('#matchingSummary').innerText(), /参考答案/);
  assert.match(await page.locator('#answerBox').innerText(), /已查看答案/);
  assert.equal(await page.evaluate(() => state.wrong), 0);
  await page.reload();
  await page.locator('.matching-select').first().waitFor();
  assert.equal(await page.locator('.matching-row[data-result="reference"]').count(), 10);
});

test('correct matching submissions remain visible when automatic next-question is enabled', async t => {
  const page = await openHome(t);
  await startMatching(page);
  await page.evaluate(() => { state.settings.autoNextCorrect = true; });
  const answers = await page.evaluate(() => state.current.matchingPairs.map(pair => pair.answer));
  for (let index = 0; index < answers.length; index++) {
    await page.locator('.matching-select').nth(index).selectOption(answers[index]);
  }
  await page.locator('#submitBtn').click();
  assert.equal(await page.locator('.matching-row[data-result="correct"]').count(), 10);
  assert.equal(await page.evaluate(() => state.autoTimer), null);
  assert.equal(await page.evaluate(() => state.currentIndex), 0);
  assert.ok(await page.locator('#nextBtn').isVisible());
});

test('phone and tablet option picker supports selecting, clearing, cancellation and draft restore', async t => {
  const page = await openHome(t);
  await startMatching(page);
  const answers = await page.evaluate(() => state.current.matchingPairs.map(pair => pair.answer));
  const button = page.locator('.matching-answer-button').first();
  const picker = page.locator('#matchingOptionsDialog');
  for (const width of [320, 390, 768]) {
    await page.setViewportSize({ width, height: 844 });
    assert.equal(await page.locator('.matching-select').first().isVisible(), false);
    await button.click();
    const bounds = await picker.boundingBox();
    assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width);
    assert.ok(bounds.y >= 0 && bounds.y + bounds.height <= 844);
    assert.ok(await picker.getByText(answers[0], { exact: true }).isVisible());
    await picker.getByRole('button', { name: answers[0], exact: true }).click();
    await picker.waitFor({ state: 'detached' });
    assert.equal(await button.locator('.matching-answer-value').innerText(), answers[0]);
    assert.equal(await page.locator('.matching-feedback:visible').count(), 0);
    await page.reload();
    await button.waitFor();
    assert.equal(await button.locator('.matching-answer-value').innerText(), answers[0]);
    await button.click();
    await picker.getByRole('button', { name: '清空本项', exact: true }).click();
    assert.equal(await page.locator('.matching-select').first().inputValue(), '');
    await button.click();
    await picker.getByRole('button', { name: '关闭术语选择', exact: true }).click();
    await picker.waitFor({ state: 'detached' });
    assert.equal(await page.locator('#matchingSummary').innerText(), '已选 0 / 10 项');
    await button.click();
    await page.keyboard.press('Escape');
    await picker.waitFor({ state: 'detached' });
    const overflow = await page.locator('.matching-row').evaluateAll(rows => rows.some(row => row.scrollWidth > row.clientWidth + 1));
    assert.equal(overflow, false, `matching layout overflows at ${width}px`);
  }
  await button.click();
  await picker.getByRole('button', { name: answers[0], exact: true }).click();
  await page.locator('.matching-answer-button').nth(1).click();
  await picker.getByRole('button', { name: answers[0], exact: true }).click();
  await page.locator('#submitBtn').click();
  assert.equal(await page.locator('.matching-row[data-result="correct"]').count(), 1);
  assert.equal(await page.locator('.matching-row[data-result="wrong"]').count(), 1);
  assert.match(await page.locator('.matching-feedback').nth(1).innerText(), new RegExp(answers[1]));
  assert.equal(await button.isDisabled(), true);
  assert.ok((await page.locator('#matchingSummary').boundingBox()).y >= 0);
  const firstRow = await page.locator('.matching-row').first().boundingBox();
  assert.ok(firstRow.y > 0 && firstRow.y < 150);
});

test('matching AI grading also locks selections and displays individual results', async t => {
  const page = await openHome(t);
  await startMatching(page);
  const answer = await page.evaluate(() => state.current.matchingPairs[0].answer);
  await page.locator('.matching-select').first().selectOption(answer);
  await page.evaluate(() => applyAiTextJudgement(state.current, currentTextAnswer(), '核对后有遗漏。[[AI_JUDGE:错误]]'));
  assert.equal(await page.locator('.matching-row[data-result="correct"]').count(), 1);
  assert.equal(await page.locator('.matching-row[data-result="unanswered"]').count(), 9);
  assert.equal(await page.locator('.matching-select').first().isDisabled(), true);
});
