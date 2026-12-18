// =============================================================================
// sync.js — Supabase 云端同步、认证门控、管理密码、题解/评论云同步
// 依赖：config.js, utils.js, data.js
// =============================================================================

const adminPasswordState = {
  loaded: true,
  password: '',
  updatedAt: 0,
};

function readLocalAdminPasswordRecord() {
  try {
    const raw = localStorage.getItem(ADMIN_PASSWORD_STORAGE);
    if (!raw) return { password: '', updatedAt: 0 };
    if (raw.trim().startsWith('{')) {
      const parsed = JSON.parse(raw);
      return {
        password: String(parsed.password || '').trim(),
        updatedAt: Number(parsed.updatedAt || 0),
      };
    }
    // 兼容旧版本：以前只保存纯文本密码。
    return {
      password: String(raw || '').trim(),
      updatedAt: Number(localStorage.getItem(ADMIN_PASSWORD_TS_STORAGE) || 0),
    };
  } catch (err) {
    return { password: '', updatedAt: 0 };
  }
}

function writeLocalAdminPasswordRecord(password, updatedAt = Date.now()) {
  const cleaned = String(password || '').trim();
  if (!cleaned) return false;
  const ts = Number(updatedAt || Date.now());
  localStorage.setItem(ADMIN_PASSWORD_STORAGE, JSON.stringify({ password: cleaned, updatedAt: ts }));
  localStorage.setItem(ADMIN_PASSWORD_TS_STORAGE, String(ts));
  adminPasswordState.password = cleaned;
  adminPasswordState.updatedAt = ts;
  adminPasswordState.loaded = true;
  return true;
}

function clearLegacyAdminPasswordRecord() {
  localStorage.removeItem(ADMIN_PASSWORD_STORAGE);
  localStorage.removeItem(ADMIN_PASSWORD_TS_STORAGE);
  adminPasswordState.password = '';
  adminPasswordState.updatedAt = 0;
}

function getAdminCredential() {
  return String(sessionStorage.getItem(ADMIN_CREDENTIAL_STORAGE) || adminPasswordState.password || '').trim();
}

function rememberAdminCredential(password) {
  const cleaned = String(password || '').trim();
  if (!cleaned) return false;
  adminPasswordState.password = cleaned;
  sessionStorage.setItem(ADMIN_CREDENTIAL_STORAGE, cleaned);
  sessionStorage.setItem(ADMIN_AUTH_KEY, 'ok');
  return true;
}

function getAdminPassword() {
  const credential = getAdminCredential();
  if (credential) return credential;
  const local = readLocalAdminPasswordRecord();
  if (local.password) return local.password;
  return ADMIN_PASSWORD;
}

function isMissingRpcError(error) {
  const code = String(error?.code || '');
  const message = String(error?.message || error || '');
  return code === 'PGRST202' || /function .* could not be found|schema cache/i.test(message);
}

async function loadLegacyAdminPassword(client) {
  const { data, error } = await client
    .from('study_progress')
    .select('state,updated_at')
    .eq('sync_key', ADMIN_PASSWORD_SYNC_KEY)
    .eq('deck_key', ADMIN_PASSWORD_DECK_KEY)
    .maybeSingle();
  if (error) throw error;
  const password = String(data?.state?.password || '').trim();
  if (password) writeLocalAdminPasswordRecord(password, new Date(data?.updated_at || 0).getTime() || Date.now());
  return password || getAdminPassword();
}

async function saveLegacyAdminPassword(client, password) {
  const updatedAt = Date.now();
  const { error } = await client.from('study_progress').upsert({
    sync_key: ADMIN_PASSWORD_SYNC_KEY,
    deck_key: ADMIN_PASSWORD_DECK_KEY,
    state: { password, updatedAt },
    updated_at: new Date(updatedAt).toISOString(),
  });
  if (error) throw error;
}

async function verifyAdminPassword(password) {
  const cleaned = String(password || '').trim();
  if (!cleaned) return false;
  const client = initSupabaseClient();
  if (client) {
    const { data, error } = await client.rpc('verify_quiz_admin_password', { p_password: cleaned });
    if (!error) {
      const verified = data === true || data?.success === true;
      if (verified) clearLegacyAdminPasswordRecord();
      return verified;
    }
    if (!isMissingRpcError(error)) {
      console.warn('验证管理密码失败：', error);
      return false;
    }
    try {
      return cleaned === await loadLegacyAdminPassword(client);
    } catch (legacyError) {
      console.warn('兼容模式验证管理密码失败：', legacyError);
    }
  }
  return cleaned === getAdminPassword();
}

async function changeAdminPassword(oldPassword, newPassword) {
  const oldCleaned = String(oldPassword || '').trim();
  const cleaned = String(newPassword || '').trim();
  if (!oldCleaned || cleaned.length < 8) return false;
  const client = initSupabaseClient();
  if (client) {
    const { data, error } = await client.rpc('change_quiz_admin_password', {
      p_old_password: oldCleaned,
      p_new_password: cleaned,
    });
    if (error && !isMissingRpcError(error)) throw error;
    if (!error && (data === true || data?.success === true)) {
      clearLegacyAdminPasswordRecord();
      rememberAdminCredential(cleaned);
      return true;
    }
    if (isMissingRpcError(error)) {
      const legacyPassword = await loadLegacyAdminPassword(client);
      if (oldCleaned !== legacyPassword) return false;
      await saveLegacyAdminPassword(client, cleaned);
      writeLocalAdminPasswordRecord(cleaned, Date.now());
      rememberAdminCredential(cleaned);
      return true;
    }
    return false;
  }
  if (oldCleaned !== getAdminPassword()) return false;
  writeLocalAdminPasswordRecord(cleaned, Date.now());
  rememberAdminCredential(cleaned);
  return true;
}

async function loadAdminPasswordFromCloud() {
  adminPasswordState.loaded = true;
  return false;
}

async function submitSiteFeedback(requestId, title, body) {
  const client = initSupabaseClient();
  if (!client) throw new Error('无法连接数据库');
  const { error } = await client.rpc('submit_site_feedback', {
    p_request_id: requestId,
    p_title: title,
    p_body: body,
  });
  if (error) throw error;
}

async function listSiteFeedback(beforeId) {
  const client = initSupabaseClient();
  if (!client) throw new Error('无法连接数据库');
  const { data, error } = await client.rpc('admin_list_site_feedback', {
    p_admin_password: getAdminCredential(),
    p_before_id: beforeId,
  });
  if (error) throw error;
  return data;
}

const syncState = {
  client: null,
  clientSyncKey: '',
  key: '',
  enabled: false,
  accessMode: '',
  status: '本地模式',
  favoriteSyncError: '',
  settingsSyncError: '',
};

const noteFetchState = {
  fetched: new Set(),
  loading: new Set(),
};

let pendingProgressCloudPayload = null;
let progressCloudTimer = null;
let progressCloudWriteQueue = Promise.resolve();

function refreshHomeAfterCloudUpdate() {
  if (!isHomePage()) return;
  try { updateStats(); } catch (err) {}
  try { initTopics(); } catch (err) {}
}

// ——— 题库修改云端同步 ———

async function loadQuestionEditsFromCloud(options = {}) {
  const client = initSupabaseClient();
  if (!client) return false;
  const localEdits = loadQuestionEdits();
  const localTs = Number(localEdits.updatedAt || 0);
  try {
    if (!options.force && shouldSkipCloudCheck(QUESTION_EDIT_CLOUD_CHECK_KEY)) return false;
    const { data: metaRow, error: metaError } = await client
      .from('study_progress')
      .select('updated_at')
      .eq('sync_key', QUESTION_EDIT_SYNC_KEY)
      .eq('deck_key', QUESTION_EDIT_DECK_KEY)
      .maybeSingle();
    if (metaError) throw metaError;
    markCloudChecked(QUESTION_EDIT_CLOUD_CHECK_KEY);
    const remoteTsHint = Number(new Date(metaRow?.updated_at || 0).getTime() || 0);
    if (!options.force && remoteTsHint && remoteTsHint <= localTs) return false;

    const { data, error } = await client
      .from('study_progress')
      .select('state,updated_at')
      .eq('sync_key', QUESTION_EDIT_SYNC_KEY)
      .eq('deck_key', QUESTION_EDIT_DECK_KEY)
      .maybeSingle();
    if (error) throw error;
    if (data && data.state) {
      const remote = normalizeQuestionEdits(data.state);
      remote.updatedAt = Number(remote.updatedAt || new Date(data.updated_at || 0).getTime() || 0);
      const merged = mergeQuestionEdits(localEdits, remote);
      const changed = Number(merged.updatedAt || 0) > localTs;
      if (changed) {
        localStorage.setItem(QUESTION_EDIT_KEY, JSON.stringify(merged));
        refreshQuestionBank();
        refreshHomeAfterCloudUpdate();
      }
      return changed;
    }
  } catch (err) {
    console.warn('加载题库修改失败：', err);
  }
  return false;
}

async function saveQuestionEditsToCloud(edits) {
  const client = initSupabaseClient();
  if (!client) return false;
  const payload = normalizeQuestionEdits(edits);
  payload.updatedAt = Number(payload.updatedAt || Date.now());
  const credential = getAdminPassword();
  try {
    const { data, error } = await client.rpc('admin_save_question_edits', {
      p_admin_password: credential,
      p_state: payload,
    });
    if (!error) return data === true || data?.success === true;
    if (!isMissingRpcError(error)) throw error;

    const { error: legacyError } = await client.from('study_progress').upsert({
      sync_key: QUESTION_EDIT_SYNC_KEY,
      deck_key: QUESTION_EDIT_DECK_KEY,
      state: payload,
      updated_at: new Date(payload.updatedAt).toISOString(),
    });
    if (legacyError) throw legacyError;
    return true;
  } catch (error) {
    console.warn('保存题库修改失败：', error);
    return false;
  }
}

function saveQuestionEdits(edits) {
  const normalized = normalizeQuestionEdits(edits);
  normalized.updatedAt = Date.now();
  const saved = saveQuestionEditsLocal(normalized);
  saveQuestionEditsToCloud(saved);
  const existingProgress = getLocalProgressState();
  localStorage.removeItem(PROGRESS_KEY);
  deleteProgressFromCloud(existingProgress);
  localStorage.removeItem(FORCE_RESTART_KEY);
  return saved;
}

