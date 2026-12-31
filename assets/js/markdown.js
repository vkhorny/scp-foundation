import { escapeHtml } from './utils.js';

/**
 * Безопасный рендерер ограниченного Markdown для текстов документов.
 *
 * Входные данные сначала экранируются, поэтому HTML и скрипты из архива
 * никогда не попадают на страницу как разметка. Поддерживается:
 *   ## / ### / #### — подзаголовки
 *   > цитата (несколько строк подряд)
 *   - пункт списка / 1. нумерованный список
 *   **жирный**, *курсив*, `код`
 *   пустая строка — разделитель абзацев
 */

export function renderInline(source) {
  const codeSpans = [];
  let output = escapeHtml(source);

  output = output.replace(/`([^`\n]+)`/g, (_, code) => {
    codeSpans.push(`<code>${code}</code>`);
    return `\u0000${codeSpans.length - 1}\u0000`;
  });

  output = output.replace(/\*\*([^*]+?)\*\*/g, '<strong>$1</strong>');
  output = output.replace(/(^|[^*])\*([^*\n]+?)\*(?!\*)/g, '$1<em>$2</em>');

  output = output.replace(/\u0000(\d+)\u0000/g, (_, index) => codeSpans[Number(index)]);
  return output;
}

const HEADING_PATTERN = /^(#{2,4})\s+(.+)$/;
const QUOTE_PATTERN = /^\s*>\s?/;
const UL_PATTERN = /^\s*[-*]\s+/;
const OL_PATTERN = /^\s*\d+[.)]\s+/;

function isBlockStart(line) {
  return HEADING_PATTERN.test(line)
    || QUOTE_PATTERN.test(line)
    || UL_PATTERN.test(line)
    || OL_PATTERN.test(line);
}

export function renderMarkdown(source) {
  if (!source || !String(source).trim()) return '';

  const lines = String(source).replace(/\r\n?/g, '\n').split('\n');
  const html = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];

    if (!line.trim()) {
      index += 1;
      continue;
    }

    const heading = line.match(HEADING_PATTERN);
    if (heading) {
      const level = Math.min(6, heading[1].length + 1);
      html.push(`<h${level}>${renderInline(heading[2].trim())}</h${level}>`);
      index += 1;
      continue;
    }

    if (QUOTE_PATTERN.test(line)) {
      const quoteLines = [];
      while (index < lines.length && QUOTE_PATTERN.test(lines[index])) {
        quoteLines.push(renderInline(lines[index].replace(QUOTE_PATTERN, '')));
        index += 1;
      }
      html.push(`<blockquote>${quoteLines.join('<br>')}</blockquote>`);
      continue;
    }

    if (UL_PATTERN.test(line)) {
      const items = [];
      while (index < lines.length && UL_PATTERN.test(lines[index])) {
        items.push(`<li>${renderInline(lines[index].replace(UL_PATTERN, ''))}</li>`);
        index += 1;
      }
      html.push(`<ul>${items.join('')}</ul>`);
      continue;
    }

    if (OL_PATTERN.test(line)) {
      const items = [];
      while (index < lines.length && OL_PATTERN.test(lines[index])) {
        items.push(`<li>${renderInline(lines[index].replace(OL_PATTERN, ''))}</li>`);
        index += 1;
      }
      html.push(`<ol>${items.join('')}</ol>`);
      continue;
    }

    const paragraphLines = [];
    while (index < lines.length && lines[index].trim() && !isBlockStart(lines[index])) {
      paragraphLines.push(renderInline(lines[index].trim()));
      index += 1;
    }
    if (paragraphLines.length) {
      html.push(`<p>${paragraphLines.join('<br>')}</p>`);
    }
  }

  return html.join('\n');
}
