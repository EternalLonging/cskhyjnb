// local-ai.js - 本机 Ollama 题目解析

const localAiChat = {
  questionId: null,
  discussionMessages: [],
  imageUrls: [],
  images: [],
  imagesLoaded: false
};
const LOCAL_AI_THINK_STORAGE = 'quiz_local_ai_deep_think_v1';
const LOCAL_AI_FAST_LIMIT = 1400;
const LOCAL_AI_DEEP_LIMIT = 3000;
let localAiDeepThink = localStorage.getItem(LOCAL_AI_THINK_STORAGE) === '1';
const localAiHomeChat = {
  messages: []
};

function plainTextForLocalAi(text) {
  const box = document.createElement('div');
  box.innerHTML = renderMarkdown(String(text || ''));
  return (box.textContent || box.innerText || '').trim();
}

function buildLocalAiQuestionContext(q) {
  const options = isChoiceType(q.type)
    ? (q.options || []).map(o => `${o.label}. ${plainTextForLocalAi(o.text)}`).join('\n')
    : '无选项';
  const answerLabel = isChoiceType(q.type) ? '正确答案' : '参考答案';
  return [
    `题型：${renderTypeName(q.type)}`,
    `专题：${q.topic || ''}`,
    `题干：${plainTextForLocalAi(q.text)}`,
    ...(q.type === 'matching' ? [
      `待匹配定义：\n${q.matchingPairs.map((pair, index) => `${index + 1}. ${plainTextForLocalAi(pair.prompt)}`).join('\n')}`,
      `可选术语：${q.matchingOptions.join('、')}`,
    ] : [`选项：\n${options}`]),
    `${answerLabel}：${plainTextForLocalAi(answerText(q))}`,
    '如果随消息附带了图片，请结合图片内容回答。'
  ].join('\n');
}

function buildLocalAiDiscussionContext(q) {
  const record = typeof historyRecordForIndex === 'function' ? historyRecordForIndex(state.currentIndex) : null;
  let userAnswer = '未作答';
  if (isChoiceType(q.type)) {
    const selected = [...(state.selected || [])].sort();
    if (selected.length) {
      userAnswer = selected.map(label => {
        const option = q.options.find(item => item.label === label);
        return option ? `${label}. ${plainTextForLocalAi(option.text)}` : label;
      }).join('\n');
    }
  } else {
    userAnswer = currentTextAnswer() || '未作答';
  }

  let result = '尚未判分';
  if (record?.result === 'right') result = '已判对';
  else if (record?.result === 'wrong') result = '已判错';
  else if (record?.result === 'show') result = '已看答案，未判分';

  return [
    buildLocalAiQuestionContext(q),
    `我的作答：\n${userAnswer}`,
    `本题状态：${state.checked ? result : '尚未提交，未判分'}`
  ].join('\n\n');
}

function localAiSiteRuleMessage() {
  return {
    role: 'user',
    content: [
      '只根据当前题目参考答案判分，语义正确即可，不要求逐字一致。',
      '填空题逐空核对，简答题看是否涵盖关键要点。',
      '简短、自然地说明理由，保持你原有的语气。',
      '回复末尾必须输出且只输出一个标记：[[AI_JUDGE:正确]]、[[AI_JUDGE:部分正确]] 或 [[AI_JUDGE:错误]]。',
    ].join('\n')
  };
}

function localAiManualContextMessage(question) {
  if (typeof shouldUseSiteManualForAi !== 'function' || typeof siteManualForAi !== 'function') return null;
  if (!shouldUseSiteManualForAi(question)) return null;
  return { role: 'user', content: siteManualForAi() };
}

function localAiRequestOptions() {
  return {
    temperature: localAiDeepThink ? 0.35 : 0.2,
    top_p: localAiDeepThink ? 0.9 : 0.8,
    num_predict: localAiDeepThink ? LOCAL_AI_DEEP_LIMIT : LOCAL_AI_FAST_LIMIT
  };
}

function isPublicAiMode() {
  const ep = String(PUBLIC_AI_ENDPOINT || '').trim();
  if (!ep) return false;
  // 只有 Ollama 原生端点使用 Ollama 请求格式，本地共享代理仍是 OpenAI 兼容格式。
  if (/^(https?:\/\/)?(127\.0\.0\.1|localhost)(:\d+)?\/api\/chat$/i.test(ep)) return false;
  return true;
}

function localAiRequestBody(messages) {
  if (isPublicAiMode()) {
    // OpenAI 兼容格式（DeepSeek、OpenAI 等）
    return {
      model: LOCAL_AI_MODEL,
      stream: true,
      temperature: localAiDeepThink ? 0.35 : 0.2,
      top_p: localAiDeepThink ? 0.9 : 0.8,
      max_tokens: localAiDeepThink ? LOCAL_AI_DEEP_LIMIT : LOCAL_AI_FAST_LIMIT,
      messages,
    };
  }
  // Ollama 原生格式
  return {
    model: LOCAL_AI_MODEL,
    stream: true,
    think: localAiDeepThink,
    keep_alive: '10m',
    options: localAiRequestOptions(),
    messages,
  };
}

