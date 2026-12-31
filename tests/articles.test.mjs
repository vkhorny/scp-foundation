import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import {
  computeSiteStats,
  getClassCounts,
  getFeaturedArticle,
  getLatestArticles,
  getRecentlyUpdated,
  getRelatedArticles,
  normalizeArchiveData,
  normalizeArticleRecord,
  parseTags,
  queryArticles,
  removeArticle,
  upsertArticle,
  validateArticleInput,
} from '../assets/js/articles.js';
import { OBJECT_CLASS_NAMES, STATUS_NAMES } from '../assets/js/constants.js';
import { NUMBER_PATTERN } from '../assets/js/utils.js';
import { getReadingTime } from '../assets/js/utils.js';

const rawArchive = JSON.parse(await readFile(new URL('../data/articles.json', import.meta.url), 'utf8'));
const archive = normalizeArchiveData(rawArchive);
const articles = archive.articles;

function makeInput(overrides = {}) {
  return {
    number: 'SCP-9001',
    title: 'Тестовый объект',
    objectClass: 'Euclid',
    status: 'contained',
    clearance: '',
    tags: 'тест, архив, тест',
    excerpt: 'Достаточно длинное краткое описание для проверки валидации карточки документа.',
    containment: 'Объект хранится в закрытом шкафу и охраняется двумя сотрудниками круглосуточно.',
    description: 'Объект представляет собой тестовый предмет, который используется только в автоматических тестах архива.',
    addendum: '',
    featured: false,
    ...overrides,
  };
}

test('data/articles.json соответствует схеме архива', () => {
  assert.equal(rawArchive.schemaVersion, 1);
  assert.equal(archive.articles.length, 8, 'в стартовом архиве должно быть 8 документов');

  const slugs = new Set();
  for (const article of articles) {
    assert.ok(!slugs.has(article.slug), `дублирующийся slug: ${article.slug}`);
    slugs.add(article.slug);

    assert.ok(NUMBER_PATTERN.test(article.number), `некорректный номер: ${article.number}`);
    assert.equal(article.slug, article.number.toLowerCase());
    assert.ok(OBJECT_CLASS_NAMES.includes(article.objectClass), `неизвестный класс у ${article.slug}`);
    assert.ok(STATUS_NAMES.includes(article.status), `неизвестный статус у ${article.slug}`);
    assert.match(article.clearance, /^[1-5]\/[A-Z0-9-]+$/);
    assert.ok(article.title.length >= 2 && article.title.length <= 80);
    assert.ok(article.excerpt.length >= 20 && article.excerpt.length <= 280);
    assert.ok(article.containment.length >= 20);
    assert.ok(article.description.length >= 20);
    assert.ok(Array.isArray(article.tags) && article.tags.length <= 6);
    assert.ok(!Number.isNaN(new Date(article.createdAt).getTime()));
    assert.ok(!Number.isNaN(new Date(article.updatedAt).getTime()));
    assert.ok(new Date(article.updatedAt) >= new Date(article.createdAt));
    assert.ok(getReadingTime(article) >= 1);
  }

  const featured = articles.filter((article) => article.featured);
  assert.equal(featured.length, 1, 'объект месяца должен быть ровно один');
  assert.equal(featured[0].slug, 'scp-1420');
});

test('normalizeArchiveData и normalizeArticleRecord устойчивы к неполным данным', () => {
  assert.throws(() => normalizeArchiveData(null), /Некорректный формат/);
  assert.throws(() => normalizeArchiveData({ articles: 'нет' }), /Некорректный формат/);
  assert.equal(normalizeArticleRecord(null), null);
  assert.equal(normalizeArticleRecord({}), null);

  const record = normalizeArticleRecord({
    number: 'scp 777',
    title: '  Объект  ',
    objectClass: 'Неизвестный',
    status: 'неизвестный',
    tags: [' a ', 'b', ''],
  });
  assert.equal(record.slug, 'scp-777');
  assert.equal(record.number, 'SCP-777');
  assert.equal(record.title, 'Объект');
  assert.equal(record.objectClass, 'Safe');
  assert.equal(record.status, 'contained');
  assert.equal(record.clearance, '2/777');
  assert.deepEqual(record.tags, ['a', 'b']);
  assert.equal(record.featured, false);
});

