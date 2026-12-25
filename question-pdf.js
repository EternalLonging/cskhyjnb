// 专题 PDF 按需生成，题目沿用 Word / TXT 导入的题号、选项和答案格式。
let questionPdfDependencies = null;

function loadQuestionPdfDependencies() {
  if (questionPdfDependencies) return questionPdfDependencies;
  questionPdfDependencies = (async () => {
    if (!window.pdfMake) {
      await new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'assets/vendor/pdfmake.min.js';
        script.onload = resolve;
        script.onerror = () => { script.remove(); reject(new Error('PDF 组件加载失败，请重试。')); };
        document.head.appendChild(script);
      });
    }
    const response = await fetch('assets/vendor/NotoSansSC-Regular.otf', { signal: AbortSignal.timeout(60000) });
    if (!response.ok) throw new Error('中文字体加载失败，请重试。');
    const bytes = new Uint8Array(await response.arrayBuffer());
    const chunks = [];
    for (let offset = 0; offset < bytes.length; offset += 16384) {
      chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 16384)));
    }
    return { 'NotoSansSC-Regular.otf': btoa(chunks.join('')) };
  })().catch(error => {
    questionPdfDependencies = null;
    throw error;
  });
  return questionPdfDependencies;
}

function questionExportParts(value) {
  const box = document.createElement('div');
  box.innerHTML = renderMarkdown(String(value || ''));
  box.querySelectorAll('.katex').forEach(element => {
    const source = element.querySelector('annotation[encoding="application/x-tex"]')?.textContent;
    if (source) element.replaceWith(document.createTextNode(`$${source}$`));
  });
  const parts = [];
  let text = '';
  function flushText() {
    if (text) parts.push({ text });
    text = '';
  }
  function visit(node) {
    if (node.nodeType === Node.TEXT_NODE) { text += node.textContent; return; }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    if (node.tagName === 'IMG') {
      flushText();
      parts.push({ image: node.getAttribute('src'), alt: node.getAttribute('alt') || '题目图片' });
      return;
    }
    if (node.tagName === 'BR') { text += '\n'; return; }
    const block = ['DIV', 'PRE', 'P', 'H2', 'H3', 'H4'].includes(node.tagName);
    if (block && text && !text.endsWith('\n')) text += '\n';
    node.childNodes.forEach(visit);
    if (block && text && !text.endsWith('\n')) text += '\n';
  }
  box.childNodes.forEach(visit);
  flushText();
  return parts;
}

function exportPlainQuestionText(value) {
  return questionExportParts(value).map(part => part.text ?? `![${part.alt}](${part.image})`).join('').trim();
}

function questionExportFields(question, number) {
  const q = normalizeQuestion(question, question);
  const fields = [
    { prefix: `${number}、`, value: q.text, heading: true },
    { prefix: '题型：', value: renderTypeName(q.type), metadata: true },
    { prefix: '课程：', value: q.course, metadata: true },
    { prefix: '专题：', value: q.topic, metadata: true },
    { prefix: '小专题：', value: q.subtopic, metadata: true },
  ];
  if (q.exactFill) fields.push({ prefix: '判分：', value: '精确', metadata: true });
  if (q.lockOptions) fields.push({ prefix: '选项顺序：', value: '固定', metadata: true });
  const material = typeof questionMaterial === 'function' ? questionMaterial(q) : null;
  if (material?.passage) fields.push({ prefix: '阅读材料：', value: material.passage });
  (material?.choices || []).forEach(option => fields.push({ prefix: `材料选项${option.label}：`, value: option.text }));
  if (isChoiceType(q.type)) {
    q.options.forEach(option => fields.push({ prefix: `${option.label}、`, value: option.text }));
    fields.push({ prefix: '答案：', value: q.answer, plain: true });
  } else if (q.type === 'matching') {
    q.matchingPairs.forEach((pair, index) => fields.push({ prefix: `定义${index + 1}：`, value: pair.prompt }));
    q.matchingOptions.forEach((option, index) => fields.push({ prefix: `术语${index + 1}：`, value: option, plain: true }));
    q.matchingPairs.forEach((pair, index) => fields.push({ prefix: `答案${index + 1}：`, value: pair.answer, plain: true }));
  } else if (q.type === 'short') {
    fields.push({ prefix: q.answer ? '答案：' : '参考答案：', value: q.answer || q.reference });
  } else {
    const label = '答案';
    const answer = q.answer || q.reference;
    String(answer || '').split('\n').forEach((line, index) => {
      fields.push({ prefix: `${index ? '续行' : label}：`, value: line, plain: true });
    });
  }
  if (q.reference && (q.answer || q.type === 'matching')) fields.push({ prefix: '解析：', value: q.reference });
  return fields;
}

