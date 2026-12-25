// ui.js — 所有 DOM 渲染：首页、答题页、管理面板、导入/导出
// 依赖：config.js, utils.js, data.js, sync.js, state.js

function loadAllNotes() {
  try {
    const data = JSON.parse(localStorage.getItem(NOTE_KEY) || '{}');
    return data && typeof data === 'object' ? data : {};
  } catch (err) {
    return {};
  }
}

function saveAllNotes(data) {
  localStorage.setItem(NOTE_KEY, JSON.stringify(data || {}));
}

function getQuestionNote(id) {
  const data = loadAllNotes();
  const item = normalizeNote(data[id] || {});
  return {
    explanation: item.explanation,
    comments: item.comments,
    updatedAt: item.updatedAt,
  };
}

function saveQuestionNote(id, note) {
  if (!id) return;
  const data = loadAllNotes();
  const normalized = normalizeNote(note || {});
  const saved = {
    explanation: normalized.explanation,
    comments: normalized.comments,
    updatedAt: Date.now(),
  };
  data[id] = saved;
  saveAllNotes(data);
  saveQuestionNoteToCloud(id, saved);
}

function formatTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function renderCommentList(note) {
  const list = $('commentList');
  if (!list) return;
  const commentsAll = sortComments(note.comments || []);
  const comments = commentsAll.slice(0, 20);
  if (!commentsAll.length) {
    list.innerHTML = '<div class="comment-empty">还没有评论，可以写一下易错点、记忆方法或老师强调的内容。</div>';
    return;
  }
  const clientId = commentClientId();
  list.innerHTML = comments.map((item) => {
    const liked = Array.isArray(item.likedBy) && item.likedBy.includes(clientId);
    return `
      <div class="comment-item" data-comment-id="${escapeHtml(item.id)}">
        <div class="comment-text markdown-body">${renderMarkdown(item.text || '')}</div>
        <div class="comment-meta">
          <span>${escapeHtml(formatTime(item.ts))}</span>
          <div class="comment-actions">
            <button class="comment-like ${liked ? 'liked' : ''}" type="button" data-comment-id="${escapeHtml(item.id)}">👍 ${liked ? '已赞' : '点赞'} <b>${Number(item.likes || 0)}</b></button>
            <button class="comment-delete" type="button" data-comment-id="${escapeHtml(item.id)}">删除</button>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

function renderQuestionNotes(q, options = {}) {
  const panel = $('notePanel');
  if (!panel || !q) return;

  // 题解和评论只有在本题已经提交或直接看过答案后才允许查看。
  // 答错后也可以查看；但点击“重新作答”进入重做状态后会隐藏，避免边看题解边重做。
  if (!state.checked) {
    panel.classList.add('hidden');
    if ($('explanationInput')) $('explanationInput').value = '';
    if ($('commentInput')) $('commentInput').value = '';
    if ($('commentList')) $('commentList').innerHTML = '';
    if ($('explanationPreview')) $('explanationPreview').innerHTML = '';
    return;
  }

  panel.classList.remove('hidden');
  if ($('noteQuestionTitle')) $('noteQuestionTitle').textContent = `当前题：${q.topic} · 原题号 ${q.number}`;

  if (isStandaloneMode()) {
    if ($('explanationInput')) {
      $('explanationInput').value = '';
      $('explanationInput').disabled = true;
      $('explanationInput').placeholder = '单机模式不能编辑题解。它只读取云端题库修改；切换到云端同步模式后可发布/查看题解和评论。';
    }
    if ($('commentInput')) {
      $('commentInput').value = '';
      $('commentInput').disabled = true;
      $('commentInput').placeholder = '单机模式不能发表评论。';
    }
    if ($('addCommentBtn')) $('addCommentBtn').disabled = true;
    if ($('noteSaveTip')) $('noteSaveTip').textContent = '单机模式不支持题解/评论';
    if ($('commentList')) $('commentList').innerHTML = '<div class="comment-empty">当前是单机模式：会读取云端题库修改，但不能发布、编辑或查看云端题解和评论。</div>';
    if ($('explanationPreview')) $('explanationPreview').innerHTML = renderCet6Transcript(q);
    return;
  }

  if ($('explanationInput')) {
    $('explanationInput').disabled = false;
    $('explanationInput').placeholder = '可以写错项原因、记忆方法。例：D（与时俱进）主要属于中国特色社会主义理论体系中的表述。';
  }
  if ($('commentInput')) {
    $('commentInput').disabled = false;
    $('commentInput').placeholder = '写一条评论，例如：这题容易把“实事求是”和“与时俱进”混淆。';
  }
  if ($('addCommentBtn')) $('addCommentBtn').disabled = false;

  const note = getQuestionNote(q.id);
  if ($('explanationInput') && document.activeElement !== $('explanationInput')) $('explanationInput').value = note.explanation;
  if ($('explanationPreview')) $('explanationPreview').innerHTML =
    (note.explanation ? renderMarkdown(note.explanation) : '<span class="comment-empty">题解预览为空，支持 Markdown。</span>') + renderCet6Transcript(q);
  if ($('commentInput') && document.activeElement !== $('commentInput')) $('commentInput').value = '';
  if ($('noteSaveTip')) $('noteSaveTip').textContent = note.explanation ? '已加载本题保存的题解/评论' : '题解/评论会自动保存';
  renderCommentList(note);
  if (!options.skipFetch) fetchQuestionNoteFromCloud(q.id);
}

function saveCurrentExplanation() {
  if (isStandaloneMode()) return;
  const q = state.current;
  if (!q || !state.checked || !$('explanationInput')) return;
  const note = getQuestionNote(q.id);
  note.explanation = $('explanationInput').value;
  saveQuestionNote(q.id, note);
  if ($('explanationPreview')) $('explanationPreview').innerHTML =
    (note.explanation ? renderMarkdown(note.explanation) : '<span class="comment-empty">题解预览为空，支持 Markdown。</span>') + renderCet6Transcript(q);
  if ($('noteSaveTip')) $('noteSaveTip').textContent = '已自动保存';
}

function addCurrentComment() {
  if (isStandaloneMode()) { if ($('noteSaveTip')) $('noteSaveTip').textContent = '单机模式不能发表评论'; return; }
  const q = state.current;
  const input = $('commentInput');
  if (!q || !state.checked || !input) return;
  const text = (input.value || '').trim();
  if (!text) {
    if ($('noteSaveTip')) $('noteSaveTip').textContent = '评论不能为空';
    return;
  }
  const note = getQuestionNote(q.id);
  note.comments.unshift({
    id: `c_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
    text,
    ts: Date.now(),
    likes: 0,
    likedBy: [],
  });
  saveQuestionNote(q.id, note);
  input.value = '';
  if ($('noteSaveTip')) $('noteSaveTip').textContent = '评论已保存';
  renderCommentList(getQuestionNote(q.id));
}

function deleteCurrentComment(commentId) {
  if (isStandaloneMode()) return;
  const q = state.current;
  if (!q || !state.checked || !commentId) return;
  const note = getQuestionNote(q.id);
  const before = note.comments.length;
  note.comments = note.comments.filter(item => String(item.id) !== String(commentId));
  if (note.comments.length === before) {
    if ($('noteSaveTip')) $('noteSaveTip').textContent = '没有找到这条评论，可能已被刷新。';
    return;
  }
  saveQuestionNote(q.id, note);
  noteFetchState.fetched.add(q.id);
  if ($('noteSaveTip')) $('noteSaveTip').textContent = '评论已删除';
  renderCommentList(getQuestionNote(q.id));
}

function toggleCommentLike(commentId) {
  if (isStandaloneMode()) return;
  const q = state.current;
  if (!q || !state.checked || !commentId) return;
  const clientId = commentClientId();
  const note = getQuestionNote(q.id);
  const comment = note.comments.find(item => String(item.id) === String(commentId));
  if (!comment) return;
  comment.likedBy = Array.isArray(comment.likedBy) ? comment.likedBy.map(String) : [];
  if (comment.likedBy.includes(clientId)) {
    comment.likedBy = comment.likedBy.filter(id => id !== clientId);
  } else {
    comment.likedBy.push(clientId);
  }
  comment.likes = comment.likedBy.length;
  saveQuestionNote(q.id, note);
  if ($('noteSaveTip')) $('noteSaveTip').textContent = '点赞已更新';
  renderCommentList(getQuestionNote(q.id));
}

function topicChecksInGroup(group) {
  return [...document.querySelectorAll('.topicCheck')].filter(c => c.dataset.course === group);
}

function topicChecksInTopic(group, topic) {
  return [...document.querySelectorAll('.topicCheck')].filter(c => c.dataset.course === group && c.value.split('|||')[1] === topic);
}

function setTopicMidState(topicEl) {
  const master = topicEl?.querySelector('.topicMidCheck');
  const children = [...topicEl.querySelectorAll('.topicCheck')];
  if (!master || !children.length) return;
  const checkedCount = children.filter(c => c.checked).length;
  master.checked = checkedCount === children.length;
  master.indeterminate = checkedCount > 0 && checkedCount < children.length;
}

function setGroupState(groupEl) {
  const children = [...groupEl.querySelectorAll('.topicCheck')];
  const master = groupEl.querySelector('.groupCheck');
  groupEl.querySelectorAll('.topic-topic-card').forEach(setTopicMidState);
  if (!master || !children.length) return;
  const checkedCount = children.filter(c => c.checked).length;
  master.checked = checkedCount === children.length;
  master.indeterminate = checkedCount > 0 && checkedCount < children.length;
}

function updateAllGroupStates() {
  document.querySelectorAll('.topic-group').forEach(setGroupState);
}

function updateStats() {
  // 本轮统计以 history 为准，跳回错题重新作答后，答对会从错误变成正确。
  const history = Array.isArray(state.history) ? state.history : [];
  state.right = history.filter(item => item.result === 'right').length;
  state.wrong = history.filter(item => item.result === 'wrong').length;
  if ($('totalCount')) $('totalCount').textContent = questions.length;
  if ($('rightNum')) $('rightNum').textContent = state.right;
  if ($('wrongNum')) $('wrongNum').textContent = state.wrong;
  const done = state.right + state.wrong;
  if ($('rateNum')) $('rateNum').textContent = done ? `${Math.round(state.right / done * 100)}%` : '0%';
  if ($('progressBar')) {
    const progress = state.pool.length ? Math.min(100, Math.round((state.currentIndex + (state.checked ? 1 : 0)) / state.pool.length * 100)) : 0;
    $('progressBar').style.width = `${progress}%`;
  }
  if ($('historyBtn')) {
    $('historyBtn').textContent = state.pool.length ? `题号列表（${history.length}/${state.pool.length}）` : '题号列表（0）';
  }
}

function renderManualDialog() {
  document.getElementById('manualOverlay')?.remove();
  const overlay = document.createElement('div');
  overlay.id = 'manualOverlay';
  overlay.className = 'auth-overlay manual-overlay';
  overlay.innerHTML = `<div class="auth-card manual-card">
    <h1>使用手册</h1>
    <div class="manual-content">
      <p><b>同步模式</b>：输入同步码和邀请码后使用；同一同步码本设备只需验证一次。题解和评论全站共享，进度按同步码独立保存。</p>
      <p><b>单机模式</b>：不需要同步码，会读取云端题库修改；进度只保存在当前设备，不能查看、发布或编辑云端题解评论。</p>
      <p><b>Markdown</b>：题干、选项、题解和评论支持换行、**加粗**、\`代码\`、标题和列表。</p>
      <p><b>快捷键</b>：电脑端 Q 看上一题，E 看下一题，R 收藏或取消收藏，1-4 选择 A-D，5 直接看答案。填空题中空格聚焦到下一个未填写答案框，Enter 提交或切换下一空；其他题型空格提交/下一题/看答案。</p>
      <p><b>题库管理</b>：输入管理密码后可添加、修改、删除题目，导入/导出题库，修改专题和邀请码。</p>
    </div>
    <button class="primary" id="manualCloseBtn" type="button">知道了</button>
  </div>`;
  document.body.appendChild(overlay);
  overlay.querySelector('#manualCloseBtn')?.addEventListener('click', () => overlay.remove());
  overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
}

function renderFeedbackDialog() {
  document.getElementById('feedbackOverlay')?.remove();
  const overlay = document.createElement('div');
  overlay.id = 'feedbackOverlay';
  overlay.className = 'auth-overlay feedback-overlay';
  overlay.innerHTML = `<form class="auth-card feedback-card" role="dialog" aria-modal="true" aria-labelledby="feedbackHeading">
    <h1 id="feedbackHeading">意见箱</h1>
    <p>提交的意见仅网站管理员可查看。</p>
    <label class="field-label" for="feedbackTitle">标题</label>
    <input id="feedbackTitle" name="title" type="text" maxlength="120" required placeholder="简要描述你的意见" />
    <label class="field-label" for="feedbackBody">意见内容</label>
    <textarea id="feedbackBody" name="body" rows="6" maxlength="5000" required placeholder="请描述遇到的问题或建议"></textarea>
    <p class="feedback-status" role="status"></p>
    <div class="actions">
      <button class="primary" type="submit">提交意见</button>
      <button class="ghost" id="feedbackCancelBtn" type="button">取消</button>
    </div>
    <button class="link-btn feedback-admin-btn" type="button">查看反馈（管理员）</button>
  </form>`;
  document.body.appendChild(overlay);
  const form = overlay.querySelector('form');
  const titleInput = form.elements.title;
  const bodyInput = form.elements.body;
  const submit = form.querySelector('[type="submit"]');
  const cancel = form.querySelector('#feedbackCancelBtn');
  const admin = form.querySelector('.feedback-admin-btn');
  const status = form.querySelector('[role="status"]');
  let requestId;
  form.addEventListener('input', () => {
    requestId = undefined;
    status.textContent = '';
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submit.disabled) return;
    const title = titleInput.value.trim();
    const body = bodyInput.value.trim();
    if (!title || !body) {
      status.textContent = '请填写标题和意见内容。';
      (title ? bodyInput : titleInput).focus();
      return;
    }
    requestId ||= Array.from(crypto.getRandomValues(new Uint8Array(16)), byte =>
      byte.toString(16).padStart(2, '0')).join('');
    submit.disabled = cancel.disabled = admin.disabled = true;
    titleInput.readOnly = bodyInput.readOnly = true;
    status.textContent = '正在提交…';
    try {
      await submitSiteFeedback(requestId, title, body);
      form.reset();
      requestId = undefined;
      status.textContent = '意见已提交。';
    } catch (error) {
      status.textContent = isMissingRpcError(error) ? '意见箱服务暂未启用。' : '提交失败，内容已保留，请稍后重试。';
    } finally {
      submit.disabled = cancel.disabled = admin.disabled = false;
      titleInput.readOnly = bodyInput.readOnly = false;
    }
  });
  const close = () => {
    overlay.remove();
    $('feedbackBtn')?.focus();
  };
  cancel.addEventListener('click', close);
  overlay.addEventListener('click', event => {
    if (event.target === overlay && !submit.disabled) close();
  });
  admin.addEventListener('click', () => {
    if (document.querySelector('.admin-password-overlay')) return;
    ensureAdminUnlocked(() => {
      overlay.remove();
      openFeedbackInbox();
    }, { title: '反馈管理', description: '输入管理密码以查看收到的意见。', submitLabel: '查看反馈' });
  });
  titleInput.focus();
}

function openFeedbackInbox() {
  const dialog = document.createElement('dialog');
  dialog.className = 'auth-card feedback-inbox';
  dialog.setAttribute('aria-labelledby', 'feedbackInboxTitle');
  dialog.innerHTML = `
    <header>
      <h2 id="feedbackInboxTitle">收到的反馈</h2>
      <form method="dialog"><button class="ghost" type="submit" autofocus>关闭</button></form>
    </header>
    <p class="feedback-status" role="status"></p>
    <ul class="feedback-items"></ul>
    <div class="feedback-inbox-actions">
      <button class="ghost" type="button" data-refresh>刷新</button>
      <button class="ghost" type="button" data-more hidden>加载更早的反馈</button>
    </div>`;
  document.body.appendChild(dialog);
  dialog.addEventListener('close', () => {
    dialog.remove();
    $('feedbackBtn')?.focus();
  });
  dialog.showModal();

  const status = dialog.querySelector('[role="status"]');
  const list = dialog.querySelector('.feedback-items');
  const refresh = dialog.querySelector('[data-refresh]');
  const more = dialog.querySelector('[data-more]');
  const pageSize = 20;
  let cursor = null;

  const load = async (beforeId = null) => {
    refresh.disabled = more.disabled = true;
    status.textContent = '正在加载…';
    try {
      const records = await listSiteFeedback(beforeId);
      const page = records.slice(0, pageSize);
      if (beforeId === null) list.replaceChildren();
      list.insertAdjacentHTML('beforeend', page.map(record => `
        <li><h3>${escapeHtml(record.title)}</h3>
        <time datetime="${escapeHtml(record.created_at)}">${formatTime(Date.parse(record.created_at))}</time>
        <p>${escapeHtml(record.body)}</p></li>`).join(''));
      cursor = page.at(-1)?.id ?? null;
      more.hidden = records.length <= pageSize;
      status.textContent = list.children.length ? '' : '还没有收到反馈。';
    } catch (error) {
      if (error?.code === '42501' || error?.code === '22023') {
        list.replaceChildren();
        more.hidden = true;
      }
      if (error?.code === '22023') {
        status.textContent = '请在题库管理中修改默认管理密码，再查看反馈。';
      } else if (error?.code === '42501') {
        sessionStorage.removeItem(ADMIN_AUTH_KEY);
        status.textContent = '管理密码验证失败，请关闭后重新验证。';
      } else {
        status.textContent = isMissingRpcError(error) ? '意见箱服务暂未启用。' : '加载失败，请稍后重试。';
      }
    } finally {
      refresh.disabled = more.disabled = false;
    }
  };
  refresh.addEventListener('click', () => load());
  more.addEventListener('click', () => load(cursor));
  load();
}

const courseBooks = {
  wrong: { label: '错题本', item: '错题', start: '重做错题', questions: getWrongQuestions },
  favorite: { label: '收藏夹', item: '收藏题目', start: '练习收藏题', questions: getFavoriteQuestions },
};

function refreshCourseBooks(kind) {
  const book = courseBooks[kind];
  const counts = new Map();
  const savedQuestions = book.questions();
  savedQuestions.forEach(q => {
    const course = questionCourse(q);
    counts.set(course, (counts.get(course) || 0) + 1);
  });
  document.querySelectorAll(`.course-book-button[data-book="${kind}"]`).forEach(button => {
    const count = counts.get(button.dataset.course) || 0;
    button.textContent = `${book.label}（${count}）`;
    button.setAttribute('aria-label', `${button.dataset.course}${book.label}，${count} 道${book.item}`);
  });
  const dialog = $('courseBookDialog');
  if (dialog?.dataset.book !== kind) return;
  const courseQuestions = savedQuestions.filter(q => questionCourse(q) === dialog.dataset.course);
  const list = dialog.querySelector('.course-book-list');
  list.innerHTML = courseQuestions.map(q => `<li>
    <small>${escapeHtml(questionTopic(q))} · ${typeName(q.type)}</small>
    <p>${escapeHtml(q.text)}</p>
    ${kind === 'favorite' ? `<button class="ghost course-book-remove" type="button" data-question-id="${escapeHtml(q.id)}">取消收藏</button>` : ''}
  </li>`).join('');
  list.hidden = !courseQuestions.length;
  dialog.querySelector('.course-book-empty').hidden = Boolean(courseQuestions.length);
  dialog.querySelectorAll('.course-book-start, .course-book-clear, .course-book-remove').forEach(button => {
    button.disabled = !courseQuestions.length || Boolean(dialog.dataset.starting);
  });
}

function openCourseBook(course, kind) {
  const book = courseBooks[kind];
  const dialog = document.createElement('dialog');
  dialog.id = 'courseBookDialog';
  dialog.className = 'auth-card course-book-dialog';
  dialog.dataset.course = course;
  dialog.dataset.book = kind;
  dialog.setAttribute('aria-labelledby', 'courseBookTitle');
  dialog.innerHTML = `
    <header>
      <h2 id="courseBookTitle">${escapeHtml(course)}${book.label}</h2>
      <form method="dialog"><button type="submit" class="ghost" autofocus>关闭</button></form>
    </header>
    <p class="course-book-empty">这个专题还没有${book.item}。</p>
    <ol class="course-book-list"></ol>
    <div class="actions">
      <button type="button" class="primary course-book-start">${book.start}</button>
      ${kind === 'wrong' ? '<button type="button" class="ghost course-book-clear">清空本错题本</button>' : ''}
    </div>`;
  dialog.addEventListener('close', () => dialog.remove());
  dialog.querySelector('.course-book-start').addEventListener('click', async () => {
    dialog.dataset.starting = 'true';
    refreshCourseBooks(kind);
    try {
      const scope = kind === 'wrong' ? { wrongBookCourse: course } : { favoriteCourse: course };
      await goPractice({ restart: true, ...scope });
    } finally {
      delete dialog.dataset.starting;
      refreshCourseBooks(kind);
    }
  });
  dialog.querySelector('.course-book-clear')?.addEventListener('click', () => {
    if (!confirm(`确定清空「${course}」的错题本吗？`)) return;
    const ids = new Set(getWrongQuestions(course).map(q => q.id));
    setWrongIds(getWrongIds().filter(id => !ids.has(id)));
    refreshCourseBooks(kind);
  });
  dialog.querySelector('.course-book-list').addEventListener('click', event => {
    const button = event.target.closest('.course-book-remove');
    if (!button) return;
    const buttons = [...dialog.querySelectorAll('.course-book-remove')];
    const index = buttons.indexOf(button);
    setQuestionFavorite(button.dataset.questionId, false);
    refreshCourseBooks(kind);
    const remaining = dialog.querySelectorAll('.course-book-remove');
    (remaining[index] || remaining[index - 1] || dialog.querySelector('button[autofocus]')).focus();
  });
  document.body.appendChild(dialog);
  refreshCourseBooks(kind);
  dialog.showModal();
}

