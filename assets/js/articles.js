import {
  EDITOR_LIMITS,
  OBJECT_CLASSES,
  OBJECT_CLASS_NAMES,
  STATUSES,
  getClassInfo,
  getDefaultClearance,
  getStatusInfo,
} from './constants.js';
import {
  NUMBER_PATTERN,
  countWords,
  extractDigits,
  getReadingTime,
  makeSlug,
  normalizeNumber,
  stripMarkdown,
} from './utils.js';

/**
 * Приводит запись из архива к предсказуемой форме.
 * Это защищает интерфейс от неполных или частично повреждённых данных.
 */
export function normalizeArticleRecord(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const number = normalizeNumber(raw.number || '');
  const slug = String(raw.slug || makeSlug(number, raw.title || '')).trim().toLowerCase();
  if (!slug) return null;

  const objectClass = OBJECT_CLASS_NAMES.includes(raw.objectClass) ? raw.objectClass : 'Safe';
  const status = raw.status in STATUSES ? raw.status : 'contained';
  const tags = Array.isArray(raw.tags)
    ? raw.tags.map((tag) => String(tag).trim()).filter(Boolean)
    : [];

  return {
    slug,
    number: number || 'SCP-0000',
    title: String(raw.title || 'Без названия').trim(),
    objectClass,
    status,
    clearance: String(raw.clearance || getDefaultClearance(objectClass, number)).trim(),
    tags,
    excerpt: String(raw.excerpt || '').trim(),
    containment: String(raw.containment || '').trim(),
    description: String(raw.description || '').trim(),
    addendum: String(raw.addendum || '').trim(),
    featured: Boolean(raw.featured),
    author: String(raw.author || 'Архив Фонда').trim(),
    updatedBy: raw.updatedBy ? String(raw.updatedBy).trim() : '',
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updatedAt || raw.createdAt || new Date().toISOString(),
  };
}

export function normalizeArchiveData(data) {
  if (!data || typeof data !== 'object' || !Array.isArray(data.articles)) {
    throw new Error('Некорректный формат файла архива.');
  }
  return {
    schemaVersion: data.schemaVersion || 1,
    updatedAt: data.updatedAt || new Date().toISOString(),
    articles: data.articles.map(normalizeArticleRecord).filter(Boolean),
  };
}

export function getClassCounts(articles) {
  const counts = Object.fromEntries(OBJECT_CLASS_NAMES.map((name) => [name, 0]));
  for (const article of articles) {
    if (article.objectClass in counts) counts[article.objectClass] += 1;
  }
  return counts;
}

function normalizeForSearch(value) {
  return String(value ?? '').toLocaleLowerCase('ru-RU').replace(/ё/g, 'е');
}

function getSearchHaystack(article) {
  return normalizeForSearch([
    article.number,
    article.title,
    article.objectClass,
    getStatusInfo(article.status).label,
    article.excerpt,
    article.author,
    article.tags.join(' '),
    stripMarkdown(article.containment),
    stripMarkdown(article.description),
  ].join(' '));
}

function compareNumber(a, b) {
  const digitsA = Number(extractDigits(a.number) || 0);
  const digitsB = Number(extractDigits(b.number) || 0);
  if (digitsA !== digitsB) return digitsA - digitsB;
  return String(a.number).localeCompare(String(b.number), 'ru');
}

const SORTERS = {
  newest: (a, b) => new Date(b.createdAt) - new Date(a.createdAt),
  oldest: (a, b) => new Date(a.createdAt) - new Date(b.createdAt),
  updated: (a, b) => new Date(b.updatedAt) - new Date(a.updatedAt),
  number: compareNumber,
  az: (a, b) => String(a.title).localeCompare(String(b.title), 'ru'),
};

/**
 * Поиск, фильтрация по классу и сортировка документов.
 * Все слова поискового запроса должны встретиться в документе.
 */
export function queryArticles(articles, { query = '', objectClass = 'all', sort = 'newest' } = {}) {
  const tokens = normalizeForSearch(query).trim().split(/\s+/).filter(Boolean);
  const filtered = articles.filter((article) => {
    if (objectClass !== 'all' && article.objectClass !== objectClass) return false;
    if (!tokens.length) return true;
    const haystack = getSearchHaystack(article);
    return tokens.every((token) => haystack.includes(token));
  });
  const sorter = SORTERS[sort] || SORTERS.newest;
  return filtered.slice().sort(sorter);
}