async function askLocalOllamaMessagesStream(messages, onText) {
  const headers = { 'Content-Type': 'application/json' };
  if (PUBLIC_AI_ENDPOINT.startsWith(`${SUPABASE_URL}/functions/`)) {
    headers.apikey = SUPABASE_KEY;
  }
  if (PUBLIC_AI_TOKEN) headers.Authorization = `Bearer ${PUBLIC_AI_TOKEN}`;
  const res = await fetch(AI_CHAT_ENDPOINT, {
    method: 'POST',
    headers,
    body: JSON.stringify(localAiRequestBody(messages))
  });

  if (!res.ok) {
    let data = {};
    try { data = await res.json(); } catch (_) {}
    const detail = data.error
      ? (typeof data.error === 'string' ? data.error : (data.error.message || JSON.stringify(data.error)))
      : '';
    throw new Error(`AI 服务返回 ${res.status}${detail ? '：' + detail : ''}`);
  }
  if (!res.body) {
    const data = await res.json();
    // OpenAI 格式: choices[0].message.content；Ollama 格式: message.content
    const text = cleanLocalAiResponse(
      data.choices?.[0]?.message?.content
      || data.message?.content
      || data.response
      || ''
    );
    onText(text);
    return text;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || '';
    for (const line of lines) {
      let trimmed = line.trim();
      if (!trimmed) continue;
      // OpenAI SSE 格式：去掉 "data: " 前缀
      if (trimmed.startsWith('data: ')) trimmed = trimmed.slice(6);
      if (trimmed === '[DONE]') continue;
      let data;
      try { data = JSON.parse(trimmed); } catch (_) { continue; }
      // OpenAI: choices[0].delta.content；Ollama: message.content
      const chunk = data.choices?.[0]?.delta?.content || data.message?.content || data.response || '';
      if (chunk) {
        fullText += chunk;
        onText(cleanLocalAiResponse(fullText));
      }
      if (data.done || data.choices?.[0]?.finish_reason) {
        const cleaned = cleanLocalAiResponse(fullText);
        onText(cleaned);
        return cleaned;
      }
    }
  }
  const cleaned = cleanLocalAiResponse(fullText);
  onText(cleaned);
  return cleaned;
}

function cleanLocalAiResponse(text) {
  return stripLocalAiEmoji(String(text || '')
    .replace(/<think>[\s\S]*?(<\/think>|$)/gi, '')
    .trim());
}

function displayLocalAiResponse(text) {
  return String(text || '')
    .replace(/\[\[AI_JUDGE\s*:\s*(正确|部分正确|错误)\]\]/g, '')
    .replace(/\[\[AI_BAN_MINUTES(?::[^\]]*)?\]\]/g, '')
    .replace(/\[\[AI_BAN(?::[^\]]*)?\]\]/g, '')
    .trim();
}

function parseLocalAiBan(text) {
  const raw = String(text || '');
  const minuteMatch = raw.match(/\[\[AI_BAN_MINUTES(?::([^\]]{0,160}))?\]\]/);
  if (minuteMatch) {
    const payload = String(minuteMatch[1] || '').trim();
    const parts = payload.split(':');
    const minutes = Math.max(1, Math.min(1440, Math.ceil(Number(parts[0]) || 1)));
    const reason = parts.slice(1).join(':') || 'AI 临时封禁';
    return { minutes, reason: String(reason).trim() };
  }
  const m = raw.match(/\[\[AI_BAN(?::([^\]]{0,160}))?\]\]/);
  if (!m) return null;
  const payload = String(m[1] || '').trim();
  const parts = payload.split(':');
  const maybeDays = (parts[0] || '').trim();
  const hasDays = /^\d+(\.\d+)?$/.test(maybeDays);
  const days = hasDays ? Math.max(1, Math.min(3650, Math.ceil(Number(maybeDays)))) : null;
  const reason = hasDays ? parts.slice(1).join(':') : payload;
  return { days, reason: String(reason).trim() };
}

function handleLocalAiBanSignal(text) {
  const banInfo = parseLocalAiBan(text);
  if (!banInfo || typeof banCurrentUserByAi !== 'function') return false;
  banCurrentUserByAi(banInfo);
  return true;
}

function stripLocalAiEmoji(text) {
  return String(text || '')
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]\uFE0F?/gu, '')
    .replace(/[\uFE0F\u200D]/g, '');
}

function extractLocalAiImageUrlsFromText(text) {
  const raw = String(text || '');
  const urls = [];
  const mdRe = /!\[[^\]]*]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  const htmlRe = /<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi;
  let m;
  while ((m = mdRe.exec(raw))) urls.push(m[1]);
  while ((m = htmlRe.exec(raw))) urls.push(m[1]);
  return urls;
}

