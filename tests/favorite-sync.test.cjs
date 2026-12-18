const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');

function createCloud() {
  const rows = new Map();
  return {
    rows,
    offline: false,
    async query(filters, row) {
      if (this.beforeQuery) await this.beforeQuery(filters, row);
      if (this.offline) throw new Error('offline');
      if (row) {
        for (const value of Array.isArray(row) ? row : [row]) {
          rows.set(`${value.sync_key}/${value.deck_key}`, structuredClone(value));
        }
        return { data: null, error: null };
      }
      let data = [...rows.values()].filter(value => filters.every(([key, expected, prefix]) =>
        prefix ? value[key].startsWith(expected) : value[key] === expected));
      return { data: structuredClone(data), error: null };
    },
    client() {
      const cloud = this;
      return { from() {
        const filters = [];
        let row;
        let range;
        const chain = {
          select() { return chain; },
          eq(key, value) { filters.push([key, value, false]); return chain; },
          like(key, value) { filters.push([key, value.slice(0, -1), true]); return chain; },
          order() { return chain; },
          range(start, end) { range = [start, end]; return chain; },
          upsert(value) { row = value; return chain; },
          async maybeSingle() {
            const result = await cloud.query(filters, row);
            return { ...result, data: result.data?.[0] || null };
          },
          then(resolve, reject) {
            return cloud.query(filters, row).then(result => ({
              ...result,
              data: range ? result.data?.slice(range[0], range[1] + 1) : result.data,
            })).then(resolve, reject);
          },
        };
        return chain;
      } };
    },
  };
}

function createDevice(cloud, initial = {}, values = new Map(Object.entries(initial))) {
  const localStorage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key),
  };
  const context = vm.createContext({
    console: { warn() {} }, localStorage, setTimeout, clearTimeout,
    location: { hostname: 'localhost', origin: 'http://localhost' },
    window: { supabase: { createClient: () => cloud.client() } },
    document: { querySelectorAll: () => [] },
    renderSyncBadge() {}, isPracticePage: () => false, isHomePage: () => true,
    refreshCourseBooks() {}, loadProgress: () => null,
    defaultSettings: () => ({ count: 30, topics: [], favoriteCourses: [] }),
    readSettings: () => ({ count: 30, topics: [], favoriteCourses: [] }),
    encodeBase64Utf8: value => Buffer.from(value).toString('base64'),
  });
  for (const file of ['config.js', 'sync.js', 'state.js']) {
    vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
  }
  vm.runInContext(`
    renderSyncBadge = () => {};
    retryPendingHistoryArchive = async () => {};
    loadGlobalCloudAssetsInBackground = () => {};
    loadCurrentProgressFromCloud = async () => {};
    this.api = {
      async connect(key = 'same-code') { await initSync(key); },
      async sync() {
        await loadMetaFromCloud();
        if (typeof loadFavoritesFromCloud === 'function') await loadFavoritesFromCloud();
      },
      async settle() {
        if (typeof flushFavoritesToCloud === 'function') await flushFavoritesToCloud();
      },
      toggle: setQuestionFavorite,
      ids: () => [...getFavoriteIds()].sort(),
    };
  `, context);
  return {
    api: context.api, localStorage, values,
    ids: () => JSON.parse(JSON.stringify(context.api.ids())),
  };
}

test('question favorites and removals sync between devices using the same code', async () => {
  const cloud = createCloud();
  const computer = createDevice(cloud);
  const tablet = createDevice(cloud);
  await computer.api.connect();
  await tablet.api.connect();
  await computer.api.toggle('q1', true);
  await computer.api.settle();
  await tablet.api.sync();
  assert.deepEqual(tablet.ids(), ['q1']);
  await tablet.api.toggle('q1', false);
  await tablet.api.settle();
  await computer.api.sync();
  assert.deepEqual(computer.ids(), []);
});

test('different devices can favorite different questions concurrently', async () => {
  const cloud = createCloud();
  const computer = createDevice(cloud);
  const tablet = createDevice(cloud);
  await Promise.all([computer.api.connect(), tablet.api.connect()]);
  await Promise.all([computer.api.toggle('q1', true), tablet.api.toggle('q2', true)]);
  await Promise.all([computer.api.sync(), tablet.api.sync()]);
  assert.deepEqual(computer.ids(), ['q1', 'q2']);
  assert.deepEqual(tablet.ids(), ['q1', 'q2']);
});

test('legacy favorites migrate without resurrecting a remote removal', async () => {
  const cloud = createCloud();
  cloud.rows.set('same-code/favorite:q1', {
    sync_key: 'same-code', deck_key: 'favorite:q1', state: { favorite: false },
  });
  const device = createDevice(cloud, { quiz_favorite_ids_v1: '["q1","q2"]' });
  await device.api.connect();
  await device.api.sync();
  assert.deepEqual(device.ids(), ['q2']);
  assert.equal(cloud.rows.get('same-code/favorite:q2').state.favorite, true);
  await device.api.toggle('q2', false);
  const reloaded = createDevice(cloud, {}, device.values);
  await reloaded.api.connect();
  await reloaded.api.sync();
  assert.deepEqual(reloaded.ids(), []);
});

test('offline changes survive a reload and upload when reconnected', async () => {
  const cloud = createCloud();
  const device = createDevice(cloud);
  await device.api.connect();
  await device.api.sync();
  await device.api.toggle('q1', true);
  cloud.offline = true;
  await device.api.toggle('q1', false);
  await device.api.toggle('q2', true);
  assert.deepEqual(device.ids(), ['q2']);
  cloud.offline = false;
  const reloaded = createDevice(cloud, {}, device.values);
  await reloaded.api.connect();
  await reloaded.api.sync();
  const tablet = createDevice(cloud);
  await tablet.api.connect();
  await tablet.api.sync();
  assert.deepEqual(tablet.ids(), ['q2']);
});

