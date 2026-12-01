import {
  categories, readingGroups, knowledgeGroups, questionTypes, parseReading, parseKnowledge,
  parsePrompts, createPool, createSession, filterPool, grade, makeReport,
} from './study.mjs';

const main = document.querySelector('#main');
const nav = document.querySelector('#nav');
const gloss = document.querySelector('#gloss');
const themeToggle = document.querySelector('#theme-toggle');
const themeColor = document.querySelector('meta[name="theme-color"]');
const sections = { ...categories, practice: '复习' };
const filters = new Map();
let passages, knowledge, pool;
let session = null;
let activeTerm = null;

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const next = theme === 'dark' ? '浅色' : '暗色';
  themeToggle.textContent = next + '模式';
  themeToggle.setAttribute('aria-label', '切换到' + next + '模式');
  themeColor.content = theme === 'dark' ? '#101524' : '#f2f4fb';
}

applyTheme(document.documentElement.dataset.theme);
themeToggle.hidden = false;
themeToggle.addEventListener('click', () => {
  const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  applyTheme(theme);
  try {
    localStorage.setItem('wenyan-theme', theme);
  } catch {
    // The switch still applies to the current page.
  }
});

function node(tag, properties = {}, ...children) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(properties)) {
    if (value != null) element.setAttribute(key, value);
  }
  element.append(...children.flat());
  return element;
}

function button(label, action, secondary = false) {
  const element = node('button', { class: secondary ? 'button secondary' : 'button', type: 'button' }, label);
  element.addEventListener('click', action);
  return element;
}