function buildImportFormatQuestionText(questionList) {
  return questionList.map((question, index) => questionExportFields(question, index + 1)
    .map(field => `${field.prefix}${field.value}`).join('\n')).join('\n\n');
}

function parseExportedQuestionText(rawText, topicName, sourceName) {
  const text = String(rawText || '').replace(/\r\n?/g, '\n');
  if (!/^题型：(单选题|多选题|填空题|简答题|匹配题)\s*$/m.test(text)) return null;
  const types = { 单选题: 'single', 多选题: 'multiple', 填空题: 'fill', 简答题: 'short', 匹配题: 'matching' };
  const blocks = text.split(/\n(?=\d+、)/).filter(block => /^\d+、/.test(block));
  const imported = [];
  const skipped = [];
  blocks.forEach((block, index) => {
    const lines = block.trimEnd().split('\n');
    const firstLine = lines.shift().match(/^(\d+)、(.*)$/);
    const typeIndex = lines.findIndex(line => /^题型：(单选题|多选题|填空题|简答题|匹配题)\s*$/.test(line));
    if (!firstLine || typeIndex < 0) { skipped.push({ number: index + 1, reason: '缺少题号或题型' }); return; }
    const stem = [firstLine[2], ...lines.splice(0, typeIndex)].join('\n');
    const type = types[lines.shift().slice(3).trim()];
    const question = {
      id: `import_${Date.now()}_${index}_${Math.random().toString(36).slice(2, 8)}`,
      number: Number(firstLine[1]), type, text: stem, options: [], answer: '', reference: '',
      course: '', topic: topicName || sourceName || '导入题库', subtopic: '',
      source: sourceName || '专题 PDF', source_stem: safeFileStem(sourceName), custom: true,
      matchingPairs: [], matchingOptions: [],
    };
    const definitions = [];
    const matchingAnswers = [];
    let current = null;
    lines.forEach(line => {
      const metadata = line.match(/^(课程|专题|小专题)：(.*)$/);
      if (metadata) {
        const fields = { 课程: 'course', 专题: 'topic', 小专题: 'subtopic' };
        question[fields[metadata[1]]] = metadata[2];
        current = null;
        return;
      }
      if (line === '判分：精确') { question.exactFill = true; return; }
      if (line === '选项顺序：固定') { question.lockOptions = true; return; }
      const matching = line.match(/^(定义|术语|答案)(\d+)：(.*)$/);
      if (type === 'matching' && matching) {
        const target = matching[1] === '定义' ? definitions : matching[1] === '术语' ? question.matchingOptions : matchingAnswers;
        const position = Number(matching[2]) - 1;
        target[position] = matching[3];
        current = { target, key: position };
        return;
      }
      const option = isChoiceType(type) && line.match(/^([A-H])、(.*)$/);
      if (option) {
        const value = { label: option[1], text: option[2] };
        question.options.push(value);
        current = { target: value, key: 'text' };
        return;
      }
      const answer = line.match(/^(答案|参考答案|解析|续行)：(.*)$/);
      if (answer) {
        if (answer[1] === '续行' && current) current.target[current.key] += `\n${answer[2]}`;
        else {
          const field = answer[1] === '答案' ? 'answer' : 'reference';
          question[field] = answer[2];
          current = { target: question, key: field };
        }
        return;
      }
      if (line.startsWith('阅读材料：')) {
        question.material = { passage: line.slice(5), choices: [] };
        current = { target: question.material, key: 'passage' };
        return;
      }
      const materialOption = line.match(/^材料选项([A-Z])：(.*)$/);
      if (materialOption && question.material) {
        const value = { label: materialOption[1], text: materialOption[2] };
        question.material.choices.push(value);
        current = { target: value, key: 'text' };
        return;
      }
      if (current) current.target[current.key] += `\n${line}`;
    });
    question.answer = question.answer.trimEnd();
    question.reference = question.reference.trimEnd();
    if (type === 'matching') {
      question.matchingPairs = definitions.map((prompt, pairIndex) => ({ prompt, answer: matchingAnswers[pairIndex] || '' }));
    }
    const normalized = normalizeQuestion(question, question);
    if (normalized.text && questionHasValidAnswer(normalized)) imported.push(normalized);
    else skipped.push({ number: question.number, reason: '题干、选项或答案不完整' });
  });
  return { questions: imported, skipped, blockCount: blocks.length };
}