// ——— 认证/门控 ———

function setupPasswordGate(onReady) {
  // 已删除邀请码要求，默认单机模式直接进入
  document.body.classList.remove('auth-locked');
  if (isLocallyAiBanned()) {
    showAiBanOverlay(readLocalAiBanRecord());
    return;
  }
  markSingleInviteAuthorized();
  setupSyncGate(onReady);
}

function readLocalAiBanRecord() {
  try { return JSON.parse(localStorage.getItem(AI_BAN_LOCAL_STORAGE) || 'null') || null; } catch (err) { return null; }
}

function isLocallyAiBanned() {
  const record = readLocalAiBanRecord();
  if (!record?.banned) return false;
  if (record.expiresAt && Number(record.expiresAt) <= Date.now()) {
    localStorage.removeItem(AI_BAN_LOCAL_STORAGE);
    return false;
  }
  return true;
}

function writeLocalAiBanRecord(record) {
  const days = record?.days === undefined || record?.days === null ? null : Math.max(1, Math.min(3650, Number(record.days) || 0));
  const minutes = record?.minutes === undefined || record?.minutes === null ? null : Math.max(1, Math.min(1440, Number(record.minutes) || 0));
  const bannedAt = Number(record?.bannedAt || Date.now());
  const expiresAt = Number(record?.expiresAt || (minutes ? bannedAt + minutes * 60 * 1000 : (days ? bannedAt + days * 24 * 60 * 60 * 1000 : 0)));
  const saved = {
    banned: true,
    reason: String(record?.reason || '辱骂或恶意攻击 AI').trim(),
    syncKey: String(record?.syncKey || '').trim(),
    source: String(record?.source || 'ai'),
    days: days || null,
    minutes: minutes || null,
    bannedAt,
    expiresAt: expiresAt || null,
  };
  localStorage.setItem(AI_BAN_LOCAL_STORAGE, JSON.stringify(saved));
  return saved;
}

function showAiBanOverlay(record) {
  document.body.classList.add('auth-locked');
  document.querySelectorAll('.auth-overlay').forEach(el => el.remove());
  document.getElementById('aiBanOverlay')?.remove();
  const overlay = document.createElement('div');
  overlay.id = 'aiBanOverlay';
  overlay.className = 'auth-overlay ai-ban-overlay';
  const reason = escapeHtml(record?.reason || '辱骂或恶意攻击 AI');
  const time = record?.bannedAt ? new Date(record.bannedAt).toLocaleString() : '';
  const expires = record?.expiresAt ? new Date(record.expiresAt).toLocaleString() : '';
  overlay.innerHTML = `
    <div class="auth-card sync-card ai-ban-card">
      <h1>账号已被 AI 封禁</h1>
      <p>你的访问已被暂停。原因：${reason}</p>
      ${time ? `<span class="auth-hint">封禁时间：${escapeHtml(time)}</span>` : ''}
      ${expires ? `<span class="auth-hint">解封时间：${escapeHtml(expires)}</span>` : '<span class="auth-hint">封禁时长：永久</span>'}
      <span class="auth-hint">如需恢复，请联系管理员处理。</span>
    </div>
  `;
  document.body.appendChild(overlay);
}

async function loadAiBanFromCloud(syncKey) {
  const key = String(syncKey || '').trim();
  if (!key) return null;
  const client = initSupabaseClient();
  if (!client) return null;
  try {
    const { data, error } = await client.from('study_progress')
      .select('state,updated_at')
      .eq('sync_key', key)
      .eq('deck_key', AI_BAN_DECK_KEY)
      .maybeSingle();
    if (error) throw error;
    if (data?.state?.banned) {
      const expiresAt = Number(data.state.expiresAt || 0);
      if (expiresAt && expiresAt <= Date.now()) {
        localStorage.removeItem(AI_BAN_LOCAL_STORAGE);
        return null;
      }
      return writeLocalAiBanRecord({
        ...data.state,
        syncKey: key,
        bannedAt: Number(data.state.bannedAt || new Date(data.updated_at || 0).getTime() || Date.now()),
      });
    }
  } catch (err) {
    console.warn('读取 AI 封禁状态失败：', err);
  }
  return null;
}

function saveAiBanToCloud(record) {
  const key = String(record?.syncKey || syncState.key || localStorage.getItem(SYNC_KEY_STORAGE) || '').trim();
  if (!key) return;
  const client = syncState.client || initSupabaseClient();
  if (!client) return;
  const state = {
    banned: true,
    reason: String(record?.reason || '辱骂或恶意攻击 AI').trim(),
    source: String(record?.source || 'ai'),
    days: record?.days || null,
    minutes: record?.minutes || null,
    bannedAt: Number(record?.bannedAt || Date.now()),
    expiresAt: record?.expiresAt || null,
  };
  client.from('study_progress').upsert({
    sync_key: key,
    deck_key: AI_BAN_DECK_KEY,
    state,
    updated_at: new Date(state.bannedAt).toISOString(),
  }).then(({ error }) => {
    if (error) console.warn('保存 AI 封禁状态失败：', error);
  });
}

function clearAccessAfterAiBan() {
  localStorage.removeItem(ACCESS_MODE_STORAGE);
  localStorage.removeItem(SYNC_KEY_STORAGE);
  localStorage.removeItem(INVITE_AUTH_STORAGE);
  localStorage.removeItem(PROGRESS_KEY);
}

function banCurrentUserByAi(banInfo) {
  const info = typeof banInfo === 'object' && banInfo ? banInfo : { reason: banInfo };
  const record = writeLocalAiBanRecord({
    reason: info.reason,
    days: info.days,
    minutes: info.minutes,
    syncKey: syncState.key || localStorage.getItem(SYNC_KEY_STORAGE) || '',
    source: 'ai',
    bannedAt: Date.now(),
  });
  saveAiBanToCloud(record);
  clearAccessAfterAiBan();
  showAiBanOverlay(record);
  return record;
}

function readInviteAuthMap() {
  try { return JSON.parse(localStorage.getItem(INVITE_AUTH_STORAGE) || '{}') || {}; } catch (err) { return {}; }
}
function inviteAuthId(syncKey) {
  const key = String(syncKey || '').trim();
  return key ? `sync:${key}` : SINGLE_MODE_AUTH_ID;
}
function markSyncInviteAuthorized(syncKey) {
  const map = readInviteAuthMap();
  const raw = String(syncKey || '').trim();
  map[inviteAuthId(raw)] = true;
  // 兼容旧版：以前直接用同步码作为本地验证键。
  if (raw) map[raw] = true;
  localStorage.setItem(INVITE_AUTH_STORAGE, JSON.stringify(map));
}
function isSyncInviteAuthorized(syncKey) {
  const map = readInviteAuthMap();
  const raw = String(syncKey || '').trim();
  return Boolean(map[inviteAuthId(raw)] || (raw && map[raw]));
}
function markSingleInviteAuthorized() {
  const map = readInviteAuthMap();
  map[SINGLE_MODE_AUTH_ID] = true;
  localStorage.setItem(INVITE_AUTH_STORAGE, JSON.stringify(map));
}
function isSingleInviteAuthorized() {
  return Boolean(readInviteAuthMap()[SINGLE_MODE_AUTH_ID]);
}
// ---- 一人一码邀请系统（新版 RPC） ----

async function consumeInviteCode(code, identifier) {
  // 已删除邀请码验证：直接生成随机同步码
  var chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  var key = 'sk-';
  for (var i = 0; i < 16; i++) key += chars[Math.floor(Math.random() * chars.length)];
  return { success: true, sync_key: key, identifier: String(identifier || '').trim() };
}

async function adminCreateInviteCode(adminPassword, code, options) {
  options = options || {};
  const client = initSupabaseClient();
  if (!client) throw new Error('无法连接数据库');
  const { data, error } = await client.rpc('admin_create_invite_code', {
    p_admin_password: adminPassword,
    p_code: (code || '').trim(),
    p_max_uses: Math.max(1, Number(options.maxUses) || 1),
    p_expires_at: options.expiresAt || null,
    p_assigned_to: (options.assignedTo || '').trim() || null,
    p_notes: (options.notes || '').trim() || null,
  });
  if (error) throw error;
  if (!data || !data.success) throw new Error((data && data.error) || '创建失败');
  return data;
}

async function adminListInviteCodes(adminPassword) {
  const client = initSupabaseClient();
  if (!client) throw new Error('无法连接数据库');
  const { data, error } = await client.rpc('admin_list_invite_codes', {
    p_admin_password: adminPassword,
  });
  if (error) throw error;
  if (!data || !data.success) throw new Error((data && data.error) || '获取列表失败');
  return data;
}

async function adminUpdateInviteCode(adminPassword, code, newStatus) {
  const client = initSupabaseClient();
  if (!client) throw new Error('无法连接数据库');
  const { data, error } = await client.rpc('admin_update_invite_code', {
    p_admin_password: adminPassword,
    p_code: (code || '').trim(),
    p_new_status: newStatus,
  });
  if (error) throw error;
  if (!data || !data.success) throw new Error((data && data.error) || '操作失败');
  return data;
}


// ——— 课程标签 ———

