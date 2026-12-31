import test from 'node:test';
import assert from 'node:assert/strict';

import {
  base64ToUtf8,
  clamp,
  countWords,
  debounce,
  declension,
  escapeHtml,
  extractDigits,
  formatDate,
  formatShortDate,
  getInitials,
  getReadingTime,
  makeSlug,
  normalizeNumber,
  pluralize,
  prefersReducedMotion,
  slugify,
  stripMarkdown,
  truncate,
  utf8ToBase64,
} from '../assets/js/utils.js';
import { NUMBER_PATTERN } from '../assets/js/utils.js';

test('escapeHtml экранирует спецсимволы HTML', () => {
  assert.equal(escapeHtml('<script>alert("x")</script> & \'y\''), '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;y&#39;');
  assert.equal(escapeHtml(null), '');
  assert.equal(escapeHtml(42), '42');
});

test('normalizeNumber приводит номер объекта к каноническому виду', () => {
  assert.equal(normalizeNumber('scp1420'), 'SCP-1420');
  assert.equal(normalizeNumber('  scp 1420 '), 'SCP-1420');
  assert.equal(normalizeNumber('SCP-1420-ru'), 'SCP-1420-RU');
  assert.equal(normalizeNumber('SCP—2088'), 'SCP-2088');
  assert.equal(normalizeNumber('SCP–12'), 'SCP-12');
  assert.equal(normalizeNumber(''), '');
});

test('NUMBER_PATTERN принимает только корректные номера', () => {
  assert.ok(NUMBER_PATTERN.test('SCP-1420'));
  assert.ok(NUMBER_PATTERN.test('SCP-1'));
  assert.ok(NUMBER_PATTERN.test('SCP-12345-RU'));
  assert.ok(!NUMBER_PATTERN.test('SCP-123456'));
  assert.ok(!NUMBER_PATTERN.test('SCP-12-TOOLONG'));
  assert.ok(!NUMBER_PATTERN.test('SCP-'));
  assert.ok(!NUMBER_PATTERN.test('1420'));
});

test('slugify транслитерирует кириллицу и чистит символы', () => {
  assert.equal(slugify('Тихий этаж'), 'tihiy-etazh');
  assert.equal(slugify('  Ёлка — № 1!  '), 'elka-no-1');
  assert.equal(slugify('SCP-1420'), 'scp-1420');
});

test('makeSlug использует номер объекта, если он корректен', () => {
  assert.equal(makeSlug('scp-1420', 'Тихий этаж'), 'scp-1420');
  assert.equal(makeSlug('SCP-1420-RU', 'Тихий этаж'), 'scp-1420-ru');
  assert.equal(makeSlug('не номер', 'Тихий этаж'), 'tihiy-etazh');
});

test('extractDigits возвращает первую группу цифр', () => {
  assert.equal(extractDigits('SCP-0880'), '0880');
  assert.equal(extractDigits('SCP-1420-RU'), '1420');
  assert.equal(extractDigits('нет цифр'), '');
});

test('stripMarkdown и countWords корректно работают с разметкой', () => {
  const source = '## Заголовок\n\nЭто **жирный** и *курсивный* текст со `кодом`.\n\n> Цитата\n\n- пункт первый\n- пункт второй';
  const plain = stripMarkdown(source);
  assert.equal(plain, 'Заголовок Это жирный и курсивный текст со кодом. Цитата пункт первый пункт второй');
  assert.equal(countWords('Привет, мир! Это тест.'), 4);
  assert.equal(countWords(''), 0);
});

test('getReadingTime возвращает минимум одну минуту', () => {
  assert.equal(getReadingTime({ description: 'короткий текст' }), 1);
  const longText = Array.from({ length: 400 }, () => 'слово').join(' ');
  assert.equal(getReadingTime({ description: longText }), 3);
});

test('formatDate и formatShortDate форматируют даты, пустые значения — прочерк', () => {
  const date = new Date(2026, 11, 21, 12, 0, 0);
  assert.match(formatDate(date), /21 декабря 2026/);
  assert.equal(formatShortDate(date), '21.12.2026');
  assert.equal(formatDate(''), '—');
  assert.equal(formatShortDate('не дата'), '—');
});

test('pluralize и declension согласуют русские слова', () => {
  assert.equal(pluralize(1, 'документ', 'документа', 'документов'), 'документ');
  assert.equal(pluralize(2, 'документ', 'документа', 'документов'), 'документа');
  assert.equal(pluralize(5, 'документ', 'документа', 'документов'), 'документов');
  assert.equal(pluralize(11, 'документ', 'документа', 'документов'), 'документов');
  assert.equal(pluralize(21, 'документ', 'документа', 'документов'), 'документ');
  assert.equal(pluralize(112, 'документ', 'документа', 'документов'), 'документов');
  assert.equal(declension(3, 'символ', 'символа', 'символов'), '3 символа');
});

test('utf8ToBase64 и base64ToUtf8 обратимы для кириллицы', () => {
  const text = 'Фонд SCP: объект «Тихий этаж» — SCP-1420. Protect! 🛡';
  const encoded = utf8ToBase64(text);
  assert.equal(base64ToUtf8(encoded), text);
  assert.equal(base64ToUtf8(encoded.replace(/(.{20})/g, '$1\n')), text);
});

test('truncate, clamp, getInitials и prefersReducedMotion', () => {
  assert.equal(truncate('коротко', 20), 'коротко');
  assert.equal(truncate('0123456789', 6), '01234…');
  assert.equal(clamp(15, 0, 10), 10);
  assert.equal(clamp(-5, 0, 10), 0);
  assert.equal(clamp(5, 0, 10), 5);
  assert.equal(getInitials('Николай Соколов'), 'НС');
  assert.equal(getInitials('scp'), 'SC');
  assert.equal(getInitials(''), 'SC');
  assert.equal(prefersReducedMotion(), false);
});

test('debounce откладывает вызов и использует последние аргументы', async () => {
  const calls = [];
  const fn = debounce((value) => calls.push(value), 20);
  fn('a');
  fn('b');
  fn('c');
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.deepEqual(calls, ['c']);
});