function initTopics() {
  if ($('totalCount')) $('totalCount').textContent = questions.length;
  const topicList = $('topicList');
  const saved = readSettings();
  const selected = new Set(saved.topics);
  if ($('modeSelect')) $('modeSelect').value = saved.mode;
  if ($('typeSelect')) $('typeSelect').value = saved.type;
  if ($('orderSelect')) $('orderSelect').value = saved.order;
  if ($('singleFirstCheck')) $('singleFirstCheck').checked = Boolean(saved.singleFirst);
  if ($('prefShuffleOptions')) $('prefShuffleOptions').checked = saved.shuffleOptions !== false;
  if ($('prefAutoSubmit')) $('prefAutoSubmit').checked = Boolean(saved.autoSubmit);
  if ($('prefAutoNextCorrect')) $('prefAutoNextCorrect').checked = saved.autoNextCorrect !== false;
  if ($('countInput')) $('countInput').value = saved.count;
  if ($('useTypeCounts')) $('useTypeCounts').checked = saved.useTypeCounts === true;
  if ($('singleCountInput')) $('singleCountInput').value = saved.singleCount || 0;
  if ($('multipleCountInput')) $('multipleCountInput').value = saved.multipleCount || 0;
  if ($('fillCountInput')) $('fillCountInput').value = saved.fillCount || 0;
  if ($('shortCountInput')) $('shortCountInput').value = saved.shortCount || 0;
  if ($('matchingCountInput')) $('matchingCountInput').value = saved.matchingCount || 0;
  updateHomeCountControls(saved);
  if (!topicList) return;
  const tags = readCourseTags();
  const keyword = String($('topicSearchInput')?.value || '').trim().toLowerCase();
  const favoriteCourses = saved.favoriteCourses || [];
  const favoriteOrder = new Map(favoriteCourses.map((course, index) => [course, index]));
  const tree = buildTopicHierarchy().sort(([courseA], [courseB]) => {
    const orderA = favoriteOrder.get(courseA);
    const orderB = favoriteOrder.get(courseB);
    if (orderA !== undefined || orderB !== undefined) {
      return (orderA ?? Infinity) - (orderB ?? Infinity);
    }
    return 0;
  });
  topicList.innerHTML = tree.map(([course, cInfo]) => {
    const courseTags = tags[course] || [];
    const courseSearch = `${course} ${courseTags.join(' ')}`.toLowerCase();
    const courseOpen = keyword ? ' open' : '';
    const topicHtml = [...cInfo.topics.entries()].map(([topic, tInfo]) => {
      const topicSearch = `${course} ${topic} ${courseTags.join(' ')}`.toLowerCase();
      const subHtml = [...tInfo.subs.entries()].map(([sub, sInfo]) => {
        const hay = `${course} ${topic} ${sub} ${courseTags.join(' ')}`.toLowerCase();
        if (keyword && !hay.includes(keyword)) return '';
        return `<label class="topic-item sub-topic leaf-topic topic-mini-card">
          <input type="checkbox" class="topicCheck" data-course="${escapeHtml(course)}" value="${escapeHtml(sInfo.key)}" ${selected.has(sInfo.key) ? 'checked' : ''} />
          <span><b>${escapeHtml(sub)}</b><small>${countSummaryText(sInfo)}</small></span>
        </label>`;
      }).join('');
      if (!subHtml && keyword && !courseSearch.includes(keyword) && !topic.toLowerCase().includes(keyword)) return '';
      const topicOpen = keyword ? ' open' : '';
      return `<details class="topic-level topic-level-mid topic-topic-card" data-course="${escapeHtml(course)}" data-topic="${escapeHtml(topic)}"${topicOpen}>
        <summary class="topic-mid-summary">
          <div class="topic-summary-main topic-mid-main">
            <input type="checkbox" class="topicMidCheck" aria-label="选择 ${escapeHtml(topic)} 全部小专题" data-course="${escapeHtml(course)}" data-topic="${escapeHtml(topic)}" />
            <span><b>${escapeHtml(topic)}</b><small>${countSummaryText(tInfo)}</small></span>
          </div>
          <em class="topic-expand-only">展开</em>
        </summary>
        <div class="topic-leaf-list">${subHtml || '<div class="topic-empty-mini">没有匹配的小专题</div>'}</div>
      </details>`;
    }).join('');
    if (!topicHtml && keyword && !courseSearch.includes(keyword)) return '';
    return `<details class="topic-group topic-course topic-course-card" data-course="${escapeHtml(course)}"${courseOpen}>
      <summary class="topic-course-summary">
        <div class="topic-summary-main">
          <input type="checkbox" class="groupCheck" aria-label="选择 ${escapeHtml(course)} 全部小专题" />
          <span>
            <b class="course-name-click">${escapeHtml(course)}</b>
            <small>${countSummaryText(cInfo)}</small>
            <button type="button" class="topic-course-favorite" data-course="${escapeHtml(course)}"
              aria-pressed="${favoriteCourses.includes(course)}"
              aria-label="${favoriteCourses.includes(course) ? '取消置顶 ' : '置顶 '}${escapeHtml(course)}">
              ${favoriteCourses.includes(course) ? '★ 已收藏' : '☆ 收藏专题'}
            </button>
            <span class="course-book-actions">
              <button type="button" class="ghost course-book-button" data-book="wrong" data-course="${escapeHtml(course)}">错题本</button>
              <button type="button" class="ghost course-book-button" data-book="favorite" data-course="${escapeHtml(course)}">收藏夹</button>
            </span>
          </span>
        </div>
        <span class="topic-expand-hint topic-expand-only">展开</span>
      </summary>
      <div class="topic-course-body">
        <div class="course-tags">${courseTags.map(t => `<button class="course-tag" type="button" data-course="${escapeHtml(course)}" data-tag="${escapeHtml(t)}">#${escapeHtml(t)} ×</button>`).join('') || '<span class="tag-empty">暂无标签</span>'}
          <button class="add-course-tag" type="button" data-course="${escapeHtml(course)}">+ 标签</button>
        </div>
        <div class="topic-sub-list">${topicHtml || '<div class="topic-empty-mini">没有匹配的小专题</div>'}</div>
      </div>
    </details>`;
  }).join('') || '<div class="admin-empty">没有找到匹配的专题。</div>';
  // 追加资料课程到同一个列表
  if (typeof BUILTIN_DOCS !== 'undefined') {
    var existingCourses = new Set(tree.map(function(p) { return p[0]; }));
    Object.keys(BUILTIN_DOCS).forEach(function(course) {
      if (existingCourses.has(course)) return;
      var totalPages = 0;
      BUILTIN_DOCS[course].forEach(function(d) { totalPages += d.pages.length; });
      topicList.innerHTML += '<div class="topic-group topic-course topic-course-card" data-course="' + escapeHtml(course) + '" data-docs-only="1">' +
        '<div class="topic-course-summary">' +
          '<div class="topic-summary-main">' +
            '<span><b class="course-name-click">' + escapeHtml(course) + '</b><small>' + totalPages + ' 页 · ' + BUILTIN_DOCS[course].length + ' 份资料</small></span>' +
          '</div>' +
          '<span class="topic-expand-hint topic-expand-only">展开</span>' +
        '</div>' +
      '</div>';
    });
  }
  sortTopicCourseCards(topicList, favoriteCourses);
  document.querySelectorAll('.topic-course-summary').forEach(summary => {
    summary.addEventListener('click', event => {
      const groupEl = summary.closest('.topic-group');
      if (!groupEl) return;
      if (event.target.closest('.topic-course-favorite')) return;
      if (event.target.closest('.topic-expand-only')) return; // 只有点“展开/收起”才展开
      event.preventDefault();
      const master = groupEl.querySelector('.groupCheck');
      if (!master) return;
      master.checked = !master.checked || master.indeterminate;
      master.indeterminate = false;
      topicChecksInGroup(groupEl.dataset.course).forEach(c => c.checked = master.checked);
      setGroupState(groupEl);
      saveSettings(collectHomeSettings());
    });
  });
  topicList.querySelectorAll('.topic-course-favorite').forEach(button => {
    button.addEventListener('click', event => {
      event.stopPropagation();
      event.preventDefault();
      const course = button.dataset.course;
      const settings = readSettings();
      const favorites = settings.favoriteCourses || [];
      const isFavorite = favorites.includes(course);
      settings.favoriteCourses = isFavorite
        ? favorites.filter(item => item !== course)
        : [course, ...favorites];
      saveSettings(settings);
      topicList.querySelectorAll('.topic-course-favorite').forEach(control => {
        const favorite = settings.favoriteCourses.includes(control.dataset.course);
        control.setAttribute('aria-pressed', String(favorite));
        control.setAttribute('aria-label', `${favorite ? '取消置顶 ' : '置顶 '}${control.dataset.course}`);
        control.textContent = favorite ? '★ 已收藏' : '☆ 收藏专题';
      });
      sortTopicCourseCards(topicList, settings.favoriteCourses);
    });
  });
  topicList.querySelectorAll('.course-book-button').forEach(button => {
    button.addEventListener('click', event => {
      event.stopPropagation();
      event.preventDefault();
      openCourseBook(button.dataset.course, button.dataset.book);
    });
  });
  refreshCourseBooks('wrong');
  refreshCourseBooks('favorite');
  document.querySelectorAll('.groupCheck').forEach(master => {
    master.addEventListener('click', event => {
      event.stopPropagation();
      const groupEl = master.closest('.topic-group');
      topicChecksInGroup(groupEl.dataset.course).forEach(c => c.checked = master.checked);
      setGroupState(groupEl);
      saveSettings(collectHomeSettings());
    });
    master.addEventListener('change', () => {
      const groupEl = master.closest('.topic-group');
      const group = groupEl.dataset.course;
      topicChecksInGroup(group).forEach(c => c.checked = master.checked);
      setGroupState(groupEl);
    });
  });
  document.querySelectorAll('.topic-mid-summary').forEach(summary => {
    summary.addEventListener('click', event => {
      const topicEl = summary.closest('.topic-topic-card');
      if (!topicEl) return;
      if (event.target.closest('.topic-expand-only')) return; // 只有点“展开/收起”才展开
      event.preventDefault();
      const master = topicEl.querySelector('.topicMidCheck');
      if (!master) return;
      master.checked = !master.checked || master.indeterminate;
      master.indeterminate = false;
      topicChecksInTopic(topicEl.dataset.course, topicEl.dataset.topic).forEach(c => c.checked = master.checked);
      const groupEl = topicEl.closest('.topic-group');
      setTopicMidState(topicEl);
      if (groupEl) setGroupState(groupEl);
      saveSettings(collectHomeSettings());
    });
  });
  document.querySelectorAll('.topicMidCheck').forEach(master => {
    master.addEventListener('click', event => {
      event.stopPropagation();
      const topicEl = master.closest('.topic-topic-card');
      topicChecksInTopic(topicEl.dataset.course, topicEl.dataset.topic).forEach(c => c.checked = master.checked);
      setTopicMidState(topicEl);
      const groupEl = topicEl.closest('.topic-group');
      if (groupEl) setGroupState(groupEl);
      saveSettings(collectHomeSettings());
    });
  });
  document.querySelectorAll('.topicCheck').forEach(check => {
    check.addEventListener('change', () => {
      const topicEl = check.closest('.topic-topic-card');
      const groupEl = check.closest('.topic-group');
      if (topicEl) setTopicMidState(topicEl);
      if (groupEl) setGroupState(groupEl);
      saveSettings(collectHomeSettings());
    });
  });
  updateAllGroupStates();
  topicList.querySelectorAll('.add-course-tag').forEach(btn => btn.addEventListener('click', () => {
    ensureAdminUnlocked(() => {
      const tag = prompt(`给“${btn.dataset.course}”添加标签：`);
      if (!tag) return;
      addTagToCourse(btn.dataset.course, tag);
      initTopics();
    });
  }));
  topicList.querySelectorAll('.course-tag').forEach(btn => btn.addEventListener('click', () => {
    ensureAdminUnlocked(() => {
      if (confirm(`删除标签 #${btn.dataset.tag} 吗？`)) { removeTagFromCourse(btn.dataset.course, btn.dataset.tag); initTopics(); }
    });
  }));
  // 添加课程按钮
  var addCourseBtn = document.getElementById('addCourseBtn');
  if (addCourseBtn) {
    addCourseBtn.onclick = function() {
      ensureAdminUnlocked(function() {
        var name = prompt('新课程（小方块）名称：');
        if (!name || !name.trim()) return;
        try { addCustomCourse(name.trim()); } catch(err) { alert(err.message); return; }
        initTopics();
      });
    };
  }
  // 点击课程名 → 打开详情弹窗
  topicList.querySelectorAll('.course-name-click').forEach(function(nameEl) {
    nameEl.style.cursor = 'pointer';
    nameEl.addEventListener('click', function(ev) {
      ev.stopPropagation();
      ev.preventDefault();
      var card = nameEl.closest('.topic-course-card');
      if (!card) return;
      openTopicDetail(card.dataset.course, buildTopicHierarchy());
    });
  });
}

function collectHomeSettings() {
  const saved = readSettings();
  const topics = new Set(saved.topics);
  // 搜索时只更新当前显示的小专题，保留被筛掉的选择。
  document.querySelectorAll('.topicCheck').forEach(check => {
    if (check.checked) topics.add(check.value);
    else topics.delete(check.value);
  });
  return {
    ...saved,
    favoriteCourses: saved.favoriteCourses,
    mode: $('modeSelect').value,
    type: $('typeSelect').value,
    order: $('orderSelect').value,
    singleFirst: Boolean($('singleFirstCheck')?.checked),
    shuffleOptions: $('prefShuffleOptions') ? Boolean($('prefShuffleOptions').checked) : true,
    autoSubmit: Boolean($('prefAutoSubmit')?.checked),
    autoNextCorrect: $('prefAutoNextCorrect') ? Boolean($('prefAutoNextCorrect').checked) : true,
    count: Math.max(1, Number($('countInput').value || 30)),
    useTypeCounts: Boolean($('useTypeCounts')?.checked),
    singleCount: Math.max(0, Number($('singleCountInput')?.value || 0)),
    multipleCount: Math.max(0, Number($('multipleCountInput')?.value || 0)),
    fillCount: Math.max(0, Number($('fillCountInput')?.value || 0)),
    shortCount: Math.max(0, Number($('shortCountInput')?.value || 0)),
    matchingCount: Math.max(0, Number($('matchingCountInput')?.value || 0)),
    topics: [...topics],
  };
}

function sortTopicCourseCards(topicList, favoriteCourses) {
  const order = new Map(favoriteCourses.map((course, index) => [course, index]));
  const cards = [...topicList.querySelectorAll('.topic-course-card')];
  cards.sort((a, b) => {
    const aIndex = order.get(a.dataset.course);
    const bIndex = order.get(b.dataset.course);
    if (aIndex !== undefined || bIndex !== undefined) return (aIndex ?? Infinity) - (bIndex ?? Infinity);
    return 0;
  });
  cards.forEach(card => topicList.appendChild(card));
}

const questionCountTypes = ['single', 'multiple', 'fill', 'short', 'matching'];

function usesQuestionTypeCounts(settings) {
  return settings.useTypeCounts === true && settings.type === 'all' && settings.mode === 'practice'
    && questionCountTypes.some(type => Number(settings[`${type}Count`] || 0) > 0);
}

function updateHomeCountControls(settings) {
  const canConfigure = settings.type === 'all' && settings.mode === 'practice';
  if ($('useTypeCounts')) $('useTypeCounts').disabled = !canConfigure;
  $('typeCountGrid')?.classList.toggle('hidden', !canConfigure || settings.useTypeCounts !== true);
  if ($('countInput')) $('countInput').disabled = usesQuestionTypeCounts(settings);
}

function buildPool(settings, candidates = questions) {
  const mode = settings.mode;
  const type = settings.type;
  const topics = new Set(settings.topics || []);
  let pool = candidates.filter(q => topics.has(questionPathKey(q)));
  if (type !== 'all') pool = pool.filter(q => q.type === type);
  if (mode === 'wrong') {
    const wrongIds = new Set(getWrongIds());
    pool = pool.filter(q => wrongIds.has(q.id));
  }
  const explicitCounts = usesQuestionTypeCounts(settings);
  if (explicitCounts) {
    let picked = [];
    questionCountTypes.forEach(tp => {
      const n = Number(settings[`${tp}Count`] || 0);
      if (n > 0) {
        const arr = pool.filter(q => q.type === tp);
        picked.push(...(settings.order === 'random' ? shuffle(arr) : arr).slice(0, n));
      }
    });
    pool = picked;
  } else if (settings.singleFirst && type === 'all') {
    const singles = pool.filter(q => q.type === 'single');
    const multiples = pool.filter(q => q.type === 'multiple');
    const others = pool.filter(q => q.type !== 'single' && q.type !== 'multiple');
    pool = settings.order === 'random' ? [...shuffle(singles), ...shuffle(multiples), ...shuffle(others)] : [...singles, ...multiples, ...others];
  } else if (settings.order === 'random') {
    pool = shuffle(pool);
  }
  const count = Math.max(1, Number(settings.count || 30));
  if (mode !== 'review' && !explicitCounts) pool = pool.slice(0, Math.min(count, pool.length));
  return pool.map(q => prepareQuestion(q, settings));
}


async function goPractice(options = {}) {
  const { wrongBookCourse, favoriteCourse } = options;
  let topics;
  if (wrongBookCourse) {
    if (!getWrongQuestions(wrongBookCourse).length) return;
  } else if (favoriteCourse) {
    if (!getFavoriteQuestions(favoriteCourse).length) return;
  } else {
    const settings = collectHomeSettings();
    topics = options.topics || settings.topics;
    if (!topics.length) {
      alert('至少选择一个专题再开始。');
      return;
    }
    saveSettings({ ...settings, topics });
  }
  if (options.restart) {
    // 重新开始：若本地有未刷完且做过题的进度，先存档历史，再强制重建题池。
    // 一题没做的空轮不归档（archiveRoundIfAttempted 内部判断）。
    let archiveSafe = false;
    try { archiveSafe = await archiveRoundIfAttempted(getLocalProgressState()); } catch (err) {}
    if (!archiveSafe) {
      alert('历史记录暂存失败，当前进度已保留。请释放浏览器存储空间后重试。');
      return;
    }
    sessionStorage.removeItem('quiz_pending_favorite_course');
    sessionStorage.removeItem('quiz_pending_wrong_book');
    if (wrongBookCourse || favoriteCourse) {
      sessionStorage.removeItem('quiz_pending_topics');
      if (wrongBookCourse) sessionStorage.setItem('quiz_pending_wrong_book', wrongBookCourse);
      else sessionStorage.setItem('quiz_pending_favorite_course', favoriteCourse);
    } else {
      sessionStorage.setItem('quiz_pending_topics', JSON.stringify(topics));
    }
    localStorage.setItem(FORCE_RESTART_KEY, '1');
    await clearSavedProgress();
  }
  window.location.href = 'practice.html';
}

function modeName(mode) {
  return mode === 'review' ? '答案速背' : mode === 'wrong' ? '错题重做' : '刷题模式';
}

function typeName(type) {
  return type === 'single' ? '单选题' : type === 'multiple' ? '多选题' : type === 'fill' ? '填空题' : type === 'short' ? '简答题' : type === 'matching' ? '匹配题' : '全部题型';
}

function restoreProgressIfMatched(settings) {
  const saved = loadProgress();
  if (!saved || !Array.isArray(saved.pool) || !saved.pool.length) return false;
  // 继续刷题：不管设置怎么变，始终恢复上次进度
  // 过滤掉已不存在的题目（比如被删除了的）
  const validIds = new Set(questions.map(q => q.id));
  saved.pool = saved.pool.filter(q => validIds.has(q.id));
  if (!saved.pool.length) return false;
  saved.currentIndex = Math.max(0, Math.min(saved.currentIndex || 0, saved.pool.length - 1));
  saved.bankSize = questions.length;

  state.settings = { ...settings, ...saved.settings };
  if (!Array.isArray(state.settings.topics)) state.settings.topics = settings.topics;
  state.pool = saved.pool;
  state.currentIndex = Math.max(0, Math.min(Number(saved.currentIndex || 0), state.pool.length - 1));
  state.right = 0;
  state.wrong = 0;
  state.selected = new Set();
  state.checked = false;
  state.current = null;
  state.history = Array.isArray(saved.history) ? saved.history : [];
  state.historyOpen = false;
  state.drafts = saved.drafts || {};
  state.wrongReplayCount = Number(saved.wrongReplayCount || 0);
  state.roundId = Number(saved.roundId || saved.savedAt) || Date.now();
  state.progressRestored = true;
  return true;
}

function applyPracticeHeader(settings, pool) {
  const mode = settings.favoriteCourse ? '收藏练习' : modeName(settings.mode);
  if ($('modePill')) $('modePill').textContent = mode;
  if ($('topicPill')) $('topicPill').textContent = pool.length ? `本轮 ${pool.length} 题` : '没有可用题目';
  if ($('practiceSub')) {
    const topicText = settings.favoriteCourse || settings.wrongBookCourse || (settings.topics.length === allTopicKeys().length ? '全部专题' : `${settings.topics.length} 个小专题`);
    const resumeText = state.progressRestored ? ' · 已恢复上次进度' : '';
    const singleFirstText = settings.singleFirst && settings.type === 'all' ? ' · 单选在前' : '';
    $('practiceSub').textContent = `${mode} · ${typeName(settings.type)} · ${topicText} · ${settings.order === 'random' ? '随机' : '按顺序'}${singleFirstText}${resumeText}`;
  }
}

function showEmptyQuiz(settings) {
  const empty = $('emptyState');
  if (!empty) return;
  empty.classList.remove('hidden');
  if (settings.wrongBookCourse) {
    empty.innerHTML = '<h2>这个专题还没有错题</h2><p>可以返回首页继续练习。</p>';
    return;
  }
  if (settings.favoriteCourse) {
    empty.innerHTML = '<h2>这个专题还没有收藏题目</h2><p>可以返回首页继续练习。</p>';
    return;
  }
  const selectedTopics = new Set(settings.topics);
  const blockedByTypeCounts = settings.mode === 'practice' && usesQuestionTypeCounts(settings)
    && questions.some(q => selectedTopics.has(questionPathKey(q)));
  if (!blockedByTypeCounts) {
    empty.innerHTML = '<h2>没有找到符合条件的题目</h2><p>可以返回首页换个专题或题型。</p>';
    return;
  }
  empty.innerHTML = `<div>
    <h2>所选小专题中没有符合分题型数量设置的题目</h2>
    <div class="actions"><button class="primary" type="button">按本轮题数抽题</button></div>
  </div>`;
  empty.querySelector('button').addEventListener('click', () => {
    startQuiz({ ...settings, useTypeCounts: false }, { resume: false });
  }, { once: true });
}

function startQuiz(settings, options = {}) {
  clearAutoTimer();
  let cetLaunch = settings._cet6 || null;
  try {
    const pendingCet = JSON.parse(sessionStorage.getItem('quiz_pending_cet6_launch') || 'null');
    if (pendingCet) {
      cetLaunch = pendingCet;
      sessionStorage.removeItem('quiz_pending_cet6_launch');
      options.resume = false;
    }
  } catch (_) {}
  // 如果从首页带了新选题，用 sessionStorage 中的选题覆盖
  // 重新开始：从 sessionStorage 获取选题并重建题池
  const pending = sessionStorage.getItem('quiz_pending_topics');
  if (pending) {
    try {
      settings.topics = JSON.parse(pending);
      sessionStorage.removeItem('quiz_pending_topics');
      options.resume = false;
    } catch(e) {}
  }
  const shouldResume = options.resume !== false;
  let restored = false;
  if (shouldResume) restored = restoreProgressIfMatched(settings);

  if (!restored) {
    let pool;
    if (settings.wrongBookCourse || settings.favoriteCourse) {
      const bookQuestions = settings.wrongBookCourse
        ? getWrongQuestions(settings.wrongBookCourse) : getFavoriteQuestions(settings.favoriteCourse);
      settings = {
        ...settings, mode: settings.wrongBookCourse ? 'wrong' : 'practice', type: 'all', count: bookQuestions.length,
        useTypeCounts: false, singleCount: 0, multipleCount: 0, fillCount: 0, shortCount: 0, matchingCount: 0,
        topics: [...new Set(bookQuestions.map(questionPathKey))],
      };
      pool = buildPool(settings, bookQuestions);
    } else if (cetLaunch) {
      const launchQuestions = getCet6PaperQuestions(cetLaunch.paperId, cetLaunch.section);
      settings = {
        ...settings, mode: 'practice', type: 'all', order: 'sequential',
        count: launchQuestions.length, singleFirst: false, shuffleOptions: false,
        autoSubmit: false, autoNextCorrect: false,
        useTypeCounts: false, singleCount: 0, multipleCount: 0, fillCount: 0, shortCount: 0, matchingCount: 0,
        topics: [...new Set(launchQuestions.map(questionPathKey))],
        _cet6: cetLaunch,
      };
      pool = launchQuestions.map(q => prepareQuestion(q, settings));
    } else {
      pool = buildPool(settings);
    }
    state.settings = settings;
    state.pool = pool;
    state.currentIndex = 0;
    state.right = 0;
    state.wrong = 0;
    state.selected = new Set();
    state.checked = false;
    state.current = null;
    state.history = [];
    state.historyOpen = false;
    state.drafts = {};
    state.wrongReplayCount = 0;
    state.progressRestored = false;
    state.roundId = Date.now();
  }

  updateStats();
  $('emptyState')?.classList.add('hidden');
  $('questionCard')?.classList.add('hidden');
  $('reviewList')?.classList.add('hidden');
  resetLocalAiPanel();
  closeHistory(false);
  applyPracticeHeader(state.settings, state.pool);

  if (!state.pool.length) {
    showEmptyQuiz(state.settings);
    return;
  }
  saveProgress({ touch: !restored });
  if (state.settings.mode === 'review') renderReview(state.pool);
  else renderQuestion();
}

