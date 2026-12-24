const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

test('专业外语翻译题库 contains four complete directions with valid answers', () => {
  const context = vm.createContext({ window: {} });
  vm.runInContext(
    fs.readFileSync(path.join(__dirname, '..', 'questions_professional_english_translation.js'), 'utf8'),
    context,
  );
  const questions = context.window.QUESTION_BANK;
  assert.equal(questions.length, 299);
  assert.equal(new Set(questions.map(question => question.id)).size, 299);
  assert.deepEqual(
    Object.fromEntries(['第1部分 · 英译中', '第1部分 · 中译英', '第2部分 · 英译中', '第2部分 · 中译英']
      .map(stem => [stem, questions.filter(question => question.source_stem === stem).length])),
    { '第1部分 · 英译中': 100, '第1部分 · 中译英': 42, '第2部分 · 英译中': 80, '第2部分 · 中译英': 77 },
  );
  for (const question of questions) {
    assert.equal(question.course, '专业外语');
    assert.equal(question.topic, '专外翻译');
    assert.equal(question.type, 'fill');
    assert.ok(question.text.includes(question.translationDirection === 'en-zh' ? '翻译成中文' : '翻译成英文'));
    assert.ok(question.answer.trim());
    assert.ok(question.answer.split('|').every(answer => answer.trim()));
  }
  const dvi = questions.find(question => question.text.endsWith('数字视频接口'));
  assert.ok(dvi);
  assert.equal(dvi.answer, 'digital video interface|DVI');
});
