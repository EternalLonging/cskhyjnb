// app.js — 入口：事件绑定和页面初始化调度
// 依赖：所有前置文件（config.js, utils.js, data.js, sync.js, state.js, ui.js）

let deferredPrompt = null;

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
  const btn = $('installBtn');
  if (btn) btn.classList.remove('hidden');
});

function bindHome() {
  initCet6Home();
  initTopics();
  updateStats();
  // PWA 安装按钮
  $('installBtn')?.addEventListener('click', async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      $('installBtn').classList.add('hidden');
    }
    deferredPrompt = null;
  });
  $('restartHomeBtn')?.addEventListener('click', () => goPractice({ restart: true }));
  $('historyRecordsBtn')?.addEventListener('click', () => openHistoryRecordsDialog());
  $('manageQuestionsBtn')?.addEventListener('click', () => openQuestionManager());
  $('manageTopicsBtn')?.addEventListener('click', () => {
    ensureAdminUnlocked(openAdvancedTopicManagerDialog);
  });
  $('manualBtn')?.addEventListener('click', renderManualDialog);
  $('feedbackBtn')?.addEventListener('click', renderFeedbackDialog);
  initHomeLocalAiChat?.();
  restoreHomeAiChatFromSession?.();
  initHomeAiResizeHandle?.();
  // ponytail: AI按钮可拖动，拖动不触发弹窗
  (() => {
    const btn = $('homeAiLauncher');
    if (!btn) return;
    let dragging = false, sx = 0, sy = 0, bx = 0, by = 0;
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      dragging = false;
      sx = e.clientX; sy = e.clientY;
      const r = btn.getBoundingClientRect();
      bx = r.left; by = r.top;
      btn.setPointerCapture(e.pointerId);
      btn.style.transition = 'none';
    });
    btn.addEventListener('pointermove', (e) => {
      if (!btn.hasPointerCapture(e.pointerId)) return;
      const dx = e.clientX - sx, dy = e.clientY - sy;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) dragging = true;
      btn.style.left = (bx + dx) + 'px';
      btn.style.top = (by + dy) + 'px';
      btn.style.right = 'auto';
      btn.style.bottom = 'auto';
    });
    btn.addEventListener('pointerup', (e) => {
      btn.releasePointerCapture(e.pointerId);
      btn.style.transition = '';
      if (!dragging) openHomeLocalAiDialog();
    });
  })();
  $('homeAiSettingsBtn')?.addEventListener('click', openAiSettingsDialog);
  $('homeAiCloseBtn')?.addEventListener('click', closeHomeLocalAiDialog);
  $('homeAiThinkBtn')?.addEventListener('click', toggleLocalAiThinking);
  $('homeAiClearBtn')?.addEventListener('click', clearHomeLocalAiContext);
  $('homeAiAskBtn')?.addEventListener('click', askHomeLocalAi);
  $('homeAiInput')?.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') askHomeLocalAi();
  });
  let topicSearchTimer = null;
  $('topicSearchInput')?.addEventListener('input', () => {
    clearTimeout(topicSearchTimer);
    topicSearchTimer = setTimeout(initTopics, 120);
  });
  $('clearTopicSearchBtn')?.addEventListener('click', () => { if ($('topicSearchInput')) $('topicSearchInput').value = ''; initTopics(); });
  const saveHomePreferences = () => {
    const settings = collectHomeSettings();
    updateHomeCountControls(settings);
    saveSettings(settings);
  };
  document.querySelectorAll('#preferenceBox input, #modeSelect, #typeSelect, #orderSelect, #countInput, #useTypeCounts, #typeCountGrid input').forEach(el => {
    el.addEventListener('change', saveHomePreferences);
    if (el.type === 'number') {
      el.addEventListener('input', () => {
        if (el.value && el.validity.valid) saveHomePreferences();
      });
    }
  });
  $('toggleTopics')?.addEventListener('click', () => {
    const checks = [...document.querySelectorAll('.topicCheck')];
    const allChecked = checks.every(c => c.checked);
    checks.forEach(c => c.checked = !allChecked);
    updateAllGroupStates();
    saveSettings(collectHomeSettings());
  });
}