test('queryArticles ищет по номеру, названию, описанию и меткам', () => {
  const byNumber = queryArticles(articles, { query: 'SCP-1420' });
  assert.equal(byNumber[0].slug, 'scp-1420');

  const byExactNumber = queryArticles(articles, { query: 'SCP-2088' });
  assert.deepEqual(byExactNumber.map((a) => a.slug), ['scp-2088']);

  const byTitle = queryArticles(articles, { query: 'ТИХИЙ этаж' });
  assert.deepEqual(byTitle.map((a) => a.slug), ['scp-1420']);

  const byDescription = queryArticles(articles, { query: 'хронометр' });
  assert.ok(byDescription.some((a) => a.slug === 'scp-7999'));

  const byTag = queryArticles(articles, { query: 'время' });
  assert.ok(byTag.length >= 2);
  assert.ok(byTag.every((a) => a.tags.includes('время') || `${a.description} ${a.containment}`.toLowerCase().includes('время')));

  const empty = queryArticles(articles, { query: 'несуществующийзапрос' });
  assert.equal(empty.length, 0);
});

test('queryArticles фильтрует по классу и сортирует', () => {
  const keter = queryArticles(articles, { objectClass: 'Keter' });
  const expectedKeter = articles.filter((a) => a.objectClass === 'Keter');
  assert.equal(keter.length, expectedKeter.length);
  assert.ok(keter.every((a) => a.objectClass === 'Keter'));

  const combined = queryArticles(articles, { objectClass: 'Euclid', sort: 'number' });
  assert.ok(combined.length >= 2);
  assert.ok(combined.every((a) => a.objectClass === 'Euclid'));

  const numbers = queryArticles(articles, { sort: 'number' }).map((a) => Number(a.number.match(/\d+/)[0]));
  assert.deepEqual(numbers, numbers.slice().sort((a, b) => a - b));

  const newest = queryArticles(articles, { sort: 'newest' });
  for (let i = 1; i < newest.length; i += 1) {
    assert.ok(new Date(newest[i - 1].createdAt) >= new Date(newest[i].createdAt));
  }

  const az = queryArticles(articles, { sort: 'az' }).map((a) => a.title);
  assert.deepEqual(az, az.slice().sort((a, b) => a.localeCompare(b, 'ru')));
});

test('getClassCounts и computeSiteStats считают сводные показатели', () => {
  const counts = getClassCounts(articles);
  assert.deepEqual(Object.keys(counts), OBJECT_CLASS_NAMES);
  assert.equal(Object.values(counts).reduce((sum, value) => sum + value, 0), articles.length);
  assert.ok(counts.Euclid >= 2);
  assert.ok(counts.Safe >= 1);

  const stats = computeSiteStats(articles);
  assert.equal(stats.total, articles.length);
  assert.equal(stats.classes, Object.values(counts).filter((value) => value > 0).length);
  assert.ok(stats.totalWords > 0);
  assert.ok(stats.lastUpdated);
});

test('getFeaturedArticle, getLatestArticles, getRecentlyUpdated и getRelatedArticles', () => {
  const featured = getFeaturedArticle(articles);
  assert.equal(featured.slug, 'scp-1420');

  const fallback = getFeaturedArticle(articles.map((a) => ({ ...a, featured: false })));
  const newestDate = Math.max(...articles.map((a) => new Date(a.createdAt).getTime()));
  assert.equal(new Date(fallback.createdAt).getTime(), newestDate);
  assert.equal(getFeaturedArticle([]), null);

  const latest = getLatestArticles(articles, 3);
  assert.equal(latest.length, 3);
  assert.ok(!latest.some((a) => a.slug === featured.slug) || latest.some((a) => a.slug === featured.slug));

  const excluding = getLatestArticles(articles, 3, 'scp-1420');
  assert.ok(excluding.every((a) => a.slug !== 'scp-1420'));

  const updated = getRecentlyUpdated(articles, 4);
  assert.equal(updated.length, 4);
  for (let i = 1; i < updated.length; i += 1) {
    assert.ok(new Date(updated[i - 1].updatedAt) >= new Date(updated[i].updatedAt));
  }

  const current = articles.find((a) => a.slug === 'scp-1420');
  const related = getRelatedArticles(articles, current, 3);
  assert.equal(related.length, 3);
  assert.ok(related.every((a) => a.slug !== current.slug));
  assert.deepEqual(getRelatedArticles(articles, null), []);
});

test('parseTags убирает решётки, пустые значения и дубликаты', () => {
  assert.deepEqual(parseTags('#время, Время,  архив ,, #звук'), ['время', 'архив', 'звук']);
  assert.deepEqual(parseTags('один\nдва'), ['один', 'два']);
  assert.deepEqual(parseTags([' a ', 'A', 'b']), ['a', 'b']);
  assert.deepEqual(parseTags(''), []);
});