function applyCloudProgressToActiveQuiz(result) {
  if (!isPracticePage()) return;
  if (result?.deleted) {
    startQuiz(readSettings(), { resume: false });
    return;
  }
  const restored = restoreProgressIfMatched(readSettings());
  if (!restored) return;
  updateStats();
  applyPracticeHeader(state.settings || readSettings(), state.pool);
  if (state.settings?.mode === 'review') renderReview(state.pool);
  else renderQuestion();
}

function favoriteButtonText(favorite) {
  return favorite ? '★ 已收藏' : '☆ 收藏';
}

function updateFavoriteButton(button, favorite) {
  button.textContent = favoriteButtonText(favorite);
  button.setAttribute('aria-pressed', String(favorite));
}

function questionFavoriteButton(q, favorite) {
  return `<button class="question-favorite" type="button" aria-label="收藏本题"
    aria-pressed="${favorite}" data-question-id="${escapeHtml(q.id)}">${favoriteButtonText(favorite)}</button>`;
}

function renderReview(pool) {
  resetLocalAiPanel();
  renderQuestionMaterial(null);
  const box = $('reviewList');
  if (!box) return;
  box.classList.remove('hidden');
  const favoriteIds = getFavoriteIds();
  box.innerHTML = pool.map((q, i) => `
    <article class="review-item">
      <div class="question-meta"><span>${i + 1}. ${escapeHtml(q.topic)} · ${renderTypeName(q.type)} · 原题号 ${q.number}</span>${questionFavoriteButton(q, favoriteIds.has(q.id))}</div>
      <h3>${renderMarkdown(q.text)}</h3>
      ${questionMaterial(q) ? `<details class="review-material"><summary>阅读材料 / 听力与原卷</summary>${materialReviewHtml(q)}</details>` : ''}
      ${isChoiceType(q.type) ? `<ol type="A">${q.options.map(o => `<li>${renderMarkdown(o.text)}</li>`).join('')}</ol>` : ''}
      ${q.type === 'matching' ? `<ol class="review-matching-list">${q.matchingPairs.map(pair => `<li>${renderMarkdown(pair.prompt)}<br><b>${escapeHtml(pair.answer)}</b></li>`).join('')}</ol>` : ''}
      <div class="review-answer">${isChoiceType(q.type) ? `答案：${escapeHtml(q.answer)}　` : '参考答案：'}${renderMarkdown(answerText(q))}</div>
    </article>
  `).join('');
  if ($('progressBar')) $('progressBar').style.width = '100%';
}

function historyRecordForIndex(index) {
  return state.history.find(item => item.roundIndex === index) || null;
}

function restoreSolvedQuestion(record) {
  if (!record || !state.current) return;
  state.checked = true;
  if (isChoiceType(state.current.type)) {
    state.selected = new Set((record.selected || '').split('').filter(Boolean));
    document.querySelectorAll('.option').forEach(el => {
      const label = el.dataset.label;
      const isSelected = state.selected.has(label);
      const isRight = state.current.answer.includes(label);
      el.classList.toggle('selected', isSelected);
      if (isRight) el.classList.add('correct');
      if (isSelected && !isRight) el.classList.add('wrong');
      const input = el.querySelector('input');
      if (input) { input.checked = isSelected; input.disabled = true; }
    });
  } else {
    if (state.current.type === 'matching') {
      restoreMatchingAnswer(record.selected || '');
      setMatchingDisabled(true);
    }
    if (state.current.type === 'fill' && fillBlankCount(state.current) >= 2) {
      fillBlanksFromValue(record.selected || '');
      setFillBlanksDisabled(true);
    } else if ($('fillAnswerInput')) {
      $('fillAnswerInput').value = record.selected || ''; $('fillAnswerInput').disabled = true;
    }
    if ($('shortAnswerInput')) { $('shortAnswerInput').value = record.selected || ''; $('shortAnswerInput').disabled = true; }
  }
  $('answerBox')?.classList.remove('hidden');
  if (state.current.type === 'matching') {
    renderMatchingFeedback(record);
  } else if ($('answerBox')) {
    const label = record.result === 'show' ? '已查看答案' : (record.result === 'right' ? '回答正确 ✅' : '回答错误 ❌');
    $('answerBox').innerHTML = `${label}<br><b>${isChoiceType(state.current.type) ? '正确答案：' + escapeHtml(state.current.answer) : '参考答案：'}</b><br>${renderMarkdown(answerText(state.current))}`;
  }
  $('submitBtn')?.classList.add('hidden');
  $('showBtn')?.classList.add('hidden');
  $('localAiJudgeBtn')?.classList.add('hidden');
  if (record.result === 'wrong') $('retryWrongBtn')?.classList.remove('hidden');
  else $('retryWrongBtn')?.classList.add('hidden');
  $('nextBtn')?.classList.remove('hidden');
  if ($('nextBtn')) $('nextBtn').textContent = state.currentIndex < state.pool.length - 1 ? '下一题' : '完成本轮';
}


function resetWrongQuestionForRetry(record) {
  // 进入错题重做状态后，清空旧错误选择，并隐藏正确答案、题解和评论。
  state.checked = false;
  state.selected = new Set();
  delete state.drafts[state.currentIndex];
  document.querySelectorAll('.option').forEach(el => {
    el.classList.remove('selected', 'correct', 'wrong');
    const input = el.querySelector('input');
    if (input) { input.checked = false; input.disabled = false; }
  });
  if ($('fillAnswerInput')) { $('fillAnswerInput').value = ''; $('fillAnswerInput').disabled = false; }
  if ($('fillBlanksArea')) { fillBlanksFromValue(''); setFillBlanksDisabled(false); }
  if ($('matchingArea')) { restoreMatchingAnswer('[]'); setMatchingDisabled(false); }
  if ($('shortAnswerInput')) { $('shortAnswerInput').value = ''; $('shortAnswerInput').disabled = false; }
  $('answerBox')?.classList.remove('hidden');
  if ($('answerBox')) $('answerBox').innerHTML = '这道题之前答错了，已清空原来的错误作答。重新作答，答对后题号会变成绿色。';
  $('submitBtn')?.classList.remove('hidden');
  $('showBtn')?.classList.remove('hidden');
  $('retryWrongBtn')?.classList.add('hidden');
  $('nextBtn')?.classList.add('hidden');
  if ($('localAiJudgeStatus')) $('localAiJudgeStatus').textContent = '';
  resetAiJudgeForQuestion();
  renderQuestionNotes(state.current);
}


function beginRetryCurrentWrongQuestion() {
  const record = historyRecordForIndex(state.currentIndex);
  if (!record || record.result !== 'wrong') return;
  resetWrongQuestionForRetry(record);
  saveProgress();
}

function renderDraftSelection() {
  const draft = state.drafts[state.currentIndex];
  if (draft === undefined || state.checked) return;
  const q = state.current;
  if (!q) return;
  if (q.type === 'matching') {
    const saved = typeof draft === 'object' ? (draft.text || '') : String(draft || '');
    restoreMatchingAnswer(saved);
    return;
  }
  if (!isChoiceType(q.type)) {
    const val = typeof draft === 'object' ? (draft.text || '') : String(draft || '');
    if (q.type === 'fill') {
      if (fillBlankCount(q) >= 2) fillBlanksFromValue(val);
      else if ($('fillAnswerInput')) $('fillAnswerInput').value = val;
    }
    if (q.type === 'short' && $('shortAnswerInput')) $('shortAnswerInput').value = val;
    return;
  }
  const selectedText = typeof draft === 'object' ? (draft.selected || '') : String(draft || '');
  state.selected = new Set(selectedText.split('').filter(Boolean));
  document.querySelectorAll('.option').forEach(el => {
    const checked = state.selected.has(el.dataset.label);
    el.classList.toggle('selected', checked);
    const input = el.querySelector('input');
    if (input) input.checked = checked;
  });
}


function renderQuestion() {
  $('matchingOptionsDialog')?.close();
  clearAutoTimer();
  if (state.currentIndex >= state.pool.length) return finishQuiz();
  state.current = state.pool[state.currentIndex];
  state.selected = new Set();
  state.checked = false;
  const q = state.current;
  applyPracticeHeader(state.settings || readSettings(), state.pool);
  renderQuestionMaterial(q);
  refreshLocalAiQuestionPanel();
  $('questionCard')?.classList.remove('hidden');
  $('questionCard')?.classList.toggle('matching-question', q.type === 'matching');
  $('emptyState')?.classList.add('hidden');
  $('answerBox')?.classList.add('hidden');
  if ($('answerBox')) $('answerBox').innerHTML = '';
  $('submitBtn')?.classList.remove('hidden');
  $('showBtn')?.classList.remove('hidden');
  $('retryWrongBtn')?.classList.add('hidden');
  $('nextBtn')?.classList.add('hidden');
  if ($('localAiJudgeStatus')) $('localAiJudgeStatus').textContent = '';
  resetAiJudgeForQuestion();
  if ($('nextBtn')) $('nextBtn').textContent = '下一题';
  if ($('questionMeta')) $('questionMeta').innerHTML = `<span>第 ${state.currentIndex + 1} / ${state.pool.length} 题</span><span>${escapeHtml(q.topic)}</span><span>${renderTypeName(q.type)}</span><span>原题号 ${q.number}</span>${isChoiceType(q.type) ? `<span>${q.optionShuffled ? '选项已乱序' : '选项未乱序'}</span>` : ''}${questionFavoriteButton(q, getFavoriteIds().has(q.id))}`;
  if ($('questionText')) $('questionText').innerHTML = renderMarkdown(q.text);
  if ($('optionsBox')) {
    if (isChoiceType(q.type)) {
      $('optionsBox').classList.remove('hidden');
      $('optionsBox').innerHTML = q.options.map(o => `
        <label class="option" data-label="${o.label}">
          <input type="${q.type === 'multiple' ? 'checkbox' : 'radio'}" name="opt" value="${o.label}" />
          <span><span class="option-label">${o.label}.</span> ${renderMarkdown(o.text)}</span>
        </label>
      `).join('');
    } else {
      $('optionsBox').innerHTML = '';
      $('optionsBox').classList.add('hidden');
    }
  }
  if ($('textAnswerBox')) {
    $('textAnswerBox').classList.toggle('hidden', isChoiceType(q.type));
    const blankCount = q.type === 'fill' ? fillBlankCount(q) : 0;
    const multiBlank = blankCount >= 2;
    // 单空沿用原单行输入框；多空时改用动态多框，隐藏单行框。
    if ($('fillAnswerInput')) {
      $('fillAnswerInput').classList.toggle('hidden', q.type !== 'fill' || multiBlank);
      $('fillAnswerInput').value = '';
      $('fillAnswerInput').disabled = false;
    }
    if ($('fillBlanksArea')) {
      if (q.type === 'fill' && multiBlank) renderFillBlanks(blankCount);
      else { $('fillBlanksArea').innerHTML = ''; $('fillBlanksArea').classList.add('hidden'); }
    }
    if ($('matchingArea')) {
      if (q.type === 'matching') renderMatchingQuestion(q);
      else { $('matchingArea').innerHTML = ''; $('matchingArea').classList.add('hidden'); }
    }
    if ($('shortAnswerInput')) {
      $('shortAnswerInput').classList.toggle('hidden', q.type !== 'short');
      $('shortAnswerInput').value = '';
      $('shortAnswerInput').disabled = false;
    }
  }
  document.querySelectorAll('.option').forEach(el => {
    el.addEventListener('click', (event) => { event.preventDefault(); selectOption(el.dataset.label); });
  });
  const oldRecord = historyRecordForIndex(state.currentIndex);
  if (oldRecord) {
    // 已做错的题跳回来时先展示原来的错题结果，并允许查看题解/评论；
    // 真正点击“重新作答”后才清空答案并隐藏题解/评论。
    restoreSolvedQuestion(oldRecord);
  } else {
    renderDraftSelection();
  }
  renderQuestionNotes(q);
  renderHistory();
  updateStats();
  syncMaterialSelection?.();
  saveProgress();
}

function selectOption(label) {
  if (state.checked) return;
  const q = state.current;
  if (!q) return;
  if (q.type === 'single') state.selected = new Set([label]);
  else {
    if (state.selected.has(label)) state.selected.delete(label);
    else state.selected.add(label);
  }
  document.querySelectorAll('.option').forEach(el => {
    const checked = state.selected.has(el.dataset.label);
    el.classList.toggle('selected', checked);
    const input = el.querySelector('input');
    input.checked = checked;
  });
  state.drafts[state.currentIndex] = [...state.selected].sort().join('');
  saveProgress();
  if (q.type === 'single' && state.settings?.autoSubmit) {
    setTimeout(() => submitAnswer(false), 0);
  }
}


function saveTextAnswerDraft() {
  if (!state.current || isChoiceType(state.current.type) || state.checked) return;
  state.drafts[state.currentIndex] = { text: currentTextAnswer() };
  saveProgress();
}

function selectedAnswerText(q, selectedAns) {
  if (!selectedAns) return isChoiceType(q.type) ? '未选择' : '未作答';
  if (!isChoiceType(q.type)) return selectedAns;
  return selectedAns.split('').map(letter => {
    const opt = q.options.find(o => o.label === letter);
    return opt ? `${letter}. ${opt.text}` : letter;
  }).join('；');
}

function renderMatchingQuestion(q) {
  const area = $('matchingArea');
  if (!area) return;
  const options = q.matchingOptions || [];
  area.classList.remove('hidden');
  area.innerHTML = `<div id="matchingSummary" class="matching-summary" role="status" aria-live="polite"></div>
    <div class="matching-list">${(q.matchingPairs || []).map((pair, index) => `
      <div class="matching-row">
        <span class="matching-number">${index + 1}</span>
        <div class="matching-content">
          <div id="matchingPrompt${index}" class="matching-prompt">${renderMarkdown(pair.prompt)}</div>
          <div class="matching-answer-control">
            <select class="matching-select" data-matching-index="${index}" aria-labelledby="matchingPrompt${index}" aria-describedby="matchingFeedback${index}">
              <option value="">选择对应术语</option>
              ${options.map(option => `<option value="${escapeHtml(option)}">${escapeHtml(option)}</option>`).join('')}
            </select>
            <button type="button" class="matching-answer-button" data-matching-index="${index}" aria-haspopup="dialog" aria-describedby="matchingPrompt${index} matchingFeedback${index}">
              <span class="matching-answer-value">选择对应术语</span><span aria-hidden="true">⌄</span>
            </button>
            <p id="matchingFeedback${index}" class="matching-feedback" hidden></p>
          </div>
        </div>
      </div>
    `).join('')}</div>`;
  area.querySelectorAll('.matching-select').forEach(select => {
    select.addEventListener('change', () => {
      renderMatchingFeedback();
      saveTextAnswerDraft();
    });
  });
  area.querySelectorAll('.matching-answer-button').forEach(button => {
    button.addEventListener('click', () => openMatchingOptions(Number(button.dataset.matchingIndex)));
  });
  renderMatchingFeedback();
}

function openMatchingOptions(index) {
  const q = state.current;
  const select = $('matchingArea')?.querySelectorAll('.matching-select')[index];
  if (!q || q.type !== 'matching' || state.checked || !select || select.disabled) return;
  $('matchingOptionsDialog')?.close();
  const dialog = document.createElement('dialog');
  dialog.id = 'matchingOptionsDialog';
  dialog.className = 'matching-picker';
  dialog.setAttribute('aria-labelledby', 'matchingPickerTitle');
  dialog.setAttribute('aria-describedby', 'matchingPickerPrompt');
  dialog.innerHTML = `
    <header class="matching-picker-head">
      <h2 id="matchingPickerTitle">第 ${index + 1} 项 · 选择术语</h2>
      <form method="dialog"><button type="submit" class="matching-picker-close" aria-label="关闭术语选择">×</button></form>
    </header>
    <p id="matchingPickerPrompt" class="matching-picker-prompt">${renderMarkdown(q.matchingPairs[index].prompt)}</p>
    <div class="matching-picker-options">
      ${q.matchingOptions.map((option, optionIndex) => `
        <button type="button" class="matching-picker-option" data-option-index="${optionIndex}" aria-pressed="${select.value === option}">${escapeHtml(option)}</button>
      `).join('')}
    </div>
    <button type="button" class="matching-picker-clear" ${select.value ? '' : 'disabled'}>清空本项</button>`;
  dialog.addEventListener('close', () => dialog.remove());
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const bounds = dialog.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close();
  });
  dialog.querySelector('.matching-picker-options').addEventListener('click', event => {
    const button = event.target.closest('.matching-picker-option');
    if (!button || state.current !== q || state.checked) return;
    select.value = q.matchingOptions[Number(button.dataset.optionIndex)];
    select.dispatchEvent(new Event('change', { bubbles: true }));
    dialog.close();
  });
  dialog.querySelector('.matching-picker-clear').addEventListener('click', () => {
    select.value = '';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    dialog.close();
  });
  document.body.appendChild(dialog);
  dialog.showModal();
}

function renderMatchingFeedback(record = null) {
  const q = state.current;
  const area = $('matchingArea');
  if (!area || q?.type !== 'matching') return;
  let answered = 0;
  let right = 0;
  const showOnly = record?.result === 'show';
  area.querySelectorAll('.matching-select').forEach((select, index) => {
    const row = select.closest('.matching-row');
    const button = row.querySelector('.matching-answer-button');
    const feedback = row.querySelector('.matching-feedback');
    const pair = q.matchingPairs[index];
    const correct = Boolean(select.value) && normalizeFreeText(select.value) === normalizeFreeText(pair.answer);
    if (select.value) answered++;
    if (correct) right++;
    row.classList.toggle('has-answer', Boolean(select.value));
    button.querySelector('.matching-answer-value').textContent = select.value || '选择对应术语';
    button.setAttribute('aria-label', `第 ${index + 1} 项，${select.value || '选择对应术语'}`);
    feedback.hidden = !record;
    select.removeAttribute('aria-invalid');
    button.removeAttribute('aria-invalid');
    delete row.dataset.result;
    if (!record) { feedback.textContent = ''; return; }
    row.dataset.result = showOnly ? 'reference' : correct ? 'correct' : select.value ? 'wrong' : 'unanswered';
    if (showOnly) feedback.textContent = `正确答案 ${pair.answer}`;
    else if (correct) feedback.textContent = '✓ 正确';
    else {
      feedback.innerHTML = `<span>${select.value ? '× 错误' : '未作答'}</span><span class="matching-correction">正确答案 <b>${escapeHtml(pair.answer)}</b></span>`;
      select.setAttribute('aria-invalid', 'true');
      button.setAttribute('aria-invalid', 'true');
    }
  });
  const total = q.matchingPairs.length;
  if ($('matchingSummary')) {
    $('matchingSummary').textContent = record
      ? (showOnly ? `参考答案 · 共 ${total} 项` : `正确 ${right} · 错误 ${answered - right} · 未答 ${total - answered}`)
      : `已选 ${answered} / ${total} 项`;
  }
  if (record && $('answerBox')) {
    const label = showOnly ? '已查看答案' : record.result === 'right' ? '回答正确' : '回答错误';
    const summary = showOnly ? `共 ${total} 项` : `答对 ${right} / ${total} 项`;
    $('answerBox').innerHTML = `<strong>${label}</strong><span class="matching-result-count">${summary}</span><div id="questionStatsArea" class="question-stats-area">${isStandaloneMode() ? '' : '正在加载全站统计...'}</div>`;
  }
}

function currentMatchingAnswer() {
  const area = $('matchingArea');
  if (!area) return '';
  const values = [...area.querySelectorAll('.matching-select')].map(select => select.value || '');
  return values.some(Boolean) ? JSON.stringify(values) : '';
}

function restoreMatchingAnswer(value) {
  const area = $('matchingArea');
  if (!area) return;
  let values = [];
  try { values = JSON.parse(value || '[]'); } catch (_) {}
  area.querySelectorAll('.matching-select').forEach((select, index) => {
    select.value = Array.isArray(values) ? values[index] || '' : '';
  });
  renderMatchingFeedback();
}

function setMatchingDisabled(disabled) {
  $('matchingArea')?.querySelectorAll('.matching-select, .matching-answer-button').forEach(input => { input.disabled = Boolean(disabled); });
}

// 填空题答案的空数：答案有几行就是几个空。
function fillBlankCount(q) {
  if (!q || q.type !== 'fill') return 1;
  const blanks = parseFillAnswer(q.answer || q.reference || '');
  return Math.max(1, blanks.length);
}
function isTextAnswerCorrect(q, text) {
  if (q && q.type === 'matching') {
    let values = [];
    try { values = JSON.parse(text || '[]'); } catch (_) { return false; }
    return Array.isArray(values) && q.matchingPairs.length > 0 && q.matchingPairs.length === values.length
      && q.matchingPairs.every((pair, index) => normalizeFreeText(pair.answer) === normalizeFreeText(values[index] || ''));
  }
  if (q && q.type === 'fill') {
    const blanks = parseFillAnswer(q.answer || q.reference || '');
    if (!blanks.length) return false;
    // 用户作答也按行拆分，逐空比对：每个空都答对才算对。
    const userBlanks = String(text || '').replace(/\r\n/g, '\n').split('\n');
    const normalizeAnswer = q.exactFill ? value => value.trim() : normalizeFreeText;
    return blanks.every((accepted, i) => {
      const user = normalizeAnswer(userBlanks[i] || '');
      if (!user) return false;
      return accepted.some(ans => user === normalizeAnswer(ans));
    });
  }
  // 简答题（或无类型）：整段匹配任意一种可接受写法。
  const user = normalizeFreeText(text);
  if (!user) return false;
  const accepted = String(q.answer || q.reference || '').split(/[|;；、，,\/\n]/).map(normalizeFreeText).filter(Boolean);
  return accepted.some(ans => user === ans);
}
// 收集填空各空的输入，用换行拼成与答案对应的字符串；简答题取文本域。
function currentTextAnswer() {
  const q = state.current;
  if (!q || isChoiceType(q.type)) return '';
  if (q.type === 'matching') return currentMatchingAnswer();
  if (q.type === 'short') return ($('shortAnswerInput')?.value || '').trim();
  const inputs = [...document.querySelectorAll('#fillBlanksArea .fill-blank-input')];
  if (inputs.length) {
    const vals = inputs.map(el => (el.value || '').trim());
    // 全空则返回空串（视为未作答）；否则用换行拼接，保留空行占位。
    return vals.some(Boolean) ? vals.join('\n') : '';
  }
  return ($('fillAnswerInput')?.value || '').trim();
}

// 渲染多空填空的多个输入框（第 1 空、第 2 空...）。
function renderFillBlanks(count) {
  const area = $('fillBlanksArea');
  if (!area) return;
  area.classList.remove('hidden');
  area.innerHTML = Array.from({ length: count }, (_, i) => `
    <div class="fill-blank-row">
      <span class="fill-blank-label">第 ${i + 1} 空</span>
      <input type="text" class="fill-blank-input" autocomplete="off" spellcheck="false" autocorrect="off" autocapitalize="off" data-blank-index="${i}" placeholder="请输入第 ${i + 1} 空答案" />
    </div>
  `).join('');
  area.querySelectorAll('.fill-blank-input').forEach(input => {
    input.addEventListener('input', saveTextAnswerDraft);
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      const inputs = [...area.querySelectorAll('.fill-blank-input')];
      const idx = inputs.indexOf(input);
      // 最后一个空回车提交；否则跳到下一个空。
      if (idx >= 0 && idx < inputs.length - 1) inputs[idx + 1].focus();
      else submitAnswer(false);
    });
  });
}
// 把换行拼接的填空作答回填到多个输入框（用于草稿/已答恢复）。
function fillBlanksFromValue(value) {
  const area = $('fillBlanksArea');
  if (!area) return;
  const parts = String(value || '').replace(/\r\n/g, '\n').split('\n');
  area.querySelectorAll('.fill-blank-input').forEach((input, i) => { input.value = parts[i] || ''; });
}
function setFillBlanksDisabled(disabled) {
  const area = $('fillBlanksArea');
  if (!area) return;
  area.querySelectorAll('.fill-blank-input').forEach(input => { input.disabled = Boolean(disabled); });
}


