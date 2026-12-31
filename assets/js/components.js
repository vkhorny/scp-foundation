import { getClassInfo, getStatusInfo } from './constants.js';
import { icons } from './icons.js';
import { renderMarkdown } from './markdown.js';
import { getReadingTime, formatShortDate, escapeHtml } from './utils.js';

export function classBadgeHtml(className, { large = false } = {}) {
  const info = getClassInfo(className);
  const key = info ? info.key : 'unknown';
  const label = info ? info.label : (className || 'Не классифицирован');
  return `<span class="class-badge class-badge--${key}${large ? ' class-badge--lg' : ''}"><span class="class-badge__mark" aria-hidden="true"></span>${escapeHtml(label)}</span>`;
}

export function statusBadgeHtml(status) {
  const info = getStatusInfo(status);
  return `<span class="status-badge status-badge--${info.tone}"><span class="status-badge__dot" aria-hidden="true"></span>${escapeHtml(info.label)}</span>`;
}

export function tagListHtml(tags, limit = 3) {
  if (!Array.isArray(tags) || !tags.length) return '';
  const visible = tags.slice(0, limit);
  const hidden = tags.length - visible.length;
  const items = visible
    .map((tag) => `<span class="tag">#${escapeHtml(tag)}</span>`)
    .join('');
  return `${items}${hidden > 0 ? `<span class="tag tag--more">+${hidden}</span>` : ''}`;
}

export function articleUrl(article) {
  return `article.html?slug=${encodeURIComponent(article.slug)}`;
}

/**
 * Карточка документа для главной, архива и блока связанных материалов.
 */
export function articleCardHtml(article, { index = null } = {}) {
  const classInfo = getClassInfo(article.objectClass);
  const classKey = classInfo ? classInfo.key : 'unknown';
  const readingTime = getReadingTime(article);
  const url = articleUrl(article);
  const numberLabel = `${article.number} «${article.title}»`;

  return `
    <article class="doc-card reveal" data-class="${classKey}">
      <div class="doc-card__top">
        ${classBadgeHtml(article.objectClass)}
        ${statusBadgeHtml(article.status)}
      </div>
      <div class="doc-card__body">
        <div class="doc-card__number-row">
          <span class="doc-card__number">${escapeHtml(article.number)}</span>
          ${index !== null ? `<span class="doc-card__index" aria-hidden="true">${String(index + 1).padStart(2, '0')}</span>` : ''}
        </div>
        <h3 class="doc-card__title">${escapeHtml(article.title)}</h3>
        <p class="doc-card__excerpt">${escapeHtml(article.excerpt)}</p>
      </div>
      <div class="doc-card__tags">${tagListHtml(article.tags, 3)}</div>
      <div class="doc-card__footer">
        <span class="doc-card__meta">${icons.clock}${readingTime} мин</span>
        <span class="doc-card__meta">${formatShortDate(article.createdAt)}</span>
        <span class="doc-card__arrow" aria-hidden="true">${icons.arrowRight}</span>
      </div>
      <a class="doc-card__overlay" href="${url}" aria-label="Открыть документ ${escapeHtml(numberLabel)}"></a>
    </article>
  `;
}

export function articleCardsHtml(articles, { startIndex = 0 } = {}) {
  return articles
    .map((article, i) => articleCardHtml(article, { index: startIndex + i }))
    .join('');
}

/**
 * Разметка «шапки» документа для страницы статьи и предпросмотра в редакторе.
 */
export function documentSheetHtml(article) {
  return `
    <section class="doc-sheet__section" id="section-containment">
      <div class="doc-sheet__section-head">
        <span class="doc-sheet__num">01</span>
        <h2>Условия содержания</h2>
      </div>
      <div class="prose">${renderMarkdown(article.containment)}</div>
    </section>
    <section class="doc-sheet__section" id="section-description">
      <div class="doc-sheet__section-head">
        <span class="doc-sheet__num">02</span>
        <h2>Описание</h2>
      </div>
      <div class="prose">${renderMarkdown(article.description)}</div>
    </section>
    ${article.addendum ? `
    <section class="doc-sheet__section" id="section-addendum">
      <div class="doc-sheet__section-head">
        <span class="doc-sheet__num">03</span>
        <h2>Дополнения</h2>
      </div>
      <div class="prose">${renderMarkdown(article.addendum)}</div>
    </section>` : ''}
  `;
}
