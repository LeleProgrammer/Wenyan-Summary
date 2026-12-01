export const categories = {
  reading: '必背篇目',
  particles: '虚词',
  words: '实词',
  loans: '通假',
  syntax: '句式',
};
export const readingGroups = ['必修文言文', '选择性必修文言文', '诗词曲'];
export const knowledgeGroups = Object.keys(categories).slice(1);
export const questionTypes = {
  choice: '单选题',
  next: '接下句',
  previous: '接上句',
  context: '理解性默写',
};

export function normalize(value) {
  return value.normalize('NFC').replace(/[\p{P}\p{White_Space}]/gu, '');
}

function lines(text) {
  return text.split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith('//'));
}

export function parseReading(passageList, files) {
  const byId = new Map(passageList.map(passage => [String(passage.id), { ...passage, rows: [] }]));
  const issues = [];
  for (const file of files) {
    let passage;
    let from = 0;
    const addOriginal = end => {
      if (passage?.rows.length) passage.rows.at(-1).original = passage.content.slice(from, end);
    };
    for (const line of lines(file)) {
      if (line.startsWith('# ')) {
        addOriginal(passage?.content.length);
        passage = byId.get(line.slice(2));
        if (!passage || passage.rows.length) throw new Error('篇目编号重复或无效：' + line);
        from = 0;
        continue;
      }
      const [anchor, translation, notes = '', extra] = line.split('|');
      if (!passage || !anchor || !translation || extra) throw new Error('译注格式错误：' + line);
      const start = passage.content.indexOf(anchor, passage.rows.length ? from + 1 : 0);
      if (start < 0 || (!passage.rows.length && start !== 0)) {
        throw new Error(`第 ${passage.id} 篇找不到译文分段：${anchor}`);
      }
      addOriginal(start);
      from = start;
      const terms = notes.split(';').filter(Boolean).map((record, index) => {
        const [term, pair] = record.split('=');
        const [equivalent, definition = equivalent] = (pair || '').split('~');
        return { id: `${passage.id}-${passage.rows.length}-${index}`, term, equivalent, definition };
      });
      passage.rows.push({ original: '', translation, terms });
    }
    addOriginal(passage?.content.length);
  }
  for (const passage of byId.values()) {
    if (!passage.rows.length) issues.push(`${passage.title} 缺少译文`);
    for (const row of passage.rows) {
      const seen = new Set();
      row.terms = row.terms.filter(link => {
        if (!link.term || !row.original.includes(link.term) || !link.equivalent || !row.translation.includes(link.equivalent) || seen.has(link.term)) {
          issues.push(`${passage.id} ${passage.title} ${link.term} → ${link.equivalent}`);
          return false;
        }
        seen.add(link.term);
        return true;
      });
    }
  }
  return { passages: [...byId.values()], issues };
}

export function parseKnowledge(text, category, passages) {
  const lessonText = passages.map(passage => [normalize(passage.content), passage.title, passage.id]);
  const titles = new Set(lessonText.map(([, title]) => title));
  const entries = [];
  const issues = [];
  let entry;
  for (const line of lines(text)) {
    if (line.startsWith('# ')) {
      const [name, note = ''] = line.slice(2).split('|');
      entry = { id: `${category}-${entries.length + 1}`, name, note, category, senses: [] };
      entries.push(entry);
      continue;
    }
    const [label, detail, ...examples] = line.split('|');
    if (!entry || !label || !detail) throw new Error('知识条目格式错误：' + line);
    const seenExamples = new Set();
    entry.senses.push({
      label, detail,
      examples: examples.filter(Boolean).map(example => {
        const [quote, source] = example.split('@');
        const match = lessonText.find(([content, title]) => (!source || title === source) && content.includes(normalize(quote)));
        if ((!source || titles.has(source)) && !match) {
          issues.push(`${category} ${entry.name} / ${label}：${quote}`);
          return null;
        }
        const key = normalize(quote);
        if (seenExamples.has(key)) return null;
        seenExamples.add(key);
        return { quote, source: source || match[1], passageId: match?.[2] };
      }).filter(Boolean).sort((a, b) => Number(Boolean(b.passageId)) - Number(Boolean(a.passageId))),
    });
  }
  return { entries, issues };
}

export function parsePrompts(text, passages) {
  return lines(text).map((line, index) => {
    const [id, prompt, ...answers] = line.split('|');
    const passage = passages.find(item => item.id === Number(id));
    if (!passage || !prompt || !answers.length || answers.some(answer => !normalize(answer) || !normalize(passage.content).includes(normalize(answer)))) {
      throw new Error(`理解性默写第 ${index + 1} 行答案无法在选段中定位：${line}`);
    }
    return { id: `context-${index}`, category: 'reading', type: 'context', ...readingMeta(passage), prompt, answers };
  });
}

function readingMeta(passage) {
  return { source: passage.title, group: passage.group, passageId: passage.id };
}

