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
  appUrl = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true });
});

after(async () => {
  await browser?.close();
  server?.close();
});

async function openFillQuestion(t, questions, width = 1365) {
  const context = await browser.newContext({
    serviceWorkers: 'block',
    viewport: { width, height: 900 },
  });
  t.after(() => context.close());
  await context.addInitScript(() => localStorage.setItem('quiz_access_mode_v1', 'single'));
  await context.route('https://**/*', route => route.abort());

  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  await page.goto(appUrl);
  await page.locator('.topicCheck').first().waitFor({ state: 'attached' });
  const topicKey = await page.evaluate(async questions => {
    importQuestionsIntoEdits(questions);
    const firstQuestion = questionById(questions[0].id);
    const topicKey = questionPathKey(firstQuestion);
    saveSettings({
      ...readSettings(),
      mode: 'practice',
      type: 'fill',
      order: 'sequential',
      count: questions.length,
      autoNextCorrect: false,
      topics: [topicKey],
    });
    return topicKey;
  }, questions);

  await page.evaluate(async topicKey => {
    await goPractice({ restart: true, topics: [topicKey] });
  }, topicKey);
  await page.waitForURL('**/practice.html');
  await page.locator('#fillAnswerInput, .fill-blank-input').first().waitFor({ state: 'visible' });
  return page;
}

const fillQuestion = (id, number, answer) => ({
  id,
  course: '快捷键测试',
  topic: '填空键盘测试',
  subtopic: '浏览器测试',
  number,
  type: 'fill',
  text: `填空键盘测试 ${number}`,
  answer,
  options: [],
});

test('answer fields disable browser history suggestions and spelling assistance', async t => {
  for (const answer of ['internet', 'first blank\nsecond blank']) {
    const page = await openFillQuestion(t, [fillQuestion('fill-no-suggestions', 1, answer)]);
    const fields = page.locator('#fillAnswerInput, #shortAnswerInput, .fill-blank-input');
    for (const field of await fields.all()) {
      assert.equal(await field.getAttribute('autocomplete'), 'off');
      assert.equal(await field.getAttribute('spellcheck'), 'false');
      assert.equal(await field.getAttribute('autocorrect'), 'off');
      assert.equal(await field.getAttribute('autocapitalize'), 'off');
    }
  }
});

test('space focuses a single fill answer and preserves spaces while typing an English answer', async t => {
  const page = await openFillQuestion(t, [fillQuestion('fill-space-single', 1, 'power supply unit')]);
  const input = page.locator('#fillAnswerInput');
  await page.locator('#questionText').click();
  await page.keyboard.press('Space');
  assert.equal(await input.evaluate(element => element === document.activeElement), true);
  assert.equal(await page.evaluate(() => state.checked), false);
  assert.equal(await page.locator('#answerBox').isVisible(), false);

  await input.pressSequentially('power supply');
  await input.press('Space');
  await input.pressSequentially('unit');
  assert.equal(await input.inputValue(), 'power supply unit');
  await input.press('Enter');
  assert.equal(await page.evaluate(() => state.checked), true);
  assert.match(await page.locator('#answerBox').innerText(), /回答正确/);
});

test('space focuses the next unanswered blank and Enter advances between blanks', async t => {
  const page = await openFillQuestion(t, [fillQuestion('fill-space-multiple', 1, 'first blank\nsecond blank')], 768);
  const inputs = page.locator('.fill-blank-input');
  await page.locator('#questionText').click();
  await page.keyboard.press('Space');
  assert.equal(await inputs.first().evaluate(element => element === document.activeElement), true);
  await inputs.first().pressSequentially('first blank');
  await inputs.first().press('Enter');
  assert.equal(await inputs.nth(1).evaluate(element => element === document.activeElement), true);
  assert.equal(await page.evaluate(() => state.checked), false);

  await inputs.nth(1).pressSequentially('second blank');
  await inputs.nth(1).press('Enter');
  assert.equal(await page.evaluate(() => state.checked), true);
  assert.match(await page.locator('#answerBox').innerText(), /回答正确/);
});

test('space after a fill result still advances to the next question', async t => {
  const page = await openFillQuestion(t, [
    fillQuestion('fill-space-next-first', 1, 'first'),
    fillQuestion('fill-space-next-second', 2, 'second'),
  ], 390);
  const input = page.locator('#fillAnswerInput');
  await input.fill('first');
  await input.press('Enter');
  assert.equal(await page.evaluate(() => state.checked), true);
  const beforeSpace = await page.evaluate(() => ({
    index: state.currentIndex,
    nextId: state.pool[state.currentIndex + 1].id,
    checked: state.checked,
    mode: state.settings.mode,
    type: state.current.type,
    focused: document.activeElement.tagName,
  }));
  await page.keyboard.press('Space');
  assert.equal(await page.evaluate(() => state.current.id), beforeSpace.nextId);
  assert.equal(await page.evaluate(() => state.currentIndex), beforeSpace.index + 1);
  assert.equal(await page.evaluate(() => state.checked), false);
  assert.equal(await page.locator('#fillAnswerInput').evaluate(element => element === document.activeElement), false);
});