function readCourseTags() {
  try {
    const raw = JSON.parse(localStorage.getItem(COURSE_TAGS_STORAGE) || '{}') || {};
    if (raw && raw.tags && typeof raw.tags === 'object') return raw.tags;
    return raw && typeof raw === 'object' ? raw : {};
  } catch (err) { return {}; }
}
function localCourseTagsUpdatedAt() {
  try {
    const raw = JSON.parse(localStorage.getItem(COURSE_TAGS_STORAGE) || '{}') || {};
    return Number(raw.updatedAt || localStorage.getItem(COURSE_TAGS_TS_STORAGE) || 0);
  } catch (err) { return Number(localStorage.getItem(COURSE_TAGS_TS_STORAGE) || 0); }
}
function saveCourseTagsLocal(tags, updatedAt = Date.now()) {
  const state = { tags: tags || {}, updatedAt: Number(updatedAt || Date.now()) };
  localStorage.setItem(COURSE_TAGS_STORAGE, JSON.stringify(state));
  localStorage.setItem(COURSE_TAGS_TS_STORAGE, String(state.updatedAt));
}
async function loadCourseTagsFromCloud(options = {}) {
  const client = initSupabaseClient();
  if (!client) return false;
  const localTs = localCourseTagsUpdatedAt();
  try {
    if (!options.force && shouldSkipCloudCheck(COURSE_TAGS_CLOUD_CHECK_KEY)) return false;
    const { data: metaRow, error: metaError } = await client.from('study_progress')
      .select('updated_at')
      .eq('sync_key', COURSE_TAGS_SYNC_KEY)
      .eq('deck_key', COURSE_TAGS_DECK_KEY)
      .maybeSingle();
    if (metaError) throw metaError;
    markCloudChecked(COURSE_TAGS_CLOUD_CHECK_KEY);
    const remoteTsHint = Number(new Date(metaRow?.updated_at || 0).getTime() || 0);
    if (!options.force && remoteTsHint && remoteTsHint <= localTs) return false;

    const { data, error } = await client.from('study_progress')
      .select('state,updated_at')
      .eq('sync_key', COURSE_TAGS_SYNC_KEY)
      .eq('deck_key', COURSE_TAGS_DECK_KEY)
      .maybeSingle();
    if (error) throw error;
    const state = data?.state || {};
    const remoteTags = state.tags || null;
    const remoteTs = Number(state.updatedAt || new Date(data?.updated_at || 0).getTime() || 0);
    if (remoteTags && remoteTs >= localTs) {
      saveCourseTagsLocal(remoteTags, remoteTs || Date.now());
      refreshHomeAfterCloudUpdate();
      return remoteTs > localTs;
    }
  } catch (err) { console.warn('加载课程标签失败：', err); }
  return false;
}
async function saveCourseTagsToCloud(tags) {
  const client = initSupabaseClient();
  if (!client) return false;
  const state = { tags: tags || {}, updatedAt: Date.now() };
  saveCourseTagsLocal(state.tags, state.updatedAt);
  try {
    const { data, error } = await client.rpc('admin_save_course_tags', {
      p_admin_password: getAdminPassword(),
      p_state: state,
    });
    if (!error) return data === true || data?.success === true;
    if (!isMissingRpcError(error)) throw error;

    const { error: legacyError } = await client.from('study_progress').upsert({
      sync_key: COURSE_TAGS_SYNC_KEY,
      deck_key: COURSE_TAGS_DECK_KEY,
      state,
      updated_at: new Date(state.updatedAt).toISOString(),
    });
    if (legacyError) throw legacyError;
    return true;
  } catch (error) {
    console.warn('保存课程标签失败：', error);
    return false;
  }
}
function addTagToCourse(course, tag) {
  const c = String(course || '').trim();
  const t = String(tag || '').trim();
  if (!c || !t) return;
  const tags = readCourseTags();
  tags[c] = [...new Set([...(tags[c] || []), t])];
  saveCourseTagsToCloud(tags);
}
function removeTagFromCourse(course, tag) {
  const c = String(course || '').trim();
  const t = String(tag || '').trim();
  const tags = readCourseTags();
  tags[c] = (tags[c] || []).filter(x => x !== t);
  saveCourseTagsToCloud(tags);
}

// ——— 进度同步辅助 ———

function syncDeckKey(signature) {
  return `progress:${signature}`;
}

function localMetaUpdatedAt() {
  return Number(localStorage.getItem(META_TS_KEY) || 0);
}

function setLocalMetaUpdatedAt(ts = Date.now()) {
  localStorage.setItem(META_TS_KEY, String(ts));
}

function getLocalProgressState() {
  try {
    return JSON.parse(localStorage.getItem(PROGRESS_KEY) || 'null');
  } catch (err) {
    return null;
  }
}

function isStandaloneMode() {
  return syncState.accessMode === ACCESS_MODE_SINGLE || localStorage.getItem(ACCESS_MODE_STORAGE) === ACCESS_MODE_SINGLE;
}

// ——— 同步状态徽章和模式选择覆盖层 ———

function renderSyncBadge() {
  let badge = document.getElementById('syncBadge');
  if (!badge) {
    badge = document.createElement('div');
    badge.id = 'syncBadge';
    badge.className = 'sync-badge';
    document.body.appendChild(badge);
  }
  const isSingle = isStandaloneMode();
  const keyText = isSingle ? '单机模式' : (syncState.key ? `同步码：${escapeHtml(syncState.key)}` : '未设置同步码');
  const statusText = isSingle ? '不发题解/评论' : escapeHtml(syncState.favoriteSyncError || syncState.settingsSyncError || syncState.status || '本地模式');
  badge.innerHTML = `
    <span>${keyText}</span>
    <b>${statusText}</b>
    <button id="changeSyncKeyBtn" type="button">切换模式</button>
  `;
  const btn = document.getElementById('changeSyncKeyBtn');
  if (btn) {
    btn.addEventListener('click', () => {
      if (!confirm('切换后会重新选择"云端同步/单机模式"，确定切换吗？')) return;
      localStorage.removeItem(ACCESS_MODE_STORAGE);
      localStorage.removeItem(SYNC_KEY_STORAGE);
      location.reload();
    });
  }
}

function showAccessModeOverlay(onReady) {
  const overlay = document.createElement('div');
  overlay.id = 'accessModeOverlay';
  overlay.className = 'auth-overlay';
  overlay.innerHTML = `
    <div class="auth-card sync-card">
      <h1>选择使用模式</h1>
      <p>云端同步模式输入同步码即可同步个人进度；题解和评论全站共享。单机模式无需邀请码，只同步题库更新，不同步个人进度，也不能发布/编辑题解和评论。</p>
      <button id="chooseSyncMode" class="primary" type="button">云端同步模式</button>
      <button id="chooseSingleMode" class="ghost" type="button">单机模式</button>
      <span class="auth-hint">单机模式会读取云端题库修改，但换设备不会同步做题进度。</span>
    </div>
  `;
  document.body.appendChild(overlay);
  document.getElementById('chooseSyncMode')?.addEventListener('click', () => {
    overlay.remove();
    showSyncOverlay(onReady);
  });
  document.getElementById('chooseSingleMode')?.addEventListener('click', async () => {
    overlay.remove();
    if (isSingleInviteAuthorized()) {
      await enterSingleMode(onReady, { foreground: true });
    } else {
      showSingleInviteOverlay(onReady);
    }
  });
}

async function enterSingleMode(onReady, options = {}) {
  localStorage.setItem(ACCESS_MODE_STORAGE, ACCESS_MODE_SINGLE);
  syncState.accessMode = ACCESS_MODE_SINGLE;
  syncState.key = '';
  syncState.enabled = false;
  syncState.status = options.foreground ? '正在加载题库更新...' : '单机模式：本地题库，后台检查更新';
  renderSyncBadge();
  if (options.foreground) await loadStandaloneCloudAssets();
  else loadStandaloneCloudAssets({ background: true });
  onReady();
}

function showSingleInviteOverlay(onReady) {
  const overlay = document.createElement('div');
  overlay.id = 'singleInviteOverlay';
  overlay.className = 'auth-overlay';
  overlay.innerHTML = `
    <div class="auth-card sync-card">
      <h1>输入邀请码（一人一码）</h1>
      <p>请输入管理员发给你的邀请码。验证通过后，本设备下次进入单机模式不需要重复输入。</p>
      <input id="singleInviteNameInput" type="text" autocomplete="off" placeholder="姓名/学号（可选）" />
      <input id="singleInviteInput" type="password" autocomplete="off" placeholder="邀请码" />
      <button id="singleInviteSubmit" class="primary" type="button">进入单机模式</button>
      <button id="singleBackModeSelect" class="ghost" type="button">返回选择模式</button>
      <div id="singleInviteError" class="auth-error"></div>
    </div>
  `;
  document.body.appendChild(overlay);
  const input = overlay.querySelector('#singleInviteInput');
  const submit = overlay.querySelector('#singleInviteSubmit');
  const error = overlay.querySelector('#singleInviteError');
  const accept = async () => {
    if (submit.disabled) return; // 防止回车/连点导致重复消费邀请码
    const invite = (input.value || '').trim();
    const nameInput = overlay.querySelector('#singleInviteNameInput');
    const identifier = (nameInput ? (nameInput.value || '').trim() : '') || 'single_mode';
    if (!invite) { error.textContent = '请先输入邀请码。'; input.focus(); return; }
    submit.disabled = true;
    error.textContent = '正在验证邀请码...';
    try {
      await consumeInviteCode(invite, identifier);
      // 邀请码已在云端被消费，立刻标记本设备已授权，避免后续步骤失败时再次烧码。
      markSingleInviteAuthorized();
      // 进入单机模式（含前台加载题库更新）。即使云端加载失败也不应把用户挡在门外。
      await enterSingleMode(onReady, { foreground: true });
      overlay.remove();
    } catch (err) {
      console.warn(err);
      // 若已通过验证（已标记授权），说明仅是进入阶段出错：放行而非卡死在门口。
      if (isSingleInviteAuthorized()) {
        error.textContent = '验证已通过，正在进入...';
        try { await enterSingleMode(onReady, { foreground: false }); } catch (e2) { console.warn(e2); }
        overlay.remove();
        return;
      }
      error.textContent = err.message || '验证失败，请稍后重试。';
      submit.disabled = false;
    }
  };
  submit.addEventListener('click', accept);
  input?.addEventListener('keydown', event => { if (event.key === 'Enter') accept(); });
  overlay.querySelector('#singleBackModeSelect')?.addEventListener('click', () => {
    overlay.remove();
    localStorage.removeItem(ACCESS_MODE_STORAGE);
    showAccessModeOverlay(onReady);
  });
  setTimeout(() => input?.focus(), 50);
}

