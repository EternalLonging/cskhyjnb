const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const context = vm.createContext({
  window: {},
  location: { hostname: 'localhost', origin: 'http://localhost' },
  localStorage: { getItem: () => null },
});
for (const name of ['questions_python_2024.js', 'config.js', 'utils.js', 'data.js', 'state.js', 'ui.js', 'cet6.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', name), 'utf8'), context);
}
const questions = vm.runInContext('questions', context);
const byNumber = (section, number) => questions.find(q => q.subtopic === section && q.number === number);

test('Python bank retains every question, stable IDs, and valid answer keys', () => {
  assert.equal(questions.length, 128);
  assert.equal(new Set(questions.map(q => q.id)).size, 128);
  for (const [section, start, count] of [['选择题', 1, 66], ['判断题', 1, 57], ['填空题', 58, 5]]) {
    const group = questions.filter(q => q.subtopic === section);
    assert.equal(group.length, count);
    for (let number = start; number < start + count; number++) {
      const q = byNumber(section, number);
      assert.ok(q?.text && q.reference && q.answer, section + number);
      if (q.type === 'fill') continue;
      assert.equal(q.options.length, section === '判断题' ? 2 : 4);
      assert.equal(new Set(q.options.map(option => option.text)).size, q.options.length);
      assert.ok(Array.from(q.answer).every(letter => q.options.some(option => option.label === letter)));
    }
  }
  assert.equal(byNumber('选择题', 3).answer, 'CD');
  assert.equal(byNumber('选择题', 51).options[0].text, '字典中键值对存在顺序');
  assert.equal(byNumber('选择题', 54).text, '下面哪个选项对于函数的定义是错误的？');
  assert.equal(byNumber('选择题', 54).answer, 'D');
  assert.equal(byNumber('判断题', 27).answer, 'A');
  assert.equal(byNumber('填空题', 63), undefined);
});

test('Python fills preserve punctuation and case while accepting listed equivalents', () => {
  const grade = (number, answer) => context.isTextAnswerCorrect(byNumber('填空题', number), answer);
  assert.equal(grade(58, 'False'), true);
  assert.equal(grade(58, 'false'), false);
  assert.equal(grade(59, '{2, 1}'), true);
  assert.equal(grade(59, '[2, 1]'), false);
  assert.equal(grade(60, '3.14'), true);
  assert.equal(grade(60, '3.140'), false);
  assert.equal(grade(60, '314'), false);
  assert.equal(grade(61, '-3'), false);
  assert.equal(grade(62, '3'), false);
  assert.equal(context.simplifyQuestionForExport(byNumber('填空题', 62)).exactFill, true);
  assert.equal(context.isTextAnswerCorrect({ type: 'fill', answer: 'hello' }, 'Hello!'), true);
});