function isTypingInForm() {
  const el = document.activeElement;
  if (!el) return false;
  const tag = (el.tagName || '').toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

function focusNextFillAnswer() {
  const inputs = [...document.querySelectorAll('#fillBlanksArea .fill-blank-input:not(:disabled)')];
  const singleInput = $('fillAnswerInput');
  if (singleInput && !singleInput.disabled && !singleInput.classList.contains('hidden')) inputs.push(singleInput);
  const input = inputs.find(item => !item.value.trim()) || inputs[0];
  if (!input) return;
  input.focus();
  if (input.value) input.setSelectionRange(input.value.length, input.value.length);
}

function handleKeyboardControl(event) {
  if ($('matchingOptionsDialog')?.open) return;
  if (state.settings?.mode === 'review') return;
  const isSpace = event.key === ' ' || event.key === 'Spacebar' || event.code === 'Space';
  if (isSpace && state.current?.type === 'fill') {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    if (!state.checked) {
      if (isTypingInForm()) return;
      event.preventDefault();
      focusNextFillAnswer();
      return;
    }
    if (!isTypingInForm() || document.activeElement.disabled) {
      event.preventDefault();
      nextQuestion();
      return;
    }
  }
  if (!isDesktopHistoryLayout()) return;
  const shortcut = event.key.toLowerCase();
  if (['q', 'e', 'r'].includes(shortcut)) {
    const focusedOption = document.activeElement?.matches('#optionsBox input');
    if ((isTypingInForm() && !focusedOption) || event.defaultPrevented || event.isComposing ||
        event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || event.repeat) return;
    const card = $('questionCard');
    if (!card || card.classList.contains('hidden') || !state.current) return;
    event.preventDefault();
    if (shortcut === 'r') card.querySelector('.question-favorite')?.click();
    else jumpToHistoryQuestion(state.currentIndex + (shortcut === 'q' ? -1 : 1));
    return;
  }
  if (isTypingInForm()) return;
  const key = event.key;
  if (['1', '2', '3', '4'].includes(key)) {
    event.preventDefault();
    const label = LETTERS[Number(key) - 1];
    const hasOption = state.current?.options?.some(o => o.label === label);
    if (!state.checked && hasOption) selectOption(label);
    return;
  }
  if (key === '5') {
    event.preventDefault();
    if (!state.checked && state.current) submitAnswer(true);
    return;
  }
  if (isSpace) {
    event.preventDefault();
    if (!state.current) return;
    // 空格三合一：未出结果时，有选择就提交；没选择就直接看答案；出结果后进入下一题。
    if (state.checked) {
      nextQuestion();
    } else if (state.selected.size) {
      submitAnswer(false);
    } else {
      submitAnswer(true);
    }
  }
}

function bindPractice() {
  document.addEventListener('click', event => {
    const button = event.target.closest('.question-favorite');
    if (!button) return;
    const id = button.dataset.questionId;
    const favorite = !getFavoriteIds().has(id);
    setQuestionFavorite(id, favorite);
    document.querySelectorAll('.question-favorite').forEach(control => {
      if (control.dataset.questionId === id) updateFavoriteButton(control, favorite);
    });
  });
  $('submitBtn')?.addEventListener('click', () => submitAnswer(false));
  $('showBtn')?.addEventListener('click', () => submitAnswer(true));
  $('retryWrongBtn')?.addEventListener('click', beginRetryCurrentWrongQuestion);
  $('nextBtn')?.addEventListener('click', nextQuestion);
  $('localAiBtn')?.addEventListener('click', toggleLocalAiQuestionPanel);
  $('localAiCloseBtn')?.addEventListener('click', closeLocalAiQuestionPanel);
  $('localAiSettingsBtn')?.addEventListener('click', openAiSettingsDialog);
  $('localAiJudgeBtn')?.addEventListener('click', judgeCurrentTextAnswerWithAi);
  $('localAiThinkBtn')?.addEventListener('click', toggleLocalAiThinking);
  $('localAiClearBtn')?.addEventListener('click', clearQuestionLocalAiContext);
  $('localAiAskBtn')?.addEventListener('click', askLocalAiFollowup);
  $('localAiQuestionInput')?.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') askLocalAiFollowup();
  });
  $('backHomeBtn')?.addEventListener('click', async () => {
    // 完整存入本地补传队列即可返回，首页启动后继续上传。
    try { await archiveRoundIfAttempted(getLocalProgressState(), { background: true }); } catch (err) {}
    window.location.href = 'index.html';
  });
  $('restartBtn')?.addEventListener('click', async () => {
    // 重开本轮：若当前轮做过题，先存档历史，再清空重建。一题没做的空轮不归档。
    let archiveSafe = false;
    try { archiveSafe = await archiveRoundIfAttempted(getLocalProgressState()); } catch (err) {}
    if (!archiveSafe) {
      alert('历史记录暂存失败，当前进度已保留。请释放浏览器存储空间后重试。');
      return;
    }
    clearSavedProgress();
    startQuiz(state.settings || readSettings(), { resume: false });
  });
  $('manageQuestionsBtn')?.addEventListener('click', () => openQuestionManager(state.current?.id || ''));
  $('editCurrentQuestionBtn')?.addEventListener('click', () => openQuestionManager(state.current?.id || ''));
  $('historyBtn')?.addEventListener('click', toggleHistory);
  $('closeHistoryBtn')?.addEventListener('click', () => closeHistory());
  $('historyPanel')?.addEventListener('click', (event) => { if (event.target.id === 'historyPanel') closeHistory(); });
  $('historyList')?.addEventListener('click', (event) => {
    const btn = event.target.closest('.history-number-btn, .history-jump');
    if (btn) jumpToHistoryQuestion(btn.dataset.index);
  });
  $('explanationInput')?.addEventListener('input', saveCurrentExplanation);
  $('addCommentBtn')?.addEventListener('click', addCurrentComment);
  $('fillAnswerInput')?.addEventListener('input', saveTextAnswerDraft);
  $('fillAnswerInput')?.addEventListener('input', () => syncMaterialSelection?.());
  $('fillAnswerInput')?.addEventListener('keydown', (event) => { if (event.key === 'Enter') submitAnswer(false); });
  $('shortAnswerInput')?.addEventListener('input', saveTextAnswerDraft);
  $('commentInput')?.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') addCurrentComment();
  });
  $('commentList')?.addEventListener('click', (event) => {
    const likeBtn = event.target.closest('.comment-like');
    if (likeBtn) { toggleCommentLike(likeBtn.dataset.commentId); return; }
    const deleteBtn = event.target.closest('.comment-delete');
    if (deleteBtn) deleteCurrentComment(deleteBtn.dataset.commentId);
  });
  document.addEventListener('keydown', handleKeyboardControl);
  const forceRestart = localStorage.getItem(FORCE_RESTART_KEY) === '1';
  if (forceRestart) {
    localStorage.removeItem(FORCE_RESTART_KEY);
    clearSavedProgress();
  }
  const settings = readSettings();
  const wrongBookCourse = sessionStorage.getItem('quiz_pending_wrong_book');
  const favoriteCourse = sessionStorage.getItem('quiz_pending_favorite_course');
  if (wrongBookCourse) {
    sessionStorage.removeItem('quiz_pending_wrong_book');
    settings.wrongBookCourse = wrongBookCourse;
  }
  if (favoriteCourse) {
    sessionStorage.removeItem('quiz_pending_favorite_course');
    settings.favoriteCourse = favoriteCourse;
  }
  startQuiz(settings, { resume: !forceRestart && !wrongBookCourse && !favoriteCourse });
}

// 页面卸载/切走时：练习页若做过题则存档历史（移动端 pagehide 比 beforeunload 更可靠），
// 并 flush 未写出的进度/元信息。两个事件通常会连续触发，只处理一次。
let pageExitHandled = false;
function handlePageHide() {
  if (pageExitHandled) return;
  pageExitHandled = true;
  if (document.body?.dataset.page === 'practice') {
    archiveRoundIfAttempted(getLocalProgressState(), { unload: true });
  }
  flushProgressToCloud();
  flushMetaToCloud();
}
window.addEventListener('pagehide', handlePageHide);
window.addEventListener('beforeunload', handlePageHide);
window.addEventListener('pageshow', () => {
  pageExitHandled = false;
  refreshPersonalPreferences();
});
window.addEventListener('online', () => refreshPersonalPreferences());
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') refreshPersonalPreferences();
});
window.setInterval(() => {
  if (document.visibilityState === 'visible') refreshPersonalPreferences();
}, 10000);

const page = document.body.dataset.page;
if (page === 'home') setupPasswordGate(bindHome);
if (page === 'practice') setupPasswordGate(bindPractice);