export function getFeaturedArticle(articles) {
  return articles.find((article) => article.featured)
    || articles.slice().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0]
    || null;
}

export function getLatestArticles(articles, limit = 3, excludeSlug = '') {
  return articles
    .filter((article) => article.slug !== excludeSlug)
    .slice()
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, limit);
}

export function getRecentlyUpdated(articles, limit = 5) {
  return articles
    .slice()
    .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))
    .slice(0, limit);
}

function sharedTagCount(a, b) {
  const tagsB = new Set(b.tags.map((tag) => tag.toLowerCase()));
  return a.tags.filter((tag) => tagsB.has(tag.toLowerCase())).length;
}

export function getRelatedArticles(articles, current, limit = 3) {
  if (!current) return [];
  const others = articles.filter((article) => article.slug !== current.slug);
  const score = (article) => {
    const sameClass = article.objectClass === current.objectClass ? 100 : 0;
    return sameClass + sharedTagCount(current, article) * 10;
  };
  return others
    .slice()
    .sort((a, b) => {
      const diff = score(b) - score(a);
      if (diff !== 0) return diff;
      return new Date(b.createdAt) - new Date(a.createdAt);
    })
    .slice(0, limit);
}

export function computeSiteStats(articles) {
  const counts = getClassCounts(articles);
  const totalWords = articles.reduce((sum, article) => sum + getReadingTime(article) * 170, 0);
  const lastUpdated = articles.reduce((latest, article) => {
    if (!latest) return article.updatedAt;
    return new Date(article.updatedAt) > new Date(latest) ? article.updatedAt : latest;
  }, '');
  return {
    total: articles.length,
    classes: Object.values(counts).filter((count) => count > 0).length,
    classCounts: counts,
    totalWords,
    lastUpdated,
  };
}

/**
 * Разбирает строку меток из формы в массив.
 */
