import { getRelatedArticles } from './articles.js';
import { getCachedSession } from './auth.js';
import {
  articleCardsHtml,
  classBadgeHtml,
  documentSheetHtml,
  statusBadgeHtml,
} from './components.js';
import { getClassInfo } from './constants.js';
import { icons } from './icons.js';
import { loadPublicArchive } from './store.js';
import {
  copyToClipboard,
  initChrome,
  initReveal,
  showToast,
} from './ui.js';
import {
  clamp,
  escapeHtml,
  formatDate,
  getReadingTime,
} from './utils.js';

const root = document.getElementById('article-root');
const progressBar = document.querySelector('[data-reading-bar]');
let sheetElement = null;
let progressFrame = 0;

function setMeta(article) {
  if (!article) return;
  document.title = `${article.number} «${article.title}» — Фонд SCP`;
  const description = document.querySelector('meta[name="description"]');
  if (description) description.setAttribute('content', article.excerpt);
  const ogTitle = document.querySelector('meta[property="og:title"]');
  if (ogTitle) ogTitle.setAttribute('content', `${article.number} «${article.title}» — Фонд SCP`);
  const ogDescription = document.querySelector('meta[property="og:description"]');
  if (ogDescription) ogDescription.setAttribute('content', article.excerpt);
  const ogUrl = document.querySelector('meta[property="og:url"]');
  if (ogUrl) ogUrl.setAttribute('content', window.location.href);
}

function breadcrumbsHtml(currentLabel, isLink = false) {
  return `
    <nav class="breadcrumbs" aria-label="Хлебные крошки">
      <a href="index.html">Главная</a>
      <span aria-hidden="true">/</span>
      <a href="archive.html">Архив</a>
      <span aria-hidden="true">/</span>
      ${isLink
        ? `<span aria-current="page">${escapeHtml(currentLabel)}</span>`
        : `<span>${escapeHtml(currentLabel)}</span>`}
    </nav>
  `;
}

function updateReadingProgress() {
  if (!progressBar) return;
  if (!sheetElement) {
    progressBar.style.width = '0%';
    return;
  }
  const rect = sheetElement.getBoundingClientRect();
  const top = rect.top + window.scrollY;
  const start = top - 100;
  const end = top + rect.height - window.innerHeight + 100;
  const progress = clamp((window.scrollY - start) / Math.max(end - start, 1), 0, 1);
  progressBar.style.width = `${(progress * 100).toFixed(2)}%`;
}

function onScroll() {
  if (progressFrame) return;
  progressFrame = window.requestAnimationFrame(() => {
    progressFrame = 0;
    updateReadingProgress();
  });
}

window.addEventListener('scroll', onScroll, { passive: true });
window.addEventListener('resize', onScroll);