function resolveLocalAiImageUrl(src) {
  const value = String(src || '').trim();
  if (!value) return '';
  if (/^data:image\//i.test(value)) return value;
  try {
    return new URL(value, window.location.href).href;
  } catch (_) {
    return '';
  }
}

function collectLocalAiImageUrls(q) {
  if (!q) return [];
  const parts = [
    q.text,
    q.reference,
    ...(q.options || []).map(o => o.text)
  ];
  const seen = new Set();
  const urls = [];
  parts.forEach(part => {
    extractLocalAiImageUrlsFromText(part).forEach(src => {
      const url = resolveLocalAiImageUrl(src);
      if (url && !seen.has(url)) {
        seen.add(url);
        urls.push(url);
      }
    });
  });
  return urls.slice(0, 4);
}

function imageUrlToPngBase64(url) {
  return new Promise((resolve, reject) => {
    if (/^data:image\//i.test(url)) {
      const comma = url.indexOf(',');
      if (comma >= 0) return resolve(url.slice(comma + 1));
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const maxSide = 1280;
        const scale = Math.min(1, maxSide / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round((img.naturalWidth || img.width) * scale));
        canvas.height = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/png').split(',')[1]);
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => reject(new Error(`图片读取失败：${url}`));
    img.src = url;
  });
}

async function ensureLocalAiImagesForCurrentQuestion() {
  const q = state.current;
  if (!q) return [];
  ensureLocalAiChatForCurrentQuestion();
  if (localAiChat.imagesLoaded) return localAiChat.images;
  const messages = localAiChat.discussionMessages;
  const imageUrls = collectLocalAiImageUrls(q);
  const images = [];
  for (const url of imageUrls) {
    try {
      images.push(await imageUrlToPngBase64(url));
    } catch (err) {
      console.warn(err);
    }
  }
  if (localAiChat.discussionMessages === messages) {
    localAiChat.imageUrls = imageUrls;
    localAiChat.images = images;
    localAiChat.imagesLoaded = true;
  }
  return images;
}

function ensureLocalAiChatForCurrentQuestion() {
  const q = state.current;
  if (!q) return;
  if (localAiChat.questionId === q.id) return;
  localAiChat.questionId = q.id;
  localAiChat.discussionMessages = [
    {
      role: 'user',
      content: `下面是当前题目的上下文，只用于答疑和解释：\n${buildLocalAiQuestionContext(q)}`
    }
  ];
  localAiChat.imageUrls = [];
  localAiChat.images = [];
  localAiChat.imagesLoaded = false;
  const output = $('localAiOutput');
  const input = $('localAiQuestionInput');
  const askBtn = $('localAiAskBtn');
  if (output) output.replaceChildren();
  if (input) input.value = '';
  if (askBtn) askBtn.disabled = false;
}

function localAiDiscussionRuleMessage() {
  return {
    role: 'user',
    content: [
      '参考我的作答和本题状态，简短解释问题；不要另行判分、改成绩或输出程序标记。',
    ].join('\n')
  };
}

function appendLocalAiMessage(role, text) {
  return appendLocalAiMessageTo($('localAiOutput'), role, text);
}

function scrollLocalAiOutput(output) {
  if (output) output.scrollTop = output.scrollHeight;
}

function setLocalAiMessageText(div, role, text) {
  if (!div) return;
  div.innerHTML = `<b>${role === 'user' ? '我' : '<img src="assets/local-ai-character.jpg" style="width:20px;height:20px;border-radius:50%;vertical-align:middle;object-fit:cover;" alt="" />'}</b>${renderMarkdown(text)}`;
  scrollLocalAiOutput(div.parentElement);
}

function appendLocalAiMessageTo(output, role, text) {
  if (!output) return null;
  const div = document.createElement('div');
  div.className = `local-ai-message ${role}`;
  div.innerHTML = `<b>${role === 'user' ? '我' : '<img src="assets/local-ai-character.jpg" style="width:20px;height:20px;border-radius:50%;vertical-align:middle;object-fit:cover;" alt="" />'}</b>${renderMarkdown(text)}`;
  output.appendChild(div);
  scrollLocalAiOutput(output);
  return div;
}

function syncLocalAiThinkButton() {
  [$('localAiThinkBtn'), $('homeAiThinkBtn')].forEach(btn => {
    if (!btn) return;
    btn.classList.toggle('active', localAiDeepThink);
    btn.textContent = localAiDeepThink ? '深度思考：开' : '深度思考：关';
  });
}

function toggleLocalAiThinking() {
  localAiDeepThink = !localAiDeepThink;
  localStorage.setItem(LOCAL_AI_THINK_STORAGE, localAiDeepThink ? '1' : '0');
  syncLocalAiThinkButton();
  const output = $('localAiOutput');
  const panel = $('localAiPanel');
  if (output && panel && !panel.classList.contains('hidden')) {
    const tip = localAiDeepThink ? '已开启深度思考，回答会更慢但更细。' : '已关闭深度思考，恢复快速短答。';
    appendLocalAiMessage('assistant', tip);
  }
  const homeOutput = $('homeAiOutput');
  if (homeOutput) {
    const tip = localAiDeepThink ? '已开启深度思考，回答会更慢但更细。' : '已关闭深度思考，恢复快速短答。';
    appendLocalAiMessageTo(homeOutput, 'assistant', tip);
  }
}

function resetLocalAiPanel() {
  setLocalAiQuestionPanelVisible(false);
  const output = $('localAiOutput');
  if (output) output.innerHTML = '';
  if ($('localAiQuestionInput')) $('localAiQuestionInput').value = '';
  const askBtn = $('localAiAskBtn');
  if (askBtn) askBtn.disabled = false;
  syncLocalAiThinkButton();
  localAiChat.questionId = null;
  localAiChat.discussionMessages = [];
  localAiChat.imageUrls = [];
  localAiChat.images = [];
  localAiChat.imagesLoaded = false;
}

function clearQuestionLocalAiContext() {
  localAiChat.questionId = null;
  ensureLocalAiChatForCurrentQuestion();
  const output = $('localAiOutput');
  if (output) output.innerHTML = '<div class="local-ai-hint">已清空当前题目的 AI 上下文。可以重新提问。</div>';
}

function setLocalAiQuestionPanelVisible(visible) {
  $('localAiPanel')?.classList.toggle('hidden', !visible);
  $('localAiBtn')?.setAttribute('aria-expanded', String(visible));
}

function closeLocalAiQuestionPanel() {
  const panel = $('localAiPanel');
  const docked = panel && getComputedStyle(panel).position === 'sticky';
  setLocalAiQuestionPanelVisible(false);
  $('localAiBtn')?.focus({ preventScroll: docked });
}

function refreshLocalAiQuestionPanel() {
  const q = state.current;
  const panel = $('localAiPanel');
  const output = $('localAiOutput');
  if (!q || !panel || panel.classList.contains('hidden') || !output) return;

  ensureLocalAiChatForCurrentQuestion();
  syncLocalAiThinkButton();
  if (!output.innerHTML.trim()) {
    const imageCount = collectLocalAiImageUrls(q).length;
    output.innerHTML = `<div class="local-ai-hint">围绕当前题目直接提问即可，按 Ctrl+Enter 可发送。${imageCount ? `检测到 ${imageCount} 张题图，会自动随问题发送；需要使用支持图片的 Ollama 模型。` : ''}</div>`;
  }
}

function toggleLocalAiQuestionPanel() {
  const panel = $('localAiPanel');
  if (!panel || !state.current || $('questionCard')?.classList.contains('hidden')) return;
  if (!panel.classList.contains('hidden')) {
    closeLocalAiQuestionPanel();
    return;
  }
  setLocalAiQuestionPanelVisible(true);
  refreshLocalAiQuestionPanel();
  $('localAiQuestionInput')?.focus({ preventScroll: true });
  if (getComputedStyle(panel).position !== 'sticky') panel.scrollIntoView({ block: 'nearest' });
}

async function askLocalAiFollowup() {
  const q = state.current;
  const panel = $('localAiPanel');
  const output = $('localAiOutput');
  const input = $('localAiQuestionInput');
  const askBtn = $('localAiAskBtn');
  if (!q || !panel || panel.classList.contains('hidden') || !output || !input || !askBtn || askBtn.disabled) return;

  ensureLocalAiChatForCurrentQuestion();
  const question = input.value.trim();
  if (!question) return;

  const messages = localAiChat.discussionMessages;
  const isCurrentChat = () => localAiChat.discussionMessages === messages && state.current?.id === q.id;
  messages[0] = {
    role: 'user',
    content: `下面是当前题目和作答上下文，仅用于答疑：\n${buildLocalAiDiscussionContext(q)}`
  };
  input.value = '';
  if (output.querySelector('.local-ai-hint')) output.innerHTML = '';
  appendLocalAiMessage('user', question);
  messages.push({ role: 'user', content: question });

  const loading = document.createElement('div');
  loading.className = 'local-ai-loading';
  loading.textContent = 'AI 正在回答...';
  output.appendChild(loading);
  scrollLocalAiOutput(output);
  if (document.activeElement === askBtn) input.focus({ preventScroll: true });
  askBtn.disabled = true;

  try {
    const images = await ensureLocalAiImagesForCurrentQuestion();
    if (!isCurrentChat()) return;
    if (images.length) loading.textContent = `AI 正在结合 ${images.length} 张题图回答...`;
    const context = { ...messages[0] };
    if (images.length) context.images = images;
    const recent = messages.slice(1).slice(-7);
    const manualContext = localAiManualContextMessage(question);
    const manualMessages = manualContext ? [manualContext] : [];
    const messageDiv = document.createElement('div');
    messageDiv.className = 'local-ai-message assistant';
    output.appendChild(messageDiv);
    const text = await askLocalOllamaMessagesStream([localAiDiscussionRuleMessage(), ...manualMessages, context, ...recent], (partial) => {
      if (isCurrentChat()) setLocalAiMessageText(messageDiv, 'assistant', displayLocalAiResponse(partial) || '...');
    });
    if (!isCurrentChat()) return;
    messages.push({ role: 'assistant', content: text });
    setLocalAiMessageText(messageDiv, 'assistant', displayLocalAiResponse(text) || '本机 AI 没有返回内容。');
  } catch (err) {
    if (isCurrentChat()) {
      const hint = localAiChat.imageUrls.length ? '。这道题含图片，请检查模型是否支持图片。' : '';
      appendLocalAiMessage('assistant', `AI 答疑失败：${err.message || String(err)}${hint}`);
    }
  } finally {
    loading.remove();
    if (isCurrentChat()) askBtn.disabled = false;
  }
}

let activeAiJudgeRequest = null;

function resetAiJudgeForQuestion() {
  activeAiJudgeRequest = null;
  const button = $('localAiJudgeBtn');
  if (!button) return;
  button.disabled = false;
  button.classList.toggle('hidden', !state.current || isChoiceType(state.current.type));
  button.style.display = '';
}

async function judgeCurrentTextAnswerWithAi() {
  const q = state.current;
  const judgeBtn = $('localAiJudgeBtn');
  const status = $('localAiJudgeStatus');
  if (!q || !judgeBtn || !status || state.checked || activeAiJudgeRequest) return;
  if (isChoiceType(q.type)) {
    status.textContent = 'AI 判题只用于填空题和简答题。';
    return;
  }
  const userAnswer = typeof currentTextAnswer === 'function' ? currentTextAnswer() : '';
  if (!userAnswer) {
    status.textContent = '请先填写作答内容。';
    return;
  }

  const request = { question: q, index: state.currentIndex };
  activeAiJudgeRequest = request;
  const isCurrentRequest = () => activeAiJudgeRequest === request
    && state.current === q && state.currentIndex === request.index && !state.checked;
  status.textContent = 'AI 正在判题…';
  judgeBtn.disabled = true;
  const prompt = [
    `我的作答：${userAnswer}`,
    '请按参考答案判分，语义相符即可。填空逐空核对，简答看关键要点。简短说明理由，最后只加一个判分标记：[[AI_JUDGE:正确]]、[[AI_JUDGE:部分正确]] 或 [[AI_JUDGE:错误]]。'
  ].join('\n');

  try {
    const images = await ensureLocalAiImagesForCurrentQuestion();
    if (!isCurrentRequest()) return;
    if (images.length) status.textContent = `AI 正在结合 ${images.length} 张题图判题…`;
    const context = {
      role: 'user',
      content: `仅用于判定本次填空或简答，不要把此次作答放入答疑对话。\n${buildLocalAiQuestionContext(q)}`
    };
    if (images.length) context.images = images;
    const text = await askLocalOllamaMessagesStream([localAiSiteRuleMessage(), context, { role: 'user', content: prompt }], () => {});
    if (!isCurrentRequest()) return;
    if (currentTextAnswer() !== userAnswer) {
      status.textContent = '作答已修改，请重新点击 AI 判题。';
      return;
    }
    const verdict = parseAiJudgement(text);
    if (verdict) {
      applyAiTextJudgement(q, userAnswer, text);
      status.textContent = '判题完成。';
    } else {
      $('answerBox')?.classList.remove('hidden');
      $('answerBox').innerHTML = `AI 没有返回可识别的判题结果。<br>${renderMarkdown(displayLocalAiResponse(text) || '请稍后重试。')}`;
      status.textContent = '未能完成判题，请检查回答后重试。';
    }
  } catch (err) {
    if (isCurrentRequest()) status.textContent = `AI 判题失败：${err.message || String(err)}`;
  } finally {
    if (activeAiJudgeRequest === request) {
      activeAiJudgeRequest = null;
      judgeBtn.disabled = false;
    }
  }
}

function parseAiJudgement(text) {
  const raw = String(text || '');
  const marker = raw.match(/\[\[AI_JUDGE\s*:\s*(正确|部分正确|错误)\]\]/);
  if (marker) return marker[1];
  const m = raw.match(/判定\s*[:：]\s*(部分正确|正确|错误)/);
  if (m) return m[1];
  if (/部分正确/.test(raw)) return '部分正确';
  if (/正确/.test(raw) && !/不正确|错误/.test(raw)) return '正确';
  if (/错误|不正确/.test(raw)) return '错误';
  return '';
}

function applyAiTextJudgement(q, userAnswer, feedback) {
  const verdict = parseAiJudgement(feedback);
  if (!q || !verdict || isChoiceType(q.type) || state.checked) return;
  const correct = verdict === '正确';
  state.checked = true;

  if ($('fillAnswerInput')) $('fillAnswerInput').disabled = true;
  if (typeof setFillBlanksDisabled === 'function') setFillBlanksDisabled(true);
  if ($('shortAnswerInput')) $('shortAnswerInput').disabled = true;

  addHistoryRecord(q, userAnswer, false, correct);
  const wrongIds = getWrongIds();
  if (correct) setWrongIds(wrongIds.filter(id => id !== q.id));
  else setWrongIds([...wrongIds, q.id]);

  $('answerBox')?.classList.remove('hidden');
  if ($('answerBox')) {
    const label = correct ? 'AI 判定正确' : (verdict === '部分正确' ? 'AI 判定部分正确（按错误记录）' : 'AI 判定错误');
    let mineText = userAnswer;
    if (q.type === 'fill' && typeof fillBlankCount === 'function' && fillBlankCount(q) >= 2) {
      const parts = String(userAnswer || '').split('\n');
      mineText = parts.map((v, i) => `第${i + 1}空：${v || '（空）'}`).join('　');
    }
    $('answerBox').innerHTML = [
      `${label}<br><b>参考答案：</b><br>${renderMarkdown(answerText(q))}`,
      `<br><b>你的作答：</b><br>${renderMarkdown(mineText)}`,
      `<br><b>AI 判题说明：</b><br>${renderMarkdown(displayLocalAiResponse(feedback))}`
    ].join('');
  }

  if (q.type === 'matching') {
    setMatchingDisabled(true);
    renderMatchingFeedback(historyRecordForIndex(state.currentIndex));
    if ($('answerBox')) $('answerBox').innerHTML += `<p>${renderMarkdown(displayLocalAiResponse(feedback))}</p>`;
    $('matchingArea')?.scrollIntoView({ block: 'start' });
  }

  if (typeof renderQuestionNotes === 'function') renderQuestionNotes(q);
  $('submitBtn')?.classList.add('hidden');
  $('showBtn')?.classList.add('hidden');
  $('localAiJudgeBtn')?.classList.add('hidden');
  if (!correct) $('retryWrongBtn')?.classList.remove('hidden');
  else $('retryWrongBtn')?.classList.add('hidden');
  $('nextBtn')?.classList.remove('hidden');
  if ($('nextBtn')) $('nextBtn').textContent = state.currentIndex < state.pool.length - 1 ? '下一题' : '完成本轮';
  if (typeof updateStats === 'function') updateStats();
  if (typeof saveProgress === 'function') saveProgress();
}

function initHomeLocalAiChat() {
  const output = $('homeAiOutput');
  if (!output || output.dataset.ready === '1') return;
  output.dataset.ready = '1';
  syncLocalAiThinkButton();
  appendLocalAiMessageTo(output, 'assistant', '我在哦。题库、复习计划、错题整理，或是任何学习问题，都可以问我。');
}

function clearHomeLocalAiContext() {
  localAiHomeChat.messages = [];
  if ($('homeAiInput')) $('homeAiInput').value = '';
  const output = $('homeAiOutput');
  if (!output) return;
  output.innerHTML = '';
  output.dataset.ready = '';
  initHomeLocalAiChat();
  $('homeAiInput')?.focus();
}

function initHomeAiResizeHandle() {
  const dialog = $('homeAiDialog');
  const handle = $('homeAiResizeHandle');
  if (!dialog || !handle || handle.dataset.ready === '1') return;
  handle.dataset.ready = '1';
  handle.addEventListener('pointerdown', (event) => {
    if (window.matchMedia && window.matchMedia('(max-width: 900px)').matches) return;
    event.preventDefault();
    handle.setPointerCapture?.(event.pointerId);
    const rect = dialog.getBoundingClientRect();
    const startX = event.clientX;
    const startY = event.clientY;
    const startW = rect.width;
    const startH = rect.height;
    const minW = 420;
    const minH = 430;
    const maxW = Math.max(minW, window.innerWidth - 44);
    const maxH = Math.max(minH, window.innerHeight - 130);
    const move = (moveEvent) => {
      const nextW = Math.min(maxW, Math.max(minW, startW + startX - moveEvent.clientX));
      const nextH = Math.min(maxH, Math.max(minH, startH + startY - moveEvent.clientY));
      dialog.style.width = `${Math.round(nextW)}px`;
      dialog.style.height = `${Math.round(nextH)}px`;
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  });
}

function openHomeLocalAiDialog() {
  const dialog = $('homeAiDialog');
  if (!dialog) return;
  initHomeLocalAiChat();
  syncLocalAiThinkButton();
  dialog.classList.remove('hidden');
  $('homeAiInput')?.focus();
}

function closeHomeLocalAiDialog() {
  $('homeAiDialog')?.classList.add('hidden');
}

async function askHomeLocalAi() {
  const output = $('homeAiOutput');
  const input = $('homeAiInput');
  const askBtn = $('homeAiAskBtn');
  if (!output || !input || !askBtn) return;
  const question = input.value.trim();
  if (!question) return;

  openHomeLocalAiDialog();
  initHomeLocalAiChat();
  input.value = '';
  appendLocalAiMessageTo(output, 'user', question);
  localAiHomeChat.messages.push({ role: 'user', content: question });

  const loading = document.createElement('div');
  loading.className = 'local-ai-loading';
  loading.textContent = 'AI 正在回答...';
  output.appendChild(loading);
  askBtn.disabled = true;

  try {
    const recent = localAiHomeChat.messages.slice(-10);
    const manualContext = localAiManualContextMessage(question);
    const manualMessages = manualContext ? [manualContext] : [];
    const messageDiv = document.createElement('div');
    messageDiv.className = 'local-ai-message assistant';
    output.appendChild(messageDiv);
    const text = await askLocalOllamaMessagesStream([localAiDiscussionRuleMessage(), ...manualMessages, ...recent], (partial) => {
      setLocalAiMessageText(messageDiv, 'assistant', displayLocalAiResponse(partial) || '...');
    });
    loading.remove();
    localAiHomeChat.messages.push({ role: 'assistant', content: text });
    setLocalAiMessageText(messageDiv, 'assistant', displayLocalAiResponse(text) || '本机 AI 没有返回内容。');
  } catch (err) {
    loading.remove();
    appendLocalAiMessageTo(output, 'assistant', `连接本机 Ollama 失败：${err.message || String(err)}`);
  } finally {
    askBtn.disabled = false;
    input.focus();
  }
}

// =============================================================================
// AI 题目编辑 —— 解析 AI 回复中的 [[EDIT_xxx]] 标记并写入编辑层
// =============================================================================

function parseAiEditCommands(text) {
  const raw = String(text || '');
  const commands = [];
  // 支持 EDIT_FIELD:value 和 EDIT_OPTION_N:value（N=选项索引）
  const re = /\[\[EDIT_(\w+(?:_\d+)?)\s*:\s*([^\]]{0,2000})\]\]/g;
  let m;
  while ((m = re.exec(raw))) {
    const field = String(m[1] || '').trim();
    const value = String(m[2] || '').trim();
    if (field && value) commands.push({ field, value });
  }
  return commands;
}

// 对单题的一个字段应用编辑，通过已有的 edit layer 写入。
function applyFieldEditToQuestion(q, field, value) {
  if (!q || !q.id) return false;
  const patched = JSON.parse(JSON.stringify(q));
  const f = field.toLowerCase();

  if (f === 'answer') {
    patched.answer = value;
    if (patched.originalAnswer !== undefined) patched.originalAnswer = value;
  } else if (f === 'text') {
    patched.text = value;
  } else if (f === 'reference') {
    patched.reference = value;
  } else if (f === 'explanation') {
    patched.explanation = value;
  } else if (/^option_?\d+$/.test(f)) {
    const idx = Number(f.replace('option', '').replace('_', ''));
    if (Array.isArray(patched.options) && idx >= 0 && idx < patched.options.length) {
      patched.options[idx].text = value;
    } else {
      return false;
    }
  } else if (f === 'topic') {
    patched.topic = value;
  } else if (f === 'subtopic') {
    patched.subtopic = value;
  } else {
    return false;
  }

  const edits = typeof loadQuestionEdits === 'function' ? loadQuestionEdits() : { version: 1, updatedAt: 0, deletedIds: [], overrides: {}, custom: [], customTopics: [], customSubTopics: [] };
  edits.deletedIds = (edits.deletedIds || []).filter(id => String(id) !== String(patched.id));
  if (typeof isBaseQuestionId === 'function' && isBaseQuestionId(patched.id)) {
    edits.overrides[patched.id] = patched;
  } else {
    patched.custom = true;
    const list = edits.custom || [];
    const index = list.findIndex(item => String(item.id) === String(patched.id));
    if (index >= 0) list[index] = patched;
    else list.push(patched);
    edits.custom = list;
  }
  if (typeof saveQuestionEdits === 'function') {
    saveQuestionEdits(edits);
    return true;
  }
  return false;
}

// 从 AI 回复中提取编辑命令并确认执行。
function executeAiEditsFromResponse(questionId, text) {
  const commands = parseAiEditCommands(text);
  if (!commands.length) return 0;
  const q = (state.current && String(state.current.id) === String(questionId))
    ? state.current
    : (typeof questionById === 'function' ? questionById(questionId) : null);
  if (!q) return 0;

  const adminReady = sessionStorage.getItem(ADMIN_AUTH_KEY) === 'ok'
    && typeof getAdminCredential === 'function'
    && Boolean(getAdminCredential());
  if (!adminReady) {
    if (typeof ensureAdminUnlocked === 'function') {
      ensureAdminUnlocked(() => executeAiEditsFromResponse(questionId, text));
    }
    return 0;
  }

  const descriptions = commands.map(c => {
    const f = c.field.toLowerCase();
    if (/^option_?\d+$/.test(f)) {
      const idx = Number(f.replace('option', '').replace('_', ''));
      return `选项 ${String.fromCharCode(65 + idx)} → "${c.value}"`;
    }
    const labels = { answer: '答案', text: '题干', reference: '参考答案', explanation: '解析', topic: '专题', subtopic: '子专题' };
    return `${labels[f] || c.field} → "${c.value}"`;
  });
  if (!confirm(`AI 建议修改当前题目：\n${descriptions.join('\n')}\n\n是否确认？`)) return 0;

  let applied = 0;
  for (const cmd of commands) {
    if (applyFieldEditToQuestion(q, cmd.field, cmd.value)) applied++;
  }

  if (applied > 0 && document.body?.dataset.page === 'practice' && state.current && String(state.current.id) === String(questionId)) {
    const fresh = typeof questionById === 'function' ? questionById(questionId) : null;
    if (fresh) {
      state.pool[state.currentIndex] = typeof prepareQuestion === 'function' ? prepareQuestion(fresh) : fresh;
      state.current = state.pool[state.currentIndex];
      if (typeof renderQuestion === 'function') renderQuestion();
    }
  }
  return applied;
}

// =============================================================================
// AI 判题申诉 —— 用户说服 AI 后，翻转错→对
// =============================================================================

function flipCurrentJudgementToCorrect() {
  if (!state.checked) return false;
  const q = state.current;
  if (!q) return false;

  const idx = state.currentIndex;
  const record = (state.history || []).find(h => h.roundIndex === idx);
  if (!record || record.result !== 'wrong') return false;

  record.result = 'right';
  (state.history || []).forEach(h => {
    if (h.id === q.id && h.result === 'wrong') h.result = 'right';
  });

  if (typeof getWrongIds === 'function' && typeof setWrongIds === 'function') {
    const wrongIds = getWrongIds();
    setWrongIds(wrongIds.filter(id => id !== q.id));
  }

  if (typeof updateStats === 'function') updateStats();
  if ($('answerBox')) {
    $('answerBox').innerHTML = `<b>AI 判定已更正为正确</b><br><b>参考答案：</b><br>${typeof renderMarkdown === 'function' ? renderMarkdown(typeof answerText === 'function' ? answerText(q) : (q.answer || q.reference || '')) : (q.answer || q.reference || '')}`;
  }
  $('retryWrongBtn')?.classList.add('hidden');
  $('nextBtn')?.classList.remove('hidden');
  if ($('nextBtn')) {
    $('nextBtn').textContent = idx < (state.pool || []).length - 1 ? '下一题' : '完成本轮';
  }
  if (typeof renderHistory === 'function') renderHistory();
  if (typeof saveProgress === 'function') saveProgress();
  return true;
}

// 检查 AI 回复中是否有翻案标记（申诉成功→纠正错题）
function checkAppealJudgementChange(text) {
  if (!state.checked) return false;
  const idx = state.currentIndex;
  const record = (state.history || []).find(h => h.roundIndex === idx);
  if (!record || record.result !== 'wrong') return false;
  const verdict = typeof parseAiJudgement === 'function' ? parseAiJudgement(text) : '';
  if (verdict === '正确' || verdict === '部分正确') {
    if (confirm('AI 已改变判断：认为你的答案正确。是否将本题结果从错误改为正确？')) {
      return flipCurrentJudgementToCorrect();
    }
  }
  return false;
}

// =============================================================================
// AI 设置弹窗 —— 配置 API 地址、Token 和模型
// =============================================================================

function openAiSettingsDialog() {
  document.getElementById('aiSettingsOverlay')?.remove();
  const currentEndpoint = PUBLIC_AI_ENDPOINT;
  const currentToken = PUBLIC_AI_TOKEN;
  const currentModel = LOCAL_AI_MODEL;
  const isPublic = isPublicAiMode();

  const overlay = document.createElement('div');
  overlay.id = 'aiSettingsOverlay';
  overlay.className = 'auth-overlay admin-password-overlay';
  overlay.innerHTML = `
    <div class="auth-card" style="max-width:520px;">
      <h1>AI 设置</h1>
      <p class="history-records-hint">
        当前模式：<b>${isPublic ? 'DeepSeek API 代理' : '本机 Ollama'}</b>
        当前模型：<b>${escapeHtml(currentModel)}</b>
      </p>
      <div id="aiTunnelStatus" class="ai-tunnel-status" style="display:none;margin:8px 0;padding:8px 12px;background:#e8f5e9;border-radius:6px;font-size:0.9em;">
        🌐 公网隧道已开启<br>
        分享地址：<code id="aiTunnelUrl" style="word-break:break-all;"></code>
      </div>
      <div style="margin:14px 0;">
        <label style="display:block;margin-bottom:4px;font-weight:600;">API 地址 <span style="font-weight:400;color:#888;">（留空恢复网站默认代理）</span></label>
        <input id="aiSettingsEndpoint" type="text" class="admin-form-input" value="${escapeHtml(currentEndpoint)}" placeholder="网站默认 DeepSeek 代理" style="width:100%;box-sizing:border-box;">
      </div>
      <div style="margin:14px 0;">
        <label style="display:block;margin-bottom:4px;font-weight:600;">API Token / Key</label>
        <input id="aiSettingsToken" type="password" class="admin-form-input" value="${escapeHtml(currentToken)}" placeholder="sk-..." style="width:100%;box-sizing:border-box;">
      </div>
      <div style="margin:14px 0;">
        <label style="display:block;margin-bottom:4px;font-weight:600;">模型名称</label>
        <input id="aiSettingsModel" type="text" class="admin-form-input" value="${escapeHtml(currentModel)}" placeholder="${escapeHtml(LOCAL_AI_DEFAULT_MODEL)}" style="width:100%;box-sizing:border-box;">
      </div>
      <p id="aiSettingsStatus" style="color:#888;font-size:0.9em;margin:8px 0;"></p>
      <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:16px;">
        <button id="aiSettingsTest" class="ghost" type="button">测试连接</button>
        <button id="aiSettingsClose" class="ghost" type="button">取消</button>
        <button id="aiSettingsSave" class="primary" type="button">保存</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) { clearInterval(overlay._tunnelTimer); overlay.remove(); } });
  overlay.querySelector('#aiSettingsClose')?.addEventListener('click', () => { clearInterval(overlay._tunnelTimer); overlay.remove(); });

  // 定时查询隧道状态（仅 Electron 环境有效）
  overlay._tunnelTimer = setInterval(async () => {
    try {
      const res = await fetch('/api/tunnel-status');
      if (!res.ok) return;
      const t = await res.json();
      const el = overlay.querySelector('#aiTunnelStatus');
      if (!el) return;
      if (t.enabled && t.url) {
        el.style.display = 'block';
        const code = el.querySelector('#aiTunnelUrl');
        if (code) code.textContent = t.url + '/api/chat';
      }
    } catch (_) {}
  }, 3000);

  overlay.querySelector('#aiSettingsSave')?.addEventListener('click', () => {
    const ep = overlay.querySelector('#aiSettingsEndpoint')?.value?.trim() || '';
    const tk = overlay.querySelector('#aiSettingsToken')?.value?.trim() || '';
    const md = overlay.querySelector('#aiSettingsModel')?.value?.trim() || LOCAL_AI_DEFAULT_MODEL;
    localStorage.setItem(PUBLIC_AI_ENDPOINT_STORAGE, ep);
    localStorage.setItem(PUBLIC_AI_TOKEN_STORAGE, tk);
    localStorage.setItem(PUBLIC_AI_MODEL_STORAGE, md);
    if (typeof refreshAiConfig === 'function') refreshAiConfig();
    const status = overlay.querySelector('#aiSettingsStatus');
    if (status) { status.textContent = '已保存。'; status.style.color = '#4caf50'; }
    setTimeout(() => overlay.remove(), 600);
  });

  overlay.querySelector('#aiSettingsTest')?.addEventListener('click', async () => {
    const rawEp = overlay.querySelector('#aiSettingsEndpoint')?.value?.trim() || '';
    const ep = (typeof normalizeAiEndpoint === 'function' ? normalizeAiEndpoint(rawEp) : rawEp) || PUBLIC_AI_DEFAULT_ENDPOINT;
    const tk = overlay.querySelector('#aiSettingsToken')?.value?.trim() || '';
    const md = overlay.querySelector('#aiSettingsModel')?.value?.trim() || LOCAL_AI_DEFAULT_MODEL;
    const status = overlay.querySelector('#aiSettingsStatus');
    if (status) { status.textContent = '正在测试连接...'; status.style.color = '#888'; }
    const btn = overlay.querySelector('#aiSettingsTest');
    if (btn) btn.disabled = true;
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (ep.startsWith(`${SUPABASE_URL}/functions/`)) headers.apikey = SUPABASE_KEY;
      if (tk) headers.Authorization = `Bearer ${tk}`;
      const isPublic = isPublicAiMode();
      const testBody = isPublic
        ? { model: md, messages: [{ role: 'user', content: '你好，请回复"pong"。' }], stream: false, max_tokens: 10 }
        : { model: md, messages: [{ role: 'user', content: '你好，请回复"pong"。' }], stream: false, options: { num_predict: 10 } };
      const res = await fetch(ep, {
        method: 'POST',
        headers,
        body: JSON.stringify(testBody)
      });
      if (res.ok) {
        if (status) { status.textContent = '连接成功！'; status.style.color = '#4caf50'; }
      } else {
        let detail = '';
        try {
          const d = await res.json();
          detail = d.error
            ? (typeof d.error === 'string' ? d.error : (d.error.message || JSON.stringify(d.error)))
            : '';
        } catch (_) {}
        if (status) { status.textContent = `服务器返回 ${res.status}${detail ? '：' + detail : ''}`; status.style.color = '#f44336'; }
      }
    } catch (err) {
      if (status) { status.textContent = `连接失败：${err.message || String(err)}`; status.style.color = '#f44336'; }
    } finally {
      if (btn) btn.disabled = false;
    }
  });
}

// 首页加载时尝试恢复 AI 聊天记录
function restoreHomeAiChatFromSession() {
  try {
    const saved = sessionStorage.getItem('quiz_home_ai_chat_v1');
    if (!saved) return;
    sessionStorage.removeItem('quiz_home_ai_chat_v1');
    const msgs = JSON.parse(saved);
    if (!Array.isArray(msgs) || !msgs.length) return;
    localAiHomeChat.messages = msgs;
    const output = document.getElementById('homeAiOutput');
    if (!output) return;
    output.innerHTML = '';
    output.dataset.ready = '';
    msgs.forEach(m => {
      const div = document.createElement('div');
      div.className = `local-ai-message ${m.role}`;
      div.innerHTML = `<b>${m.role === 'user' ? '我' : '<img src="assets/local-ai-character.jpg" style="width:20px;height:20px;border-radius:50%;vertical-align:middle;object-fit:cover;" alt="" />'}</b>${typeof renderMarkdown === 'function' ? renderMarkdown(m.content || '') : (m.content || '')}`;
      output.appendChild(div);
    });
    if (msgs.length) output.scrollTop = output.scrollHeight;
  } catch (_) {}
}