export function parseTags(input) {
  const raw = Array.isArray(input) ? input : String(input ?? '').split(/[,\n]/);
  const result = [];
  const seen = new Set();
  for (const item of raw) {
    const tag = String(item).trim().replace(/^#+/, '').replace(/\s+/g, ' ');
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(tag);
  }
  return result;
}

function cleanTitle(value) {
  return String(value ?? '')
    .trim()
    .replace(/^[«"“]+/, '')
    .replace(/[»"”]+$/, '')
    .trim();
}

/**
 * Проверяет и нормализует данные из редактора.
 * Возвращает { ok, errors, article }, где errors — объект «поле → сообщение».
 */
export function validateArticleInput(input, {
  articles = [],
  existing = null,
  author = '',
  now = new Date(),
} = {}) {
  const errors = {};
  const number = normalizeNumber(input.number);
  const title = cleanTitle(input.title);
  const objectClass = String(input.objectClass || '');
  const status = String(input.status || '');
  const tags = parseTags(input.tags);
  const excerpt = String(input.excerpt ?? '').trim();
  const containment = String(input.containment ?? '').trim();
  const description = String(input.description ?? '').trim();
  const addendum = String(input.addendum ?? '').trim();
  const featured = Boolean(input.featured);

  if (!number) {
    errors.number = 'Укажите номер объекта.';
  } else if (!NUMBER_PATTERN.test(number)) {
    errors.number = 'Формат номера: SCP-1420 или SCP-1420-RU (до 5 цифр).';
  }

  if (!title) {
    errors.title = 'Укажите название объекта.';
  } else if (title.length < EDITOR_LIMITS.titleMin || title.length > EDITOR_LIMITS.titleMax) {
    errors.title = `Название должно содержать от ${EDITOR_LIMITS.titleMin} до ${EDITOR_LIMITS.titleMax} символов.`;
  }

  if (!(objectClass in OBJECT_CLASSES)) {
    errors.objectClass = 'Выберите класс объекта.';
  }

  if (!(status in STATUSES)) {
    errors.status = 'Выберите статус объекта.';
  }

  let clearance = String(input.clearance ?? '').trim().toUpperCase();
  if (!clearance) {
    clearance = getDefaultClearance(objectClass in OBJECT_CLASSES ? objectClass : 'Safe', number);
  }
  if (!/^[1-5]\/[A-Z0-9-]{1,14}$/.test(clearance)) {
    errors.clearance = 'Укажите уровень в формате 3/1420 (уровень 1–5 / номер объекта).';
  }

  if (!excerpt) {
    errors.excerpt = 'Добавьте краткое описание для карточки документа.';
  } else if (excerpt.length < EDITOR_LIMITS.excerptMin || excerpt.length > EDITOR_LIMITS.excerptMax) {
    errors.excerpt = `Краткое описание должно содержать от ${EDITOR_LIMITS.excerptMin} до ${EDITOR_LIMITS.excerptMax} символов (сейчас ${excerpt.length}).`;
  }

  if (tags.length > EDITOR_LIMITS.tagsMax) {
    errors.tags = `Укажите не более ${EDITOR_LIMITS.tagsMax} меток.`;
  } else if (tags.some((tag) => tag.length > EDITOR_LIMITS.tagLengthMax)) {
    errors.tags = `Каждая метка должна быть короче ${EDITOR_LIMITS.tagLengthMax + 1} символов.`;
  }

  if (!containment) {
    errors.containment = 'Опишите условия содержания.';
  } else if (containment.length < EDITOR_LIMITS.textMin) {
    errors.containment = `Текст слишком короткий: нужно не менее ${EDITOR_LIMITS.textMin} символов.`;
  }

  if (!description) {
    errors.description = 'Добавьте описание объекта.';
  } else if (description.length < EDITOR_LIMITS.textMin) {
    errors.description = `Текст слишком короткий: нужно не менее ${EDITOR_LIMITS.textMin} символов.`;
  }

  const slug = makeSlug(number, title);
  if (number && NUMBER_PATTERN.test(number)) {
    const conflict = articles.find((article) => (
      article.slug === slug && (!existing || article.slug !== existing.slug)
    ));
    if (conflict) {
      errors.number = `Документ с номером ${number} уже есть в архиве.`;
    }
  }

  const ok = Object.keys(errors).length === 0;
  if (!ok) return { ok: false, errors, article: null };

  const nowIso = (now instanceof Date ? now : new Date(now)).toISOString();
  const createdAt = existing?.createdAt || nowIso;
  const article = {
    slug,
    number,
    title,
    objectClass,
    status,
    clearance,
    tags,
    excerpt,
    containment,
    description,
    addendum,
    featured,
    author: existing?.author || author || 'Сотрудник Фонда',
    updatedBy: author || existing?.author || 'Сотрудник Фонда',
    createdAt,
    updatedAt: nowIso,
  };

  return { ok: true, errors: {}, article };
}

/**
 * Добавляет документ в массив или заменяет существующий (в том числе при смене slug).
 * Гарантирует, что «объект месяца» только один.
 */
export function upsertArticle(articles, article, previousSlug = null) {
  let next = articles.filter((item) => item.slug !== previousSlug && item.slug !== article.slug);
  next.push(article);
  if (article.featured) {
    next = next.map((item) => (item.slug === article.slug ? item : { ...item, featured: false }));
  }
  return next;
}

export function removeArticle(articles, slug) {
  return articles.filter((article) => article.slug !== slug);
}

/**
 * Собирает данные формы в объект для валидации.
 */
export function readArticleForm(form) {
  const data = new FormData(form);
  return {
    number: data.get('number') ?? '',
    title: data.get('title') ?? '',
    objectClass: data.get('objectClass') ?? '',
    status: data.get('status') ?? '',
    clearance: data.get('clearance') ?? '',
    tags: data.get('tags') ?? '',
    excerpt: data.get('excerpt') ?? '',
    containment: data.get('containment') ?? '',
    description: data.get('description') ?? '',
    addendum: data.get('addendum') ?? '',
    featured: data.get('featured') === 'on',
  };
}

export function formatAuthors(article, fallback = 'Сотрудник Фонда') {
  return {
    author: article?.author || fallback,
    updatedBy: article?.updatedBy || article?.author || fallback,
  };
}

export function getArticleMeta(article) {
  return {
    classInfo: getClassInfo(article.objectClass) || { key: 'safe', label: 'Safe', ru: 'Безопасный' },
    statusInfo: getStatusInfo(article.status),
    readingTime: getReadingTime(article),
    words: countWords(`${article.containment} ${article.description} ${article.addendum}`),
  };
}