function addHistoryRecord(q, selectedAns, forceShow, correct) {
  const existing = state.history.find(item => item.id === q.id && item.roundIndex === state.currentIndex);
  let result = forceShow ? 'show' : (correct ? 'right' : 'wrong');
  // 已经答错的题，只有重新答对才会变成绿色；单纯看答案仍然保留错误状态。
  if (forceShow && existing?.result === 'wrong') result = 'wrong';
  const record = {
    id: q.id,
    roundIndex: state.currentIndex,
    numberInRound: state.currentIndex + 1,
    topic: q.topic,
    type: q.type,
    number: q.number,
    text: q.text,
    options: q.options,
    answer: q.answer,
    selected: selectedAns,
    result,
  };
  if (existing) Object.assign(existing, record);
  else state.history.push(record);

  // 某道题曾经答错，后来在错题乱序重刷或跳题重答中答对后，所有同 ID 的红色题号都改成绿色。
  if (!forceShow && correct) {
    state.history.forEach(item => {
      if (item.id === q.id && item.result === 'wrong') {
        item.result = 'right';
        item.selected = selectedAns;
      }
    });
  }
  delete state.drafts[state.currentIndex];
  renderHistory();
  saveProgress();
}


function renderHistory() {
  const list = $('historyList');
  if (!list) return;
  if (!state.pool.length) {
    list.innerHTML = '<div class="history-empty">本轮还没有生成题目。</div>';
    updateStats();
    return;
  }
  const recordMap = new Map(state.history.map(item => [item.roundIndex, item]));
  list.innerHTML = `
    <div class="history-number-grid">
      ${state.pool.map((q, index) => {
        const item = recordMap.get(index);
        const result = item ? item.result : 'todo';
        const statusText = result === 'right' ? '正确' : result === 'wrong' ? '错误' : result === 'show' ? '看答案' : '未做';
        const isCurrent = index === state.currentIndex ? ' current' : '';
        return `<button class="history-number-btn history-jump ${result}${isCurrent}" type="button" data-index="${index}" title="第 ${index + 1} 题：${statusText}">
          <span>第 ${index + 1} 题</span><small>${statusText}</small>
        </button>`;
      }).join('')}
    </div>
    <p class="history-tip">灰色=未做，绿色=正确，红色=错误，黄色=看过答案。点任意题号都能跳转；红色错题跳回后可先看题解/评论，点“重新作答”后会隐藏题解和评论，答对后变绿。</p>
  `;
  updateStats();
}


function openHistory() {
  renderHistory();
  state.historyOpen = true;
  $('historyPanel')?.classList.remove('hidden');
  document.body.classList.add('history-open');
}

function closeHistory(update=true) {
  state.historyOpen = false;
  $('historyPanel')?.classList.add('hidden');
  document.body.classList.remove('history-open');
  if (update) updateStats();
}

function toggleHistory() {
  if (state.historyOpen) closeHistory();
  else openHistory();
}

function isDesktopHistoryLayout() {
  return window.matchMedia && window.matchMedia('(min-width: 901px)').matches;
}

function jumpToHistoryQuestion(index) {
  const num = Number(index);
  if (!Number.isInteger(num) || num < 0 || num >= state.pool.length) return;
  const keepHistoryOpen = state.historyOpen && isDesktopHistoryLayout();
  state.currentIndex = num;
  if (!keepHistoryOpen) closeHistory(false);
  renderQuestion();
  if (keepHistoryOpen) {
    state.historyOpen = true;
    $('historyPanel')?.classList.remove('hidden');
    document.body.classList.add('history-open');
    renderHistory();
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}


function scheduleAutoNext() {
  clearAutoTimer();
  if ($('answerBox')) $('answerBox').innerHTML += '<br><span class="auto-next-tip">答对了，自动进入下一题...</span>';
  state.autoTimer = setTimeout(() => {
    state.autoTimer = null;
    nextQuestion();
  }, AUTO_NEXT_DELAY);
}

function submitAnswer(forceShow=false) {
  const q = state.current;
  if (!q) return;
  let selectedAns = '';
  let correct = false;
  if (isChoiceType(q.type)) {
    if (!forceShow && !state.selected.size) { alert('先选择一个答案再提交。'); return; }
    selectedAns = [...state.selected].sort().join('');
    correct = selectedAns === q.answer;
  } else {
    selectedAns = currentTextAnswer();
    if (!forceShow && !selectedAns) { alert('请先输入答案再提交。'); return; }
    correct = !forceShow && (q.type === 'short' && !q.answer ? false : isTextAnswerCorrect(q, selectedAns));
  }
  state.checked = true;
  if (isChoiceType(q.type)) {
    document.querySelectorAll('.option').forEach(el => {
      const label = el.dataset.label;
      if (q.answer.includes(label)) el.classList.add('correct');
      if (state.selected.has(label) && !q.answer.includes(label)) el.classList.add('wrong');
      const input = el.querySelector('input');
      if (input) input.disabled = true;
    });
  } else {
    if ($('fillAnswerInput')) $('fillAnswerInput').disabled = true;
    setFillBlanksDisabled(true);
    setMatchingDisabled(true);
    if ($('shortAnswerInput')) $('shortAnswerInput').disabled = true;
  }
  const referenceOnlyShort = q.type === 'short' && !q.answer && q.reference && !forceShow;
  addHistoryRecord(q, selectedAns, forceShow || referenceOnlyShort, correct);

  const record = historyRecordForIndex(state.currentIndex);
  const wrongIds = getWrongIds();
  if (!forceShow && !referenceOnlyShort) {
    if (correct) setWrongIds(wrongIds.filter(id => id !== q.id));
    else setWrongIds([...wrongIds, q.id]);
  } else if (record?.result === 'wrong') {
    setWrongIds([...wrongIds, q.id]);
  }

  $('answerBox')?.classList.remove('hidden');
  if (q.type === 'matching') {
    renderMatchingFeedback(record);
  } else if ($('answerBox')) {
    const label = referenceOnlyShort ? '已查看参考答案' : (forceShow ? (record?.result === 'wrong' ? '仍标记为错误，请重新作答直到正确' : '答案') : (correct ? '回答正确 ✅' : '回答错误 ❌'));
    const answerLabel = isChoiceType(q.type) ? `正确答案：${escapeHtml(q.answer)}` : '参考答案：';
    let mineText = selectedAns;
    if (!isChoiceType(q.type) && q.type === 'fill' && fillBlankCount(q) >= 2) {
      const parts = String(selectedAns || '').split('\n');
      mineText = parts.map((v, i) => `第${i + 1}空：${v || '（空）'}`).join('　');
    }
    const mine = !forceShow && !isChoiceType(q.type) ? `<br><b>你的作答：</b><br>${renderMarkdown(mineText)}` : '';
    $('answerBox').innerHTML = `${label}<br><b>${answerLabel}</b><br>${renderMarkdown(answerText(q))}${mine}<div id="questionStatsArea" class="question-stats-area">${isStandaloneMode() ? '' : '正在加载全站统计...'}</div>`;
  }
  renderQuestionNotes(q);
  $('submitBtn')?.classList.add('hidden');
  $('showBtn')?.classList.add('hidden');
  $('localAiJudgeBtn')?.classList.add('hidden');
  if (record?.result === 'wrong') $('retryWrongBtn')?.classList.remove('hidden');
  else $('retryWrongBtn')?.classList.add('hidden');
  $('nextBtn')?.classList.remove('hidden');
  updateStats();
  saveProgress();
  if (q.type === 'matching') $('matchingArea')?.scrollIntoView({ block: 'start' });
  if (!forceShow && correct && q.type !== 'matching' && state.settings?.autoNextCorrect !== false) scheduleAutoNext();

  // 全站统计：同步模式下记录本题作答结果，拉取并显示全站正确率。
  if (!forceShow && !isStandaloneMode() && q) {
    recordQuestionAttemptToCloud(q.id, correct).then(stats => {
      const area = document.getElementById('questionStatsArea');
      if (area && stats && stats.total) {
        const rate = Math.round(stats.correct / stats.total * 100);
        area.innerHTML = `<span class="question-stats">全站统计：共 <b>${stats.total}</b> 次提交，正确率 <b>${rate}%</b></span>`;
      } else if (area && isStandaloneMode()) {
        area.innerHTML = '';
      }
    }).catch(() => {
      const area = document.getElementById('questionStatsArea');
      if (area) area.innerHTML = '';
    });
  } else if (isStandaloneMode()) {
    const area = document.getElementById('questionStatsArea');
    if (area) area.innerHTML = '';
  }
}


function shouldNotifyMultipleStart(prevIndex, nextIndex) {
  if (!state.settings?.singleFirst || state.settings?.type !== 'all') return false;
  const prev = state.pool[prevIndex];
  const next = state.pool[nextIndex];
  if (!prev || !next) return false;
  if (prev.type !== 'single' || next.type !== 'multiple') return false;
  // 只在第一次从单选区进入多选区时提醒，错题重刷追加的题不重复乱提醒。
  return !state.pool.slice(0, nextIndex).some(q => q.type === 'multiple');
}

function nextQuestion() {
  clearAutoTimer();
  const prevIndex = state.currentIndex;
  state.currentIndex++;
  saveProgress();
  renderQuestion();
  if (shouldNotifyMultipleStart(prevIndex, state.currentIndex)) {
    setTimeout(() => alert('单选题已刷完，下面开始多选题。'), 80);
  }
}

function getRemainingWrongQuestionIds() {
  return [...new Set(state.history.filter(item => item.result === 'wrong').map(item => item.id))];
}

function appendWrongReplayIfNeeded() {
  if (state.settings?.mode === 'review') return false;
  const wrongIds = getRemainingWrongQuestionIds();
  if (!wrongIds.length) return false;
  const replayQuestions = shuffle(wrongIds)
    .map(id => baseQuestionById(id))
    .filter(Boolean)
    .map(q => prepareQuestion(q, state.settings || readSettings()));
  if (!replayQuestions.length) return false;
  state.wrongReplayCount += 1;
  const startIndex = state.pool.length;
  state.pool.push(...replayQuestions);
  state.currentIndex = startIndex;
  if ($('practiceSub')) $('practiceSub').textContent = `正在乱序重刷错题 · 第 ${state.wrongReplayCount} 轮`;
  renderHistory();
  saveProgress();
  return true;
}

async function finishQuiz() {
  clearAutoTimer();
  if (appendWrongReplayIfNeeded()) {
    renderQuestion();
    if ($('answerBox')) {
      $('answerBox').classList.remove('hidden');
      $('answerBox').innerHTML = '上一轮还有错题，已自动把错题打乱后放到后面继续练。';
    }
    return;
  }

  $('questionCard')?.classList.add('hidden');
  resetLocalAiPanel();
  $('emptyState')?.classList.remove('hidden');
  const done = state.right + state.wrong;
  const rate = done ? Math.round(state.right / done * 100) : 0;
  // 刷完一轮：先存档历史记录（finished=true），再清当前进度。
  let archiveSafe = false;
  try { archiveSafe = await archiveRound(true, getLocalProgressState()); }
  catch (err) { console.warn('存档历史失败：', err); }
  if (!archiveSafe) {
    alert('历史记录暂存失败，当前进度已保留。请释放浏览器存储空间后重试。');
    return;
  }
  clearSavedProgress();
  if ($('emptyState')) $('emptyState').innerHTML = `<h2>本轮完成</h2><p>做题 ${done} 道，正确 ${state.right} 道，错误 ${state.wrong} 道，正确率 ${rate}%。</p><p>错题已经全部重刷到正确，错题本也会随答对自动减少。</p><div class="actions finish-actions">${state.settings.wrongBookCourse ? '' : '<button class="primary" type="button" onclick="clearSavedProgress(); startQuiz(state.settings.favoriteCourse ? state.settings : readSettings(), {resume:false})">再来一轮</button>'}<button class="ghost" type="button" onclick="window.location.href='index.html'">返回首页</button></div>`;
  if ($('progressBar')) $('progressBar').style.width = '100%';
}


function adminTopicOptions() {
  return Object.keys(summary).sort((a, b) => a.localeCompare(b, 'zh-CN'));
}

async function ensureAdminUnlocked(action, {
  title = '题库管理密码',
  description = '添加、修改、删除题目和选项需要输入管理密码。',
  submitLabel = '进入题库管理',
} = {}) {
  await loadAdminPasswordFromCloud();
  if (sessionStorage.getItem(ADMIN_AUTH_KEY) === 'ok' && getAdminCredential()) {
    action();
    return;
  }
  const overlay = document.createElement('div');
  overlay.className = 'auth-overlay admin-password-overlay';
  overlay.innerHTML = `
    <div class="auth-card">
      <h1>${escapeHtml(title)}</h1>
      <p>${escapeHtml(description)}</p>
      <input id="adminPasswordInput" type="password" autocomplete="current-password" placeholder="请输入管理密码" />
      <button id="adminPasswordSubmit" class="primary" type="button">${escapeHtml(submitLabel)}</button>
      <button id="adminPasswordCancel" class="ghost" type="button">取消</button>
      <div id="adminPasswordError" class="auth-error"></div>
      <span class="auth-hint">管理密码由云端验证，不会下载到浏览器。</span>
    </div>
  `;
  document.body.appendChild(overlay);
  const input = overlay.querySelector('#adminPasswordInput');
  const error = overlay.querySelector('#adminPasswordError');
  const submit = async () => {
    const password = String(input.value || '').trim();
    if (!password) return;
    const button = overlay.querySelector('#adminPasswordSubmit');
    button.disabled = true;
    error.textContent = '正在验证...';
    if (await verifyAdminPassword(password)) {
      rememberAdminCredential(password);
      overlay.remove();
      action();
    } else {
      error.textContent = '管理密码错误。';
      input.value = '';
      input.focus();
      button.disabled = false;
    }
  };
  overlay.querySelector('#adminPasswordSubmit')?.addEventListener('click', submit);
  overlay.querySelector('#adminPasswordCancel')?.addEventListener('click', () => overlay.remove());
  input?.addEventListener('keydown', (event) => { if (event.key === 'Enter') submit(); });
  setTimeout(() => input?.focus(), 50);
}





async function openInviteManageDialog() {
  document.getElementById('inviteManageOverlay')?.remove();
  const adminPassword = getAdminPassword();

  const overlay = document.createElement('div');
  overlay.id = 'inviteManageOverlay';
  overlay.className = 'auth-overlay admin-password-overlay';
  overlay.innerHTML = '<div class="auth-card" style="max-width:800px;width:95%;">'
    + '<h1>邀请码管理（一人一码）</h1>'
    + '<p>生成和管理邀请码。每个邀请码可单独设置使用次数、有效期和指定使用者。</p>'
    + '<div class="invite-manage-toolbar" style="display:flex;gap:8px;justify-content:center;margin-bottom:8px;">'
    + '<button id="inviteCreateBtn" class="primary" type="button">+ 生成新邀请码</button>'
    + '<button id="inviteRefreshBtn" class="ghost" type="button">刷新列表</button>'
    + '</div>'
    + '<div id="inviteCodeList" class="invite-code-list" style="max-height:420px;overflow:auto;"></div>'
    + '<div id="inviteManageStatus" class="auth-error" style="min-height:22px;margin-top:8px;"></div>'
    + '<button id="inviteCloseBtn" class="ghost" type="button" style="margin-top:8px;">关闭</button>'
    + '</div>';
  document.body.appendChild(overlay);

  const statusEl = overlay.querySelector('#inviteManageStatus');
  const listEl = overlay.querySelector('#inviteCodeList');

  const loadCodes = async () => {
    listEl.innerHTML = '<p style="text-align:center;color:#64748b;">正在加载...</p>';
    statusEl.textContent = '';
    try {
      const result = await adminListInviteCodes(adminPassword);
      const codes = result.codes || [];
      if (!codes.length) { listEl.innerHTML = '<p style="text-align:center;color:#64748b;padding:24px;">还没有邀请码，点击上方"生成新邀请码"创建。</p>'; return; }
      var html = '<table style="width:100%;border-collapse:collapse;font-size:13px;">'
        + '<thead><tr style="background:#f1f5f9;">'
        + '<th style="padding:8px;text-align:left;">邀请码</th>'
        + '<th style="padding:8px;text-align:center;width:60px;">次数</th>'
        + '<th style="padding:8px;text-align:left;min-width:60px;">指定给</th>'
        + '<th style="padding:8px;text-align:left;min-width:80px;">过期</th>'
        + '<th style="padding:8px;text-align:center;width:50px;">状态</th>'
        + '<th style="padding:8px;text-align:center;width:50px;">操作</th>'
        + '</tr></thead><tbody>';
      codes.forEach(function(c) {
        var sc = c.status === 'active' ? '#16a34a' : c.status === 'expired' ? '#a0a0a0' : '#dc2626';
        var st = c.status === 'active' ? '有效' : c.status === 'expired' ? '过期' : '禁用';
        var op = c.status !== 'active' ? 'opacity:0.55;' : '';
        var ui = c.max_uses > 0 ? (c.used_count + '/' + c.max_uses) : (c.used_count + '/不限');
        var ei = c.expires_at ? formatTime(new Date(c.expires_at).getTime()) : '-';
        var ai = c.assigned_to ? escapeHtml(c.assigned_to) : '<span style="color:#a0a0a0;">-</span>';
        var ni = c.notes ? '<br><small style="color:#64748b;">' + escapeHtml(c.notes) + '</small>' : '';
        var ab = c.status === 'active'
          ? '<button class="invite-action-btn ghost small-btn" data-code="' + escapeHtml(c.code) + '" data-action="disable">禁用</button>'
          : '<button class="invite-action-btn ghost small-btn" data-code="' + escapeHtml(c.code) + '" data-action="enable">启用</button>';
        html += '<tr style="border-bottom:1px solid #e5e7eb;' + op + '">'
          + '<td style="padding:8px;"><code style="font-weight:600;">' + escapeHtml(c.code) + '</code>' + ni + '</td>'
          + '<td style="padding:8px;text-align:center;">' + ui + '</td>'
          + '<td style="padding:8px;">' + ai + '</td>'
          + '<td style="padding:8px;font-size:12px;">' + ei + '</td>'
          + '<td style="padding:8px;text-align:center;color:' + sc + ';font-weight:600;">' + st + '</td>'
          + '<td style="padding:8px;text-align:center;">' + ab + '</td>'
          + '</tr>';
      });
      html += '</tbody></table>';
      html += '<details style="margin-top:12px;"><summary style="cursor:pointer;color:#2563eb;font-size:13px;">查看使用记录</summary><div style="margin-top:8px;font-size:12px;max-height:200px;overflow:auto;">';
      var hasUsage = false;
      codes.forEach(function(c) {
        if (c.used_by && Array.isArray(c.used_by) && c.used_by.length > 0) {
          hasUsage = true;
          html += '<p style="margin:4px 0;"><code style="font-weight:600;">' + escapeHtml(c.code) + '</code>: '
            + c.used_by.map(function(u) { return escapeHtml(u.identifier || '?') + ' (' + (u.used_at ? formatTime(new Date(u.used_at).getTime()) : '?') + ')'; }).join(', ')
            + '</p>';
        }
      });
      if (!hasUsage) html += '<p style="color:#a0a0a0;">暂无使用记录</p>';
      html += '</div></details>';
      listEl.innerHTML = html;

      listEl.querySelectorAll('.invite-action-btn').forEach(function(btn) {
        btn.addEventListener('click', async function() {
          var cd = btn.dataset.code;
          var ac = btn.dataset.action;
          var ns = ac === 'disable' ? 'disabled' : 'active';
          var msg = ac === 'disable' ? '确定禁用邀请码 "' + cd + '" 吗？已使用的授权不受影响。' : '确定重新启用邀请码 "' + cd + '" 吗？';
          if (!confirm(msg)) return;
          try { await adminUpdateInviteCode(adminPassword, cd, ns); await loadCodes(); } catch (err) { statusEl.textContent = err.message || '操作失败'; }
        });
      });
    } catch (err) { listEl.innerHTML = ''; statusEl.textContent = err.message || '加载邀请码列表失败'; }
  };

  const showCreateForm = () => {
    const existing = overlay.querySelector('.invite-create-form');
    if (existing) { existing.remove(); return; }
    const form = document.createElement('div');
    form.className = 'invite-create-form';
    form.style.cssText = 'background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:16px;margin-bottom:8px;';
    form.innerHTML = '<h3 style="margin:0 0 12px;font-size:16px;">生成新邀请码</h3>'
      + '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">'
      + '<label style="display:flex;flex-direction:column;gap:4px;font-size:13px;">邀请码 <input id="inviteNewCode" type="text" placeholder="例如：zhangsan2024" /></label>'
      + '<label style="display:flex;flex-direction:column;gap:4px;font-size:13px;">最大使用次数 <input id="inviteNewMaxUses" type="number" value="1" min="1" /></label>'
      + '<label style="display:flex;flex-direction:column;gap:4px;font-size:13px;">指定给（可选） <input id="inviteNewAssignedTo" type="text" placeholder="姓名或学号" /></label>'
      + '<label style="display:flex;flex-direction:column;gap:4px;font-size:13px;">过期时间（可选） <input id="inviteNewExpiresAt" type="datetime-local" /></label>'
      + '<label style="display:flex;flex-direction:column;gap:4px;font-size:13px;grid-column:span 2;">备注（可选） <input id="inviteNewNotes" type="text" placeholder="内部备注" /></label>'
      + '</div>'
      + '<div style="display:flex;gap:8px;margin-top:12px;">'
      + '<button id="inviteCreateSubmit" class="primary" type="button">创建</button>'
      + '<button id="inviteCreateCancel" class="ghost" type="button">取消</button>'
      + '</div>'
      + '<div id="inviteCreateStatus" class="auth-error"></div>';
    overlay.querySelector('.invite-manage-toolbar').after(form);

    const createStatus = form.querySelector('#inviteCreateStatus');
    form.querySelector('#inviteCreateSubmit').addEventListener('click', async () => {
      const code = form.querySelector('#inviteNewCode').value || '';
      if (!code.trim()) { createStatus.textContent = '邀请码不能为空'; return; }
      createStatus.textContent = '正在创建...'; createStatus.style.color = '';
      try {
        await adminCreateInviteCode(adminPassword, code, {
          maxUses: parseInt(form.querySelector('#inviteNewMaxUses').value || '1'),
          expiresAt: form.querySelector('#inviteNewExpiresAt').value ? new Date(form.querySelector('#inviteNewExpiresAt').value).toISOString() : null,
          assignedTo: form.querySelector('#inviteNewAssignedTo').value || null,
          notes: form.querySelector('#inviteNewNotes').value || null
        });
        form.remove(); await loadCodes();
      } catch (err) { createStatus.textContent = err.message || '创建失败'; createStatus.style.color = '#dc2626'; }
    });
    form.querySelector('#inviteCreateCancel').addEventListener('click', () => form.remove());
    setTimeout(() => form.querySelector('#inviteNewCode')?.focus(), 50);
  };

  overlay.querySelector('#inviteCreateBtn').addEventListener('click', showCreateForm);
  overlay.querySelector('#inviteRefreshBtn').addEventListener('click', loadCodes);
  overlay.querySelector('#inviteCloseBtn').addEventListener('click', () => overlay.remove());
  overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
  await loadCodes();
}


function openAdminPasswordChangeDialog() {
  document.getElementById('adminChangePasswordOverlay')?.remove();
  const overlay = document.createElement('div');
  overlay.id = 'adminChangePasswordOverlay';
  overlay.className = 'auth-overlay admin-password-overlay';
  overlay.innerHTML = `
    <div class="auth-card">
      <h1>修改管理密码</h1>
      <p>需要先输入当前管理密码，验证通过后才能设置新密码。</p>
      <input id="adminOldPasswordInput" type="password" autocomplete="current-password" placeholder="当前管理密码" />
      <input id="adminNewPasswordInput" type="password" autocomplete="new-password" placeholder="新管理密码" />
      <input id="adminConfirmPasswordInput" type="password" autocomplete="new-password" placeholder="再次输入新密码" />
      <button id="adminChangePasswordSubmit" class="primary" type="button">保存新密码</button>
      <button id="adminChangePasswordCancel" class="ghost" type="button">取消</button>
      <div id="adminChangePasswordError" class="auth-error"></div>
      <span class="auth-hint">新密码至少 8 位，保存后由云端统一验证。</span>
    </div>
  `;
  document.body.appendChild(overlay);
  const oldInput = overlay.querySelector('#adminOldPasswordInput');
  const newInput = overlay.querySelector('#adminNewPasswordInput');
  const confirmInput = overlay.querySelector('#adminConfirmPasswordInput');
  const error = overlay.querySelector('#adminChangePasswordError');
  const submit = async () => {
    const oldPass = String(oldInput?.value || '').trim();
    const newPass = String(newInput?.value || '').trim();
    const confirmPass = String(confirmInput?.value || '').trim();
    if (newPass.length < 8) {
      error.textContent = '新密码至少 8 位。';
      newInput.focus();
      return;
    }
    if (newPass !== confirmPass) {
      error.textContent = '两次输入的新密码不一致。';
      confirmInput.value = '';
      confirmInput.focus();
      return;
    }
    const button = overlay.querySelector('#adminChangePasswordSubmit');
    button.disabled = true;
    error.textContent = '正在保存...';
    try {
      const changed = await changeAdminPassword(oldPass, newPass);
      if (!changed) {
        error.textContent = '当前管理密码错误。';
        oldInput.value = '';
        oldInput.focus();
        button.disabled = false;
        return;
      }
      error.style.color = '#16a34a';
      error.textContent = '管理密码已修改，并已保存到云端。';
      setTimeout(() => overlay.remove(), 700);
    } catch (err) {
      error.textContent = err.message || '保存失败，请稍后重试。';
      button.disabled = false;
    }
  };
  overlay.querySelector('#adminChangePasswordSubmit')?.addEventListener('click', submit);
  overlay.querySelector('#adminChangePasswordCancel')?.addEventListener('click', () => overlay.remove());
  overlay.addEventListener('click', (event) => { if (event.target === overlay) overlay.remove(); });
  overlay.querySelectorAll('input').forEach(input => input.addEventListener('keydown', (event) => { if (event.key === 'Enter') submit(); }));
  setTimeout(() => oldInput?.focus(), 50);
}


function questionLikeForEdit(q, topicOverride = '') {
  const topic = topicOverride || q.topic || '自定义题库';
  return normalizeQuestion({
    ...q,
    topic,
    options: (q.options || []).map(o => ({ label: o.label, text: o.text })),
    answer: q.answer,
    reference: q.reference || '',
    course: q.course || '',
    subtopic: q.subtopic || '',
  }, q);
}

function topicExists(name) {
  const trimmed = String(name || '').trim();
  if (!trimmed) return false;
  return adminTopicOptions().some(t => t === trimmed);
}

function addCustomTopic(name) {
  const topic = String(name || '').trim();
  if (!topic) throw new Error('请输入专题名称。');
  if (topicExists(topic)) throw new Error('这个专题已经存在。');
  const edits = loadQuestionEdits();
  edits.customTopics = [...new Set([...(edits.customTopics || []), topic])];
  saveQuestionEdits(edits);
  return topic;
}

function renameTopicEverywhere(oldName, newName) {
  const oldTopic = String(oldName || '').trim();
  const newTopic = String(newName || '').trim();
  if (!oldTopic) throw new Error('请选择要修改的专题。');
  if (!newTopic) throw new Error('请输入新的专题名称。');
  if (oldTopic === newTopic) throw new Error('新旧专题名称相同。');
  if (topicExists(newTopic)) throw new Error('新专题名称已经存在，请换一个名称。');

  const edits = loadQuestionEdits();
  edits.overrides = edits.overrides || {};
  edits.custom = Array.isArray(edits.custom) ? edits.custom : [];
  edits.customTopics = Array.isArray(edits.customTopics) ? edits.customTopics : [];

  let changedCount = 0;
  questions.filter(q => q.topic === oldTopic).forEach(q => {
    const renamed = questionLikeForEdit(q, newTopic);
    if (isBaseQuestionId(q.id)) {
      edits.overrides[q.id] = renamed;
    } else {
      const idx = edits.custom.findIndex(item => String(item.id) === String(q.id));
      if (idx >= 0) edits.custom[idx] = { ...edits.custom[idx], ...renamed, topic: newTopic, custom: true };
    }
    changedCount += 1;
  });

  edits.customTopics = edits.customTopics.map(t => String(t || '').trim() === oldTopic ? newTopic : String(t || '').trim()).filter(Boolean);
  if (changedCount === 0 && !edits.customTopics.includes(newTopic)) edits.customTopics.push(newTopic);
  edits.customTopics = [...new Set(edits.customTopics)];
  saveQuestionEdits(edits);

  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null');
    if (saved && Array.isArray(saved.topics)) {
      saved.topics = saved.topics.map(t => t === oldTopic ? newTopic : t);
      saveSettings(saved);
    }
  } catch (err) {}
  return { oldTopic, newTopic, changedCount };
}