export function shuffle(values, random = Math.random) {
  const result = [...values];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function clauses(original) {
  return original.replace(/（《[^》]+》）|【[^】]+】/gu, '')
    .split(/[。！？；，：]/u)
    .map(piece => piece.replace(/^[“”‘’\s]+|[“”‘’\s]+$/gu, ''))
    .filter(piece => normalize(piece).length >= 3 && !/(?:曰|云|谓)$/u.test(piece));
}

export function createPool(passages, knowledge, contexts) {
  const pool = [...contexts];
  const used = new Set();
  for (const passage of passages) {
    const meta = { category: 'reading', ...readingMeta(passage) };
    const counts = new Map();
    for (const part of clauses(passage.content).map(normalize)) counts.set(part, (counts.get(part) || 0) + 1);
    const title = passage.title.replace(/^《([^》]+)》/u, '〈$1〉');
    for (const [rowIndex, row] of passage.rows.entries()) {
      for (const term of row.terms) {
        const sentence = row.original.split(/[。！？]/u).find(fragment => fragment.includes(term.term)) || row.original;
        pool.push({
          ...meta, id: `reading-${term.id}`, type: 'choice',
          prompt: `《${title}》“${sentence.trim()}”中的“${term.term}”作何解释？`,
          answers: [term.definition], term: term.term,
        });
      }
      for (const sentence of row.original.replace(/（《[^》]+》）/gu, '').split(/[。！？；]/u)) {
        const fragments = clauses(sentence);
        for (let i = 1; i < fragments.length; i += 1) {
          const pair = fragments.slice(i - 1, i + 1);
          for (const [type, given, answer] of [
            ['next', pair[0], pair[1]], ['previous', pair[1], pair[0]],
          ]) {
            const key = [passage.id, type, normalize(given)].join('/');
            if (used.has(key) || counts.get(normalize(given)) !== 1) continue;
            used.add(key);
            pool.push({
              ...meta, id: `${type}-${passage.id}-${rowIndex}-${pool.length}`, type,
              prompt: `《${title}》中，接在“${given}”${type === 'next' ? '之后' : '之前'}的分句是？`,
              answers: [answer],
            });
          }
        }
      }
    }
  }
  for (const item of knowledge) {
    for (const [i, sense] of item.senses.entries()) {
      for (const [j, example] of sense.examples.entries()) {
        const answer = item.category === 'loans' ? sense.label : item.category === 'syntax' ? item.name : sense.label;
        const competitors = item.senses.filter(a => a.label !== sense.label);
        const prompt = item.category === 'syntax' ? `“${example.quote}”主要体现了下列哪类句式？`
          : item.category === 'loans' ? `“${example.quote}”中的“${item.name}”通哪个字？`
            : `“${example.quote}”中的“${item.name}”在这里表示什么？`;
        pool.push({
          category: item.category, type: 'choice', id: `${item.id}-${i}-${j}`,
          prompt, answers: [answer], explanation: sense.detail, preferred: competitors.map(a => a.label),
          source: example.source, passageId: example.passageId, term: item.name,
        });
      }
    }
  }
  return pool;
}

export function filterPool(pool, categories, types, scope = 'all') {
  return pool.filter(item => categories.includes(item.category) && types.includes(item.type)
    && (item.category !== 'reading' || scope === 'all' || item.group === scope || String(item.passageId) === scope));
}

export function createSession(pool, all, count, random = Math.random) {
  const featured = pool.length >= count
    ? shuffle([...new Set(pool.map(question => `${question.category}/${question.type}`))], random)
      .map(key => shuffle(pool.filter(question => `${question.category}/${question.type}` === key), random)[0])
    : [];
  const selected = featured.slice(0, count);
  const selectedIds = new Set(selected.map(question => question.id));
  selected.push(...shuffle(pool.filter(question => !selectedIds.has(question.id)), random).slice(0, count - selected.length));

  return shuffle(selected, random).map(question => {
    if (question.type !== 'choice') return question;
    const [answer] = question.answers;
    const candidates = all.filter(item => item.type === 'choice' && item.category === question.category);
    // Prefer other senses of this entry, then select distractors from other entries.
    const sameTerm = candidates.filter(item => item.term && item.term === question.term).map(item => item.answers[0]);
    const group = candidates.filter(item => item.term !== question.term || !question.term).map(item => item.answers[0]);
    const spellings = new Set([normalize(answer)]);
    const alternatives = [...(question.preferred || []), ...shuffle(group, random).filter(value => !sameTerm.includes(value))]
      .filter(value => {
        const spelling = normalize(value);
        if (spellings.has(spelling)) return false;
        spellings.add(spelling);
        return true;
      });
    return { ...question, options: shuffle([answer, ...alternatives.slice(0, 3)], random) };
  });
}

export function grade(question, given) {
  if (question.type === 'choice') return given[0] === question.answers[0];
  return given.length === question.answers.length
    && question.answers.every((answer, index) => normalize(answer) === normalize(given[index]));
}

export function makeReport(results) {
  const correct = results.filter(result => result.correct).length;
  return {
    correct, total: results.length, percentage: Math.round(100 * correct / (results.length || 1)),
    byCategory: Object.keys(categories).map(category => {
      const items = results.filter(result => result.question.category === category);
      return { label: categories[category], total: items.length, correct: items.filter(item => item.correct).length };
    }).filter(item => item.total),
  };
}