function renderArticleHtml(article, archive) {
  const classInfo = getClassInfo(article.objectClass) || { key: 'unknown', label: article.objectClass, ru: '' };
  const isStaff = Boolean(getCachedSession());
  const readingTime = getReadingTime(article);
  const related = getRelatedArticles(archive.articles, article, 3);
  const relatedHtml = related.length
    ? `
      <section class="related" aria-labelledby="related-title">
        <div class="section-head">
          <div class="section-head__main">
            <p class="eyebrow">Смотрите также</p>
            <h2 class="section-title" id="related-title">Связанные документы</h2>
          </div>
          <div class="section-head__aside">
            <a class="text-link" href="archive.html">
              Весь архив
              ${icons.arrowRight}
            </a>
          </div>
        </div>
        <div class="docs-grid stagger" id="related-grid">
          ${articleCardsHtml(related)}
        </div>
      </section>
    `
    : '';

  const tagsHtml = article.tags.length
    ? `<div class="doc-sidebar__tags">${article.tags.map((tag) => `<span class="tag">#${escapeHtml(tag)}</span>`).join('')}</div>`
    : '';

  const staffAction = isStaff
    ? `<a class="btn btn--primary btn--sm" href="staff.html?edit=${encodeURIComponent(article.slug)}">${icons.edit}<span>Редактировать документ</span></a>`
    : `<a class="text-link doc-header__staff-link" href="login.html">${icons.lock}Вход для сотрудников</a>`;

  const modeLabel = isStaff ? 'Режим сотрудника' : 'Только чтение';
  const modeClass = isStaff ? ' access-mode--staff' : '';
  const stampMain = isStaff ? 'Служебный доступ' : 'Публичная копия';

  return `
    ${breadcrumbsHtml(article.number, true)}

    <header class="doc-header">
      <div class="doc-header__strip">
        <span class="doc-header__strip-item">Документ ${escapeHtml(article.number)}</span>
        <span class="doc-header__strip-item doc-header__strip-item--class">${classBadgeHtml(article.objectClass)}</span>
        <span class="doc-header__strip-item">Уровень допуска ${escapeHtml(article.clearance)}</span>
      </div>

      <div class="doc-header__main">
        <div class="doc-header__copy">
          <p class="eyebrow">Объект ${escapeHtml(article.number)}</p>
          <h1 class="doc-header__title">
            <span class="doc-header__number">${escapeHtml(article.number)}</span>
            «${escapeHtml(article.title)}»
          </h1>
          <p class="lead doc-header__excerpt">${escapeHtml(article.excerpt)}</p>

          <div class="doc-header__meta">
            ${statusBadgeHtml(article.status)}
            <span class="doc-header__meta-sep" aria-hidden="true"></span>
            <span>${readingTime} мин чтения</span>
            <span class="doc-header__meta-sep" aria-hidden="true"></span>
            <span>Опубликовано ${formatDate(article.createdAt)}</span>
            <span class="doc-header__meta-sep" aria-hidden="true"></span>
            <span class="access-mode${modeClass}">${isStaff ? icons.terminal : icons.lock}${modeLabel}</span>
          </div>

          <div class="doc-header__actions">
            <button class="btn btn--ghost btn--sm" type="button" id="copy-link" data-copy-link>
              ${icons.link}<span>Скопировать ссылку</span>
            </button>
            ${staffAction}
          </div>
        </div>

        <div class="doc-stamp" aria-hidden="true">
          <span class="doc-stamp__top">Фонд SCP</span>
          <span class="doc-stamp__main">${stampMain}</span>
          <span class="doc-stamp__bottom">${escapeHtml(article.number)} · ${escapeHtml(article.clearance)}</span>
        </div>
      </div>
    </header>

    <div class="doc-layout">
      <aside class="doc-sidebar" aria-label="Сведения о документе">
        <div class="doc-sidebar__block">
          <h2 class="doc-sidebar__title">Досье</h2>
          <dl class="doc-meta">
            <div>
              <dt>Класс объекта</dt>
              <dd>${classBadgeHtml(article.objectClass)}</dd>
            </div>
            <div>
              <dt>Статус</dt>
              <dd>${statusBadgeHtml(article.status)}</dd>
            </div>
            <div>
              <dt>Уровень допуска</dt>
              <dd class="doc-meta__mono">${escapeHtml(article.clearance)}</dd>
            </div>
            <div>
              <dt>Куратор документа</dt>
              <dd>${escapeHtml(article.author)}</dd>
            </div>
            <div>
              <dt>Регистрация</dt>
              <dd>${formatDate(article.createdAt)}</dd>
            </div>
            <div>
              <dt>Обновлено</dt>
              <dd>${formatDate(article.updatedAt)}</dd>
            </div>
          </dl>
          ${tagsHtml}
        </div>

        <nav class="doc-sidebar__block doc-toc" aria-label="Содержание документа">
          <h2 class="doc-sidebar__title">Содержание</h2>
          <ol>
            <li><a href="#section-containment"><span>01</span>Условия содержания</a></li>
            <li><a href="#section-description"><span>02</span>Описание</a></li>
            ${article.addendum ? '<li><a href="#section-addendum"><span>03</span>Дополнения</a></li>' : ''}
          </ol>
        </nav>

        <div class="doc-sidebar__note">
          ${icons.info}
          <p>${isStaff
            ? 'Вы вошли как сотрудник. Изменения публикуются в репозитории архива и появляются на сайте после обновления GitHub Pages.'
            : 'Это публичная версия документа, доступная только для чтения. Изменять архив могут лишь сотрудники Фонда после входа в терминал.'}</p>
        </div>
      </aside>

      <article class="doc-sheet" data-class="${classInfo.key}" aria-label="Текст документа">
        <div class="doc-sheet__top">
          <span class="doc-sheet__file">Файл ${escapeHtml(article.slug.toUpperCase())} / открытая версия</span>
          <span class="doc-sheet__class">${escapeHtml(classInfo.label)} · ${escapeHtml(classInfo.ru)}</span>
        </div>

        ${documentSheetHtml(article)}

        <footer class="doc-sheet__footer">
          <div class="doc-sheet__sign">
            <span class="doc-sheet__sign-label">Куратор документа</span>
            <span class="doc-sheet__sign-name">${escapeHtml(article.author)}</span>
          </div>
          <div class="doc-sheet__sign">
            <span class="doc-sheet__sign-label">Последнее обновление</span>
            <span class="doc-sheet__sign-name">${formatDate(article.updatedAt)}</span>
          </div>
          <span class="doc-sheet__stamp" aria-hidden="true">Рассекречено</span>
        </footer>
      </article>
    </div>

    ${relatedHtml}
  `;
}

