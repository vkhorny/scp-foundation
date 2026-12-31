import test from 'node:test';
import assert from 'node:assert/strict';

import { renderInline, renderMarkdown } from '../assets/js/markdown.js';

test('renderInline поддерживает жирный, курсив и код', () => {
  assert.equal(renderInline('Это **жирный** текст'), 'Это <strong>жирный</strong> текст');
  assert.equal(renderInline('Это *курсив* текст'), 'Это <em>курсив</em> текст');
  assert.equal(renderInline('Код: `const a = 1 * 2;`'), 'Код: <code>const a = 1 * 2;</code>');
  assert.equal(renderInline('**жирный** и *курсив*'), '<strong>жирный</strong> и <em>курсив</em>');
});

test('renderInline экранирует HTML и не пропускает инъекции', () => {
  const output = renderInline('<img src=x onerror=alert(1)> **ok**');
  assert.ok(!output.includes('<img'));
  assert.ok(output.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(output.includes('<strong>ok</strong>'));
});

test('renderMarkdown экранирует script и опасные ссылки', () => {
  const output = renderMarkdown('<script>alert("xss")</script>\n\n[клик](javascript:alert(1))');
  assert.ok(!output.includes('<script'));
  assert.ok(output.includes('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'));
  assert.ok(!output.includes('<a '));
  assert.ok(output.includes('[клик](javascript:alert(1))'));
});

test('renderMarkdown разбирает заголовки, цитаты, списки и абзацы', () => {
  const source = [
    '## Дополнение 1420-А',
    '',
    'Первый абзац.',
    'Продолжение абзаца.',
    '',
    '> Первая строка цитаты',
    '> Вторая строка цитаты',
    '',
    '- пункт один',
    '- пункт два',
    '',
    '1. шаг первый',
    '2. шаг второй',
    '',
    'Финальный абзац.',
  ].join('\n');

  const html = renderMarkdown(source);
  assert.ok(html.includes('<h3>Дополнение 1420-А</h3>'));
  assert.ok(html.includes('<p>Первый абзац.<br>Продолжение абзаца.</p>'));
  assert.ok(html.includes('<blockquote>Первая строка цитаты<br>Вторая строка цитаты</blockquote>'));
  assert.ok(html.includes('<ul><li>пункт один</li><li>пункт два</li></ul>'));
  assert.ok(html.includes('<ol><li>шаг первый</li><li>шаг второй</li></ol>'));
  assert.ok(html.includes('<p>Финальный абзац.</p>'));
});

test('renderMarkdown возвращает пустую строку для пустого ввода', () => {
  assert.equal(renderMarkdown(''), '');
  assert.equal(renderMarkdown('   \n  '), '');
  assert.equal(renderMarkdown(null), '');
});