function showSyncOverlay(onReady) {
  const overlay = document.createElement('div');
  overlay.id = 'syncOverlay';
  overlay.className = 'auth-overlay';
  overlay.innerHTML = `
    <div class="auth-card sync-card">
      <h1>输入同步码</h1>
      <p>输入同步码即可开启云端同步。同一同步码可在多设备间同步进度。</p>
      <input id="syncKeyInput" type="text" autocomplete="off" placeholder="同步码，例如：class01 / 自己名字拼音" />
      <button id="syncSubmit" class="primary" type="button">开启同步</button>
      <button id="backModeSelect" class="ghost" type="button">返回选择模式</button>
      <div id="syncError" class="auth-error"></div>
    </div>
  `;
  document.body.appendChild(overlay);
  const input = document.getElementById('syncKeyInput');
  const submit = document.getElementById('syncSubmit');
  const back = document.getElementById('backModeSelect');
  const error = document.getElementById('syncError');
  const accept = async () => {
    if (submit.disabled) return;
    const value = (input.value || '').trim();
    if (!value) { error.textContent = '请先输入同步码。'; input.focus(); return; }
    submit.disabled = true;
    error.textContent = '正在连接...';
    try {
      markSyncInviteAuthorized(value);
      localStorage.setItem(ACCESS_MODE_STORAGE, ACCESS_MODE_SYNC);
      localStorage.setItem(SYNC_KEY_STORAGE, value);
      try {
        await initSync(value);
        await loadQuestionEditsFromCloud();
        await loadAdminPasswordFromCloud();
        await loadCourseTagsFromCloud();
      } catch (loadErr) {
        console.warn('进入同步模式时云端加载失败（不影响进入）：', loadErr);
      }
      overlay.remove();
      onReady();
    } catch (err) {
      console.warn(err);
      localStorage.setItem(ACCESS_MODE_STORAGE, ACCESS_MODE_SYNC);
      localStorage.setItem(SYNC_KEY_STORAGE, value);
      overlay.remove();
      onReady();
    }
  };
  submit.addEventListener('click', accept);
  input?.addEventListener('keydown', (event) => { if (event.key === 'Enter') accept(); });

  back?.addEventListener('click', () => {
    overlay.remove();
    localStorage.removeItem(ACCESS_MODE_STORAGE);
    showAccessModeOverlay(onReady);
  });
  setTimeout(() => input.focus(), 50);
}

async function setupSyncGate(onReady) {
  const savedMode = localStorage.getItem(ACCESS_MODE_STORAGE);
  const savedKey = (localStorage.getItem(SYNC_KEY_STORAGE) || '').trim();

  // 兼容旧版本：如果以前已经保存过同步码，就继续使用云端同步模式。
  if (!savedMode && savedKey) {
    localStorage.setItem(ACCESS_MODE_STORAGE, ACCESS_MODE_SYNC);
  }

  const mode = localStorage.getItem(ACCESS_MODE_STORAGE);
  if (mode === ACCESS_MODE_SINGLE) {
    if (!isSingleInviteAuthorized()) {
      showSingleInviteOverlay(onReady);
      return;
    }
    await enterSingleMode(onReady, { foreground: false });
    return;
  }

  if (mode === ACCESS_MODE_SYNC) {
    if (!savedKey) {
      showSyncOverlay(onReady);
      return;
    }
    const banRecord = await loadAiBanFromCloud(savedKey);
    if (banRecord || isLocallyAiBanned()) {
      showAiBanOverlay(banRecord || readLocalAiBanRecord());
      return;
    }
    // initSync 内部已经加载题库修改、管理密码、专题标签和进度，这里不要重复请求。
    await initSync(savedKey);
    onReady();
    return;
  }

  showAccessModeOverlay(onReady);
}

// ——— 核心 Supabase 同步操作 ———

async function loadStandaloneCloudAssets(options = {}) {
  // 单机模式轻量连接 Supabase：本地优先显示，只后台拉取全站题库修改、专题标签和管理密码。
  // 不读取/保存个人做题进度，也不开放云端题解和评论。
  const client = initSupabaseClient();
  if (!client) {
    syncState.status = '单机模式：本地题库';
    renderSyncBadge();
    return false;
  }
  const run = async () => {
    try {
      const results = await Promise.allSettled([
        loadQuestionEditsFromCloud(),
        loadAdminPasswordFromCloud(),
        loadCourseTagsFromCloud(),
      ]);
      const changed = results.some(r => r.status === 'fulfilled' && r.value);
      syncState.status = changed ? '单机模式：题库已更新' : '单机模式：本地题库已是最新';
      renderSyncBadge();
      if (changed) refreshHomeAfterCloudUpdate();
      return changed;
    } catch (err) {
      console.warn('单机模式加载题库更新失败：', err);
      syncState.status = '单机模式：使用本地题库';
      renderSyncBadge();
      return false;
    }
  };
  if (options.background) {
    run();
    return false;
  }
  return run();
}

function initSupabaseClient() {
  if (!window.supabase || !window.supabase.createClient) {
    syncState.enabled = false;
    syncState.status = '同步库未加载，已用本地模式';
    renderSyncBadge();
    return null;
  }
  const requestSyncKey = String(syncState.key || localStorage.getItem(SYNC_KEY_STORAGE) || '').trim();
  if (!syncState.client || syncState.clientSyncKey !== requestSyncKey) {
    syncState.client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        headers: requestSyncKey ? { [SYNC_KEY_HEADER]: encodeBase64Utf8(requestSyncKey) } : {},
      },
    });
    syncState.clientSyncKey = requestSyncKey;
  }
  return syncState.client;
}

async function initSync(key) {
  syncState.accessMode = ACCESS_MODE_SYNC;
  syncState.key = key;
  const client = initSupabaseClient();
  if (!client) return;
  syncState.enabled = true;
  syncState.favoriteSyncError = '';
  initializeFavoriteSync();
  loadFavoritesFromCloud();
  initializeSettingsSync();
  loadSettingsFromCloud();
  syncState.status = '正在同步...';
  renderSyncBadge();
  try {
    // 上次真正卸载时若完整历史记录超过 keepalive 上限，会留在本地；
    // 下次连上同一个同步码后先用普通请求补传，避免永久漏掉这轮记录。
    retryPendingHistoryArchive().catch(() => {});
    // 全站题库修改、管理密码、专题标签采用本地优先 + 后台检查，减少首页等待时间。
    loadGlobalCloudAssetsInBackground();
    if (isPracticePage()) {
      // 题目渲染不应被云端请求阻塞：meta（错题ID）后台同步即可。
      // 仅当本地没有进度、且不是强制重开时，才需要等云端进度恢复（换设备首次进入的场景）。
      const needCloudProgress = !localStorage.getItem(FORCE_RESTART_KEY) && !loadProgress();
      if (needCloudProgress) {
        await loadCurrentProgressFromCloud();
        loadMetaFromCloud().catch(() => {});
      } else {
        // 本地已有进度或强制重开：全部放后台，立即渲染题目。
        loadUserMetaInBackground();
      }
    } else {
      loadUserMetaInBackground();
    }
    syncState.status = '已同步';
  } catch (err) {
    console.warn('同步初始化失败：', err);
    syncState.status = '同步失败，先用本地';
  }
  renderSyncBadge();
}

function loadGlobalCloudAssetsInBackground() {
  Promise.allSettled([
    loadQuestionEditsFromCloud(),
    loadAdminPasswordFromCloud(),
    loadCourseTagsFromCloud(),
  ]).then(results => {
    const changed = results.some(r => r.status === 'fulfilled' && r.value);
    if (changed) refreshHomeAfterCloudUpdate();
  });
}

function loadUserMetaInBackground() {
  Promise.allSettled([
    loadMetaFromCloud(),
    !localStorage.getItem(FORCE_RESTART_KEY) ? loadCurrentProgressFromCloud() : Promise.resolve(),
  ]).then(results => {
    const progressResult = results[1]?.status === 'fulfilled' ? results[1].value : null;
    if (progressResult?.applied && isPracticePage() && typeof applyCloudProgressToActiveQuiz === 'function') {
      applyCloudProgressToActiveQuiz(progressResult);
    }
    syncState.status = '已同步';
    renderSyncBadge();
  });
}

// ——— 题目收藏同步：每题一行，取消收藏保留 false，避免旧设备重新带回收藏。———

let favoriteCloudQueue = Promise.resolve();
let favoriteCloudRead = null;

function readFavoriteSyncState(key) {
  const raw = localStorage.getItem(FAVORITES_SYNC_STORAGE + encodeURIComponent(key));
  return raw ? JSON.parse(raw) : { ids: [], pending: {}, legacyIds: [] };
}

function writeFavoriteSyncState(key, record) {
  localStorage.setItem(FAVORITES_SYNC_STORAGE + encodeURIComponent(key), JSON.stringify(record));
}

function initializeFavoriteSync() {
  const key = syncState.key;
  if (localStorage.getItem(FAVORITES_SYNC_STORAGE + encodeURIComponent(key))) return;
  let legacyIds = [];
  if (!localStorage.getItem(FAVORITES_MIGRATED_KEY)) {
    try {
      const saved = JSON.parse(localStorage.getItem(FAVORITES_KEY) || '[]');
      if (Array.isArray(saved)) legacyIds = saved.filter(id => typeof id === 'string');
    } catch (_) {}
    // 缺少固定编号的旧题可从当前进度和本地历史中的题目内容找回。
    const snapshots = [getLocalProgressState(), ...readLocalHistory()];
    const oldQuestions = snapshots.flatMap(record => Array.isArray(record?.pool) ? record.pool : []);
    const currentIds = new Set(questions.map(question => question.id));
    const recovered = new Map(oldQuestions
      .map(question => [question.id, builtinQuestionId(question)])
      .filter(([, id]) => currentIds.has(id)));
    legacyIds = [...new Set(legacyIds.map(id => currentIds.has(id) ? id : (recovered.get(id) || id)))];
  }
  writeFavoriteSyncState(key, { ids: legacyIds, pending: {}, legacyIds });
  localStorage.setItem(FAVORITES_MIGRATED_KEY, '1');
}

function enqueueFavoriteCloudOperation(key, operation) {
  const result = favoriteCloudQueue.then(operation).catch(error => {
    console.warn('收藏同步失败，已保存在本机：', error);
    if (syncState.enabled && syncState.key === key) {
      syncState.favoriteSyncError = '收藏同步失败，已保存在本机';
      renderSyncBadge();
    }
    return false;
  });
  favoriteCloudQueue = result;
  return result;
}