function renderNotFound() {
  setMeta(null);
  document.title = 'Документ не найден — Фонд SCP';
  sheetElement = null;
  updateReadingProgress();
  root.innerHTML = `
    ${breadcrumbsHtml('Документ не найден', true)}
    <div class="state-block article-state">
      <div class="state-block__icon">${icons.fileText}</div>
      <h1 class="state-block__title">Документ не найден</h1>
      <p class="state-block__text">Возможно, ссылка устарела или документ был удалён из архива. Проверьте номер объекта в каталоге.</p>
      <div class="state-block__actions">
        <a class="btn btn--primary" href="archive.html">${icons.grid}<span>Перейти в архив</span></a>
        <a class="btn btn--ghost" href="index.html">На главную</a>
      </div>
    </div>
  `;
}

function renderLoadError(message) {
  sheetElement = null;
  updateReadingProgress();
  root.innerHTML = `
    ${breadcrumbsHtml('Ошибка загрузки', false)}
    <div class="state-block article-state">
      <div class="state-block__icon">${icons.alert}</div>
      <h1 class="state-block__title">Не удалось загрузить документ</h1>
      <p class="state-block__text">${escapeHtml(message)}</p>
      <div class="state-block__actions">
        <button class="btn btn--primary" type="button" data-retry>${icons.refresh}<span>Попробовать снова</span></button>
        <a class="btn btn--ghost" href="archive.html">В архив</a>
      </div>
    </div>
  `;
  const retry = root.querySelector('[data-retry]');
  if (retry) retry.addEventListener('click', () => initArticle());
}

async function initArticle() {
  const params = new URLSearchParams(window.location.search);
  const slug = (params.get('slug') || '').trim().toLowerCase();

  if (!slug) {
    renderNotFound();
    return;
  }

  let archive;
  try {
    archive = await loadPublicArchive();
  } catch (error) {
    renderLoadError(error.message || 'Неизвестная ошибка.');
    return;
  }

  const article = archive.articles.find((item) => item.slug === slug);
  if (!article) {
    renderNotFound();
    return;
  }

  setMeta(article);
  root.innerHTML = renderArticleHtml(article, archive);
  sheetElement = root.querySelector('.doc-sheet');
  updateReadingProgress();
  initReveal(root);

  const copyButton = root.querySelector('[data-copy-link]');
  if (copyButton) {
    copyButton.addEventListener('click', async () => {
      const ok = await copyToClipboard(window.location.href);
      if (ok) showToast('Ссылка на документ скопирована в буфер обмена.', { type: 'success' });
      else showToast('Не удалось скопировать ссылку. Скопируйте адрес из строки браузера.', { type: 'error' });
    });
  }
}

initChrome();
initArticle();
