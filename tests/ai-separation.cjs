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

test('default shared proxy uses DeepSeek and discards a grade after question navigation', async t => {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  t.after(() => context.close());
  await context.addInitScript(() => localStorage.setItem('quiz_access_mode_v1', 'single'));
  await context.route('https://**/*', route => route.abort());
  let releaseResponse;
  const responseReady = new Promise(resolve => { releaseResponse = resolve; });
  let requestedBody;
  await context.route('**/api/ai-chat', async route => {
    requestedBody = route.request().postDataJSON();
    await responseReady;
    await route.fulfill({
      status: 200,
      contentType: 'text/event-stream',
      body: 'data: ' + JSON.stringify({ choices: [{ delta: { content: '符合要点。[[AI_JUDGE:正确]]' } }] }) + '\n\ndata: [DONE]\n\n',
    });
  });

  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  await page.goto(appUrl);
  await page.locator('.topicCheck').first().waitFor({ state: 'attached' });
  await page.locator('#typeSelect').selectOption('short');
  await page.locator('#countInput').fill('2');
  await page.evaluate(async () => {
    const question = questions.find(item => item.course === 'Linux操作系统' && item.type === 'short')
      || questions.find(item => item.type === 'short');
    const topic = [questionCourse(question), questionTopic(question), question.subtopic || ''].join('|||');
    await goPractice({ restart: true, topics: [topic] });
  });
  await page.waitForURL('**/practice.html');
  await page.locator('#shortAnswerInput').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#localAiJudgeBtn').isVisible(), true);
  assert.equal(await page.evaluate(() => normalizeAiEndpoint(`${SUPABASE_URL}/functions/v1/ai-chat`)),
    'https://mcesiailoesdmrugfijo.supabase.co/functions/v1/ai-chat');
  await page.locator('#shortAnswerInput').fill('测试作答');
  const requestPromise = page.waitForRequest('**/api/ai-chat');
  await page.locator('#localAiJudgeBtn').click();
  await requestPromise;
  assert.equal(requestedBody.model, 'deepseek-flash');
  assert.equal(requestedBody.stream, true);
  assert.ok(requestedBody.max_tokens > 0);
  assert.equal(requestedBody.options, undefined);
  await page.evaluate(() => jumpToHistoryQuestion(1));
  assert.equal(await page.locator('#localAiJudgeBtn').isVisible(), true);
  assert.equal(await page.locator('#localAiJudgeBtn').isEnabled(), true);
  const responsePromise = page.waitForResponse('**/api/ai-chat');
  releaseResponse();
  const response = await responsePromise;
  await response.finished();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await page.evaluate(() => state.checked), false);
  assert.equal(await page.evaluate(() => state.history.length), 0);
  assert.equal(await page.locator('#answerBox').isVisible(), false);

  await page.locator('#shortAnswerInput').fill('本题作答');
  await page.locator('#localAiJudgeBtn').click();
  await page.getByText('判题完成。').waitFor();
  assert.equal(await page.evaluate(() => state.history[0].roundIndex), 1);
  assert.equal(await page.evaluate(() => state.history[0].result), 'right');
});

