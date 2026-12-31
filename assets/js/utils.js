/**
 * Общие утилиты без зависимостей от DOM.
 * Модуль подходит и для браузера, и для юнит-тестов в Node.js.
 */

const HTML_ESCAPES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => HTML_ESCAPES[char]);
}

const TRANSLIT = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z',
  и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
  с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch',
  ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};

/**
 * Транслитерация в URL-безопасный slug. Для статей фонда обычно используется
 * slug = номер объекта в нижнем регистре (например, scp-1420).
 */
export function slugify(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .split('')
    .map((char) => (char in TRANSLIT ? TRANSLIT[char] : char))
    .join('')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');
}

/**
 * Приводит номер объекта к каноническому виду: SCP-1420, SCP-1420-RU.
 * Заменяет кириллические С, Р, П на латинские аналоги и убирает пробелы.
 */
export function normalizeNumber(value) {
  return String(value ?? '')
    .trim()
    .toUpperCase()
    .replace(/[СC]/g, 'C')
    .replace(/[РP]/g, 'P')
    .replace(/\s+/g, '')
    .replace(/^SCP(\d)/, 'SCP-$1')
    .replace(/^SCP[—–-]+/, 'SCP-');
}

export const NUMBER_PATTERN = /^SCP-\d{1,5}(?:-[A-Z0-9]{1,4})?$/;

export function makeSlug(number, title = '') {
  const normalized = normalizeNumber(number);
  if (NUMBER_PATTERN.test(normalized)) {
    return normalized.toLowerCase();
  }
  return slugify(title || normalized);
}

export function extractDigits(number) {
  return String(number ?? '').match(/\d+/)?.[0] || '';
}

/**
 * Убирает markdown-разметку для кратких выжимок и мета-описаний.
 */
export function stripMarkdown(value) {
  return String(value ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/^#{2,4}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*[-*]\s+/gm, '')
    .replace(/^\s*\d+[.)]\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export function countWords(value) {
  const words = stripMarkdown(value).match(/[A-Za-zА-Яа-яЁё0-9]+(?:[-’'][A-Za-zА-Яа-яЁё0-9]+)*/g);
  return words ? words.length : 0;
}

/**
 * Оценка времени чтения документа (без учёта метаданных).
 */
export function getReadingTime(article, wordsPerMinute = 170) {
  const words = countWords(
    [article?.containment, article?.description, article?.addendum].filter(Boolean).join(' '),
  );
  return Math.max(1, Math.ceil(words / wordsPerMinute));
}

const DATE_LONG = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

const DATE_SHORT = new Intl.DateTimeFormat('ru-RU', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

const DATE_TIME = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

function safeDate(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDate(value) {
  const date = safeDate(value);
  return date ? DATE_LONG.format(date) : '—';
}

export function formatShortDate(value) {
  const date = safeDate(value);
  return date ? DATE_SHORT.format(date) : '—';
}

export function formatDateTime(value) {
  const date = safeDate(value);
  return date ? DATE_TIME.format(date) : '—';
}

export function pluralize(count, one, few, many) {
  const abs = Math.abs(Number(count)) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return many;
  if (last > 1 && last < 5) return few;
  if (last === 1) return one;
  return many;
}

export function declension(count, one, few, many) {
  return `${count} ${pluralize(count, one, few, many)}`;
}

export function debounce(fn, delay = 200) {
  let timer = null;
  return function debounced(...args) {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      fn.apply(this, args);
    }, delay);
  };
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function truncate(value, maxLength = 160) {
  const text = String(value ?? '').trim();
  if (text.length <= maxLength) return text;
  return `${text.slice(0, maxLength - 1).trimEnd()}…`;
}

/**
 * Кодирование/декодирование UTF-8 ↔ base64 для GitHub Contents API.
 * btoa не умеет работать с кириллицей напрямую, поэтому используем TextEncoder.
 */
export function utf8ToBase64(text) {
  const bytes = new TextEncoder().encode(String(text));
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64ToUtf8(base64) {
  const normalized = String(base64 ?? '').replace(/\s+/g, '');
  const binary = atob(normalized);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

/**
 * Читает параметры текущего URL (работает и в браузере, и в тестах).
 */
export function getQueryParams(search) {
  const source = search ?? (typeof window !== 'undefined' ? window.location.search : '');
  return new URLSearchParams(source);
}

export function prefersReducedMotion() {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function getInitials(name) {
  const parts = String(name ?? '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'SC';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}