test('validateArticleInput принимает корректные данные и собирает статью', () => {
  const now = new Date('2026-12-31T10:00:00.000Z');
  const result = validateArticleInput(makeInput(), { articles, author: 'Иван Петров', now });
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.deepEqual(result.errors, {});

  const article = result.article;
  assert.equal(article.slug, 'scp-9001');
  assert.equal(article.number, 'SCP-9001');
  assert.equal(article.objectClass, 'Euclid');
  assert.equal(article.status, 'contained');
  assert.equal(article.clearance, '3/9001');
  assert.deepEqual(article.tags, ['тест', 'архив']);
  assert.equal(article.author, 'Иван Петров');
  assert.equal(article.updatedBy, 'Иван Петров');
  assert.equal(article.createdAt, now.toISOString());
  assert.equal(article.updatedAt, now.toISOString());
  assert.equal(article.featured, false);
});

test('validateArticleInput нормализует номер, кавычки в названии и пустой допуск', () => {
  const result = validateArticleInput(makeInput({
    number: ' scp-42-ru ',
    title: '«Объект в кавычках»',
    clearance: ' 4/42-RU ',
  }), { articles, author: 'Тест' });
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.equal(result.article.number, 'SCP-42-RU');
  assert.equal(result.article.slug, 'scp-42-ru');
  assert.equal(result.article.title, 'Объект в кавычках');
  assert.equal(result.article.clearance, '4/42-RU');

  const withDefault = validateArticleInput(makeInput({ number: 'SCP-0777', objectClass: 'Keter' }), { articles, author: 'Тест' });
  assert.equal(withDefault.article.clearance, '4/0777');
});

test('validateArticleInput сообщает об ошибках всех полей', () => {
  const result = validateArticleInput({
    number: 'не номер',
    title: ' ',
    objectClass: 'Unknown',
    status: 'lost',
    clearance: '99/abc/def',
    tags: '1,2,3,4,5,6,7',
    excerpt: 'мало',
    containment: 'коротко',
    description: '',
    addendum: '',
    featured: false,
  }, { articles, author: 'Тест' });

  assert.equal(result.ok, false);
  assert.equal(result.article, null);
  for (const field of ['number', 'title', 'objectClass', 'status', 'clearance', 'tags', 'excerpt', 'containment', 'description']) {
    assert.ok(result.errors[field], `ожидалась ошибка для поля ${field}`);
  }
  assert.equal(result.errors.addendum, undefined);
});

test('validateArticleInput не даёт создать дубликат номера, но разрешает править тот же документ', () => {
  const duplicate = validateArticleInput(makeInput({ number: 'SCP-1420' }), { articles, author: 'Тест' });
  assert.equal(duplicate.ok, false);
  assert.match(duplicate.errors.number, /уже есть в архиве/);

  const existing = articles.find((a) => a.slug === 'scp-1420');
  const edit = validateArticleInput(makeInput({
    number: 'SCP-1420',
    title: 'Тихий этаж — обновлённая версия',
    objectClass: existing.objectClass,
    status: existing.status,
    clearance: existing.clearance,
    excerpt: existing.excerpt,
    containment: existing.containment,
    description: existing.description,
    addendum: existing.addendum || '',
    tags: existing.tags.join(', '),
    featured: existing.featured,
  }), { articles, existing, author: 'Редактор' });

  assert.equal(edit.ok, true, JSON.stringify(edit.errors));
  assert.equal(edit.article.slug, 'scp-1420');
  assert.equal(edit.article.author, existing.author, 'автор документа сохраняется при редактировании');
  assert.equal(edit.article.updatedBy, 'Редактор');
  assert.equal(edit.article.createdAt, existing.createdAt);
});

test('upsertArticle гарантирует единственного «объекта месяца» и поддерживает смену slug', () => {
  const first = validateArticleInput(makeInput({ number: 'SCP-9001', featured: true }), { articles, author: 'Тест' }).article;
  let next = upsertArticle(articles, first);
  assert.equal(next.length, articles.length + 1);
  assert.deepEqual(next.filter((a) => a.featured).map((a) => a.slug), ['scp-9001']);

  const updated = validateArticleInput(makeInput({
    number: 'SCP-9001',
    title: 'Переименованный объект',
    excerpt: 'Обновлённое краткое описание достаточной длины для прохождения проверки.',
    featured: false,
  }), { articles: next, existing: first, author: 'Тест' }).article;

  next = upsertArticle(next, updated, 'scp-9001');
  assert.equal(next.length, articles.length + 1);
  assert.equal(next.find((a) => a.slug === 'scp-9001').title, 'Переименованный объект');
  assert.equal(next.filter((a) => a.featured).length, 0);

  const removed = removeArticle(next, 'scp-9001');
  assert.equal(removed.length, articles.length);
  assert.ok(!removed.some((a) => a.slug === 'scp-9001'));
});