test('practice answers questions without judging, changing grades, or sharing the judging context', async t => {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  t.after(() => context.close());
  await context.addInitScript(() => {
    localStorage.setItem('quiz_access_mode_v1', 'single');
    localStorage.setItem('quiz_public_ai_endpoint_v1', 'http://127.0.0.1:11434/api/chat');
    localStorage.setItem('quiz_public_ai_model_v1', 'violet:latest');
  });
  await context.route('https://**/*', route => route.abort());
  const apiMessages = [];
  await context.route('http://127.0.0.1:11434/api/chat', async route => {
    const request = route.request().postDataJSON();
    apiMessages.push(request.messages);
    const response = apiMessages.length === 2
      ? '[[AI_JUDGE:正确]] 作答符合参考要点。'
      : '知识点解释 [[AI_JUDGE:错误]] [[EDIT_ANSWER:D]]';
    await route.fulfill({
      status: 200,
      contentType: 'application/x-ndjson',
      body: JSON.stringify({ response }) + '\n',
    });
  });

  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  await page.goto(appUrl);
  await page.locator('.topicCheck').first().waitFor({ state: 'attached' });

  const topic = await page.evaluate(() => {
    const question = questions.find(item => item.type === 'short');
    if (!question) throw new Error('No short-answer questions in question bank');
    return [questionCourse(question), questionTopic(question), question.subtopic || ''].join('|||');
  });
  await page.locator('#typeSelect').selectOption('short');
  await page.locator('#countInput').fill('2');
  await page.evaluate(async selectedTopic => {
    await goPractice({ restart: true, topics: [selectedTopic] });
  }, topic);
  await page.waitForURL('**/practice.html');
  await page.locator('#shortAnswerInput').waitFor({ state: 'visible' });

  const answer = 'AI judge only answer sentinel';
  const metaBefore = await page.evaluate(() => ({
    id: state.current.id,
    answer: state.current.answer,
    checked: state.checked,
    historyLength: state.history.length,
  }));
  await page.getByRole('button', { name: 'AI 答疑' }).click();
  const discussionPanel = page.getByRole('region', { name: 'AI 答疑' });
  await discussionPanel.locator('#localAiQuestionInput').fill('请解释这题的核心知识点');
  await discussionPanel.getByRole('button', { name: '发送' }).click();
  await discussionPanel.getByText('知识点解释', { exact: false }).waitFor();

  assert.equal(apiMessages.length, 1);
  assert.ok(apiMessages[0][0].content.length < 100);
  assert.doesNotMatch(apiMessages[0][0].content, /EDIT_ANSWER|AI_JUDGE/);
  assert.ok(!JSON.stringify(apiMessages[0]).includes(answer));
  assert.match(JSON.stringify(apiMessages[0]), /我的作答：[\s\S]*未作答/);
  assert.match(JSON.stringify(apiMessages[0]), /本题状态：[\s\S]*尚未提交，未判分/);
  const afterDiscussion = await page.evaluate(() => ({
    checked: state.checked,
    historyLength: state.history.length,
    questionAnswer: questions.find(question => question.id === state.current.id).answer,
    discussionMessages: localAiChat.discussionMessages.length,
  }));
  assert.equal(afterDiscussion.checked, metaBefore.checked);
  assert.equal(afterDiscussion.historyLength, metaBefore.historyLength);
  assert.equal(afterDiscussion.questionAnswer, metaBefore.answer);
  assert.equal(afterDiscussion.discussionMessages, 3);

  await page.locator('#shortAnswerInput').fill(answer);
  await page.locator('#localAiJudgeBtn').click();
  await page.getByText('判题完成。').waitFor();
  assert.ok(JSON.stringify(apiMessages[1]).includes(answer));
  assert.ok(apiMessages[1][0].content.length < 250);
  assert.ok(apiMessages[1][2].content.length < 250);
  assert.match(apiMessages[1][2].content, /AI_JUDGE/);
  assert.equal(await page.locator('#answerBox').isVisible(), true);
  assert.match(await page.locator('#answerBox').innerText(), /AI 判定正确/);
  assert.equal(await page.locator('#localAiJudgeBtn').isVisible(), false);
  const afterJudging = await page.evaluate(() => ({
    checked: state.checked,
    result: state.history.find(record => record.roundIndex === state.currentIndex)?.result,
    discussionMessages: localAiChat.discussionMessages.length,
  }));
  assert.equal(afterJudging.checked, true);
  assert.equal(afterJudging.result, 'right');
  assert.equal(afterJudging.discussionMessages, 3);

  await discussionPanel.locator('#localAiQuestionInput').fill('再解释一下核心知识点');
  await discussionPanel.getByRole('button', { name: '发送' }).click();
  await page.waitForFunction(() => localAiChat.discussionMessages.length === 5);
  assert.equal(apiMessages.length, 3);
  assert.ok(JSON.stringify(apiMessages[2]).includes(answer));
  assert.match(JSON.stringify(apiMessages[2]), /本题状态：[\s\S]*已判对/);
  assert.equal(await page.evaluate(() => state.history.find(record => record.roundIndex === state.currentIndex).result), 'right');
  assert.equal(await page.evaluate(() => localAiChat.discussionMessages.length), 5);

  await page.locator('#nextBtn').click();
  assert.equal(await page.locator('#localAiJudgeBtn').isVisible(), true);
  await page.locator('#shortAnswerInput').fill('测试错误答案');
  await page.locator('#localAiJudgeBtn').click();
  await page.getByText('判题完成。').waitFor();
  assert.equal(await page.locator('#localAiJudgeBtn').isVisible(), false);
  await page.locator('#retryWrongBtn').click();
  assert.equal(await page.locator('#localAiJudgeBtn').isVisible(), true);
  assert.equal(await page.locator('#shortAnswerInput').isEnabled(), true);
});