function removeEmptyCustomTopic(name) {
  const topic = String(name || '').trim();
  if (!topic) throw new Error('请选择专题。');
  const info = summary[topic];
  if (info && Number(info.total || 0) > 0) throw new Error('这个专题下面还有题目，不能删除。请先把题目改到其他专题。');
  const edits = loadQuestionEdits();
  edits.customTopics = (edits.customTopics || []).filter(t => String(t || '').trim() !== topic);
  saveQuestionEdits(edits);
  return topic;
}

function refreshAdminTopicControls(overlay, selectedTopic = '') {
  if (!overlay) return;
  const topics = adminTopicOptions();
  const filter = overlay.querySelector('#adminTopicFilter');
  const oldFilter = selectedTopic || filter?.value || 'all';
  if (filter) {
    filter.innerHTML = `<option value="all">全部专题</option>${topics.map(t => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join('')}`;
    filter.value = topics.includes(oldFilter) ? oldFilter : 'all';
  }
  const dataList = overlay.querySelector('#adminTopicDatalist');
  if (dataList) dataList.innerHTML = topics.map(t => `<option value="${escapeHtml(t)}"></option>`).join('');
  renderAdminQuestionList(overlay, overlay._adminState?.selectedId || '');
}

function openTopicManagerDialog(parentOverlay) {
  const existing = document.getElementById('topicManagerOverlay');
  if (existing) existing.remove();
  const overlay = document.createElement('div');
  overlay.id = 'topicManagerOverlay';
  overlay.className = 'auth-overlay admin-password-overlay topic-manager-overlay';
  const renderInner = () => {
    const topics = adminTopicOptions();
    overlay.innerHTML = `
      <div class="auth-card topic-manager-card">
        <h1>专题管理</h1>
        <p>可以添加新专题，也可以修改已有专题名称。修改名称会自动更新该专题下的所有题目。</p>
        <div class="topic-manager-section">
          <b>添加专题</b>
          <div class="topic-manager-row">
            <input id="topicAddInput" type="text" placeholder="例如：数据库新增题" />
            <button id="topicAddBtn" class="primary" type="button">添加</button>
          </div>
        </div>
        <div class="topic-manager-section">
          <b>修改专题名称</b>
          <select id="topicOldSelect">${topics.map(t => `<option value="${escapeHtml(t)}">${escapeHtml(t)}（${summary[t]?.total || 0} 题）</option>`).join('')}</select>
          <div class="topic-manager-row">
            <input id="topicRenameInput" type="text" placeholder="新的专题名称" />
            <button id="topicRenameBtn" class="primary" type="button">保存修改</button>
          </div>
          <button id="topicDeleteEmptyBtn" class="danger-btn" type="button">删除空专题</button>
        </div>
        <div id="topicManagerStatus" class="auth-error topic-manager-status"></div>
        <button id="topicManagerCloseBtn" class="ghost" type="button">关闭</button>
      </div>`;
    const status = overlay.querySelector('#topicManagerStatus');
    const setOk = (msg) => { if (status) { status.style.color = '#16a34a'; status.textContent = msg; } };
    const setErr = (msg) => { if (status) { status.style.color = '#dc2626'; status.textContent = msg; } };
    overlay.querySelector('#topicAddBtn')?.addEventListener('click', () => {
      try {
        const topic = addCustomTopic(overlay.querySelector('#topicAddInput')?.value);
        initTopics();
        refreshAdminTopicControls(parentOverlay, topic);
        renderInner();
        setTimeout(() => {
          const st = overlay.querySelector('#topicManagerStatus');
          if (st) { st.style.color = '#16a34a'; st.textContent = `已添加专题：${topic}`; }
        }, 0);
      } catch (err) { setErr(err.message || '添加失败。'); }
    });
    overlay.querySelector('#topicRenameBtn')?.addEventListener('click', () => {
      try {
        const oldTopic = overlay.querySelector('#topicOldSelect')?.value;
        const newTopic = overlay.querySelector('#topicRenameInput')?.value;
        const result = renameTopicEverywhere(oldTopic, newTopic);
        initTopics();
        refreshAdminTopicControls(parentOverlay, result.newTopic);
        const currentTopicInput = parentOverlay?.querySelector('#adminTopicInput');
        if (currentTopicInput && currentTopicInput.value === result.oldTopic) currentTopicInput.value = result.newTopic;
        renderInner();
        setTimeout(() => {
          const st = overlay.querySelector('#topicManagerStatus');
          if (st) { st.style.color = '#16a34a'; st.textContent = `已把“${result.oldTopic}”改为“${result.newTopic}”，更新 ${result.changedCount} 道题。`; }
        }, 0);
      } catch (err) { setErr(err.message || '修改失败。'); }
    });
    overlay.querySelector('#topicDeleteEmptyBtn')?.addEventListener('click', () => {
      const topic = overlay.querySelector('#topicOldSelect')?.value;
      if (!topic) return;
      if (!confirm(`确定删除空专题“${topic}”吗？只有 0 道题的专题可以删除。`)) return;
      try {
        const removed = removeEmptyCustomTopic(topic);
        initTopics();
        refreshAdminTopicControls(parentOverlay);
        renderInner();
        setTimeout(() => {
          const st = overlay.querySelector('#topicManagerStatus');
          if (st) { st.style.color = '#16a34a'; st.textContent = `已删除空专题：${removed}`; }
        }, 0);
      } catch (err) { setErr(err.message || '删除失败。'); }
    });
    overlay.querySelector('#topicOldSelect')?.addEventListener('change', (event) => {
      const input = overlay.querySelector('#topicRenameInput');
      if (input) input.value = event.target.value || '';
    });
    overlay.querySelector('#topicManagerCloseBtn')?.addEventListener('click', () => overlay.remove());
    const oldSelect = overlay.querySelector('#topicOldSelect');
    const renameInput = overlay.querySelector('#topicRenameInput');
    if (oldSelect && renameInput && !renameInput.value) renameInput.value = oldSelect.value || '';
  };
  document.body.appendChild(overlay);
  overlay.addEventListener('click', (event) => { if (event.target === overlay) overlay.remove(); });
  renderInner();
}

// ========== 高级专题管理：层次移动、删除 ==========

function openAdvancedTopicManagerDialog() {
  document.getElementById('advancedTopicMgrOverlay')?.remove();
  const overlay = document.createElement('div');
  overlay.id = 'advancedTopicMgrOverlay';
  overlay.className = 'auth-overlay admin-password-overlay';

  const setStatus = (msg, isErr) => {
    const st = overlay.querySelector('#topicMgrStatus');
    if (st) { st.textContent = msg; st.className = 'topic-mgr-status ' + (isErr ? 'error' : 'success'); }
  };

  const renderTree = () => {
    const hierarchy = buildTopicHierarchy();
    const edits = loadQuestionEdits();
    const customSubs = edits.customSubTopics || [];
    let html = '';
    if (!hierarchy.length) {
      html = '<div class="topic-mgr-empty">暂无专题数据</div>';
    }
    hierarchy.forEach(([course, courseInfo]) => {
      html += `<details class="topic-mgr-course" open>
        <summary><b>${escapeHtml(course)}</b> <small>${countSummaryText(courseInfo)}</small></summary>
        <div class="topic-mgr-course-body">`;
      const topicEntries = [...courseInfo.topics.entries()];
      topicEntries.forEach(([topic, topicInfo]) => {
        html += `<div class="topic-mgr-topic">
          <span class="topic-mgr-topic-name">📁 ${escapeHtml(topic)} <small>${countSummaryText(topicInfo)}</small></span>
          <span class="topic-mgr-actions">
            <button class="topic-mgr-btn-move" data-action="move" data-topic="${escapeHtml(topic)}">移入▾</button>
            <button class="topic-mgr-btn-delete" data-action="delete-topic" data-topic="${escapeHtml(topic)}" data-count="${topicInfo.total}">删除</button>
          </span>
        </div>`;
        // 移入选择器
        html += `<div class="topic-mgr-move-select">
          <select>${adminTopicOptions().filter(t => t !== topic).map(t => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join('')}</select>
          <button class="topic-mgr-btn-move" data-action="confirm-move" data-topic="${escapeHtml(topic)}">确认移入</button>
        </div>`;
        // 渲染子专题
        const subEntries = [...topicInfo.subs.entries()];
        subEntries.forEach(([sub, subInfo]) => {
          html += `<div class="topic-mgr-subtopic">
            <span class="topic-mgr-subtopic-name">📄 ${escapeHtml(sub)} <small>${countSummaryText(subInfo)}</small></span>
            <span class="topic-mgr-actions">
              <button class="topic-mgr-btn-promote" data-action="promote" data-topic="${escapeHtml(topic)}" data-sub="${escapeHtml(sub)}">移出</button>
              <button class="topic-mgr-btn-delete" data-action="delete-sub" data-topic="${escapeHtml(topic)}" data-sub="${escapeHtml(sub)}" data-count="${subInfo.total}">删除</button>
            </span>
          </div>`;
        });
      });
      html += `</div></details>`;
    });

    const content = overlay.querySelector('#topicMgrContent');
    if (content) content.innerHTML = html;

    // 绑定事件
    content?.querySelectorAll('[data-action="move"]').forEach(btn => {
      btn.addEventListener('click', () => {
        // 找到本行紧邻的 .topic-mgr-move-select
        const row = btn.closest('.topic-mgr-topic');
        const sel = row?.nextElementSibling;
        if (sel && sel.classList.contains('topic-mgr-move-select')) {
          sel.classList.toggle('open');
        }
      });
    });
    content?.querySelectorAll('[data-action="confirm-move"]').forEach(btn => {
      btn.addEventListener('click', () => {
        const topic = btn.dataset.topic;
        const moveSel = btn.closest('.topic-mgr-move-select');
        const select = moveSel?.querySelector('select');
        const target = select?.value;
        if (!target) return;
        if (!confirm(`确定将专题"${topic}"及其所有题目移入"${target}"吗？`)) return;
        try {
          const result = moveTopicUnder(topic, target);
          setStatus(`已将"${topic}"移入"${target}"，移动 ${result.movedCount} 道题。`);
          initTopics();
          renderTree();
        } catch (err) { setStatus(err.message, true); }
      });
    });
    content?.querySelectorAll('[data-action="promote"]').forEach(btn => {
      btn.addEventListener('click', () => {
        const topic = btn.dataset.topic;
        const sub = btn.dataset.sub;
        if (!confirm(`确定将子专题"${sub}"从"${topic}"中移出，提升为独立专题吗？`)) return;
        try {
          const result = promoteSubtopicToTopic(topic, sub);
          setStatus(`已将"${sub}"提升为独立专题，影响 ${result.changedCount} 道题。`);
          initTopics();
          renderTree();
        } catch (err) { setStatus(err.message, true); }
      });
    });
    content?.querySelectorAll('[data-action="delete-topic"]').forEach(btn => {
      btn.addEventListener('click', () => {
        const topic = btn.dataset.topic;
        const count = Number(btn.dataset.count) || 0;
        if (!confirm(`⚠️ 确定删除专题"${topic}"及其所有 ${count} 道题目吗？\n\n此操作不可撤销！`)) return;
        try {
          const result = deleteTopicWithQuestions(topic);
          setStatus(`已删除专题"${topic}"及其 ${result.deletedCount} 道题目。`);
          initTopics();
          renderTree();
        } catch (err) { setStatus(err.message, true); }
      });
    });
    content?.querySelectorAll('[data-action="delete-sub"]').forEach(btn => {
      btn.addEventListener('click', () => {
        const topic = btn.dataset.topic;
        const sub = btn.dataset.sub;
        const count = Number(btn.dataset.count) || 0;
        if (!confirm(`⚠️ 确定删除子专题"${sub}"及其所有 ${count} 道题目吗？\n\n此操作不可撤销！`)) return;
        try {
          const result = deleteTopicWithQuestions(topic, sub);
          setStatus(`已删除子专题"${sub}"及其 ${result.deletedCount} 道题目。`);
          initTopics();
          renderTree();
        } catch (err) { setStatus(err.message, true); }
      });
    });
  };

  overlay.innerHTML = `
    <div class="auth-card advanced-topic-mgr-card">
      <h1>专题管理</h1>
      <p class="topic-mgr-desc">管理专题层次结构：新建、移动、提升、删除专题及其子专题。</p>
      <div class="topic-mgr-toolbar">
        <button id="advAddTopicBtn" class="primary" type="button" style="width:auto">+ 新建专题</button>
        <button id="advAddSubBtn" class="ghost" type="button" style="width:auto">+ 新建子专题</button>
      </div>
      <div class="topic-mgr-tree" id="topicMgrContent"></div>
      <div id="topicMgrStatus" class="topic-mgr-status"></div>
      <button id="advTopicMgrCloseBtn" class="ghost" type="button">关闭</button>
    </div>`;
  document.body.appendChild(overlay);

  // 新建专题
  overlay.querySelector('#advAddTopicBtn')?.addEventListener('click', () => {
    const name = prompt('请输入新专题名称：');
    if (!name || !name.trim()) return;
    try {
      addCustomTopic(name.trim());
      setStatus(`已创建专题：${name.trim()}`);
      initTopics();
      renderTree();
    } catch (err) { setStatus(err.message, true); }
  });

  // 新建子专题
  overlay.querySelector('#advAddSubBtn')?.addEventListener('click', () => {
    const parent = prompt('请输入父专题名称：');
    if (!parent || !parent.trim()) return;
    const name = prompt('请输入子专题名称：');
    if (!name || !name.trim()) return;
    try {
      createEmptySubtopic(parent.trim(), name.trim());
      setStatus(`已在"${parent.trim()}"下创建子专题：${name.trim()}`);
      initTopics();
      renderTree();
    } catch (err) { setStatus(err.message, true); }
  });

  overlay.querySelector('#advTopicMgrCloseBtn')?.addEventListener('click', () => overlay.remove());
  overlay.addEventListener('click', (event) => { if (event.target === overlay) overlay.remove(); });
  renderTree();
}

function openQuestionManager(targetId = '') {
  ensureAdminUnlocked(() => renderQuestionManager(targetId));
}

