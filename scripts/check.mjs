import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  parseReading, parseKnowledge, parsePrompts, knowledgeGroups, normalize,
  createPool, createSession, filterPool, questionTypes, grade, makeReport,
} from '../study.mjs';

const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8');
const corpus = JSON.parse(await read('data/corpus/passages.json'));
const { passages, issues } = parseReading(corpus, await Promise.all(['prose', 'verse'].map(file => read(`data/reading/${file}.txt`))));
assert.equal(passages.length, 60);
assert.equal(new Set(passages.map(item => item.title)).size, 60);
assert.deepEqual([10, 10, 40], [...new Set(passages.map(item => item.group))].map(group => passages.filter(item => item.group === group).length));
for (const passage of passages) {
  assert.equal(passage.rows.map(row => row.original).join(''), passage.content);
  assert(passage.rows.every(row => row.terms.length), `缺少分段注释：${passage.title}`);
}
const knowledge = [];
for (const category of knowledgeGroups) {
  const { entries, issues: missing } = parseKnowledge(await read(`data/knowledge/${category}.txt`), category, passages);
  issues.push(...missing);
  knowledge.push(...entries);
  assert(new Set(entries.map(item => item.name)).size === entries.length, `重复词条：${category}`);
  assert(entries.every(item => item.senses.length && item.senses.every(sense => sense.examples.length)), `缺例句：${category}`);
  const examples = entries.flatMap(item => item.senses).flatMap(sense => sense.examples);
  if (category === 'words' || category === 'particles') assert(examples.length >= entries.length);
  console.log(category, entries.length, '条', examples.length, '例');
}
assert.equal(knowledge.filter(item => item.category === 'particles').length, 18);
assert.equal(knowledge.filter(item => item.category === 'words').length, 120);
assert.deepEqual(issues, []);
const contexts = parsePrompts(await read('data/reading/prompts.txt'), passages);
assert.equal(new Set(contexts.map(item => item.passageId)).size, 60);
const pool = createPool(passages, knowledge, contexts);
assert.equal(new Set(pool.map(item => item.id)).size, pool.length);
const scoped = filterPool(pool, ['reading', 'particles'], Object.keys(questionTypes), '2');
assert(scoped.some(item => item.category === 'reading'));
assert(scoped.every(item => item.category === 'particles' || item.passageId === 2));
let seed = 113;
const sample = createSession(pool, pool, 100, () => {
  seed = (seed * 48271) % 2147483647;
  return seed / 2147483647;
});
assert.equal(sample.length, 100);
assert.equal(new Set(sample.map(item => item.id)).size, 100);
assert.equal(new Set(sample.map(item => item.type)).size, 4);
assert.equal(new Set(sample.map(item => item.category)).size, 5);
for (const item of sample) {
  assert(grade(item, item.answers));
  if (item.type === 'choice') {
    assert.equal(item.options.length, 4, item.prompt);
    assert.equal(new Set(item.options.map(normalize)).size, 4, item.prompt);
  } else {
    assert(grade(item, item.answers.map(value => '“' + value + '。”')));
    assert(!grade(item, item.answers.map(value => value + '错')));
  }
}
assert.equal(makeReport(sample.map(question => ({ question, correct: true }))).percentage, 100);
console.log(passages.length, '篇', passages.reduce((sum, item) => sum + item.rows.length, 0), '段',
  passages.reduce((sum, item) => sum + item.rows.flatMap(row => row.terms).length, 0), '条对照词语', pool.length, '道题');