function route() {
  const [page = '', id] = location.hash.replace(/^#\/?/u, '').split('/');
  return { page: Object.hasOwn(sections, page) || page === 'sources' ? page : 'reading', id };
}

function link(page, label, id, properties = {}) {
  return node('a', { href: `#/${page}${id ? '/' + id : ''}`, ...properties }, label);
}

function heading(title, subtitle, reading = false) {
  const hero = node('div', { class: 'hero' },
    node('div', {}, ...(reading ? [node('p', { class: 'eyebrow' }, '新高考全国Ⅰ卷')] : []),
      node('h1', {}, title), node('p', {}, subtitle)));
  if (reading) hero.append(link('practice', '开始复习 →', null, { class: 'button' }));
  return hero;
}

function catalog(page, id, items, article) {
  const reading = page === 'reading';
  const current = items.find(item => String(item.id) === id) || items[0];
  if (!current) return node('p', { class: 'empty' }, '此栏目暂时没有条目。');
  const input = node('input', {
    id: 'catalog-search', type: 'search', class: 'search',
    placeholder: reading ? '输入篇名、作者或原文' : '输入字词、释义或例句',
  });
  const filter = reading ? node('select', { 'aria-label': '篇目类别' },
    node('option', { value: '' }, '全部篇目'),
    readingGroups.map(group => node('option', { value: group }, group))) : null;
  const list = node('div', { class: 'entry-list', id: 'catalog-list' });
  const saved = filters.get(page);
  input.value = saved?.search || '';
  if (filter) filter.value = saved?.group || '';
  const update = () => {
    const search = input.value.trim().toLowerCase();
    const group = filter?.value || '';
    filters.set(page, { search: input.value, group });
    const results = items.filter(item => (!group || item.group === group) && (!search
      || (reading ? [item.title, item.author, item.content] : [item.name, item.note,
        ...item.senses.flatMap(sense => [sense.label, sense.detail, ...sense.examples.map(example => example.quote)])])
        .some(value => value.toLowerCase().includes(search))));
    list.replaceChildren();
    let previousGroup;
    for (const item of results) {
      if (reading && !group && item.group !== previousGroup) {
        list.append(node('p', { class: 'list-group' }, item.group));
        previousGroup = item.group;
      }
      const label = reading ? [item.title, node('small', {}, item.author)] : item.name;
      list.append(link(page, label, item.id, {
        class: 'list-link', 'aria-current': current.id === item.id ? 'page' : null,
      }));
    }
    if (!results.length) list.append(node('p', { class: 'empty', role: 'status' }, '没有找到匹配的内容。'));
  };
  input.addEventListener('input', update);
  filter?.addEventListener('change', update);
  update();
  const layout = node('div', { class: 'layout' }, node('aside', { class: 'sidebar panel' },
    node('label', { for: input.id }, reading ? '检索篇目' : '检索' + categories[page]), input,
    ...(filter ? [filter] : []), list), article(current));
  requestAnimationFrame(() => {
    const selected = list.querySelector('[aria-current]');
    if (selected) list.scrollTop = Math.max(0, selected.offsetTop - list.offsetTop - 54);
  });
  return layout;
}

function head(title, meta, hint = '') {
  return node('div', { class: 'article-head' }, node('h2', {}, title), node('p', { class: 'meta' }, meta),
    ...(hint ? [node('p', { class: 'hint' }, hint)] : []));
}

function highlight(id) {
  if (activeTerm === id) return;
  main.querySelectorAll('.term.is-active').forEach(element => element.classList.remove('is-active'));
  if (id) main.querySelectorAll(`[data-term="${id}"]`).forEach(element => element.classList.add('is-active'));
  activeTerm = id;
}

function termRanges(text, terms, side) {
  const occupied = [];
  const ranges = [];
  const keys = side === 'original' ? 'term' : 'equivalent';
  // Longer phrases take precedence. Repeated characters can retain separate targets in other rows.
  for (const term of [...terms].sort((a, b) => b[keys].length - a[keys].length)) {
    const value = term[keys];
    let start = text.indexOf(value);
    while (start >= 0 && occupied.some(([from, to]) => start < to && start + value.length > from)) {
      start = text.indexOf(value, start + 1);
    }
    if (start < 0) continue;
    occupied.push([start, start + value.length]);
    ranges.push({ start, end: start + value.length, term });
  }
  return ranges.sort((a, b) => a.start - b.start);
}

function alignedText(row, side, passage) {
  const paragraph = node('p', { class: side });
  const text = row[side];
  const opposite = side === 'original' ? 'translation' : 'original';
  const visible = new Set(termRanges(row[opposite], row.terms, opposite).map(range => range.term.id));
  let from = 0;
  for (const { start, end, term } of termRanges(text, row.terms, side)) {
    if (!visible.has(term.id)) continue;
    paragraph.append(text.slice(from, start));
    const token = node('button', { type: 'button', class: 'term', 'data-term': term.id,
      'aria-label': text.slice(start, end) + '，查看“' + term.term + '”的释义' }, text.slice(start, end));
    token.addEventListener('pointerenter', () => highlight(term.id));
    token.addEventListener('pointerleave', () => highlight(null));
    token.addEventListener('focus', () => highlight(term.id));
    token.addEventListener('blur', () => highlight(null));
    token.addEventListener('click', () => showGloss(passage, term, row));
    paragraph.append(token);
    from = end;
  }
  paragraph.append(text.slice(from));
  return paragraph;
}

function showGloss(passage, term, row) {
  const matched = knowledge.filter(item => item.name === term.term);
  const related = new Map();
  for (const other of passages) {
    for (const part of other.rows) {
      for (const link of part.terms) {
        if (link.term === term.term && link.definition !== term.definition) {
          if (!related.has(link.definition)) related.set(link.definition, other);
        }
      }
    }
  }
  const close = node('button', { type: 'button', class: 'close', 'aria-label': '关闭释义' }, '×');
  close.addEventListener('click', () => gloss.close());
  const content = [
    node('div', { class: 'dialog-head' }, node('h2', { id: 'gloss-title' }, term.term), close),
    node('p', { class: 'meta' }, '本处释义 · ' + passage.title),
    node('p', {}, term.definition),
  ];
  const short = row.original.split(/[。！？]/u).find(sentence => sentence.includes(term.term));
  if (short) content.push(node('p', { class: 'original' }, short));
  if (matched.length) {
    content.push(node('h3', {}, '词条的其他义项'));
    for (const item of matched) {
      const details = node('details', {}, node('summary', {}, categories[item.category] + ' · 查看义项'),
        node('ul', {}, item.senses.map(sense => node('li', {}, sense.label + '。' + sense.detail))),
        link(item.category, '打开完整词条', item.id));
      content.push(details);
    }
  }
  if (related.size) content.push(node('details', {}, node('summary', {}, '其他篇目的用法'),
    node('ul', {}, [...related].map(([definition, other]) => node('li', {}, definition + ' · ', link('reading', other.title, other.id))))));
  gloss.replaceChildren(...content);
  gloss.showModal();
}

function readingArticle(passage) {
  const body = node('article', { class: 'article panel' },
    head(passage.title, passage.author + ' · ' + passage.group, '悬停或聚焦有下划线的词语，原文和译文同步高亮。点击可查看释义。'),
    node('div', { class: 'reader-labels' }, node('span', {}, '原文'), node('span', {}, '译文')));
  for (const row of passage.rows) {
    body.append(node('div', { class: 'parallel' },
      alignedText(row, 'original', passage), alignedText(row, 'translation', passage)));
  }
  return body;
}

function exampleList(examples) {
  return node('ul', { class: 'examples' }, examples.map(example => node('li', {}, example.quote, ' ',
    node('cite', {}, '—— ', example.passageId ? link('reading', example.source, example.passageId) : example.source))));
}

function knowledgeArticle(entry) {
  const body = node('div', { class: 'knowledge-body' });
  for (const sense of entry.senses) {
    const parent = node('section', { class: 'sense' }, node('h3', {}, sense.label), node('p', {}, sense.detail));
    const defaultCount = entry.category === 'loans' ? 4 : sense.examples.length;
    if (sense.examples.length) parent.append(exampleList(sense.examples.slice(0, defaultCount)));
    if (sense.examples.length > defaultCount) parent.append(node('details', {},
      node('summary', {}, `查看全部 ${sense.examples.length} 例`), exampleList(sense.examples.slice(defaultCount))));
    body.append(parent);
  }
  return node('article', { class: 'article panel' },
    head(entry.name, categories[entry.category] + ' · ' + entry.senses.length + ' 项', entry.note), body);
}

function sourcePage() {
  const curriculum = 'https://www.pep.com.cn/xw/zt/rjwy/gzkb2020/202205/P020220517522412911080.pdf#page=62';
  return [
    heading('范围与出处', '篇目、版本及例句说明'),
    node('article', { class: 'panel sources' },
      node('h3', {}, '背诵主目录'),
      node('p', {}, '收录新高考常用的 60 篇（首），即必修文言文 10 篇、选择性必修文言文 10 篇和诗词曲 40 首。全国Ⅰ卷的开放性默写也可能采用其他符合情境的名句。'),
      node('p', {}, node('a', { href: curriculum }, '普通高中语文课程标准（2017 年版 2020 年修订）'), ' · ',
        node('a', { href: 'https://zh.wikisource.org/zh-hans/新高考过渡时期语文学科背诵篇目说明' }, '新高考过渡时期语文学科背诵篇目说明')),
      node('h3', {}, '词义与例句'),
      node('p', {}, '虚词和实词按高考常用复习目录组织。例句按义项列出，优先显示本站必背篇目中的出处。通假与古今字的认定有时随底本和教材版本而异，阅读与答题可结合所用教材。'),
      node('h3', {}, '许可证'),
      node('p', {}, '项目采用 ', node('a', { href: './LICENSE' }, 'AGPL-3.0'), '。古诗文原文本数据单独署名并沿用 ',
        node('a', { href: './data/corpus/LICENSE-CC-BY-SA-4.0' }, 'CC BY-SA 4.0'), '。',
        node('a', { href: 'https://github.com/clover-tree/gaokao-poetry/tree/5cef6a07cdb125e6adf7e3cb1ef08012c1f85240' }, 'Clover Yan 的 gaokao-poetry'))),
  ];
}

function checkboxSet(title, values) {
  return node('fieldset', {}, node('legend', {}, title), Object.entries(values).map(([id, label]) =>
    node('label', {}, node('input', { type: 'checkbox', name: title, value: id, checked: '' }), label)));
}

function setupPractice() {
  const chosenCategories = checkboxSet('复习内容', categories);
  const chosenTypes = checkboxSet('题型', questionTypes);
  const limit = node('input', { type: 'number', min: 1, max: 40, value: 10, required: '' });
  const available = node('output', { class: 'meta', 'aria-live': 'polite' });
  const scope = node('select', {}, node('option', { value: 'all' }, '全部必背篇目'),
    readingGroups.map(group => node('optgroup', { label: group },
      node('option', { value: group }, '全组 · ' + group),
      passages.filter(item => item.group === group).map(item => node('option', { value: item.id }, item.title)))));
  const start = node('button', { class: 'button', type: 'submit' }, '开始答题');
  const form = node('form', {}, chosenCategories, chosenTypes,
    node('label', {}, '必背篇目范围', scope), node('label', {}, '题目数量', limit), available,
    node('div', {}, start));
  const selected = field => [...field.querySelectorAll('input:checked')].map(input => input.value);
  const eligible = () => filterPool(pool, selected(chosenCategories), selected(chosenTypes), scope.value);
  function update() {
    const max = Math.min(100, eligible().length);
    limit.max = Math.max(1, max);
    if (Number(limit.value) > max && max > 0) limit.value = max;
    scope.disabled = !selected(chosenCategories).includes('reading');
    start.disabled = max === 0;
    available.value = max ? `可选 1–${max} 题。同一轮中题目不重复。` : '当前范围没有可用题目，请调整复习内容或题型。';
  }
  form.addEventListener('change', update);
  form.addEventListener('submit', event => {
    event.preventDefault();
    const questions = createSession(eligible(), pool, Number(limit.value));
    if (!questions.length) return;
    session = { questions, results: [], index: 0 };
    render(true);
  });
  update();
  return node('section', { class: 'practice panel' }, form);
}

function quiz() {
  const { questions, results, index } = session;
  if (index >= questions.length) return report();
  const question = questions[index];
  const result = results[index];
  const { type, prompt, options, source, answers } = question;
  const form = node('form');
  const status = node('p', { class: 'meta progress' }, `第 ${index + 1} / ${questions.length} 题 · ${categories[question.category]} · ${questionTypes[type]}`);
  const progress = node('progress', { max: questions.length, value: results.length, 'aria-label': '完成进度' });
  const legend = node('legend', {}, prompt);
  const field = node('fieldset', {}, legend);
  const choice = type === 'choice';
  const controls = choice ? options.map((option, i) => {
    const control = node('input', { name: 'option', type: 'radio', value: option, required: i === 0 ? '' : null });
    control.checked = option === result?.given[0];
    field.append(node('label', { class: 'option' }, control, option));
    return control;
  }) : answers.map((answer, i) => {
    const control = node('input', { type: 'text', required: '', spellcheck: 'false', autocomplete: 'off' });
    control.value = result?.given[i] || '';
    field.append(node('label', { class: 'fill' }, answers.length > 1 ? `第 ${i + 1} 空` : '填写原文', control));
    return control;
  });
  field.disabled = Boolean(result);
  form.append(field);
  if (!result) {
    form.append(node('div', {}, node('button', { type: 'submit', class: 'button' }, '提交答案')));
    form.addEventListener('submit', event => {
      event.preventDefault();
      const given = choice ? controls.filter(control => control.checked).map(control => control.value) : controls.map(control => control.value);
      results[index] = { question, given, correct: grade(question, given) };
      render();
      main.querySelector('.feedback').focus();
    });
  }
  const end = button('终止复习', () => {
    session = null;
    render(true);
    main.querySelector('.practice button[type="submit"]').focus({ preventScroll: true });
  }, true);
  end.classList.add('end-practice');
  const content = node('section', { class: 'practice panel' },
    node('div', { class: 'quiz-header' }, status, end), progress, form);
  if (result) {
    content.append(node('div', { class: result.correct ? 'feedback' : 'feedback wrong', tabindex: '-1', 'aria-live': 'polite' },
      node('strong', {}, result.correct ? '回答正确' : '回答有误'),
      node('p', {}, '参考答案：' + answers.join(' ／ ')),
      ...(question.explanation ? [node('p', {}, question.explanation)] : []),
      node('p', { class: 'meta' }, '出处：', question.passageId ? link('reading', source, question.passageId) : source)),
    node('div', { class: 'actions' }, button(index + 1 === questions.length ? '查看答题报告' : '下一题', () => {
      session.index += 1;
      render(true);
    })));
  }
  return content;
}

function report() {
  const { results } = session;
  const summary = makeReport(results);
  const missed = results.filter(result => !result.correct);
  function download() {
    const text = [`文言研习 · 答题报告`, `正确 ${summary.correct}/${summary.total}（${summary.percentage}%）`, '',
      ...summary.byCategory.map(group => `${group.label}  ${group.correct}/${group.total}`), '',
      ...results.map(({ question, given, correct }, i) =>
        `${i + 1}. ${correct ? '正确' : '有误'} · ${question.prompt}\n作答：${given.join(' ／ ')}\n参考答案：${question.answers.join(' ／ ')}\n出处：${question.source}\n`)].join('\n');
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    const anchor = node('a', { href: url, download: '文言研习答题报告.txt' });
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return node('section', { class: 'practice panel' }, node('h2', {}, '本次答题报告'),
    node('p', {}, `答对 ${summary.correct} / ${summary.total} 题 · 正确率 ${summary.percentage}%`),
    node('ul', {}, summary.byCategory.map(group => node('li', {}, `${group.label} · ${group.correct} / ${group.total}`))),
    missed.length ? node('details', { open: '' }, node('summary', {}, `查看错题（${missed.length}）`),
      node('ol', { class: 'report-list' }, missed.map(({ question, given }) => node('li', {},
        question.prompt, node('div', {}, '作答：' + given.join(' ／ ')),
        node('div', {}, '参考答案：' + question.answers.join(' ／ ')),
        node('small', {}, '出处：' + question.source)))))
      : node('p', {}, '本轮全部答对。'),
    node('div', { class: 'actions' }, button('下载报告', download), button('再练一轮', () => {
      session = null;
      render(true);
    }, true)));
}

function render(focus = false) {
  const { page, id } = route();
  if (gloss.open) gloss.close();
  activeTerm = null;
  nav.replaceChildren(...Object.entries(sections).map(([key, label]) =>
    link(key, label, null, { 'aria-current': page === key ? 'page' : null })));
  let content;
  if (page === 'sources') content = sourcePage();
  else if (page === 'practice') content = [heading('复习', '自选范围与题量，逐题核对答案。'), session ? quiz() : setupPractice()];
  else if (page === 'reading') content = [heading('必背篇目', `原文与译文对读 · ${passages.length} 篇（首）`, true),
    catalog(page, id, passages, readingArticle)];
  else {
    const entries = knowledge.filter(item => item.category === page);
    const subtitles = { particles: '按语法功能辨析常用文言虚词', words: '结合例句辨析一词多义',
      loans: '查找原文用字、所通字及出处', syntax: '判断、被动、倒装、省略与固定结构' };
    content = [heading(categories[page], `${subtitles[page]} · ${entries.length} 条`), catalog(page, id, entries, knowledgeArticle)];
  }
  document.title = (sections[page] || '范围与出处') + ' · 文言研习';
  main.replaceChildren(...content);
  if (focus) {
    main.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
}

async function fetchFile(path, json = false) {
  const response = await fetch(path);
  if (!response.ok) throw new Error('无法读取 ' + path);
  return json ? response.json() : response.text();
}

const [corpus, prose, verse, prompts, ...files] = await Promise.all([
  fetchFile('./data/corpus/passages.json', true), fetchFile('./data/reading/prose.txt'),
  fetchFile('./data/reading/verse.txt'), fetchFile('./data/reading/prompts.txt'),
  ...knowledgeGroups.map(key => fetchFile(`./data/knowledge/${key}.txt`)),
]).catch(error => {
  main.replaceChildren(node('p', { role: 'alert' }, '资料载入失败。请刷新页面后重试。'));
  throw error;
});

({ passages } = parseReading(corpus, [prose, verse]));
knowledge = knowledgeGroups.flatMap((group, index) => parseKnowledge(files[index], group, passages).entries);
pool = createPool(passages, knowledge, parsePrompts(prompts, passages));
window.addEventListener('hashchange', () => {
  if (location.hash === '#main') {
    main.focus();
    return;
  }
  render(true);
});
render();
