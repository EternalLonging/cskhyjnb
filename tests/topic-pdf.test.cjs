const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { once } = require('node:events');
const { before, after, test } = require('node:test');
const { chromium } = require('playwright');
const { startServer } = require('../server');

let server;
let browser;
let appUrl;

before(async () => {
  server = startServer({ port: 0, logger() {} });
  await once(server, 'listening');
  appUrl = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch({ headless: true });
});

after(async () => {
  await browser?.close();
  server?.close();
});

async function openHome(t, serviceWorkers = 'block') {
  const context = await browser.newContext({ serviceWorkers, viewport: { width: 1365, height: 900 } });
  t.after(() => context.close());
  await context.addInitScript(() => localStorage.setItem('quiz_access_mode_v1', 'single'));
  await context.route('https://**/*', route => route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  await page.goto(appUrl);
  await page.locator('.topicCheck').first().waitFor({ state: 'attached' });
  return page;
}

async function openEnglishCourse(page) {
  await page.locator('.topic-course-card[data-course="专业外语"] .course-name-click').click();
  return page.locator('.topic-detail-overlay');
}

async function downloadPdf(page, button) {
  const pending = page.waitForEvent('download', { timeout: 60000 });
  await button.click();
  const download = await pending;
  const bytes = await fs.readFile(await download.path());
  assert.equal(bytes.subarray(0, 5).toString(), '%PDF-');
  assert.match(bytes.toString('latin1'), /\/ToUnicode/);
  return { download, bytes };
}

test('PDF dependencies load only when exporting and the topic button downloads selectable-text PDF', async t => {
  const page = await openHome(t);
  assert.equal(await page.evaluate(() => typeof window.pdfMake), 'undefined');
  assert.equal(await page.evaluate(() => performance.getEntriesByType('resource')
    .some(entry => /pdfmake|NotoSansSC/.test(entry.name))), false);
  const overlay = await openEnglishCourse(page);
  const before = await page.evaluate(() => localStorage.getItem(SETTINGS_KEY));
  const button = overlay.locator('.detail-export-topic-btn[data-topic="匹配题"]');
  const { download } = await downloadPdf(page, button);
  assert.equal(download.suggestedFilename(), '专业外语_匹配题.pdf');
  assert.match(await overlay.locator('.topic-export-status').innerText(), /已生成 24 道题/);
  assert.equal(await button.isDisabled(), false);
  assert.equal(await page.evaluate(() => localStorage.getItem(SETTINGS_KEY)), before);
  assert.equal(await page.locator('#questionManagerOverlay').count(), 0);
});

test('export format preserves all built-in question types, options, answers and matching data on import', async t => {
  const page = await openHome(t);
  const result = await page.evaluate(() => {
    const text = buildImportFormatQuestionText(questions);
    const parsed = parseQuestionsFromPlainText(text, '导入', '题库.txt');
    const failures = [];
    questions.forEach((original, index) => {
      const imported = parsed.questions[index];
      if (!imported) { failures.push(original.id); return; }
      const same = imported.type === original.type
        && imported.course === original.course
        && imported.topic === original.topic
        && imported.subtopic === original.subtopic
        && imported.text === original.text
        && imported.answer === original.answer
        && imported.reference === original.reference
        && Boolean(imported.exactFill) === Boolean(original.exactFill)
        && Boolean(imported.lockOptions) === Boolean(original.lockOptions)
        && JSON.stringify(imported.options.map(option => option.text)) === JSON.stringify(original.options.map(option => option.text));
      if (!same) failures.push(original.id);
      if (original.type === 'matching' && JSON.stringify(imported.matchingPairs) !== JSON.stringify(original.matchingPairs)) failures.push(original.id);
    });
    return { count: questions.length, imported: parsed.questions.length, skipped: parsed.skipped, failures };
  });
  assert.ok(result.count > 4000);
  assert.equal(result.imported, result.count);
  assert.deepEqual(result.skipped, []);
  assert.deepEqual(result.failures, []);
});

test('legacy Word and TXT question import still parses its prescribed format', async t => {
  const page = await openHome(t);
  const parsed = await page.evaluate(() => parseQuestionsFromPlainText(
    '1、请选择正确选项\nA、甲\nB、乙\n答案：B\n\n2、请输入术语\n答案：digital video interface|DVI',
    '测试专题', '原格式.txt',
  ));
  assert.equal(parsed.questions.length, 2);
  assert.equal(parsed.questions[0].type, 'single');
  assert.equal(parsed.questions[0].answer, 'B');
  assert.equal(parsed.questions[1].type, 'fill');
  assert.equal(parsed.questions[1].answer, 'digital video interface|DVI');
});

test('PDF layout retains code, formulas, images and long multi-page answers', async t => {
  const page = await openHome(t);
  const result = await page.evaluate(async () => {
    const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a1XkAAAAASUVORK5CYII=';
    const source = normalizeQuestion({
      id: 'pdf-rich', course: 'PDF 测试', topic: '富文本', subtopic: '题目', type: 'short', lockOptions: true,
      text: '题干（A）\n```\nprint(1)\n  print(2)\n```\n$x^2 + 1$\n![题图](' + image + ')',
      reference: '长答案开始\n' + '必须保留的内容\n'.repeat(300) + '长答案结束',
    });
    const definition = await buildQuestionPdfDefinition([source], '富文本测试');
    const nodes = definition.content[0].stack;
    return {
      question: nodes[0].text,
      imageCount: nodes.filter(node => node.image).length,
      text: nodes.filter(node => node.text).map(node => node.text).join('\n'),
      unbreakable: definition.content[0].unbreakable,
    };
  });
  assert.match(result.question, /题干（A）/);
  assert.match(result.text, /print\(1\)/);
  assert.match(result.text, /\$x\^2 \+ 1\$/);
  assert.match(result.text, /长答案结束/);
  assert.doesNotMatch(result.text, /(?:题型|课程|专题|小专题|选项顺序)：/);
  assert.equal(result.imageCount, 1);
  assert.equal(result.unbreakable, false);
});

test('a failed font load restores the export button and the next export succeeds', async t => {
  const page = await openHome(t);
  let fail = true;
  await page.context().route('**/assets/vendor/NotoSansSC-Regular.otf', route => {
    if (fail) return route.fulfill({ status: 503, body: 'unavailable' });
    return route.continue();
  });
  const overlay = await openEnglishCourse(page);
  const button = overlay.locator('.detail-export-topic-btn[data-topic="匹配题"]');
  await button.click();
  await overlay.locator('.topic-export-status').filter({ hasText: '导出失败' }).waitFor();
  assert.equal(await button.isDisabled(), false);
  fail = false;
  await downloadPdf(page, button);
  assert.match(await overlay.locator('.topic-export-status').innerText(), /已生成 24 道题/);
});

test('course export includes current edits, omits deleted questions and works at phone widths', async t => {
  const page = await openHome(t);
  await page.evaluate(() => {
    const edits = loadQuestionEdits();
    edits.custom.push(
      { id: 'pdf-course-1', course: 'PDF 测试', topic: '专题甲', subtopic: '小节', type: 'fill', text: '导出新题', answer: '新答案' },
      { id: 'pdf-course-2', course: 'PDF 测试', topic: '专题乙', subtopic: '小节', type: 'short', text: '保留题干', reference: '更新后的参考答案' },
      { id: 'pdf-course-3', course: 'PDF 测试', topic: '专题乙', subtopic: '小节', type: 'fill', text: '应删除题干', answer: '已删答案' },
    );
    edits.deletedIds.push('pdf-course-3');
    saveQuestionEditsLocal(edits);
    initTopics();
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.topic-course-card[data-course="PDF 测试"] .course-name-click').click();
  const overlay = page.locator('.topic-detail-overlay');
  const button = overlay.locator('.detail-export-course-btn');
  const { download } = await downloadPdf(page, button);
  assert.equal(download.suggestedFilename(), 'PDF 测试.pdf');
  assert.match(await overlay.locator('.topic-export-status').innerText(), /已生成 2 道题/);
  const overflow = await overlay.locator('button').evaluateAll(buttons => buttons.some(control => {
    const bounds = control.getBoundingClientRect();
    return bounds.width && (bounds.left < 0 || bounds.right > innerWidth);
  }));
  assert.equal(overflow, false);
});

test('built-in course materials export every page from the document list and allow retry after image failure', async t => {
  const page = await openHome(t);
  await page.locator('.topic-course-card[data-course="计算机组成原理"] .course-name-click').click();
  await page.locator('.detail-docs-btn').click();
  const button = page.locator('.doc-item .btn-export-doc').first();
  await button.waitFor();
  assert.equal(await button.innerText(), '导出PDF');
  assert.equal(await page.locator('.doc-item small').first().innerText(), '3 页');
  let fail = true;
  await page.context().route('**/assets/docs/1_p2.webp', route => fail
    ? route.fulfill({ status: 503, body: 'unavailable' })
    : route.continue());
  await button.click();
  await page.locator('.topic-export-status').filter({ hasText: '导出失败' }).waitFor();
  assert.equal(await button.isDisabled(), false);
  fail = false;
  const pending = page.waitForEvent('download', { timeout: 60000 });
  await button.click();
  const download = await pending;
  const bytes = await fs.readFile(await download.path());
  assert.equal(download.suggestedFilename(), '1.pdf');
  assert.equal(bytes.subarray(0, 5).toString(), '%PDF-');
  assert.equal((bytes.toString('latin1').match(/\/Type \/Page\b/g) || []).length, 3);
  assert.match(await page.locator('.topic-export-status').innerText(), /已生成 3 页资料/);
  assert.equal(await button.isDisabled(), false);
});

test('material viewer exports the whole document while paging and fits phone screens', async t => {
  const page = await openHome(t);
  await page.locator('.topic-course-card[data-course="计算机组成原理"] .course-name-click').click();
  await page.locator('.detail-docs-btn').click();
  await page.locator('.btn-view-doc').first().click();
  await page.setViewportSize({ width: 320, height: 740 });
  await page.locator('.detail-next-btn').click();
  assert.equal(await page.locator('.doc-page-count').innerText(), '2 / 3');
  let releaseImage;
  const imageReady = new Promise(resolve => { releaseImage = resolve; });
  await page.context().route('**/assets/docs/1_p3.webp', async route => {
    await imageReady;
    await route.continue();
  });
  const pending = page.waitForEvent('download', { timeout: 60000 });
  const button = page.locator('.btn-export-doc');
  await button.click();
  await page.locator('.topic-export-status').filter({ hasText: /正在处理资料/ }).waitFor();
  await page.locator('.detail-prev-btn').click();
  assert.equal(await page.locator('.doc-page-count').innerText(), '1 / 3');
  assert.equal(await button.isDisabled(), true);
  releaseImage();
  const download = await pending;
  const bytes = await fs.readFile(await download.path());
  assert.equal((bytes.toString('latin1').match(/\/Type \/Page\b/g) || []).length, 3);
  assert.equal(await button.isDisabled(), false);
  const overflow = await page.locator('.topic-detail-overlay button').evaluateAll(buttons => buttons.some(control => {
    const bounds = control.getBoundingClientRect();
    return bounds.width && (bounds.left < 0 || bounds.right > innerWidth);
  }));
  assert.equal(overflow, false);
});

test('material PDFs preserve full image resolution, page order and mixed orientations', async t => {
  const page = await openHome(t);
  const result = await page.evaluate(async () => {
    const pages = [[2500, 1000], [1000, 1400], [1600, 900]].map(([width, height], index) => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      context.fillStyle = ['#ff0000', '#00ff00', '#0000ff'][index];
      context.fillRect(0, 0, width, height);
      return canvas.toDataURL();
    });
    const definition = await buildDocumentPdfDefinition({ name: '横竖版资料', data: pages });
    const images = [];
    for (const node of definition.content) {
      const image = new Image();
      image.src = node.image;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      const context = canvas.getContext('2d');
      context.drawImage(image, 0, 0);
      images.push({
        width: image.naturalWidth, height: image.naturalHeight,
        color: Array.from(context.getImageData(0, 0, 1, 1).data).slice(0, 3),
        orientation: node.pageOrientation, pageBreak: node.pageBreak || null,
      });
    }
    return { orientation: definition.pageOrientation, images };
  });
  assert.equal(result.orientation, 'landscape');
  assert.deepEqual(result.images, [
    { width: 2500, height: 1000, color: [255, 0, 0], orientation: 'landscape', pageBreak: null },
    { width: 1000, height: 1400, color: [0, 255, 0], orientation: 'portrait', pageBreak: 'before' },
    { width: 1600, height: 900, color: [0, 0, 255], orientation: 'landscape', pageBreak: 'before' },
  ]);
});

test('materials from every built-in course support Chinese filenames and retain their source resolution', async t => {
  const page = await openHome(t);
  const result = await page.evaluate(async () => {
    const pages = Object.values(BUILTIN_DOCS).map(entries => 'assets/docs/' + entries[0].pages[0]);
    const definition = await buildDocumentPdfDefinition({ name: '内置资料', data: pages });
    return Promise.all(definition.content.map(async node => {
      const image = new Image();
      image.src = node.image;
      await image.decode();
      return [image.naturalWidth, image.naturalHeight];
    }));
  });
  assert.deepEqual(result, [[1404, 992], [992, 1404], [759, 981], [993, 1404], [2500, 1875], [3334, 1875]]);
});

test('uploaded materials download with their original filenames and bytes', async t => {
  const page = await openHome(t);
  const overlay = await openEnglishCourse(page);
  await overlay.locator('.detail-docs-btn').click();
  const uploads = [
    { name: '复习资料.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: Buffer.from([80, 75, 3, 4, 255, 0, 128, 10]) },
    { name: '课堂笔记.txt', mimeType: 'text/plain', buffer: Buffer.from('资料原文\n第二行内容', 'utf8') },
  ];
  await page.locator('#docFileInput').setInputFiles(uploads);
  await page.locator('.doc-item').filter({ hasText: '课堂笔记.txt' }).waitFor();
  for (const file of uploads) {
    const row = page.locator('.doc-item').filter({ hasText: file.name });
    const pending = page.waitForEvent('download');
    await row.locator('.btn-export-doc').click();
    const download = await pending;
    assert.equal(download.suggestedFilename(), file.name);
    assert.deepEqual(await fs.readFile(await download.path()), file.buffer);
  }
  await page.locator('.doc-item').filter({ hasText: '复习资料.docx' }).locator('.btn-view-doc').click();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: '下载原文件', exact: true }).click();
  const download = await pending;
  assert.deepEqual(await fs.readFile(await download.path()), uploads[0].buffer);
  assert.equal(await page.evaluate(() => typeof window.pdfMake), 'undefined');
});