async function questionPdfImage(source, maxDimension = 1800) {
  const imageUrl = new URL(source, document.baseURI).href;
  const safeSource = sanitizeMarkdownImageUrl(imageUrl);
  if (!safeSource) throw new Error('题目图片地址无效，请检查后重试。');
  const response = await fetch(imageUrl, { signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error('题目图片加载失败，请检查网络后重试。');
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = objectUrl;
    await image.decode();
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, maxDimension / Math.max(image.naturalWidth, image.naturalHeight));
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('当前浏览器无法处理题目图片。');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function buildQuestionPdfDefinition(questionList, title, onProgress = () => {}) {
  const content = [];
  const images = new Map();
  for (let index = 0; index < questionList.length; index++) {
    const fields = questionExportFields(questionList[index], index + 1)
      .filter(field => !['题型：', '课程：', '专题：', '小专题：', '选项顺序：'].includes(field.prefix));
    const questionNodes = [];
    for (const field of fields) {
      const parts = field.plain ? [{ text: String(field.value) }] : questionExportParts(field.value);
      const style = {
        margin: [0, field.heading ? 8 : 1, 0, field.heading ? 4 : 1],
        ...(field.heading ? { headlineLevel: 1 } : {}),
        ...(field.metadata ? { fontSize: 9, color: '#475569' } : {}),
      };
      let prefix = field.prefix;
      for (const part of parts) {
        if (part.image) {
          if (prefix) questionNodes.push({ text: prefix, ...style });
          if (!images.has(part.image)) images.set(part.image, await questionPdfImage(part.image));
          questionNodes.push({ image: images.get(part.image), fit: [495, 480], margin: [0, 4, 0, 6] });
        } else if (part.text.trim()) {
          questionNodes.push({ text: prefix + (field.plain ? part.text : part.text.trim()), preserveLeadingSpaces: true, ...style });
        }
        prefix = '';
      }
      if (prefix) questionNodes.push({ text: prefix, ...style });
    }
    // 短题整块分页，较长题目允许跨页，避免内容被裁切。
    const characterCount = fields.reduce((sum, field) => sum + String(field.value).length, 0);
    const estimatedLines = fields.reduce((sum, field) => sum + String(field.value).split('\n')
      .reduce((count, line) => count + Math.max(1, Math.ceil(line.length / 40)), 0), 0);
    const shortQuestion = characterCount < 1100 && estimatedLines < 30 && !questionNodes.some(node => node.image);
    content.push({ stack: questionNodes, unbreakable: shortQuestion });
    onProgress(index + 1, questionList.length);
    if (index % 12 === 0) await new Promise(resolve => setTimeout(resolve, 0));
  }
  return {
    pageSize: 'A4',
    pageMargins: [42, 42, 42, 42],
    info: { title, author: '超时空辉夜姬', subject: '专题题库导出' },
    defaultStyle: { font: 'QuestionFont', fontSize: 10.5, lineHeight: 1.1 },
    pageBreakBefore(currentNode, followingNodesOnPage, nodesOnNextPage, previousNodesOnPage) {
      return currentNode.headlineLevel === 1 && followingNodesOnPage.length === 0 && previousNodesOnPage.length > 0;
    },
    content,
  };
}

async function exportQuestionsToPdf(questionList, title, button, status) {
  const list = (questionList || []).map(q => normalizeQuestion(q, q)).filter(q => q.text && questionHasValidAnswer(q));
  if (!list.length) {
    if (status) status.textContent = '这个专题没有可导出的题目。';
    return;
  }
  const originalLabel = button?.textContent;
  if (button) { button.disabled = true; button.textContent = '正在生成…'; }
  if (status) status.textContent = `正在准备 ${list.length} 道题的 PDF…`;
  try {
    const vfs = await loadQuestionPdfDependencies();
    const definition = await buildQuestionPdfDefinition(list, title, (done, total) => {
      if (status) status.textContent = `正在排版 ${done} / ${total} 道题…`;
    });
    const blob = await createQuestionPdfBlob(definition, vfs);
    downloadExportBlob(blob, `${title || '专题题库'}.pdf`);
    if (status) status.textContent = `已生成 ${list.length} 道题，正在下载 PDF。`;
  } catch (error) {
    if (status) status.textContent = `导出失败。${error.message || '请重试。'}`;
  } finally {
    if (button) { button.disabled = false; button.textContent = originalLabel; }
  }
}

function createQuestionPdfBlob(definition, vfs) {
  const fonts = {
    QuestionFont: {
      normal: 'NotoSansSC-Regular.otf', bold: 'NotoSansSC-Regular.otf',
      italics: 'NotoSansSC-Regular.otf', bolditalics: 'NotoSansSC-Regular.otf',
    },
  };
  return new Promise((resolve, reject) => {
    const stream = window.pdfMake.createPdf(definition, null, fonts, vfs).getStream();
    const chunks = [];
    stream.on('data', chunk => chunks.push(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(new Blob(chunks, { type: 'application/pdf' })));
    stream.end();
  });
}

function downloadExportBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = String(filename).replace(/[\\/:*?"<>|]/g, '_');
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

async function buildDocumentPdfDefinition(doc, onProgress = () => {}) {
  if (!Array.isArray(doc.data) || !doc.data.length) throw new Error('这份资料没有可导出的页面。');
  const content = [];
  for (let index = 0; index < doc.data.length; index++) {
    const source = await questionPdfImage(doc.data[index], Infinity);
    const image = new Image();
    image.src = source;
    await image.decode();
    const landscape = image.naturalWidth > image.naturalHeight;
    content.push({
      image: source,
      fit: landscape ? [841.88, 595.27] : [595.27, 841.88],
      pageOrientation: landscape ? 'landscape' : 'portrait',
      ...(index ? { pageBreak: 'before' } : {}),
    });
    onProgress(index + 1, doc.data.length);
    await new Promise(resolve => setTimeout(resolve, 0));
  }
  return {
    pageSize: 'A4',
    pageOrientation: content[0].pageOrientation,
    pageMargins: [0, 0, 0, 0],
    info: { title: doc.name, author: '超时空辉夜姬', subject: '专题资料导出' },
    content,
  };
}

async function exportCourseDocument(doc, button, status) {
  if (button?.disabled) return;
  const originalLabel = button?.textContent;
  if (button) { button.disabled = true; button.textContent = '正在导出…'; }
  if (status) status.textContent = `正在准备导出 ${doc.name}…`;
  try {
    if (doc._builtin && Array.isArray(doc.data)) {
      const vfs = await loadQuestionPdfDependencies();
      const definition = await buildDocumentPdfDefinition(doc, (done, total) => {
        if (status) status.textContent = `正在处理资料 ${done} / ${total} 页…`;
      });
      const blob = await createQuestionPdfBlob(definition, vfs);
      downloadExportBlob(blob, `${doc.name}.pdf`);
      if (status) status.textContent = `已生成 ${doc.data.length} 页资料，正在下载 PDF。`;
    } else {
      const source = sanitizeMarkdownImageUrl(doc.data);
      // 上传资料由 FileReader 保存为 data URL，也兼容历史记录中的本地或远程地址。
      if (typeof doc.data !== 'string' || (!doc.data.startsWith('data:') && !source)) {
        throw new Error('资料文件地址无效，请重新上传后重试。');
      }
      const response = await fetch(doc.data, { signal: AbortSignal.timeout(60000) });
      if (!response.ok) throw new Error('资料加载失败，请重试。');
      downloadExportBlob(await response.blob(), doc.name || '资料');
      if (status) status.textContent = `正在下载 ${doc.name}。`;
    }
  } catch (error) {
    if (status) status.textContent = `导出失败。${error.message || '请重试。'}`;
  } finally {
    if (button) { button.disabled = false; button.textContent = originalLabel; }
  }
}