test('an in-flight upload preserves a later toggle of the same question', async () => {
  const cloud = createCloud();
  const device = createDevice(cloud);
  await device.api.connect();
  await device.api.sync();
  let release;
  let started;
  const uploadStarted = new Promise(resolve => { started = resolve; });
  const held = new Promise(resolve => { release = resolve; });
  cloud.beforeQuery = async (filters, row) => {
    if (Array.isArray(row) && row[0].state.favorite) {
      started();
      await held;
    }
  };
  const first = device.api.toggle('q1', true);
  await uploadStarted;
  const second = device.api.toggle('q1', false);
  release();
  await Promise.all([first, second]);
  assert.equal(cloud.rows.get('same-code/favorite:q1').state.favorite, false);
  assert.deepEqual(device.ids(), []);
});

test('local toggles during a cloud read override that read and are uploaded', async () => {
  const cloud = createCloud();
  const device = createDevice(cloud);
  await device.api.connect();
  await device.api.sync();
  await device.api.toggle('q1', true);
  let release;
  let started;
  const readStarted = new Promise(resolve => { started = resolve; });
  const held = new Promise(resolve => { release = resolve; });
  cloud.beforeQuery = async (filters, row) => {
    if (!row && filters.some(([key, value]) => key === 'deck_key' && value === 'favorite:')) {
      started();
      await held;
    }
  };
  const loading = device.api.sync();
  await readStarted;
  const toggling = device.api.toggle('q1', false);
  release();
  await Promise.all([loading, toggling]);
  assert.deepEqual(device.ids(), []);
  assert.equal(cloud.rows.get('same-code/favorite:q1').state.favorite, false);
});

test('favorites are isolated by sync code, including pending uploads', async () => {
  const cloud = createCloud();
  const device = createDevice(cloud, { quiz_favorite_ids_v1: '["legacy"]' });
  await device.api.connect('first');
  await device.api.sync();
  cloud.offline = true;
  await device.api.toggle('q1', true);
  cloud.offline = false;
  await device.api.connect('second');
  await device.api.sync();
  assert.deepEqual(device.ids(), []);
  await device.api.toggle('q2', true);
  await device.api.connect('first');
  await device.api.sync();
  assert.deepEqual(device.ids(), ['legacy', 'q1']);
  assert.equal(cloud.rows.has('second/favorite:q1'), false);
  assert.equal(cloud.rows.has('first/favorite:q2'), false);
});

test('favorites load across multiple pages of cloud rows', async () => {
  const cloud = createCloud();
  for (let i = 0; i < 1001; i += 1) {
    cloud.rows.set(`same-code/favorite:q${i}`, {
      sync_key: 'same-code', deck_key: `favorite:q${i}`, state: { favorite: true },
    });
  }
  const device = createDevice(cloud);
  await device.api.connect();
  await device.api.sync();
  assert.equal(device.ids().length, 1001);
});

test('single-device mode continues to store favorites locally', async () => {
  const cloud = createCloud();
  const device = createDevice(cloud);
  await device.api.toggle('q1', true);
  assert.equal(device.localStorage.getItem('quiz_favorite_ids_v1'), '["q1"]');
  assert.deepEqual(device.ids(), ['q1']);
  assert.equal(cloud.rows.size, 0);
});

test('all built-in question IDs stay identical across devices and bank refreshes', () => {
  function loadBank() {
    const values = new Map();
    const context = vm.createContext({
      window: {}, location: { hostname: 'localhost', origin: 'http://localhost' },
      localStorage: {
        getItem: key => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, String(value)),
      },
    });
    const files = [
      'questions_computer_org_choice.js', 'questions_computer_org_fill.js', 'questions.js',
      'questions_xi_jinping.js', 'questions_professional_english.js',
      'questions_linux_review.js', 'questions_python_2024.js',
      'config.js', 'utils.js', 'data.js', 'sync.js', 'state.js',
    ];
    for (const file of files) {
      vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
    }
    vm.runInContext(`this.bank = questions.map(q => ({ id: q.id, text: q.text }));`, context);
    return { context, bank: JSON.parse(JSON.stringify(context.bank)) };
  }
  const first = loadBank();
  const second = loadBank();
  assert.equal(first.bank.length, second.bank.length);
  first.bank.forEach((question, index) => {
    assert.equal(question.id, second.bank[index].id, question.text);
  });
  assert.equal(new Set(first.bank.map(q => q.id)).size, first.bank.length);
  vm.runInContext('refreshQuestionBank(); this.ids = questions.map(q => q.id);', first.context);
  assert.deepEqual(JSON.parse(JSON.stringify(first.context.ids)), first.bank.map(q => q.id));
  vm.runInContext(`
    const oldQuestion = questions.find(q => q.id.startsWith('base_'));
    this.recoveredId = oldQuestion.id;
    localStorage.setItem(FAVORITES_KEY, '["custom_legacy"]');
    localStorage.setItem(PROGRESS_KEY, JSON.stringify({ pool: [{ ...oldQuestion, id: 'custom_legacy' }] }));
    syncState.key = 'legacy-code';
    syncState.enabled = true;
    initializeFavoriteSync();
    this.recovered = [...getFavoriteIds()];
  `, first.context);
  assert.deepEqual(JSON.parse(JSON.stringify(first.context.recovered)), [first.context.recoveredId]);
});