function saveQuestionFavoriteToCloud(id, favorite) {
  const key = syncState.key;
  const record = readFavoriteSyncState(key);
  const ids = new Set(record.ids);
  if (favorite) ids.add(id);
  else ids.delete(id);
  record.ids = [...ids];
  record.legacyIds = record.legacyIds.filter(value => value !== id);
  record.pending[id] = { favorite: Boolean(favorite), token: `${Date.now()}-${Math.random()}` };
  writeFavoriteSyncState(key, record);
  return flushFavoritesToCloud();
}

async function uploadPendingFavorites(key, client) {
  const pending = Object.entries(readFavoriteSyncState(key).pending);
  if (!pending.length) return true;
  const rows = pending.map(([id, change]) => ({
    sync_key: key,
    deck_key: FAVORITES_DECK_PREFIX + id,
    state: { favorite: change.favorite },
  }));
  const { error } = await client.from('study_progress').upsert(rows);
  if (error) throw error;
  // 上传期间仍可继续操作。同题的新操作必须留在重试队列中。
  const current = readFavoriteSyncState(key);
  for (const [id, change] of pending) {
    if (current.pending[id]?.token === change.token) delete current.pending[id];
  }
  writeFavoriteSyncState(key, current);
  if (syncState.enabled && syncState.key === key) {
    syncState.favoriteSyncError = '';
    syncState.status = '收藏已同步';
    renderSyncBadge();
  }
  return true;
}

function flushFavoritesToCloud() {
  if (!syncState.enabled || !syncState.client || !syncState.key) return Promise.resolve(false);
  const key = syncState.key;
  const client = syncState.client;
  return enqueueFavoriteCloudOperation(key, () => uploadPendingFavorites(key, client));
}

function refreshFavoriteControls() {
  if (isHomePage()) refreshCourseBooks('favorite');
  const ids = getFavoriteIds();
  document.querySelectorAll('.question-favorite').forEach(button => {
    updateFavoriteButton(button, ids.has(button.dataset.questionId));
  });
}

function loadFavoritesFromCloud() {
  if (!syncState.enabled || !syncState.client || !syncState.key) return Promise.resolve(false);
  const key = syncState.key;
  const client = syncState.client;
  if (favoriteCloudRead?.key === key) return favoriteCloudRead.promise;
  const promise = enqueueFavoriteCloudOperation(key, async () => {
    const remote = new Map();
    const pageSize = 500;
    let offset = 0;
    let rows;
    do {
      const { data, error } = await client.from('study_progress')
        .select('deck_key,state')
        .eq('sync_key', key)
        .like('deck_key', `${FAVORITES_DECK_PREFIX}%`)
        .order('deck_key', { ascending: true })
        .range(offset, offset + pageSize - 1);
      if (error) throw error;
      rows = data || [];
      for (const row of rows) {
        if (typeof row.state?.favorite === 'boolean') {
          remote.set(row.deck_key.slice(FAVORITES_DECK_PREFIX.length), row.state.favorite);
        }
      }
      offset += pageSize;
    } while (rows.length === pageSize);

    const record = readFavoriteSyncState(key);
    // 旧版本地收藏只迁移一次，云端已有的取消收藏记录优先。
    for (const id of record.legacyIds) {
      if (!remote.has(id) && !record.pending[id]) {
        record.pending[id] = { favorite: true, token: `${Date.now()}-${Math.random()}` };
      }
    }
    record.legacyIds = [];
    for (const [id, change] of Object.entries(record.pending)) remote.set(id, change.favorite);
    record.ids = [...remote].filter(([, favorite]) => favorite).map(([id]) => id);
    writeFavoriteSyncState(key, record);
    if (syncState.enabled && syncState.key === key) refreshFavoriteControls();
    await uploadPendingFavorites(key, client);
    if (syncState.enabled && syncState.key === key) {
      syncState.favoriteSyncError = '';
      renderSyncBadge();
    }
    return true;
  });
  favoriteCloudRead = { key, promise };
  promise.finally(() => {
    if (favoriteCloudRead?.promise === promise) favoriteCloudRead = null;
  });
  return promise;
}

async function loadMetaFromCloud() {
  if (!syncState.enabled || !syncState.client || !syncState.key) return;
  const { data, error } = await syncState.client
    .from('study_progress')
    .select('state,updated_at')
    .eq('sync_key', syncState.key)
    .eq('deck_key', SYNC_META_DECK)
    .maybeSingle();
  if (error) throw error;
  if (!data || !data.state) {
    await saveMetaToCloud();
    return;
  }
  const remoteState = data.state || {};
  const remoteTs = Number(remoteState.updatedAt || new Date(data.updated_at || 0).getTime() || 0);
  if (remoteTs && remoteTs > localMetaUpdatedAt()) {
    // 不再从云端覆盖设置——不同设备选题偏好不同，覆盖会造成困惑
    if (Array.isArray(remoteState.wrongIds)) {
      localStorage.setItem(WRONG_KEY, JSON.stringify(remoteState.wrongIds));
      if (isHomePage()) refreshCourseBooks('wrong');
    }
    setLocalMetaUpdatedAt(remoteTs);
  }
}

async function saveMetaToCloud() {
  if (!syncState.enabled || !syncState.client || !syncState.key) return;
  const now = Date.now();
  setLocalMetaUpdatedAt(now);
  const state = {
    wrongIds: getWrongIds(),
    updatedAt: now,
  };
  syncState.client.from('study_progress').upsert({
    sync_key: syncState.key,
    deck_key: SYNC_META_DECK,
    state,
    updated_at: new Date(now).toISOString(),
  }).then(({ error }) => {
    if (error) console.warn('保存同步设置失败：', error);
    else { syncState.status = '已同步'; renderSyncBadge(); }
  });
}

async function loadCurrentProgressFromCloud() {
  if (!syncState.enabled || !syncState.client || !syncState.key) return;
  // 查找该 sync_key 下所有进度，取最新一条（跨设备无需签名完全匹配）
  const { data, error } = await syncState.client
    .from('study_progress')
    .select('deck_key,state,updated_at')
    .eq('sync_key', syncState.key)
    .like('deck_key', 'progress:%')
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (!data || !data.state) return { applied: false };
  const local = getLocalProgressState();
  const remote = data.state;
  const remoteServerTs = new Date(data.updated_at || 0).getTime() || 0;
  const remoteClientTs = Number(remote.savedAt || 0);
  const localCloudTs = Number(local?._cloudUpdatedAt || 0);
  const localSavedAt = Number(local?.savedAt || 0);
  const localCloudSavedAt = Number(local?._cloudSavedAt || 0);
  const localHasUnsyncedChanges = Boolean(local && localCloudSavedAt && localSavedAt !== localCloudSavedAt);
  const shouldApplyRemote = !local
    || (localCloudTs
      ? (!localHasUnsyncedChanges && remoteServerTs > localCloudTs)
      : remoteClientTs >= localSavedAt);

  if (!shouldApplyRemote) return { applied: false };
  if (remote._progressDeleted || data.deck_key === PROGRESS_TOMBSTONE_DECK) {
    localStorage.removeItem(PROGRESS_KEY);
    return { applied: true, deleted: true };
  }
  if (Array.isArray(remote.pool) && remote.pool.length) {
    remote._fromCloud = true;
    remote._cloudUpdatedAt = remoteServerTs;
    remote._cloudSavedAt = remoteClientTs;
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(remote));
    return { applied: true, deleted: false };
  }
  return { applied: false };
}

function saveProgressToCloud(payload) {
  if (!syncState.enabled || !syncState.client || !syncState.key || !payload) return;
  // 手机端优化：不要每点一次选项都立刻请求云端，先本地保存，再合并为一次云端保存。
  pendingProgressCloudPayload = payload;
  if (progressCloudTimer) clearTimeout(progressCloudTimer);
  progressCloudTimer = setTimeout(flushProgressToCloud, isDesktopHistoryLayout() ? 3000 : 5000);
}

function enqueueProgressCloudWrite(operation) {
  const result = progressCloudWriteQueue.then(operation, operation);
  progressCloudWriteQueue = result.catch(() => false);
  return result;
}

function markProgressPayloadSynced(savedAt, serverUpdatedAt) {
  const current = getLocalProgressState();
  if (!current || Number(current.savedAt || 0) !== Number(savedAt || 0)) return;
  current._cloudUpdatedAt = Number(serverUpdatedAt || Date.now());
  current._cloudSavedAt = Number(savedAt || 0);
  localStorage.setItem(PROGRESS_KEY, JSON.stringify(current));
}

function flushProgressToCloud() {
  if (!syncState.enabled || !syncState.client || !syncState.key || !pendingProgressCloudPayload) return progressCloudWriteQueue;
  const payload = pendingProgressCloudPayload;
  pendingProgressCloudPayload = null;
  if (progressCloudTimer) {
    clearTimeout(progressCloudTimer);
    progressCloudTimer = null;
  }
  const deckKey = syncDeckKey(payload.signature || settingsSignature(payload.settings || readSettings()));
  const now = Date.now();
  const remotePayload = { ...payload, savedAt: payload.savedAt || now };
  return enqueueProgressCloudWrite(async () => {
    const { data, error } = await syncState.client.from('study_progress').upsert({
      sync_key: syncState.key,
      deck_key: deckKey,
      state: remotePayload,
      updated_at: new Date(now).toISOString(),
    }).select('updated_at').maybeSingle();
    if (error) {
      console.warn('保存进度失败：', error);
      return false;
    }
    const serverUpdatedAt = new Date(data?.updated_at || 0).getTime() || now;
    markProgressPayloadSynced(remotePayload.savedAt, serverUpdatedAt);
    return true;
  });
}

function deleteProgressFromCloud(payload) {
  pendingProgressCloudPayload = null;
  if (progressCloudTimer) { clearTimeout(progressCloudTimer); progressCloudTimer = null; }
  if (!syncState.enabled || !syncState.client || !syncState.key) return Promise.resolve(false);
  const deletedAt = Date.now();
  const tombstone = {
    _progressDeleted: true,
    deletedAt,
    savedAt: deletedAt,
    roundId: Number(payload?.roundId || 0),
  };
  return enqueueProgressCloudWrite(async () => {
    try {
      const { error } = await syncState.client.from('study_progress').upsert({
        sync_key: syncState.key,
        deck_key: PROGRESS_TOMBSTONE_DECK,
        state: tombstone,
        updated_at: new Date(deletedAt).toISOString(),
      });
      if (error) {
        console.warn('清除云端进度失败：', error);
        return false;
      }
      return true;
    } catch (error) {
      console.warn('清除云端进度失败：', error);
      return false;
    }
  });
}