function renderQuestionManager(targetId = '') {
  document.getElementById('questionManagerOverlay')?.remove();
  const overlay = document.createElement('div');
  overlay.id = 'questionManagerOverlay';
  overlay.className = 'admin-manager-overlay';
  overlay.innerHTML = `
    <div class="admin-manager-card">
      <div class="admin-manager-head">
        <div>
          <h2>题库管理</h2>
          <p>可以添加、修改、删除题目，也可以修改 A-D 等选项内容和正确答案。保存后会同步到云端题库修改区。</p>
        </div>
        <button id="adminCloseBtn" class="history-close" type="button">关闭</button>
      </div>
      <div class="admin-toolbar">
        <input id="adminSearchInput" type="text" placeholder="搜索题干 / 专题 / 原题号" />
        <select id="adminTopicFilter"><option value="all">全部专题</option>${adminTopicOptions().map(t => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join('')}</select>
        <button id="adminAddBtn" class="primary" type="button">新增题目</button>
        <button id="adminTopicManageBtn" class="ghost" type="button">专题管理</button>
        <button id="adminExportBankBtn" class="ghost" type="button">导出题库</button>
        <button id="adminImportBankBtn" class="ghost" type="button">导入题库/Word/填空简答</button>
        <input id="adminImportFileInput" type="file" accept=".json,.docx,.txt,.text" hidden />
        <button id="adminReloadEditsBtn" class="ghost" type="button">从云端刷新</button>
        <button id="adminChangePasswordBtn" class="ghost" type="button">修改管理密码</button>
        <button id="adminInviteManageBtn" class="ghost" type="button">邀请码管理</button>
        <button id="adminResetAllBtn" class="danger-btn" type="button">清空题库修改</button>
      </div>
      <div class="admin-manager-body">
        <aside class="admin-list-wrap">
          <div class="admin-list-title">题目列表 <span id="adminListCount"></span></div>
          <div id="adminQuestionList" class="admin-question-list"></div>
        </aside>
        <section class="admin-form-wrap">
          <form id="adminQuestionForm" class="admin-question-form">
            <input id="adminQuestionId" type="hidden" />
            <div class="admin-form-status" id="adminFormStatus">选择左侧题目进行编辑，或点击“新增题目”。</div>
            <div class="admin-three-cols">
              <label>大专题 / 课程名称
                <input id="adminCourseInput" placeholder="例如：毛概 / 数据库" />
              </label>
              <label>小专题 / 章节
                <input id="adminTopicInput" list="adminTopicDatalist" placeholder="例如：第一章" />
                <datalist id="adminTopicDatalist">${adminTopicOptions().map(t => `<option value="${escapeHtml(t)}"></option>`).join('')}</datalist>
              </label>
              <label>更小专题 / 小节
                <input id="adminSubtopicInput" placeholder="例如：专题一 / SQL 基础" />
              </label>
            </div>
            <div class="admin-two-cols">
              <label>原题号
                <input id="adminNumberInput" type="number" min="0" />
              </label>
              <label>题型
                <select id="adminTypeInput">
                  <option value="single">单选题</option>
                  <option value="multiple">多选题</option>
                  <option value="fill">填空题</option>
                  <option value="short">简答题</option>
                  <option value="matching">匹配题</option>
                </select>
              </label>
            </div>
            <label>题干
              <textarea id="adminTextInput" rows="4" placeholder="请输入题干"></textarea>
            </label>
            <label>来源/备注
              <input id="adminSourceInput" placeholder="例如：手动添加" />
            </label>
            <div class="admin-option-head">
              <b>选项</b>
              <button id="adminAddOptionBtn" class="ghost small-btn" type="button">添加选项</button>
            </div>
            <div id="adminOptionsArea" class="admin-options-area"></div>
            <div class="admin-answer-box">
              <b>正确答案 / 参考答案</b>
              <div id="adminAnswerArea" class="admin-answer-area"></div>
              <div id="adminMatchingArea" class="admin-text-answer-area hidden">
                <label>匹配关系（每行填写 定义 | 正确术语）
                  <textarea id="adminMatchingPairsInput" rows="8" placeholder="Raw, unprocessed facts. | Data"></textarea>
                </label>
                <label>可选术语（每行一个，留空时使用上面的正确术语）
                  <textarea id="adminMatchingOptionsInput" rows="5"></textarea>
                </label>
              </div>
              <div id="adminTextAnswerArea" class="admin-text-answer-area hidden">
                <label>正确答案（填空题：<b>一行一个空</b>，同一空的多种写法用 | 分隔）
                  <textarea id="adminTextAnswerInput" rows="3" placeholder="单空示例：实事求是|实事求是的思想路线&#10;多空示例（每行一个空）：&#10;2&#10;1"></textarea>
                </label>
                <label>参考答案（简答题建议填写 Markdown，可插入图片）
                  <textarea id="adminReferenceInput" rows="4" placeholder="可填写参考要点，支持 Markdown，也支持 ![说明](图片链接)"></textarea>
                </label>
                <div class="admin-ref-tools">
                  <button id="adminInsertRefImageBtn" class="ghost small-btn" type="button">插入图片链接</button>
                  <button id="adminUploadRefImageBtn" class="ghost small-btn" type="button">上传图片插入</button>
                  <input id="adminReferenceImageFile" type="file" accept="image/*" class="hidden" />
                </div>
              </div>
              <small>选择题用 A/B/C/D；填空题可设置正确答案；简答题可以设置参考答案，并支持 Markdown 图片。</small>
            </div>
            <div class="admin-form-actions">
              <button id="adminSaveBtn" class="primary" type="submit">保存题目</button>
              <button id="adminDeleteBtn" class="danger-btn" type="button">删除这道题</button>
              <button id="adminCancelEditBtn" class="ghost" type="button">清空表单</button>
            </div>
          </form>
        </section>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);

  const stateAdmin = { selectedId: '', optionTexts: [] };
  overlay._adminState = stateAdmin;
  bindReferenceImageTools(overlay);

  const renderList = () => renderAdminQuestionList(overlay, stateAdmin.selectedId);
  overlay.querySelector('#adminCloseBtn')?.addEventListener('click', () => overlay.remove());
  overlay.addEventListener('click', (event) => { if (event.target === overlay) overlay.remove(); });
  overlay.querySelector('#adminSearchInput')?.addEventListener('input', renderList);
  overlay.querySelector('#adminTopicFilter')?.addEventListener('change', renderList);
  overlay.querySelector('#adminAddBtn')?.addEventListener('click', () => setAdminFormQuestion(overlay, null));
  overlay.querySelector('#adminTopicManageBtn')?.addEventListener('click', () => openTopicManagerDialog(overlay));
  overlay.querySelector('#adminExportBankBtn')?.addEventListener('click', exportQuestionBank);
  overlay.querySelector('#adminImportBankBtn')?.addEventListener('click', () => {
    const input = overlay.querySelector('#adminImportFileInput');
    if (input) { input.value = ''; input.click(); }
  });
  overlay.querySelector('#adminImportFileInput')?.addEventListener('change', (event) => {
    handleQuestionBankImportFile(overlay, event.target.files?.[0]);
  });
  overlay.querySelector('#adminChangePasswordBtn')?.addEventListener('click', openAdminPasswordChangeDialog);
  overlay.querySelector('#adminInviteManageBtn')?.addEventListener('click', openInviteManageDialog);
  overlay.querySelector('#adminReloadEditsBtn')?.addEventListener('click', async () => {
    overlay.querySelector('#adminFormStatus').textContent = '正在从云端刷新题库修改...';
    await loadQuestionEditsFromCloud();
    initTopics();
    renderQuestionManager(stateAdmin.selectedId);
  });
  overlay.querySelector('#adminResetAllBtn')?.addEventListener('click', () => {
    if (!confirm('确定清空所有手动添加、修改、删除记录吗？这会恢复到内置题库。')) return;
    saveQuestionEdits(emptyQuestionEdits());
    initTopics();
    if (document.body.dataset.page === 'practice') startQuiz(readSettings(), { resume: false });
    renderQuestionManager('');
  });
  overlay.querySelector('#adminQuestionList')?.addEventListener('click', (event) => {
    const btn = event.target.closest('.admin-question-row');
    if (!btn) return;
    setAdminFormQuestion(overlay, questionById(btn.dataset.id));
  });
  overlay.querySelector('#adminAddOptionBtn')?.addEventListener('click', () => addAdminOptionRow(overlay, ''));
  overlay.querySelector('#adminOptionsArea')?.addEventListener('click', (event) => {
    const btn = event.target.closest('.admin-remove-option');
    if (!btn) return;
    const rows = [...overlay.querySelectorAll('.admin-option-row')];
    if (rows.length <= 2) { alert('至少保留两个选项。'); return; }
    btn.closest('.admin-option-row')?.remove();
    relabelAdminOptions(overlay);
    renderAdminAnswerChoices(overlay);
  });
  overlay.querySelector('#adminOptionsArea')?.addEventListener('input', () => renderAdminAnswerChoices(overlay));
  overlay.querySelector('#adminTypeInput')?.addEventListener('change', () => renderAdminAnswerChoices(overlay));
  overlay.querySelector('#adminCancelEditBtn')?.addEventListener('click', () => setAdminFormQuestion(overlay, null));
  overlay.querySelector('#adminDeleteBtn')?.addEventListener('click', () => deleteAdminQuestion(overlay));
  overlay.querySelector('#adminQuestionForm')?.addEventListener('submit', (event) => {
    event.preventDefault();
    saveAdminQuestionForm(overlay);
  });

  renderList();
  if (targetId && questionById(targetId)) setAdminFormQuestion(overlay, questionById(targetId));
  else setAdminFormQuestion(overlay, null);
}

function renderAdminQuestionList(overlay, selectedId = '') {
  const list = overlay.querySelector('#adminQuestionList');
  const count = overlay.querySelector('#adminListCount');
  if (!list) return;
  const keyword = String(overlay.querySelector('#adminSearchInput')?.value || '').trim().toLowerCase();
  const topic = overlay.querySelector('#adminTopicFilter')?.value || 'all';
  let rows = questions;
  if (topic !== 'all') rows = rows.filter(q => q.topic === topic);
  if (keyword) {
    rows = rows.filter(q => `${q.topic} ${q.number} ${q.text} ${q.options.map(o => o.text).join(' ')}`.toLowerCase().includes(keyword));
  }
  if (count) count.textContent = `(${rows.length})`;
  const visible = rows.slice(0, 300);
  list.innerHTML = visible.map(q => `
    <button class="admin-question-row ${String(q.id) === String(selectedId) ? 'active' : ''}" type="button" data-id="${escapeHtml(q.id)}">
      <b>${escapeHtml(q.topic)} · ${q.number || '-'}</b>
      <span>${escapeHtml(q.text).slice(0, 70)}${q.text.length > 70 ? '…' : ''}</span>
      <small>${renderTypeName(q.type)} · ${isChoiceType(q.type) ? '答案 ' + escapeHtml(q.answer) : '参考答案'}${q.custom ? ' · 手动添加' : ''}</small>
    </button>
  `).join('') || '<div class="admin-empty">没有匹配的题目。</div>';
}

function setAdminFormQuestion(overlay, q) {
  const status = overlay.querySelector('#adminFormStatus');
  const idInput = overlay.querySelector('#adminQuestionId');
  const courseInput = overlay.querySelector('#adminCourseInput');
  const topicInput = overlay.querySelector('#adminTopicInput');
  const subtopicInput = overlay.querySelector('#adminSubtopicInput');
  const numberInput = overlay.querySelector('#adminNumberInput');
  const typeInput = overlay.querySelector('#adminTypeInput');
  const textInput = overlay.querySelector('#adminTextInput');
  const sourceInput = overlay.querySelector('#adminSourceInput');
  const textAnswerInput = overlay.querySelector('#adminTextAnswerInput');
  const referenceInput = overlay.querySelector('#adminReferenceInput');
  overlay._adminState.selectedId = q?.id || '';
  if (idInput) idInput.value = q?.id || '';
  if (courseInput) courseInput.value = q?.course || deriveCourseName(q || {});
  if (topicInput) topicInput.value = q?.topic || '自定义题库';
  if (subtopicInput) subtopicInput.value = q?.subtopic || q?.source_stem || q?.topic || '';
  if (numberInput) numberInput.value = q?.number || '';
  if (typeInput) typeInput.value = q?.type || 'single';
  if (textInput) textInput.value = q?.text || '';
  if (sourceInput) sourceInput.value = q?.source || '手动添加';
  if (textAnswerInput) textAnswerInput.value = !isChoiceType(q?.type) ? (q?.answer || '') : '';
  if (referenceInput) referenceInput.value = q?.reference || '';
  overlay.querySelector('#adminMatchingPairsInput').value = (q?.matchingPairs || [])
    .map(pair => `${pair.prompt} | ${pair.answer}`).join('\n');
  overlay.querySelector('#adminMatchingOptionsInput').value = (q?.matchingOptions || []).join('\n');
  if (status) status.textContent = q ? `正在编辑：${q.topic} · 原题号 ${q.number || '-'} · ID：${q.id}` : '正在新增题目。保存后会加入题库。';
  const area = overlay.querySelector('#adminOptionsArea');
  if (area) area.innerHTML = '';
  const opts = q?.options?.length ? q.options.map(o => o.text) : ['', '', '', ''];
  opts.forEach(text => addAdminOptionRow(overlay, text, false));
  if (area && area.children.length < 2) {
    while (area.children.length < 2) addAdminOptionRow(overlay, '', false);
  }
  renderAdminAnswerChoices(overlay, q?.answer || '');
  renderAdminQuestionList(overlay, q?.id || '');
}

function addAdminOptionRow(overlay, text = '', update = true) {
  const area = overlay.querySelector('#adminOptionsArea');
  if (!area) return;
  const index = area.children.length;
  if (index >= LETTERS.length) { alert(`最多支持 ${LETTERS.length} 个选项。`); return; }
  const row = document.createElement('div');
  row.className = 'admin-option-row';
  row.innerHTML = `
    <b>${LETTERS[index]}.</b>
    <input class="adminOptionText" type="text" value="${escapeHtml(text)}" placeholder="选项内容" />
    <button class="admin-remove-option" type="button">删除选项</button>
  `;
  area.appendChild(row);
  if (update) {
    relabelAdminOptions(overlay);
    renderAdminAnswerChoices(overlay);
  }
}

function relabelAdminOptions(overlay) {
  [...overlay.querySelectorAll('.admin-option-row')].forEach((row, index) => {
    const label = row.querySelector('b');
    if (label) label.textContent = `${LETTERS[index]}.`;
  });
}

function insertTextAtCursor(textarea, text) {
  if (!textarea) return;
  const start = textarea.selectionStart ?? textarea.value.length;
  const end = textarea.selectionEnd ?? textarea.value.length;
  const before = textarea.value.slice(0, start);
  const after = textarea.value.slice(end);
  textarea.value = `${before}${text}${after}`;
  const pos = start + text.length;
  textarea.focus();
  textarea.selectionStart = textarea.selectionEnd = pos;
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
}

function bindReferenceImageTools(overlay) {
  const textarea = overlay.querySelector('#adminReferenceInput');
  const fileInput = overlay.querySelector('#adminReferenceImageFile');
  overlay.querySelector('#adminInsertRefImageBtn')?.addEventListener('click', () => {
    const url = (prompt('请输入图片链接或 data:image 地址') || '').trim();
    if (!url) return;
    const alt = (prompt('请输入图片说明（可不填）') || '').trim();
    insertTextAtCursor(textarea, `
![${alt}](${url})
`);
  });
  overlay.querySelector('#adminUploadRefImageBtn')?.addEventListener('click', () => fileInput?.click());
  fileInput?.addEventListener('change', () => {
    const file = fileInput.files && fileInput.files[0];
    if (!file) return;
    if (!/^image\//i.test(file.type || '')) {
      alert('请选择图片文件。');
      fileInput.value = '';
      return;
    }
    const alt = (prompt('请输入图片说明（可不填）', file.name.replace(/\.[^.]+$/, '')) || '').trim();
    const reader = new FileReader();
    reader.onload = () => {
      insertTextAtCursor(textarea, `
![${alt}](${reader.result})
`);
      fileInput.value = '';
    };
    reader.readAsDataURL(file);
  });
}

function renderAdminAnswerChoices(overlay, selected = null) {
  const box = overlay.querySelector('#adminAnswerArea');
  const textBox = overlay.querySelector('#adminTextAnswerArea');
  const optionsHead = overlay.querySelector('.admin-option-head');
  const optionsArea = overlay.querySelector('#adminOptionsArea');
  if (!box) return;
  const type = overlay.querySelector('#adminTypeInput')?.value || 'single';
  overlay.querySelector('#adminMatchingArea')?.classList.toggle('hidden', type !== 'matching');
  if (!isChoiceType(type)) {
    box.innerHTML = '';
    textBox?.classList.toggle('hidden', type === 'matching');
    optionsHead?.classList.add('muted-options');
    optionsArea?.classList.add('muted-options');
    return;
  }
  textBox?.classList.add('hidden');
  optionsHead?.classList.remove('muted-options');
  optionsArea?.classList.remove('muted-options');
  const currentSelected = selected === null ? [...overlay.querySelectorAll('input[name="adminAnswer"]:checked')].map(input => input.value).join('') : selected;
  const selectedSet = new Set(String(currentSelected || '').toUpperCase().split(''));
  const rows = [...overlay.querySelectorAll('.admin-option-row')];
  const inputType = type === 'multiple' ? 'checkbox' : 'radio';
  box.innerHTML = rows.map((row, index) => {
    const text = row.querySelector('.adminOptionText')?.value || '';
    const letter = LETTERS[index];
    return `<label><input type="${inputType}" name="adminAnswer" value="${letter}" ${selectedSet.has(letter) ? 'checked' : ''} /> ${letter}${text.trim() ? `：${escapeHtml(text.trim()).slice(0, 18)}` : ''}</label>`;
  }).join('');
}


function collectAdminQuestionForm(overlay) {
  const id = String(overlay.querySelector('#adminQuestionId')?.value || '').trim();
  const type = overlay.querySelector('#adminTypeInput')?.value || 'single';
  const optionTexts = [...overlay.querySelectorAll('.adminOptionText')].map(input => input.value.trim()).filter(Boolean);
  const answers = isChoiceType(type)
    ? [...overlay.querySelectorAll('input[name="adminAnswer"]:checked')].map(input => input.value).join('')
    : String(overlay.querySelector('#adminTextAnswerInput')?.value || '').trim();
  const reference = String(overlay.querySelector('#adminReferenceInput')?.value || '').trim();
  const matchingPairs = [];
  let matchingOptions = [];
  if (type === 'matching') {
    const lines = (overlay.querySelector('#adminMatchingPairsInput')?.value || '').split('\n').filter(line => line.trim());
    for (const line of lines) {
      const parts = line.split('|').map(part => part.trim());
      if (parts.length !== 2 || !parts.every(Boolean)) throw new Error('每行匹配关系请填写 定义 | 正确术语。');
      matchingPairs.push({ prompt: parts[0], answer: parts[1] });
    }
    matchingOptions = (overlay.querySelector('#adminMatchingOptionsInput')?.value || '').split('\n').map(option => option.trim()).filter(Boolean);
    if (!matchingOptions.length) matchingOptions = matchingPairs.map(pair => pair.answer);
  }
  const q = normalizeQuestion({
    id: id || undefined,
    course: overlay.querySelector('#adminCourseInput')?.value,
    topic: overlay.querySelector('#adminTopicInput')?.value,
    subtopic: overlay.querySelector('#adminSubtopicInput')?.value,
    number: overlay.querySelector('#adminNumberInput')?.value,
    type,
    text: overlay.querySelector('#adminTextInput')?.value,
    source: overlay.querySelector('#adminSourceInput')?.value || '手动添加',
    source_stem: overlay.querySelector('#adminSourceInput')?.value || '手动添加',
    options: isChoiceType(type) ? optionTexts.map((text, index) => ({ label: LETTERS[index], text })) : [],
    answer: type === 'matching' ? '' : answers,
    reference,
    ...(type === 'matching' ? { matchingPairs, matchingOptions } : {}),
    custom: !id || !isBaseQuestionId(id),
  }, id ? questionById(id) || {} : {});
  if (!q.topic) throw new Error('请填写专题。');
  if (!q.text) throw new Error('请填写题干。');
  if (isChoiceType(type)) {
    if (q.options.length < 2) throw new Error('至少填写两个选项。');
    if (!q.answer) throw new Error('请勾选正确答案。');
    if (type === 'single' && q.answer.length !== 1) throw new Error('单选题只能选择一个正确答案。');
  } else if (type === 'matching') {
    if (!questionHasValidAnswer(q)) throw new Error('至少填写两组匹配关系，且每个正确术语都必须在选项中。');
  } else if (!q.answer && !q.reference) {
    throw new Error('填空题/简答题需要填写正确答案或参考答案。');
  }
  return q;
}


function saveAdminQuestionForm(overlay) {
  try {
    const q = collectAdminQuestionForm(overlay);
    const edits = loadQuestionEdits();
    edits.deletedIds = (edits.deletedIds || []).filter(id => String(id) !== String(q.id));
    if (isBaseQuestionId(q.id)) {
      edits.overrides[q.id] = q;
    } else {
      q.custom = true;
      const index = (edits.custom || []).findIndex(item => String(item.id) === String(q.id));
      if (index >= 0) edits.custom[index] = q;
      else edits.custom.push(q);
    }
    saveQuestionEdits(edits);
    afterQuestionBankEdited(q.id);
    const fresh = questionById(q.id);
    setAdminFormQuestion(overlay, fresh);
    const status = overlay.querySelector('#adminFormStatus');
    if (status) status.textContent = '已保存题目。首页专题数量和刷题题库已更新。';
  } catch (err) {
    alert(err.message || '保存失败，请检查题目内容。');
  }
}

function deleteAdminQuestion(overlay) {
  const id = overlay.querySelector('#adminQuestionId')?.value;
  if (!id) { alert('当前是新增表单，还没有可删除的题目。'); return; }
  const q = questionById(id);
  if (!q) { alert('没有找到这道题。'); return; }
  if (!confirm(`确定删除这道题吗？\n${q.topic} · 原题号 ${q.number || '-'}\n${q.text.slice(0, 60)}`)) return;
  const edits = loadQuestionEdits();
  if (isBaseQuestionId(id)) {
    edits.deletedIds = [...new Set([...(edits.deletedIds || []), String(id)])];
    if (edits.overrides) delete edits.overrides[id];
  } else {
    edits.custom = (edits.custom || []).filter(item => String(item.id) !== String(id));
  }
  saveQuestionEdits(edits);
  afterQuestionBankEdited('');
  setAdminFormQuestion(overlay, null);
}

function afterQuestionBankEdited(changedId = '') {
  if (document.body.dataset.page === 'home') {
    initTopics();
    updateStats();
    return;
  }
  if (document.body.dataset.page === 'practice') {
    const freshCurrent = changedId && state.current ? questionById(state.current.id) : null;
    if (freshCurrent && state.current?.id === changedId) {
      state.pool[state.currentIndex] = prepareQuestion(freshCurrent);
      delete state.drafts[state.currentIndex];
      state.history = state.history.filter(item => item.roundIndex !== state.currentIndex);
      renderQuestion();
    } else {
      applyPracticeHeader(state.settings || readSettings(), state.pool);
      renderHistory();
    }
  }
}

function safeFileStem(name = '') {
  return String(name || '导入题库')
    .replace(/\.[^.]+$/, '')
    .replace(/[\\/:*?"<>|]/g, '_')
    .trim() || '导入题库';
}

function simplifyQuestionForExport(q) {
  const normalized = normalizeQuestion(q, q);
  return {
    id: normalized.id,
    topic: normalized.topic,
    number: normalized.number,
    type: normalized.type,
    text: normalized.text,
    options: normalized.options.map(o => ({ label: o.label, text: o.text })),
    answer: normalized.answer,
    reference: normalized.reference || '',
    course: normalized.course || '',
    subtopic: normalized.subtopic || '',
    source: normalized.source,
    source_stem: normalized.source_stem,
    custom: Boolean(normalized.custom),
    lockOptions: normalized.lockOptions,
    ...(normalized.exactFill ? { exactFill: true } : {}),
    paperId: normalized.paperId,
    materialId: normalized.materialId,
    material: questionMaterial(normalized),
  };
}

function downloadTextFile(filename, text, mime = 'application/json;charset=utf-8') {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportQuestionBank() {
  const payload = {
    format: 'quiz_question_bank_export_v2',
    exportedAt: new Date().toISOString(),
    questionCount: questions.length,
    note: 'questions 是当前完整题库；edits 是用于恢复本网站题库修改的记录。导入本文件会优先恢复 edits。',
    questions: questions.map(simplifyQuestionForExport),
    edits: loadQuestionEdits(),
  };
  const ts = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-');
  downloadTextFile(`刷题网站题库导出_${ts}.json`, JSON.stringify(payload, null, 2));
}

function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('读取文件失败'));
    reader.readAsText(file, 'utf-8');
  });
}

function readFileAsArrayBuffer(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error || new Error('读取文件失败'));
    reader.readAsArrayBuffer(file);
  });
}

function normalizeAnswerLetters(value) {
  return [...new Set(String(value || '').toUpperCase().replace(/[^A-H]/g, '').split('').filter(Boolean))].sort().join('');
}

function cleanImportedLine(line = '') {
  return String(line || '')
    .replace(/\u00a0/g, ' ')
    .replace(/\*\*/g, '')
    .replace(/^[\s•●·-]+/, '')
    .trim();
}

function extractAnswerFromStem(stem) {
  let answer = '';
  let answerText = '';
  let cleaned = String(stem || '');
  const answerMatch = cleaned.match(/(?:答案|正确答案)\s*[:：]?\s*([A-Ha-h]{1,8})/);
  if (answerMatch) {
    answer = normalizeAnswerLetters(answerMatch[1]);
    cleaned = cleaned.replace(answerMatch[0], '');
  }
  const inlineLetter = cleaned.match(/[（(]\s*([A-Ha-h](?:\s*[、,，]?\s*[A-Ha-h]){0,7})\s*[）)]/);
  if (!answer && inlineLetter) {
    answer = normalizeAnswerLetters(inlineLetter[1]);
    cleaned = cleaned.replace(inlineLetter[0], '（ ）');
  }
  if (!answer) {
    const inlineText = cleaned.match(/[（(]\s*([^（）()]{1,24})\s*[）)]/);
    if (inlineText && !/[？?]/.test(inlineText[1]) && !/^\d+$/.test(inlineText[1].trim())) {
      answerText = inlineText[1].trim();
      cleaned = cleaned.replace(inlineText[0], '（ ）');
    }
  }
  return { answer, answerText, cleaned: cleaned.trim() };
}

function parseAnswerLine(line) {
  const raw = String(line || '').trim();
  const m = raw.match(/^(?:答案|正确答案|参考答案|参考解析|解析)\s*[:：]?\s*(.+)$/);
  if (!m) return { answer: '', answerText: '', reference: '', isReference: false };
  const value = String(m[1] || '').trim();
  const letters = normalizeAnswerLetters(value);
  const isRef = /^参考答案|^参考解析|^解析/.test(raw);
  if (!isRef && letters && /^[A-Ha-h\s、,，]+$/.test(value)) return { answer: letters, answerText: '', reference: '', isReference: false };
  return { answer: '', answerText: value, reference: value, isReference: isRef };
}

function inferAnswerFromText(answerText, options) {
  const key = String(answerText || '').replace(/[\s，,。；;：:（）()]/g, '');
  if (!key) return '';
  const hits = [];
  options.forEach((opt, index) => {
    const text = String(opt.text || '').replace(/[\s，,。；;：:（）()]/g, '');
    if (text && (text.includes(key) || key.includes(text))) hits.push(LETTERS[index]);
  });
  return hits.join('');
}

function parseQuestionsFromPlainText(rawText, topicName, sourceName, importType = 'auto') {
  const exported = typeof parseExportedQuestionText === 'function'
    ? parseExportedQuestionText(rawText, topicName, sourceName) : null;
  if (exported) return exported;
  let text = String(rawText || '').replace(/\r/g, '\n').replace(/\u00a0/g, ' ');
  // Word 里有时把多个选项放在一行，这里尽量在 A-D 选项前断行。
  text = text.replace(/(^|[\n\t ])([A-Ha-h])\s*[、\.．]\s*/g, (m, prefix, letter) => `${prefix}\n${letter.toUpperCase()}、`);
  text = text.replace(/(^|[\n\t ])答案\s*[:：]/g, '$1\n答案：');
  const lines = text.split('\n').map(cleanImportedLine).filter(Boolean);
  const blocks = [];
  let current = null;
  const startRe = /^(?:第\s*)?(\d+)\s*[、\.．]\s*(.+)$/;
  lines.forEach(line => {
    const start = line.match(startRe);
    if (start) {
      if (current) blocks.push(current);
      current = { number: Number(start[1]) || 0, first: start[2] || '', lines: [] };
    } else if (current) {
      current.lines.push(line);
    }
  });
  if (current) blocks.push(current);

  const imported = [];
  const skipped = [];
  const optionRe = /^([A-Ha-h])\s*[、\.．)）]\s*(.*)$/;
  const looseOptionRe = /^([A-Ha-h])\s+(.{2,})$/;
  const sourceStem = safeFileStem(sourceName);
  const topic = String(topicName || sourceStem || '导入题库').trim() || '导入题库';
  const forcedType = ['choice','fill','short'].includes(String(importType || '').trim()) ? String(importType || '').trim() : 'auto';
  const now = Date.now();

  blocks.forEach((block, idx) => {
    const firstAnswer = extractAnswerFromStem(block.first);
    let answer = firstAnswer.answer;
    let answerText = firstAnswer.answerText;
    let referenceText = '';
    const qLines = [firstAnswer.cleaned].filter(Boolean);
    const options = [];
    let currentOption = null;

    block.lines.forEach(rawLine => {
      let line = cleanImportedLine(rawLine);
      if (!line) return;
      const ans = parseAnswerLine(line);
      if (ans.answer || ans.answerText || ans.reference) {
        if (ans.answer) answer = ans.answer;
        if (ans.isReference) referenceText = [referenceText, ans.reference].filter(Boolean).join('\n');
        else if (!answer && ans.answerText) answerText = ans.answerText;
        return;
      }
      const stemAns = extractAnswerFromStem(line);
      if (stemAns.answer && !answer) {
        answer = stemAns.answer;
        line = stemAns.cleaned;
      } else if (stemAns.answerText && !answerText) {
        answerText = stemAns.answerText;
        line = stemAns.cleaned;
      }
      const opt = line.match(optionRe) || line.match(looseOptionRe);
      if (opt) {
        currentOption = { text: String(opt[2] || '').trim() };
        options.push(currentOption);
        return;
      }
      if (currentOption) currentOption.text = `${currentOption.text}\n${line}`.trim();
      else qLines.push(line);
    });

    const cleanedOptions = options.map(o => ({ text: String(o.text || '').trim() })).filter(o => o.text);
    const questionText = qLines.join('\n').replace(/\s*(?:答案|正确答案|参考答案)\s*[:：].*$/g, '').trim();
    if (!questionText) {
      skipped.push({ number: block.number, reason: '缺少题干' });
      return;
    }

    // 选择题：有选项时按原逻辑导入；也可用导入类型强制只导入选择题。
    if (cleanedOptions.length >= 2 && forcedType !== 'fill' && forcedType !== 'short') {
      if (!answer && answerText) answer = inferAnswerFromText(answerText, cleanedOptions);
      answer = normalizeAnswerLetters(answer);
      if (!answer) {
        skipped.push({ number: block.number, reason: '缺少选择题答案' });
        return;
      }
      const valid = new Set(cleanedOptions.map((_, i) => LETTERS[i]));
      answer = answer.split('').filter(l => valid.has(l)).join('');
      if (!answer) {
        skipped.push({ number: block.number, reason: '答案字母超过选项范围' });
        return;
      }
      imported.push(normalizeQuestion({
        id: `import_${now}_${idx + 1}_${Math.random().toString(36).slice(2, 8)}`,
        topic,
        number: block.number || idx + 1,
        type: answer.length > 1 ? 'multiple' : 'single',
        text: questionText,
        options: cleanedOptions.map((o, i) => ({ label: LETTERS[i], text: o.text })),
        answer,
        source: sourceName || topic,
        source_stem: sourceStem,
        custom: true,
      }));
      return;
    }

    // 填空题 / 简答题：无选项时可直接导入。答案行用“答案/正确答案”，参考答案行用“参考答案”。
    const textAnswer = String(answerText || referenceText || '').trim();
    const inferredTextType = forcedType === 'fill' || forcedType === 'short'
      ? forcedType
      : (/简答|问答|论述|分析|说明/.test(questionText) || referenceText || textAnswer.length > 40 ? 'short' : 'fill');
    if (!textAnswer) {
      skipped.push({ number: block.number, reason: '缺少填空/简答答案或参考答案' });
      return;
    }
    imported.push(normalizeQuestion({
      id: `import_${now}_${idx + 1}_${Math.random().toString(36).slice(2, 8)}`,
      topic,
      number: block.number || idx + 1,
      type: inferredTextType,
      text: questionText,
      options: [],
      answer: inferredTextType === 'fill' ? textAnswer : (answerText && !referenceText ? answerText : ''),
      reference: inferredTextType === 'short' ? textAnswer : '',
      source: sourceName || topic,
      source_stem: sourceStem,
      custom: true,
    }));
  });

  return { questions: imported, skipped, blockCount: blocks.length };
}

function importQuestionsIntoEdits(importedQuestions, options = {}) {
  const list = (importedQuestions || []).map(q => normalizeQuestion(q, q)).filter(q => q.text && questionHasValidAnswer(q));
  if (!list.length) throw new Error('没有可导入的题目。');
  const edits = loadQuestionEdits();
  edits.custom = Array.isArray(edits.custom) ? edits.custom : [];
  edits.overrides = edits.overrides || {};
  edits.deletedIds = edits.deletedIds || [];
  list.forEach(q => {
    if (isBaseQuestionId(q.id)) {
      edits.overrides[q.id] = q;
      edits.deletedIds = edits.deletedIds.filter(id => String(id) !== String(q.id));
      return;
    }
    q.custom = true;
    const oldIndex = edits.custom.findIndex(item => String(item.id) === String(q.id));
    if (oldIndex >= 0) edits.custom[oldIndex] = q;
    else edits.custom.push(q);
  });
  const saved = saveQuestionEdits(edits);
  afterQuestionBankEdited(list[0]?.id || '');
  return { saved, importedCount: list.length };
}

function importQuestionBankJson(text) {
  const data = JSON.parse(text);
  if (data && data.format === 'quiz_question_bank_export_v2' && data.edits) {
    if (!confirm('检测到本网站导出的题库文件。导入后会覆盖当前题库修改记录，确定继续吗？')) return { importedCount: 0, cancelled: true };
    const saved = saveQuestionEdits(normalizeQuestionEdits(data.edits));
    afterQuestionBankEdited('');
    return { importedCount: (saved.custom || []).length + Object.keys(saved.overrides || {}).length, restoredEdits: true };
  }
  const arr = Array.isArray(data) ? data : data.questions;
  if (!Array.isArray(arr)) throw new Error('JSON 格式不正确：需要 questions 数组，或本网站导出的题库文件。');
  return importQuestionsIntoEdits(arr);
}

let wordImportLibraryPromise = null;

async function loadWordImportLibrary() {
  if (window.mammoth?.extractRawText) return;
  if (!wordImportLibraryPromise) {
    wordImportLibraryPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'assets/vendor/mammoth.browser.min.js';
      script.onload = resolve;
      script.onerror = () => {
        script.remove();
        wordImportLibraryPromise = null;
        reject(new Error('Word 导入库加载失败，请重试。'));
      };
      document.head.appendChild(script);
    });
  }
  await wordImportLibraryPromise;
}

async function importWordOrTextFile(file, overlay) {
  const status = overlay?.querySelector('#adminFormStatus');
  const ext = String(file.name || '').split('.').pop().toLowerCase();
  const defaultTopic = safeFileStem(file.name);
  let rawText = '';
  if (ext === 'docx') {
    await loadWordImportLibrary();
    if (status) status.textContent = '正在读取 Word 文档...';
    const arrayBuffer = await readFileAsArrayBuffer(file);
    const result = await window.mammoth.extractRawText({ arrayBuffer });
    rawText = result.value || '';
  } else {
    rawText = await readFileAsText(file);
  }
  const topicName = prompt('请输入这批导入题目的专题/章节名称：', defaultTopic) || defaultTopic;
  const typeInput = (prompt('请选择导入题型：auto=自动识别，choice=选择题，fill=填空题，short=简答题', 'auto') || 'auto').trim().toLowerCase();
  const importType = ['auto','choice','fill','short'].includes(typeInput) ? typeInput : 'auto';
  if (status) status.textContent = '正在解析题目...';
  const parsed = parseQuestionsFromPlainText(rawText, topicName, file.name, importType);
  if (!parsed.questions.length) {
    throw new Error(`没有识别到可导入的题目。已尝试解析 ${parsed.blockCount} 个题号块，请检查格式是否为“1、题干（A）/ A、选项 / 答案：A”，或“1、填空/简答题干 / 答案：xxx / 参考答案：xxx”。`);
  }
  const skippedMsg = parsed.skipped.length ? `\n有 ${parsed.skipped.length} 个题号块因缺少题干、选项或答案/参考答案被跳过。` : '';
  if (!confirm(`识别到 ${parsed.questions.length} 道题，确定导入到“${topicName}”吗？${skippedMsg}`)) return { importedCount: 0, cancelled: true };
  return importQuestionsIntoEdits(parsed.questions);
}

async function handleQuestionBankImportFile(overlay, file) {
  if (!file) return;
  const status = overlay?.querySelector('#adminFormStatus');
  try {
    if (status) status.textContent = `正在导入：${file.name}`;
    const ext = String(file.name || '').split('.').pop().toLowerCase();
    let result;
    if (ext === 'json') {
      result = importQuestionBankJson(await readFileAsText(file));
    } else if (ext === 'docx' || ext === 'txt' || ext === 'text') {
      result = await importWordOrTextFile(file, overlay);
    } else {
      throw new Error('暂时只支持导入 .docx、.txt、.json 文件。');
    }
    initTopics();
    renderQuestionManager('');
    setTimeout(() => {
      const newOverlay = document.getElementById('questionManagerOverlay');
      const newStatus = newOverlay?.querySelector('#adminFormStatus');
      if (newStatus) newStatus.textContent = result?.cancelled ? '已取消导入。' : `导入完成：${result.importedCount || 0} 条记录已保存。`;
    }, 0);
  } catch (err) {
    if (status) status.textContent = '导入失败。';
    alert(err.message || '导入失败，请检查文件格式。');
  }
}

// =============================================================================
// 历史刷题记录弹窗 —— 列表 / 查看详情 / 删除 / 继续刷。数据源由 sync.js 按模式分流。
// =============================================================================

function historyRecordSummaryLine(meta) {
  const parts = [meta.modeName, meta.typeName, meta.topicText].filter(Boolean);
  return parts.join(' · ');
}

function openHistoryRecordsDialog() {
  document.getElementById('historyRecordsOverlay')?.remove();
  const overlay = document.createElement('div');
  overlay.id = 'historyRecordsOverlay';
  overlay.className = 'auth-overlay admin-password-overlay';
  overlay.innerHTML = `
    <div class="auth-card history-records-card">
      <h1>历史刷题记录</h1>
      <p class="history-records-hint">${isStandaloneMode() ? '单机模式：记录只保存在本机。' : '云端模式：记录跟随同步码。'}最多保留最近 ${HISTORY_MAX} 条。</p>
      <div id="historyRecordsList" class="history-records-list"><div class="history-empty">正在加载...</div></div>
      <button id="historyRecordsClose" class="ghost" type="button">关闭</button>
    </div>
  `;
  document.body.appendChild(overlay);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
  overlay.querySelector('#historyRecordsClose')?.addEventListener('click', () => overlay.remove());
  refreshHistoryRecordsList(overlay);
}

async function refreshHistoryRecordsList(overlay) {
  const list = overlay.querySelector('#historyRecordsList');
  if (!list) return;
  let records = [];
  try { records = await listHistoryRecords(); }
  catch (err) { list.innerHTML = '<div class="history-empty">加载失败，请稍后重试。</div>'; return; }
  if (!records.length) {
    list.innerHTML = '<div class="history-empty">还没有刷题记录。刷完一轮或重新开始时会自动记录这里。</div>';
    return;
  }
  list.innerHTML = records.map(rec => {
    const meta = rec._historyMeta || {};
    const finished = meta.finished;
    const cur = Number(meta.currentIndex || 0) + 1;
    const total = Number(meta.total || (rec.pool || []).length || 0);
    const badge = finished
      ? '<span class="history-badge done">已完成</span>'
      : '<span class="history-badge ongoing">未完成</span>';
    const progressText = finished ? `共 ${total} 题` : `进度 ${Math.min(cur, total)}/${total} 题`;
    return `
      <div class="history-record-item" data-id="${escapeHtml(rec.id)}">
        <div class="history-record-head">
          <span class="history-record-time">${escapeHtml(formatTime(meta.createdAt || rec.savedAt))}</span>
          ${badge}
        </div>
        <div class="history-record-meta">${escapeHtml(historyRecordSummaryLine(meta))}</div>
        <div class="history-record-stat">${progressText}　正确 ${Number(meta.right || 0)}　错误 ${Number(meta.wrong || 0)}　正确率 ${Number(meta.rate || 0)}%</div>
        <div class="history-record-actions">
          <button class="ghost small-btn history-view" type="button" data-id="${escapeHtml(rec.id)}">查看详情</button>
          ${finished ? '' : `<button class="primary small-btn history-resume" type="button" data-id="${escapeHtml(rec.id)}">继续刷</button>`}
          <button class="danger-btn small-btn history-delete" type="button" data-id="${escapeHtml(rec.id)}">删除</button>
        </div>
      </div>
    `;
  }).join('');

  list.querySelectorAll('.history-view').forEach(btn => btn.addEventListener('click', async () => {
    // 列表里的记录是精简的（无 pool），查看详情时按需拉完整记录。
    btn.disabled = true;
    const full = await loadHistoryRecord(btn.dataset.id);
    btn.disabled = false;
    if (full) renderHistoryRecordDetail(full);
    else alert('记录加载失败，请稍后重试。');
  }));
  list.querySelectorAll('.history-resume').forEach(btn => btn.addEventListener('click', async () => {
    btn.disabled = true;
    const full = await loadHistoryRecord(btn.dataset.id);
    if (full) {
      const resumed = await resumeFromHistory(full);
      if (resumed === false) btn.disabled = false;
    }
    else { btn.disabled = false; alert('记录加载失败，请稍后重试。'); }
  }));
  list.querySelectorAll('.history-delete').forEach(btn => btn.addEventListener('click', async () => {
    if (!confirm('确定删除这条刷题记录吗？')) return;
    btn.disabled = true;
    const ok = await removeHistoryRecord(btn.dataset.id);
    if (ok) refreshHistoryRecordsList(overlay);
    else { btn.disabled = false; alert('删除失败，请稍后重试。'); }
  }));
}

function renderHistoryRecordDetail(record) {
  document.getElementById('historyDetailOverlay')?.remove();
  const meta = record._historyMeta || {};
  const pool = Array.isArray(record.pool) ? record.pool : [];
  const history = Array.isArray(record.history) ? record.history : [];
  const recordMap = new Map(history.map(item => [item.roundIndex, item]));
  const grid = pool.map((q, index) => {
    const item = recordMap.get(index);
    const result = item ? item.result : 'todo';
    const statusText = result === 'right' ? '正确' : result === 'wrong' ? '错误' : result === 'show' ? '看答案' : '未做';
    return `<div class="history-number-btn ${result}" title="第 ${index + 1} 题：${statusText}"><span>第 ${index + 1} 题</span><small>${statusText}</small></div>`;
  }).join('');
  const overlay = document.createElement('div');
  overlay.id = 'historyDetailOverlay';
  overlay.className = 'auth-overlay admin-password-overlay';
  overlay.innerHTML = `
    <div class="auth-card history-detail-card">
      <h1>记录详情</h1>
      <p class="history-records-hint">${escapeHtml(historyRecordSummaryLine(meta))}　${escapeHtml(formatTime(meta.createdAt || record.savedAt))}</p>
      <p class="history-records-hint">正确 ${Number(meta.right || 0)}　错误 ${Number(meta.wrong || 0)}　正确率 ${Number(meta.rate || 0)}%</p>
      <div class="history-number-grid">${grid || '<div class="history-empty">本轮没有题目。</div>'}</div>
      <p class="history-tip">灰色=未做，绿色=正确，红色=错误，黄色=看过答案。</p>
      <button id="historyDetailClose" class="ghost" type="button">返回</button>
    </div>
  `;
  document.body.appendChild(overlay);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
  overlay.querySelector('#historyDetailClose')?.addEventListener('click', () => overlay.remove());
}

async function resumeFromHistory(record) {
  if (!record || !Array.isArray(record.pool) || !record.pool.length) {
    alert('这条记录没有可继续的题目。');
    return;
  }
  // 覆盖当前进度前，若本地另有一份不同的、做过题的未完成进度，先存档，避免顶掉正在进行的那轮。
  const existing = getLocalProgressState();
  if (existing && Number(existing.roundId || existing.savedAt || 0) !== Number(record.roundId || record.savedAt || 0)) {
    let archiveSafe = false;
    try { archiveSafe = await archiveRoundIfAttempted(existing); } catch (err) {}
    if (!archiveSafe) {
      alert('历史记录暂存失败，当前进度已保留。请释放浏览器存储空间后重试。');
      return false;
    }
    await clearSavedProgress();
  }
  // 组装回写的进度 payload：剥掉历史专用字段，标记 _fromCloud 放宽恢复匹配。
  const payload = { ...record };
  delete payload._historyMeta;
  delete payload.id;
  payload._fromCloud = true;
  localStorage.setItem(PROGRESS_KEY, JSON.stringify(payload));
  localStorage.removeItem(FORCE_RESTART_KEY);
  // restoreProgressIfMatched 会从进度载入该轮配置，首页偏好由 SETTINGS_KEY 单独保存。
  window.location.href = 'practice.html';
  return true;
}


// === 课程详情弹窗 ===

function openTopicDetail(course, tree) {
  var cInfo = tree.find(function(p) { return p[0] === course; });
  if (!cInfo) return;
  var info = cInfo[1];

  var topicRows = [];
  info.topics.forEach(function(tInfo, topic) {
    var subRows = [];
    tInfo.subs.forEach(function(sInfo, sub) {
      subRows.push('<div class="topic-detail-sub">' +
        '<label class="topic-detail-sub-check"><input type="checkbox" class="detail-sub-check" value="' + escapeHtml(sInfo.key) + '" /></label>' +
        '<div class="topic-detail-sub-info">' +
          '<span class="topic-detail-sub-name">' + escapeHtml(sub) + '</span>' +
          '<small>' + countSummaryText(sInfo) + '</small>' +
        '</div>' +
        '<div class="topic-detail-sub-btns">' +
          '<button class="detail-rename-subtopic-btn btn-edit-xs" type="button" data-course="' + escapeHtml(course) + '" data-topic="' + escapeHtml(topic) + '" data-sub="' + escapeHtml(sub) + '">改名</button>' +
          '<button class="detail-delete-subtopic-btn btn-danger-xs" type="button" data-course="' + escapeHtml(course) + '" data-topic="' + escapeHtml(topic) + '" data-sub="' + escapeHtml(sub) + '">删</button>' +
        '</div>' +
        '</div>');
    });
    topicRows.push('<details class="topic-detail-topic">' +
      '<summary class="topic-detail-topic-summary">' +
        '<label class="topic-detail-topic-check"><input type="checkbox" class="detail-topic-check" data-course="' + escapeHtml(course) + '" data-topic="' + escapeHtml(topic) + '" /></label>' +
        '<div class="topic-detail-topic-info">' +
          '<span><b>' + escapeHtml(topic) + '</b><small>' + countSummaryText(tInfo) + '</small></span>' +
        '</div>' +
        '<div class="topic-detail-topic-btns">' +
          '<button class="detail-export-topic-btn btn-edit-xs" type="button" data-course="' + escapeHtml(course) + '" data-topic="' + escapeHtml(topic) + '">导出PDF</button>' +
          '<button class="detail-rename-topic-btn btn-edit-xs" type="button" data-course="' + escapeHtml(course) + '" data-topic="' + escapeHtml(topic) + '">改名</button>' +
          '<button class="detail-delete-topic-btn btn-danger-xs" type="button" data-course="' + escapeHtml(course) + '" data-topic="' + escapeHtml(topic) + '">删</button>' +
        '</div>' +
      '</summary>' +
      '<div class="topic-detail-subs">' + (subRows.length ? subRows.join('') : '<div class="topic-empty">无小专题</div>') + '</div>' +
      '<button class="detail-add-subtopic-btn btn-add-xs" type="button" data-course="' + escapeHtml(course) + '" data-topic="' + escapeHtml(topic) + '">+ 添加小专题</button>' +
      '</details>');
  });

  var overlay = document.createElement('div');
  overlay.className = 'topic-detail-overlay';
  overlay.innerHTML =
    '<div class="topic-detail-card">' +
    '<div class="topic-detail-header topic-detail-course-header">' +
      '<h2>' + escapeHtml(course) + '</h2>' +
      '<button class="topic-detail-close" type="button" aria-label="关闭课程详情">&times;</button>' +
      '<div class="topic-detail-hdr-btns">' +
        '<button class="detail-toggle-all-btn link-btn" type="button">全选/反选</button>' +
        '<button class="detail-start-btn btn-go-sm" type="button">开始刷题（已选 0 项）</button>' +
        '<button class="detail-export-course-btn btn-edit-sm" type="button">导出本课程 PDF</button>' +
        '<button class="detail-docs-btn btn-edit-sm" type="button">资料</button>' +
        '<button class="detail-rename-course-btn btn-edit-sm" type="button">重命名</button>' +
        '<button class="detail-delete-course-btn btn-danger-sm" type="button">删除课程</button>' +
      '</div>' +
    '</div>' +
    '<div class="topic-detail-stats">' + countSummaryText(info) + '</div>' +
    '<p class="topic-export-status" role="status" aria-live="polite"></p>' +
    '<div class="topic-detail-desc"><div class="topic-detail-desc-label">简介</div><div class="topic-detail-desc-text" id="topicDescText">' + (getCourseDescription(course) ? escapeHtml(getCourseDescription(course)) : '<span style="color:#999;font-style:italic;">暂无简介，点击编辑按钮添加</span>') + '</div><button class="detail-edit-desc-btn btn-edit-xs" type="button" id="editDescBtn">编辑</button></div>' +
    '<div class="topic-detail-topics">' + (topicRows.length ? topicRows.join('') : '<div class="topic-empty">无专题</div>') + '</div>' +
    '<button class="detail-add-topic-btn btn-add-sm" type="button">+ 添加专题</button>' +
    '</div>';
  document.body.appendChild(overlay);

  function updateStartBtn() {
    var cnt = overlay.querySelectorAll('.detail-topic-check:checked, .detail-sub-check:checked').length;
    var btn = overlay.querySelector('.detail-start-btn');
    if (btn) btn.textContent = '开始刷题（已选 ' + cnt + ' 项）';
  }

  const topicChecks = [...overlay.querySelectorAll('.detail-topic-check')];
  const subChecks = [...overlay.querySelectorAll('.detail-sub-check')];
  const courseKeys = new Set(subChecks.map(check => check.value));
  const savedKeys = new Set(readSettings().topics);
  subChecks.forEach(check => { check.checked = savedKeys.has(check.value); });

  function selectedCourseKeys() {
    return subChecks.filter(check => check.checked).map(check => check.value);
  }

  function saveCourseSelection() {
    const selected = new Set(selectedCourseKeys());
    const settings = readSettings();
    settings.topics = [...settings.topics.filter(key => !courseKeys.has(key)), ...selected];
    saveSettings(settings);
    topicChecksInGroup(course).forEach(check => { check.checked = selected.has(check.value); });
    const group = document.querySelector('.topic-group[data-course="' + CSS.escape(course) + '"]');
    if (group) setGroupState(group);
    updateStartBtn();
  }

  topicChecks.forEach(master => {
    const subs = [...master.closest('.topic-detail-topic').querySelectorAll('.detail-sub-check')];
    const updateMaster = () => {
      const count = subs.filter(check => check.checked).length;
      master.checked = count > 0 && count === subs.length;
      master.indeterminate = count > 0 && count < subs.length;
    };
    updateMaster();
    master.addEventListener('change', () => {
      subs.forEach(check => { check.checked = master.checked; });
      saveCourseSelection();
    });
    subs.forEach(check => {
      check.addEventListener('change', () => {
        updateMaster();
        saveCourseSelection();
      });
    });
  });
  updateStartBtn();

  // 关闭
  overlay.querySelector('.topic-detail-close').addEventListener('click', function() { overlay.remove(); });
  // 编辑简介
  var descTextEl = overlay.querySelector('#topicDescText');
  overlay.querySelector('#editDescBtn').addEventListener('click', function() {
    var btn = this;
    if (btn.textContent === '保存') return;
    var ta = document.createElement('textarea');
    ta.className = 'topic-detail-desc-editor';
    ta.value = getCourseDescription(course);
    ta.placeholder = '输入课程简介...';
    descTextEl.replaceWith(ta);
    btn.textContent = '保存';
    btn.addEventListener('click', function saveDesc() {
      var text = ta.value.trim();
      setCourseDescription(course, text);
      var div = document.createElement('div');
      div.className = 'topic-detail-desc-text';
      div.id = 'topicDescText';
      div.innerHTML = text ? escapeHtml(text) : '<span style="color:#999;font-style:italic;">暂无简介，点击编辑按钮添加</span>';
      ta.replaceWith(div);
      descTextEl = div;
      btn.textContent = '编辑';
      btn.removeEventListener('click', saveDesc);
    }, { once: true });
  });
  overlay.addEventListener('click', function(e) { if (e.target === overlay) overlay.remove(); });

  
  // 全选/反选
  overlay.querySelector('.detail-toggle-all-btn').addEventListener('click', function() {
    const toggle = subChecks.some(check => !check.checked);
    topicChecks.forEach(function(cb) {
      cb.checked = toggle && Boolean(cb.closest('.topic-detail-topic').querySelector('.detail-sub-check'));
      cb.indeterminate = false;
    });
    subChecks.forEach(function(cb) { cb.checked = toggle; });
    saveCourseSelection();
  });
  // 开始刷题
  overlay.querySelector('.detail-start-btn').addEventListener('click', function() {
    const available = new Set(allTopicKeys());
    const keys = selectedCourseKeys().filter(key => available.has(key));
    if (!keys.length) { alert('请至少选择一个专题或小专题。'); return; }
    overlay.remove();
    goPractice({ restart: true, topics: keys });
  });

  overlay.querySelector('.detail-export-course-btn').addEventListener('click', function() {
    exportQuestionsToPdf(questions.filter(q => questionCourse(q) === course), course, this, overlay.querySelector('.topic-export-status'));
  });
  overlay.querySelectorAll('.detail-export-topic-btn').forEach(function(btn) {
    btn.addEventListener('click', function(ev) {
      ev.stopPropagation();
      const list = questions.filter(q => questionCourse(q) === course && questionTopic(q) === btn.dataset.topic);
      exportQuestionsToPdf(list, `${course}_${btn.dataset.topic}`, btn, overlay.querySelector('.topic-export-status'));
    });
  });

  // --- 管理操作 ---


  // 资料库
  overlay.querySelector('.detail-docs-btn').addEventListener('click', function() {
    openCourseDocumentsDialog(course);
  });
  // 重命名课程
  overlay.querySelector('.detail-rename-course-btn').addEventListener('click', function() {
    var newName = prompt('重命名课程 "' + course + '" 为：', course);
    if (!newName || !newName.trim() || newName.trim() === course) return;
    ensureAdminUnlocked(function() {
      try { renameCourse(course, newName.trim()); } catch(err) { alert(err.message); return; }
      overlay.remove();
      initTopics();
    });
  });

  // 删除课程
  overlay.querySelector('.detail-delete-course-btn').addEventListener('click', function() {
    if (!confirm('确定删除课程 "' + course + '" 及其所有题目？此操作不可恢复。')) return;
    ensureAdminUnlocked(function() {
      deleteCourse(course);
      overlay.remove();
      initTopics();
    });
  });

  // 添加专题
  overlay.querySelector('.detail-add-topic-btn').addEventListener('click', function() {
    var topicName = prompt('在 "' + course + '" 下添加专题名：');
    if (!topicName || !topicName.trim()) return;
    ensureAdminUnlocked(function() {
      try { addTopicToCourse(course, topicName.trim()); } catch(err) { alert(err.message); return; }
      overlay.remove();
      initTopics();
    });
  });

  // 重命名专题
  overlay.querySelectorAll('.detail-rename-topic-btn').forEach(function(btn) {
    btn.addEventListener('click', function(ev) {
      ev.stopPropagation();
      var oldName = btn.dataset.topic;
      var newName = prompt('重命名专题 "' + oldName + '" 为：', oldName);
      if (!newName || !newName.trim() || newName.trim() === oldName) return;
      ensureAdminUnlocked(function() {
        try { renameTopic(course, oldName, newName.trim()); } catch(err) { alert(err.message); return; }
        overlay.remove();
        initTopics();
      });
    });
  });

  // 删除专题
  overlay.querySelectorAll('.detail-delete-topic-btn').forEach(function(btn) {
    btn.addEventListener('click', function(ev) {
      ev.stopPropagation();
      var t = btn.dataset.topic;
      if (!confirm('确定删除专题 "' + t + '" 及其所有题目？')) return;
      ensureAdminUnlocked(function() {
        deleteTopic(course, t);
        overlay.remove();
        initTopics();
      });
    });
  });

  // 添加小专题
  overlay.querySelectorAll('.detail-add-subtopic-btn').forEach(function(btn) {
    btn.addEventListener('click', function(ev) {
      ev.stopPropagation();
      var t = btn.dataset.topic;
      var subName = prompt('在 "' + t + '" 下添加小专题名：');
      if (!subName || !subName.trim()) return;
      ensureAdminUnlocked(function() {
        try { addSubTopic(course, t, subName.trim()); } catch(err) { alert(err.message); return; }
        overlay.remove();
        initTopics();
      });
    });
  });

  // 重命名小专题
  overlay.querySelectorAll('.detail-rename-subtopic-btn').forEach(function(btn) {
    btn.addEventListener('click', function(ev) {
      ev.stopPropagation();
      var t = btn.dataset.topic;
      var oldSub = btn.dataset.sub;
      var newSub = prompt('重命名小专题 "' + oldSub + '" 为：', oldSub);
      if (!newSub || !newSub.trim() || newSub.trim() === oldSub) return;
      ensureAdminUnlocked(function() {
        try { renameSubTopic(course, t, oldSub, newSub.trim()); } catch(err) { alert(err.message); return; }
        overlay.remove();
        initTopics();
      });
    });
  });

  // 删除小专题
  overlay.querySelectorAll('.detail-delete-subtopic-btn').forEach(function(btn) {
    btn.addEventListener('click', function(ev) {
      ev.stopPropagation();
      var t = btn.dataset.topic;
      var sub = btn.dataset.sub;
      if (!confirm('确定删除小专题 "' + sub + '" 及其所有题目？')) return;
      ensureAdminUnlocked(function() {
        deleteSubTopic(course, t, sub);
        overlay.remove();
        initTopics();
      });
    });
  });
}



// === 资料库（IndexedDB，按课程隔离） ===

var DOCS_DB_NAME = 'shuati_docs_db';
var DOCS_DB_VERSION = 1;

function openDocsDB() {
  return new Promise(function(resolve, reject) {
    var req = indexedDB.open(DOCS_DB_NAME, DOCS_DB_VERSION);
    req.onupgradeneeded = function(e) {
      var db = e.target.result;
      if (!db.objectStoreNames.contains('documents')) {
        var store = db.createObjectStore('documents', { keyPath: 'id' });
        store.createIndex('course', 'course', { unique: false });
      }
    };
    req.onsuccess = function(e) { resolve(e.target.result); };
    req.onerror = function(e) { reject(e.target.error); };
  });
}

function loadDocuments(course, callback) {
  openDocsDB().then(function(db) {
    var tx = db.transaction('documents', 'readonly');
    var store = tx.objectStore('documents');
    var index = store.index('course');
    var docs = [];
    index.openCursor(IDBKeyRange.only(course)).onsuccess = function(e) {
      var cursor = e.target.result;
      if (cursor) { docs.push(cursor.value); cursor.continue(); }
      else { db.close(); callback(docs); }
    };
  });
}

function addDocument(course, file, callback) {
  var reader = new FileReader();
  reader.onload = function() {
    openDocsDB().then(function(db) {
      var tx = db.transaction('documents', 'readwrite');
      var store = tx.objectStore('documents');
      store.add({
        id: 'doc_' + Date.now() + '_' + Math.random().toString(36).slice(2,6),
        course: course,
        name: file.name,
        type: file.type,
        size: file.size,
        data: reader.result,
        createdAt: Date.now()
      });
      tx.oncomplete = function() { db.close(); if (callback) callback(); };
    });
  };
  reader.readAsDataURL(file);
}

function deleteDocument(course, id, callback) {
  if (!confirm('确定删除这份资料吗？')) return;
  openDocsDB().then(function(db) {
    var tx = db.transaction('documents', 'readwrite');
    tx.objectStore('documents').delete(id);
    tx.oncomplete = function() { db.close(); if (callback) callback(); };
  });
}

function viewDocument(doc) {
  var overlay = document.createElement('div');
  overlay.className = 'topic-detail-overlay';
  var name = escapeHtml(doc.name);
  var sizeText = doc.size > 1024 * 1024 ? (doc.size / 1024 / 1024).toFixed(1) + ' MB' : (doc.size / 1024).toFixed(1) + ' KB';
  var bodyHtml = '';
  if (doc.type.startsWith('image/')) {
    var src = doc._builtin ? doc.data : doc.data;
    bodyHtml = '<img src="' + src + '" style="max-width:100%;max-height:70vh;display:block;margin:0 auto;" alt="' + name + '" />';
  } else if (doc.type === 'application/pdf') {
    bodyHtml = '<iframe src="' + doc.data + '" style="width:100%;height:70vh;border:none;"></iframe>';
  } else if (doc.type.startsWith('text/') || doc.name.match(/\.(txt|md|json|js|css|html|py|cpp|java)$/i)) {
    var text = '';
    try { var base64 = doc.data.split(',')[1]; text = atob(base64); } catch(e) { text = '无法解码文件内容。'; }
    bodyHtml = '<pre style="max-height:70vh;overflow:auto;background:#f5f5f5;padding:16px;border-radius:6px;font-size:13px;white-space:pre-wrap;">' + escapeHtml(text) + '</pre>';
  } else {
    bodyHtml = '<p style="text-align:center;padding:40px;color:#999;">此文件类型不支持在线预览。<br><a href="' + doc.data + '" download="' + name + '" style="color:#2563eb;">点击下载</a></p>';
  }
  overlay.innerHTML =
    '<div class="topic-detail-card" style="max-width:800px;">' +
    '<div class="topic-detail-header doc-viewer-header">' +
      '<h2>' + name + '</h2>' +
      '<div class="topic-detail-hdr-btns">' +
        '<button class="btn-export-doc btn-edit-sm" type="button">下载原文件</button>' +
        '<button class="topic-detail-close" type="button">&times;</button>' +
      '</div>' +
    '</div>' +
    '<p class="topic-export-status" role="status" aria-live="polite"></p>' +
    '<p style="font-size:12px;color:#999;margin-bottom:12px;">' + sizeText + ' · ' + formatTime(doc.createdAt) + '</p>' +
    bodyHtml +
    '</div>';
  document.body.appendChild(overlay);
  overlay.querySelector('.btn-export-doc').addEventListener('click', function() {
    exportCourseDocument(doc, this, overlay.querySelector('.topic-export-status'));
  });
  overlay.querySelector('.topic-detail-close').addEventListener('click', function() { overlay.remove(); });
  overlay.addEventListener('click', function(e) { if (e.target === overlay) overlay.remove(); });
}


// ——— 课程简介（localStorage） ———

function getCourseDescription(course) {
  try { var all = JSON.parse(localStorage.getItem('shuati_course_descriptions') || '{}'); return all[course] || ''; } catch(e) { return ''; }
}

function setCourseDescription(course, text) {
  try { var all = JSON.parse(localStorage.getItem('shuati_course_descriptions') || '{}'); all[course] = text || ''; localStorage.setItem('shuati_course_descriptions', JSON.stringify(all)); } catch(e) {}
}



function openCourseDocumentsDialog(course) {
  document.querySelectorAll('.topic-detail-overlay').forEach(function(el) { el.remove(); });
  // ?????????? ID
  var hiddenBuiltin = {};
  try { hiddenBuiltin = JSON.parse(localStorage.getItem('shuati_hidden_builtin_docs') || '{}'); } catch(e) {}
  var hiddenSet = hiddenBuiltin[course] || [];
  var builtinDocs = [];
  if (typeof BUILTIN_DOCS !== 'undefined' && BUILTIN_DOCS[course]) {
    BUILTIN_DOCS[course].forEach(function(entry) {
      var id = 'builtin_' + course + '_' + entry.title.replace(/[^a-zA-Z0-9]/g, '_');
      if (hiddenSet.indexOf(id) >= 0) return;
      builtinDocs.push({
        id: id,
        name: entry.title,
        type: 'builtin/docs',
        size: entry.pages.length,
        data: entry.pages.map(function(p) { return 'assets/docs/' + p; }),
        createdAt: 0,
        _builtin: true,
        _pages: entry.pages
      });
    });
  }
  loadDocuments(course, function(docs) {
    docs = builtinDocs.concat(docs);
    var rows = docs.map(function(doc) {
      var typeIcon = doc.type.startsWith('image/') ? '🖼' : doc.type === 'application/pdf' ? '📄' : '📁';
      var sizeText = doc._builtin ? doc.size + ' 页' : doc.size > 1024 * 1024 ? (doc.size / 1024 / 1024).toFixed(1) + ' MB' : (doc.size / 1024).toFixed(1) + ' KB';
      return '<div class="doc-item">' +
        '<span class="doc-icon">' + typeIcon + '</span>' +
        '<div class="doc-info">' +
          '<span class="doc-name">' + escapeHtml(doc.name) + '</span>' +
          '<small>' + sizeText + (doc._builtin ? '' : ' · ' + formatTime(doc.createdAt)) + '</small>' +
        '</div>' +
        '<div class="doc-actions">' +
          '<button class="btn-export-doc btn-edit-xs" type="button" data-id="' + escapeHtml(doc.id) + '">' + (doc._builtin ? '导出PDF' : '下载') + '</button>' +
          '<button class="btn-view-doc btn-edit-xs" type="button" data-id="' + doc.id + '">查看</button>' +
          '<button class="btn-del-doc btn-danger-xs" type="button" data-id="' + doc.id + '">删</button>' +
        '</div>' +
        '</div>';
    }).join('');
    var overlay = document.createElement('div');
    overlay.className = 'topic-detail-overlay';
    overlay.innerHTML =
      '<div class="topic-detail-card">' +
      '<div class="topic-detail-header">' +
        '<h2>' + escapeHtml(course) + ' · 资料库</h2>' +
        '<div class="topic-detail-hdr-btns"><button class="topic-detail-close" type="button">&times;</button></div>' +
      '</div>' +
      '<div class="doc-upload-area">' +
        '<input type="file" id="docFileInput" multiple style="display:none;" accept=".pdf,.doc,.docx,.txt,.md,.png,.jpg,.jpeg,.gif,.svg,.webp,.json,.js,.css,.html,.py,.cpp,.java" />' +
        '<button class="btn-add-sm" type="button" id="docUploadBtn">+ 上传资料</button>' +
        '<span style="font-size:12px;color:#999;margin-left:8px;">支持 PDF、Word、图片、文本等</span>' +
      '</div>' +
      '<p class="topic-export-status" role="status" aria-live="polite"></p>' +
      '<div class="doc-list">' + (rows || '<div class="topic-empty">暂无资料</div>') + '</div>' +
      '</div>';
    document.body.appendChild(overlay);
    overlay.querySelector('.topic-detail-close').addEventListener('click', function() { overlay.remove(); });
    overlay.addEventListener('click', function(e) { if (e.target === overlay) overlay.remove(); });
    overlay.querySelector('#docUploadBtn').addEventListener('click', function() {
      overlay.querySelector('#docFileInput').click();
    });
    overlay.querySelector('#docFileInput').addEventListener('change', function() {
      var files = this.files;
      var self = this;
      (function processNext(i) {
        if (i >= files.length) { self.value = ''; openCourseDocumentsDialog(course); return; }
        addDocument(course, files[i], function() { processNext(i + 1); });
      })(0);
    });
    overlay.querySelectorAll('.btn-export-doc').forEach(function(btn) {
      btn.addEventListener('click', function() {
        var doc = docs.find(function(d) { return d.id === btn.dataset.id; });
        if (doc) exportCourseDocument(doc, btn, overlay.querySelector('.topic-export-status'));
      });
    });
    overlay.querySelectorAll('.btn-view-doc').forEach(function(btn) {
      btn.addEventListener('click', function() {
        var doc = docs.find(function(d) { return d.id === btn.dataset.id; });
        if (!doc) return;
        if (doc._builtin && doc._pages) {
          openBuiltinDocViewer(doc.name, doc.data, doc._pages);
        } else {
          viewDocument(doc);
        }
      });
    });
    overlay.querySelectorAll('.btn-del-doc').forEach(function(btn) {
      btn.addEventListener('click', function() {
        var id = btn.dataset.id;
        if (id.indexOf('builtin_') === 0) {
          // ??????? localStorage ????
          if (!confirm('??????????')) return;
          var hb = {};
          try { hb = JSON.parse(localStorage.getItem('shuati_hidden_builtin_docs') || '{}'); } catch(e) {}
          hb[course] = hb[course] || [];
          if (hb[course].indexOf(id) === -1) hb[course].push(id);
          localStorage.setItem('shuati_hidden_builtin_docs', JSON.stringify(hb));
          openCourseDocumentsDialog(course);
        } else {
          deleteDocument(course, id, function() { openCourseDocumentsDialog(course); });
        }
      });
    });
  });
}

function openDocumentsDialog() {
  var tree = buildTopicHierarchy();
  var courses = tree.map(function(p) { return p[0]; });
  document.querySelectorAll('.topic-detail-overlay').forEach(function(el) { el.remove(); });
  var overlay = document.createElement('div');
  overlay.className = 'topic-detail-overlay';
  overlay.innerHTML =
    '<div class="topic-detail-card">' +
    '<div class="topic-detail-header">' +
      '<h2>资料库</h2>' +
      '<div class="topic-detail-hdr-btns"><button class="topic-detail-close" type="button">&times;</button></div>' +
    '</div>' +
    '<p style="font-size:12px;color:#999;margin-bottom:12px;">选择课程查看其资料。也可以在课程弹窗中点击"资料"按钮。<br>资料存储在浏览器 IndexedDB 中，无大小限制，不会拖慢网站。</p>' +
    '<div class="doc-list" id="allDocsList"><div class="topic-empty">加载中...</div></div>' +
    '</div>';
  document.body.appendChild(overlay);
  overlay.querySelector('.topic-detail-close').addEventListener('click', function() { overlay.remove(); });
  overlay.addEventListener('click', function(e) { if (e.target === overlay) overlay.remove(); });
  // 异步加载所有课程资料数
  var listEl = overlay.querySelector('#allDocsList');
  var remaining = courses.length;
  if (!remaining) { listEl.innerHTML = '<div class="topic-empty">暂无课程</div>'; return; }
  var rowsHtml = '';
  courses.forEach(function(course) {
    loadDocuments(course, function(docs) {
      rowsHtml += '<div class="doc-item doc-course-item" style="cursor:pointer;" data-course="' + escapeHtml(course) + '">' +
        '<span class="doc-icon">📚</span>' +
        '<div class="doc-info">' +
          '<span class="doc-name">' + escapeHtml(course) + '</span>' +
          '<small>' + docs.length + ' 份资料</small>' +
        '</div>' +
        '<span style="color:#999;">→</span>' +
        '</div>';
      remaining--;
      if (remaining === 0) {
        listEl.innerHTML = rowsHtml || '<div class="topic-empty">暂无课程</div>';
        listEl.querySelectorAll('.doc-course-item').forEach(function(item) {
          item.addEventListener('click', function() {
            overlay.remove();
            openCourseDocumentsDialog(item.dataset.course);
          });
        });
      }
    });
  });
}




// ponytail: 预置资料翻页查看器


function openBuiltinDocViewer(title, pages, pageNames) {
  document.querySelectorAll('.topic-detail-overlay').forEach(function(el) { el.remove(); });
  var currentPage = 0;

  function render() {
    return '<div class="topic-detail-card" style="max-width:900px;">' +
      '<div class="topic-detail-header">' +
        '<h2>' + escapeHtml(title) + '</h2>' +
        '<div class="topic-detail-hdr-btns">' +
          '<button class="btn-export-doc btn-edit-sm" type="button">导出整份 PDF</button>' +
          '<span class="doc-page-count" style="font-size:12px;color:#666;margin-right:8px;">' + (currentPage + 1) + ' / ' + pages.length + '</span>' +
          '<button class="detail-prev-btn link-btn" type="button"' + (currentPage === 0 ? ' disabled' : '') + '>◀ 上一页</button>' +
          '<button class="detail-next-btn link-btn" type="button"' + (currentPage >= pages.length - 1 ? ' disabled' : '') + '>下一页 ▶</button>' +
          '<button class="topic-detail-close" type="button">&times;</button>' +
        '</div>' +
      '</div>' +
      '<p class="topic-export-status" role="status" aria-live="polite"></p>' +
      '<div style="overflow:auto;max-height:75vh;text-align:center;background:#f0f0f0;">' +
        '<img src="' + pages[currentPage] + '" style="max-width:100%;display:block;margin:0 auto;" alt="' + escapeHtml(title) + ' 第' + (currentPage+1) + '页" />' +
      '</div>' +
      '</div>';
  }

  var overlay = document.createElement('div');
  overlay.className = 'topic-detail-overlay';
  overlay.innerHTML = render();
  overlay.querySelector('.topic-detail-header').classList.add('doc-viewer-header');
  document.body.appendChild(overlay);
  overlay.querySelector('.btn-export-doc').addEventListener('click', function() {
    exportCourseDocument({ name: title, data: pages, _builtin: true }, this, overlay.querySelector('.topic-export-status'));
  });

  function updatePage() {
    overlay.querySelector('.doc-page-count').textContent = (currentPage + 1) + ' / ' + pages.length;
    var image = overlay.querySelector('img');
    image.src = pages[currentPage];
    image.alt = title + ' 第' + (currentPage + 1) + '页';
    overlay.querySelector('.detail-prev-btn').disabled = currentPage === 0;
    overlay.querySelector('.detail-next-btn').disabled = currentPage >= pages.length - 1;
  }

  function bindEvents() {
    overlay.querySelector('.topic-detail-close').addEventListener('click', function() { overlay.remove(); });
    overlay.querySelector('.detail-prev-btn').addEventListener('click', function() {
      if (currentPage > 0) { currentPage--; updatePage(); }
    });
    overlay.querySelector('.detail-next-btn').addEventListener('click', function() {
      if (currentPage < pages.length - 1) { currentPage++; updatePage(); }
    });
  }
  bindEvents();

  overlay.addEventListener('click', function(e) { if (e.target === overlay) overlay.remove(); });
  overlay.addEventListener('keydown', function(e) {
    if (e.key === 'ArrowLeft' && currentPage > 0) { currentPage--; updatePage(); }
    if (e.key === 'ArrowRight' && currentPage < pages.length - 1) { currentPage++; updatePage(); }
  });
  overlay.tabIndex = 0;
  overlay.focus();
}