// ——— 题解/评论云端同步 ———

async function loadNotesFromCloud() {
  // 旧版本会在登录时全量加载题解/评论，手机端较慢；新版改为做完题后按需加载当前题。
  return;
}

function commentClientId() {
  let id = localStorage.getItem(COMMENT_CLIENT_ID_STORAGE);
  if (!id) {
    if (window.crypto && window.crypto.randomUUID) id = window.crypto.randomUUID();
    else id = `local_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    localStorage.setItem(COMMENT_CLIENT_ID_STORAGE, id);
  }
  return id;
}

function normalizeComment(item) {
  const text = String(item?.text || '').trim();
  if (!text) return null;
  const ts = Number(item?.ts || item?.createdAt || Date.now()) || Date.now();
  const id = String(item?.id || `legacy_${ts}_${simpleHash(text)}`);
  const likedBy = Array.isArray(item?.likedBy) ? [...new Set(item.likedBy.map(String))] : [];
  const likesFromCount = Number(item?.likes || 0);
  const likes = Math.max(likesFromCount, likedBy.length);
  return { id, text, ts, likes, likedBy };
}

function sortComments(comments) {
  return (comments || [])
    .map(normalizeComment)
    .filter(Boolean)
    .sort((a, b) => Number(b.likes || 0) - Number(a.likes || 0) || Number(b.ts || 0) - Number(a.ts || 0));
}

function normalizeNote(note) {
  return {
    explanation: String(note?.explanation || ''),
    comments: sortComments(note?.comments || []),
    updatedAt: Number(note?.updatedAt || 0),
  };
}

function parseCloudNoteRow(row) {
  let item = {};
  try {
    item = JSON.parse(row.note || '{}');
  } catch (err) {
    item = { explanation: String(row.note || ''), comments: [] };
  }
  const parsed = normalizeNote(item);
  parsed.updatedAt = Number(item.updatedAt || new Date(row.updated_at || 0).getTime() || 0) || Date.now();
  return parsed;
}

function mergeNoteData(base, incoming) {
  const out = normalizeNote(base || {});
  const inNote = normalizeNote(incoming || {});
  const incomingTs = Number(inNote.updatedAt || 0);
  if (inNote.explanation && (!out.explanation || incomingTs >= out.updatedAt)) {
    out.explanation = inNote.explanation;
  }

  const commentMap = new Map();
  [...(out.comments || []), ...(inNote.comments || [])].forEach(raw => {
    const item = normalizeComment(raw);
    if (!item) return;
    const old = commentMap.get(item.id);
    if (!old) {
      commentMap.set(item.id, item);
      return;
    }
    const likedBy = [...new Set([...(old.likedBy || []), ...(item.likedBy || [])])];
    commentMap.set(item.id, {
      ...old,
      ...item,
      likedBy,
      likes: Math.max(Number(old.likes || 0), Number(item.likes || 0), likedBy.length),
      ts: Math.max(Number(old.ts || 0), Number(item.ts || 0)),
    });
  });
  out.comments = sortComments([...commentMap.values()]);
  out.updatedAt = Math.max(out.updatedAt, incomingTs);
  return out;
}

async function fetchQuestionNoteFromCloud(id, options = {}) {
  if (!syncState.enabled || !syncState.client || !syncState.key || !id || isStandaloneMode()) return;
  if (!options.force && noteFetchState.fetched.has(id)) return;
  if (noteFetchState.loading.has(id)) return;
  noteFetchState.loading.add(id);
  try {
    // 只读取全站共享题解/评论这一行，这样删除评论后不会被旧同步码里的历史数据重新合并回来。
    const { data, error } = await syncState.client
      .from('question_notes')
      .select('question_id,note,updated_at')
      .eq('sync_key', SHARED_NOTE_SYNC_KEY)
      .eq('question_id', id)
      .maybeSingle();
    if (error) throw error;
    if (data) {
      const all = loadAllNotes();
      const merged = mergeNoteData(all[id] || { explanation: '', comments: [], updatedAt: 0 }, parseCloudNoteRow(data));
      all[id] = merged;
      saveAllNotes(all);
      if (state.current?.id === id && state.checked && !isStandaloneMode()) {
        renderQuestionNotes(state.current, { skipFetch: true });
      }
    }
    noteFetchState.fetched.add(id);
  } catch (err) {
    console.warn('加载题解/评论失败：', err);
  } finally {
    noteFetchState.loading.delete(id);
  }
}

function saveQuestionNoteToCloud(id, note) {
  if (!syncState.enabled || !syncState.client || !syncState.key || !id) return;
  const now = Number(note.updatedAt || Date.now());
  const payload = {
    explanation: String(note.explanation || ''),
    comments: Array.isArray(note.comments) ? note.comments : [],
    updatedAt: now,
  };
  // 写入共享题解区，不再写入个人同步码；进度仍然按个人同步码保存。
  syncState.client.from('question_notes').upsert({
    sync_key: SHARED_NOTE_SYNC_KEY,
    question_id: id,
    note: JSON.stringify(payload),
    updated_at: new Date(now).toISOString(),
  }).then(({ error }) => {
    if (error) console.warn('保存题解/评论失败：', error);
    else noteFetchState.fetched.add(id);
  });
}

// ——— 首页配置同步：每项配置独立保存，离线操作按同步码排队。———

let settingsCloudQueue = Promise.resolve();
let settingsCloudRead = null;

function readSettingsSyncState(key) {
  const raw = localStorage.getItem(SETTINGS_SYNC_STORAGE + encodeURIComponent(key));
  return raw ? JSON.parse(raw) : { values: {}, pending: {}, legacyValues: {} };
}

function writeSettingsSyncState(key, record) {
  localStorage.setItem(SETTINGS_SYNC_STORAGE + encodeURIComponent(key), JSON.stringify(record));
}

function initializeSettingsSync() {
  const key = syncState.key;
  let record = readSettingsSyncState(key);
  if (!localStorage.getItem(SETTINGS_SYNC_STORAGE + encodeURIComponent(key))) {
    const migrate = !localStorage.getItem(SETTINGS_MIGRATED_KEY);
    const values = migrate ? readSettings() : defaultSettings();
    if (migrate && !values.cet6Selection) {
      try { values.cet6Selection = JSON.parse(localStorage.getItem('quiz_cet6_selection_v1') || 'null'); } catch (_) {}
    }
    const hasLegacySettings = localStorage.getItem(SETTINGS_KEY) || values.cet6Selection;
    record = { values, pending: {}, legacyValues: migrate && hasLegacySettings ? values : {} };
    writeSettingsSyncState(key, record);
    localStorage.setItem(SETTINGS_MIGRATED_KEY, '1');
  }
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(record.values));
  localStorage.setItem('quiz_cet6_selection_v1', JSON.stringify(record.values.cet6Selection || null));
  syncState.settingsSyncError = '';
}

function enqueueSettingsCloudOperation(key, operation) {
  const result = settingsCloudQueue.then(operation).catch(error => {
    console.warn('首页配置同步失败，已保存在本机：', error);
    if (syncState.enabled && syncState.key === key) {
      syncState.settingsSyncError = '首页配置同步失败，已保存在本机';
      renderSyncBadge();
    }
    return false;
  });
  settingsCloudQueue = result;
  return result;
}

async function uploadPendingSettings(key, client) {
  const pending = Object.entries(readSettingsSyncState(key).pending);
  if (!pending.length) return true;
  const rows = pending.map(([field, change]) => ({
    sync_key: key,
    deck_key: SETTINGS_DECK_PREFIX + field,
    state: { value: change.value },
  }));
  const { error } = await client.from('study_progress').upsert(rows);
  if (error) throw error;
  const current = readSettingsSyncState(key);
  for (const [field, change] of pending) {
    if (current.pending[field]?.token === change.token) delete current.pending[field];
  }
  writeSettingsSyncState(key, current);
  if (syncState.enabled && syncState.key === key) {
    syncState.settingsSyncError = '';
    syncState.status = '首页配置已同步';
    renderSyncBadge();
  }
  return true;
}

function flushSettingsToCloud() {
  if (!syncState.enabled || !syncState.client || !syncState.key) return Promise.resolve(false);
  const key = syncState.key;
  const client = syncState.client;
  return enqueueSettingsCloudOperation(key, () => uploadPendingSettings(key, client));
}

function loadSettingsFromCloud() {
  if (!syncState.enabled || !syncState.client || !syncState.key) return Promise.resolve(false);
  const key = syncState.key;
  const client = syncState.client;
  if (settingsCloudRead?.key === key) return settingsCloudRead.promise;
  const promise = enqueueSettingsCloudOperation(key, async () => {
    const { data, error } = await client.from('study_progress')
      .select('deck_key,state')
      .eq('sync_key', key)
      .like('deck_key', `${SETTINGS_DECK_PREFIX}%`);
    if (error) throw error;
    const allowed = new Set(Object.keys(defaultSettings()));
    const remote = Object.fromEntries((data || [])
      .map(row => [row.deck_key.slice(SETTINGS_DECK_PREFIX.length), row.state?.value])
      .filter(([field, value]) => allowed.has(field) && value !== undefined));
    const record = readSettingsSyncState(key);
    for (const [field, value] of Object.entries(record.legacyValues)) {
      if (!Object.hasOwn(remote, field) && !record.pending[field]) {
        record.pending[field] = { value, token: `${Date.now()}-${Math.random()}` };
      }
    }
    record.legacyValues = {};
    record.values = { ...record.values, ...remote };
    for (const [field, change] of Object.entries(record.pending)) record.values[field] = change.value;
    writeSettingsSyncState(key, record);
    if (syncState.enabled && syncState.key === key) {
      const serialized = JSON.stringify(record.values);
      const changed = localStorage.getItem(SETTINGS_KEY) !== serialized;
      localStorage.setItem(SETTINGS_KEY, serialized);
      localStorage.setItem('quiz_cet6_selection_v1', JSON.stringify(record.values.cet6Selection || null));
      if (changed) {
        refreshHomeAfterCloudUpdate();
        if (isHomePage()) refreshCet6HomeSelection();
      }
    }
    await uploadPendingSettings(key, client);
    if (syncState.enabled && syncState.key === key) {
      syncState.settingsSyncError = '';
      renderSyncBadge();
    }
    return true;
  });
  settingsCloudRead = { key, promise };
  promise.finally(() => {
    if (settingsCloudRead?.promise === promise) settingsCloudRead = null;
  });
  return promise;
}

function refreshPersonalPreferences() {
  return Promise.all([loadFavoritesFromCloud(), loadSettingsFromCloud()]);
}

function scheduleMetaToCloud() {
  if (!syncState.enabled) return;
  if (metaCloudTimer) clearTimeout(metaCloudTimer);
  metaCloudTimer = setTimeout(() => {
    metaCloudTimer = null;
    saveMetaToCloud();
  }, isDesktopHistoryLayout() ? 600 : 1200);
}

function flushMetaToCloud() {
  if (metaCloudTimer) {
    clearTimeout(metaCloudTimer);
    metaCloudTimer = null;
  }
  saveMetaToCloud();
}

function saveSettings(settings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  if (!syncState.enabled || !syncState.key) return;
  const key = syncState.key;
  const record = readSettingsSyncState(key);
  for (const [field, value] of Object.entries(settings)) {
    if (JSON.stringify(record.values[field]) === JSON.stringify(value)) continue;
    record.pending[field] = { value, token: `${Date.now()}-${Math.random()}` };
    delete record.legacyValues[field];
  }
  record.values = settings;
  writeSettingsSyncState(key, record);
  flushSettingsToCloud();
}

// ——— 全站题目统计（所有用户答题总次数和正确率）———

const questionStatsCache = {};

async function fetchQuestionStatsFromCloud(questionId) {
  if (!questionId) return null;
  // 单机模式不拉取统计。
  if (isStandaloneMode()) return null;
  const client = initSupabaseClient();
  if (!client) return null;
  // 本地缓存优先（本会话内已经拉取过）。
  const cached = questionStatsCache[questionId];
  if (cached && (nowTs() - (cached._fetchedAt || 0) < 30000)) return cached;
  try {
    const { data, error } = await client
      .from('study_progress')
      .select('state,updated_at')
      .eq('sync_key', QUESTION_STATS_SYNC_KEY)
      .eq('deck_key', QUESTION_STATS_PREFIX + questionId)
      .maybeSingle();
    if (error) throw error;
    const state = data?.state || { total: 0, correct: 0 };
    const stats = {
      total: Number(state.total || 0),
      correct: Number(state.correct || 0),
      _fetchedAt: nowTs(),
    };
    questionStatsCache[questionId] = stats;
    return stats;
  } catch (err) {
    console.warn('拉取题目统计失败：', err);
    return null;
  }
}

async function recordQuestionAttemptToCloud(questionId, isCorrect) {
  if (!questionId || isStandaloneMode()) return null;
  const client = initSupabaseClient();
  if (!client) return null;
  try {
    const { data: rpcData, error: rpcError } = await client.rpc('record_question_attempt', {
      p_question_id: String(questionId),
      p_is_correct: Boolean(isCorrect),
    });
    let stats = rpcData?.state || rpcData;
    if (rpcError) {
      if (!isMissingRpcError(rpcError)) throw rpcError;
      const { data, error: readError } = await client
        .from('study_progress')
        .select('state,updated_at')
        .eq('sync_key', QUESTION_STATS_SYNC_KEY)
        .eq('deck_key', QUESTION_STATS_PREFIX + questionId)
        .maybeSingle();
      if (readError) throw readError;
      const current = data?.state || { total: 0, correct: 0 };
      stats = {
        total: Number(current.total || 0) + 1,
        correct: Number(current.correct || 0) + (isCorrect ? 1 : 0),
        updatedAt: nowTs(),
      };
      const { error: writeError } = await client.from('study_progress').upsert({
        sync_key: QUESTION_STATS_SYNC_KEY,
        deck_key: QUESTION_STATS_PREFIX + questionId,
        state: stats,
        updated_at: new Date(stats.updatedAt).toISOString(),
      });
      if (writeError) throw writeError;
    }
    stats = {
      total: Number(stats?.total || 0),
      correct: Number(stats?.correct || 0),
      updatedAt: Number(stats?.updatedAt || Date.now()),
    };
    const cached = questionStatsCache[questionId];
    if (cached && Number(cached.total || 0) > stats.total) return cached;
    questionStatsCache[questionId] = {
      total: stats.total,
      correct: stats.correct,
      _fetchedAt: stats.updatedAt,
    };
    return questionStatsCache[questionId];
  } catch (err) {
    console.warn('记录题目统计失败：', err);
    return null;
  }
}

function formatQuestionStats(stats) {
  if (!stats || !stats.total) return '';
  const rate = Math.round(stats.correct / stats.total * 100);
  return `<span class="question-stats">全站统计：共 <b>${stats.total}</b> 次提交，正确率 <b>${rate}%</b></span>`;
}

// =============================================================================
// 历史刷题记录 —— 云端模式存 study_progress 表（history: 前缀），单机模式存本地。
// UI 只调 archiveRound / listHistoryRecords / removeHistoryRecord，内部按模式分流。
// =============================================================================

// 从一份进度 payload 组装一条历史记录（含展示用元信息）。
function buildHistoryRecord(progress, finished) {
  if (!progress || !Array.isArray(progress.pool) || !progress.pool.length) return null;
  const settings = progress.settings || {};
  const history = Array.isArray(progress.history) ? progress.history : [];
  const right = history.filter(h => h.result === 'right').length;
  const wrong = history.filter(h => h.result === 'wrong').length;
  const done = right + wrong;
  const rate = done ? Math.round(right / done * 100) : 0;
  const savedAt = Number(progress.savedAt || nowTs());
  // 历史 id 用稳定的 roundId（同一轮无论归档多少次都映射到同一条），回退到 savedAt 兼容旧进度。
  const roundId = Number(progress.roundId || progress.savedAt || nowTs());
  // 专题描述：与 applyPracticeHeader 一致。
  let topicText = '专题';
  try {
    const total = (typeof allTopicKeys === 'function') ? allTopicKeys().length : 0;
    const sel = (settings.topics || []).length;
    topicText = (total && sel === total) ? '全部专题' : `${sel} 个小专题`;
  } catch (err) {}
  return {
    ...progress,
    id: `${HISTORY_DECK_PREFIX}${roundId}`,
    roundId,
    savedAt,
    _historyMeta: {
      finished: Boolean(finished),
      total: progress.pool.length,
      doneCount: done,
      currentIndex: Number(progress.currentIndex || 0),
      right, wrong, rate,
      topicText,
      modeName: (typeof modeName === 'function') ? modeName(settings.mode) : (settings.mode || ''),
      typeName: (typeof typeName === 'function') ? typeName(settings.type) : (settings.type || ''),
      createdAt: savedAt,
    },
  };
}

// ——— 本地历史（单机模式） ———
function readLocalHistory() {
  try {
    const arr = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    return Array.isArray(arr) ? arr : [];
  } catch (err) { return []; }
}
function writeLocalHistory(list) {
  const trimmed = (list || [])
    .slice()
    .sort((a, b) => Number(b.savedAt || 0) - Number(a.savedAt || 0))
    .slice(0, HISTORY_MAX);
  localStorage.setItem(HISTORY_KEY, JSON.stringify(trimmed));
  return trimmed;
}
function archiveRoundLocal(record) {
  // 按 id（即 roundId）去重：同一轮重复归档时替换旧记录而非新增。
  const list = readLocalHistory().filter(r => String(r.id) !== String(record.id));
  list.push(record);
  writeLocalHistory(list);
}

// ——— 云端历史（同步模式） ———
const HISTORY_ARCHIVE_KEEPALIVE_MAX_BYTES = 60 * 1024;
const HISTORY_ARCHIVE_RETRY_STORAGE = 'quiz_pending_history_archive_v1';
let lastSuccessfulHistoryArchiveToken = '';

function historyArchiveToken(record) {
  if (!record) return '';
  return [
    String(record.id || ''),
    Number(record.savedAt || 0),
    Array.isArray(record.history) ? record.history.length : 0,
    record._historyMeta?.finished ? 1 : 0,
  ].join('|');
}

function readPendingHistoryArchives() {
  try {
    const parsed = JSON.parse(localStorage.getItem(HISTORY_ARCHIVE_RETRY_STORAGE) || 'null');
    if (!parsed || typeof parsed !== 'object') return [];
    const entries = Array.isArray(parsed.entries) ? parsed.entries : [parsed];
    return entries.filter(entry => entry && typeof entry === 'object' && entry.syncKey && entry.recordId);
  } catch (err) {
    localStorage.removeItem(HISTORY_ARCHIVE_RETRY_STORAGE);
    return [];
  }
}

function writePendingHistoryArchives(entries) {
  const list = Array.isArray(entries) ? entries.filter(Boolean) : [];
  if (!list.length) {
    localStorage.removeItem(HISTORY_ARCHIVE_RETRY_STORAGE);
    return true;
  }
  localStorage.setItem(HISTORY_ARCHIVE_RETRY_STORAGE, JSON.stringify({ version: 2, entries: list }));
  return true;
}

function replacePendingHistoryEntry(entries, nextEntry) {
  const otherKeys = entries.filter(entry => entry.syncKey !== nextEntry.syncKey);
  const sameKey = entries
    .filter(entry => entry.syncKey === nextEntry.syncKey && entry.recordId !== nextEntry.recordId)
    .concat(nextEntry)
    .sort((a, b) => Number(b.savedAt || 0) - Number(a.savedAt || 0))
    .slice(0, HISTORY_MAX);
  return otherKeys.concat(sameKey);
}

function queueHistoryArchiveRetry(record) {
  const token = historyArchiveToken(record);
  const base = {
    syncKey: syncState.key,
    token,
    recordId: String(record?.id || ''),
    roundId: Number(record?.roundId || 0),
    savedAt: Number(record?.savedAt || 0),
    finished: Boolean(record?._historyMeta?.finished),
  };
  const current = readPendingHistoryArchives();
  try {
    writePendingHistoryArchives(replacePendingHistoryEntry(current, { ...base, record }));
    return true;
  } catch (err) {
    // If the full record cannot be duplicated, retain a marker. Destructive
    // navigation checks for a full retry record before clearing progress.
    try {
      writePendingHistoryArchives(replacePendingHistoryEntry(current, base));
    } catch (markerError) {
      console.warn('保存历史补传标记失败：', markerError);
    }
    return false;
  }
}

function isHistoryArchiveRetryDurable(record) {
  const token = historyArchiveToken(record);
  return readPendingHistoryArchives().some(entry => (
    entry.syncKey === syncState.key
    && entry.token === token
    && entry.record
    && entry.record.id
  ));
}

function clearPendingHistoryArchive(record) {
  const token = historyArchiveToken(record);
  const pending = readPendingHistoryArchives();
  const remaining = pending.filter(entry => !(entry.syncKey === syncState.key && entry.token === token));
  if (remaining.length === pending.length) return;
  try { writePendingHistoryArchives(remaining); }
  catch (err) { console.warn('清理历史补传记录失败：', err); }
}

function pendingHistoryArchiveRecord(pending) {
  if (pending?.record && pending.record.id) return pending.record;
  const progress = getLocalProgressState();
  const rebuilt = buildHistoryRecord(progress, Boolean(pending?.finished));
  if (!rebuilt || String(rebuilt.id) !== String(pending?.recordId || '')) return null;
  return rebuilt;
}

async function retryPendingHistoryArchive() {
  if (!syncState.enabled || !syncState.key) return false;
  // Resolve marker-only entries before the first network await because cloud
  // progress loading may replace PROGRESS_KEY while this loop is running.
  const pending = readPendingHistoryArchives()
    .filter(entry => entry.syncKey === syncState.key)
    .map(entry => ({ entry, record: pendingHistoryArchiveRecord(entry) }));
  if (!pending.length) return false;
  let allUploaded = true;
  for (const item of pending) {
    if (!item.record) {
      console.warn('历史补传记录已不存在，暂时保留补传标记。');
      allUploaded = false;
      continue;
    }
    if (!await archiveRoundCloudBeacon(item.record)) allUploaded = false;
  }
  return allUploaded;
}

// 普通交互使用可等待的标准 fetch；只有 pagehide/beforeunload 才允许 keepalive。
async function archiveRoundCloudBeacon(record, options = {}) {
  if (!syncState.key || !record) return false;
  const unload = options.unload === true;
  const token = historyArchiveToken(record);
  if (unload && token && token === lastSuccessfulHistoryArchiveToken) return true;
  if (!syncState.enabled) {
    queueHistoryArchiveRetry(record);
    return false;
  }
  const ts = Number(record.savedAt || nowTs());
  const body = JSON.stringify({
    sync_key: syncState.key,
    deck_key: record.id,
    state: record,
    updated_at: new Date(ts).toISOString(),
  });
  if (unload) {
    queueHistoryArchiveRetry(record);
    if (utf8ByteLength(body) > HISTORY_ARCHIVE_KEEPALIVE_MAX_BYTES) {
      console.warn('历史记录超过卸载补传上限，已留待下次启动时补传。');
      return false;
    }
  }

  const requestOptions = {
    method: 'POST',
    headers: {
      'apikey': SUPABASE_KEY,
      'Authorization': `Bearer ${SUPABASE_KEY}`,
      'Content-Type': 'application/json',
      'Prefer': 'resolution=merge-duplicates',
      [SYNC_KEY_HEADER]: encodeBase64Utf8(syncState.key),
    },
    body,
  };
  if (unload) requestOptions.keepalive = true;

  try {
    const response = await fetch(`${SUPABASE_URL}/rest/v1/study_progress`, requestOptions);
    if (!response?.ok) {
      if (!unload) queueHistoryArchiveRetry(record);
      console.warn(`存档历史失败：HTTP ${Number(response?.status || 0) || '未知'}`);
      return false;
    }
    lastSuccessfulHistoryArchiveToken = token;
    clearPendingHistoryArchive(record);
    // 仅确认写入成功后才修剪；修剪本身不阻塞正常跳转。
    trimHistoryCloud().catch(() => {});
    return true;
  } catch (err) {
    if (!unload) queueHistoryArchiveRetry(record);
    console.warn('存档历史失败：', err);
    return false;
  }
}
async function trimHistoryCloud() {
  if (!syncState.enabled || !syncState.client || !syncState.key) return;
  const { data, error } = await syncState.client
    .from('study_progress')
    .select('deck_key,updated_at')
    .eq('sync_key', syncState.key)
    .like('deck_key', `${HISTORY_DECK_PREFIX}%`)
    .order('updated_at', { ascending: false });
  if (error || !Array.isArray(data)) return;
  const stale = data.slice(HISTORY_MAX);
  for (const row of stale) {
    await syncState.client.from('study_progress')
      .delete().eq('sync_key', syncState.key).eq('deck_key', row.deck_key)
      .then(({ error: e }) => { if (e) console.warn('修剪历史失败：', e); });
  }
}
async function listHistoryCloud() {
  if (!syncState.enabled || !syncState.client || !syncState.key) return [];
  // 只取展示用的 _historyMeta 子键，不拉整份 state（内含整轮题池，体积大、手机弱网慢）。
  const { data, error } = await syncState.client
    .from('study_progress')
    .select('deck_key,updated_at,meta:state->_historyMeta')
    .eq('sync_key', syncState.key)
    .like('deck_key', `${HISTORY_DECK_PREFIX}%`)
    .order('updated_at', { ascending: false })
    .limit(HISTORY_MAX);
  if (error || !Array.isArray(data)) return [];
  return data.map(row => {
    const meta = row.meta || {};
    const savedAt = Number(String(row.deck_key).slice(HISTORY_DECK_PREFIX.length)) || Number(meta.createdAt) || 0;
    // _lite：列表用的精简记录，没有 pool/history，查看详情/继续刷时再按需拉完整记录。
    return { id: row.deck_key, savedAt, _historyMeta: meta, _lite: true };
  });
}
// 按需拉取一条完整历史记录（含题池），供查看详情/继续刷使用。
async function loadHistoryRecordCloud(id) {
  if (!syncState.enabled || !syncState.client || !syncState.key || !id) return null;
  const { data, error } = await syncState.client
    .from('study_progress').select('deck_key,state')
    .eq('sync_key', syncState.key).eq('deck_key', id).maybeSingle();
  if (error || !data) return null;
  const rec = data.state || {};
  rec.id = rec.id || data.deck_key;
  return rec;
}
async function removeHistoryCloud(id) {
  if (!syncState.enabled || !syncState.client || !syncState.key || !id) return false;
  const { error } = await syncState.client.from('study_progress')
    .delete().eq('sync_key', syncState.key).eq('deck_key', id);
  if (error) { console.warn('删除历史记录失败：', error); return false; }
  return true;
}

// ——— 对外统一接口（UI 调用，按模式分流） ———

// 把一份进度存档成历史记录。progress 默认取本地当前进度。
// 云端返回 Promise；正常交互必须 await，卸载路径传 { unload: true }。
function archiveRound(finished, progress, options = {}) {
  const src = progress || getLocalProgressState();
  const record = buildHistoryRecord(src, finished);
  if (!record) return false;
  if (isStandaloneMode()) {
    archiveRoundLocal(record);
    return true;
  }
  if (options.background && queueHistoryArchiveRetry(record)) return true;
  return Promise.resolve(archiveRoundCloudBeacon(record, options))
    .then(uploaded => uploaded || isHistoryArchiveRetryDurable(record));
}

// 本轮是否至少答过一题（有 right/wrong 记录）。看答案/未做不算。
function progressHasAttempts(progress) {
  const h = progress && Array.isArray(progress.history) ? progress.history : [];
  return h.some(item => item && (item.result === 'right' || item.result === 'wrong'));
}

// 退出路径专用：仅当本轮有题池且做过题才归档。
function archiveRoundIfAttempted(progress, options = {}) {
  if (progress && Array.isArray(progress.pool) && progress.pool.length && progressHasAttempts(progress)) {
    // 从历史记录恢复后没有新增答题 → 跳过归档，避免用 finished=false 覆盖原已完成记录
    const restoredLen = Number(progress.restoredHistoryLen || 0);
    const curLen = Array.isArray(progress.history) ? progress.history.length : 0;
    if (restoredLen > 0 && curLen <= restoredLen) {
      return Promise.resolve(true);
    }
    try { return Promise.resolve(archiveRound(false, progress, options)); }
    catch (err) { console.warn('存档历史失败：', err); }
  }
  return Promise.resolve(true);
}

async function listHistoryRecords() {
  if (isStandaloneMode()) {
    return readLocalHistory().sort((a, b) => Number(b.savedAt || 0) - Number(a.savedAt || 0)).slice(0, HISTORY_MAX);
  }
  const pending = readPendingHistoryArchives()
    .filter(entry => entry.syncKey === syncState.key)
    .map(pendingHistoryArchiveRecord).filter(Boolean);
  let cloud = [];
  try { cloud = await listHistoryCloud(); }
  catch (err) { console.warn('读取历史记录失败：', err); }
  return [...new Map([...cloud, ...pending].map(record => [record.id, record])).values()]
    .sort((a, b) => Number(b.savedAt || 0) - Number(a.savedAt || 0)).slice(0, HISTORY_MAX);
}

// 按需取一条完整历史记录（含题池）。单机模式本地数组已是完整记录，云端按需拉取。
async function loadHistoryRecord(id) {
  if (!id) return null;
  if (isStandaloneMode()) {
    return readLocalHistory().find(r => String(r.id) === String(id)) || null;
  }
  const pending = readPendingHistoryArchives().find(entry => entry.syncKey === syncState.key && entry.recordId === id);
  if (pending) return pendingHistoryArchiveRecord(pending);
  try { return await loadHistoryRecordCloud(id); }
  catch (err) { console.warn('读取历史记录失败：', err); return null; }
}

async function removeHistoryRecord(id) {
  if (!id) return false;
  if (isStandaloneMode()) {
    writeLocalHistory(readLocalHistory().filter(r => String(r.id) !== String(id)));
    return true;
  }
  const removed = await removeHistoryCloud(id);
  if (removed) {
    writePendingHistoryArchives(readPendingHistoryArchives()
      .filter(entry => entry.syncKey !== syncState.key || entry.recordId !== id));
  }
  return removed;
}
