import {
  computeSiteStats,
  getFeaturedArticle,
  getLatestArticles,
  queryArticles,
} from './articles.js';
import {
  articleCardsHtml,
  articleUrl,
  classBadgeHtml,
  statusBadgeHtml,
} from './components.js';
import { getClassInfo, getStatusInfo } from './constants.js';
import { icons } from './icons.js';
import { loadPublicArchive } from './store.js';
import { initChrome, initReveal } from './ui.js';
import { escapeHtml, formatShortDate } from './utils.js';

function setText(selector, value) {
  document.querySelectorAll(selector).forEach((node) => {
    node.textContent = value;
  });
}

function renderHero(article) {
  const classInfo = getClassInfo(article.objectClass);
  const classKey = classInfo ? classInfo.key : 'unknown';

  const dossier = document.querySelector('[data-hero-dossier]');
  if (dossier) dossier.dataset.class = classKey;

  setText('[data-hero-number]', article.number);
  setText('[data-hero-title]', article.title);
  setText('[data-hero-excerpt]', article.excerpt);

  const classSlot = document.querySelector('[data-hero-class]');
  if (classSlot) classSlot.innerHTML = classBadgeHtml(article.objectClass);

  const statusSlot = document.querySelector('[data-hero-status]');
  if (statusSlot) statusSlot.innerHTML = statusBadgeHtml(article.status);

  const link = document.querySelector('[data-hero-link]');
  if (link) link.setAttribute('href', articleUrl(article));
}

function renderFeatured(article) {
  const classInfo = getClassInfo(article.objectClass);
  const classKey = classInfo ? classInfo.key : 'unknown';
  const card = document.querySelector('[data-featured-card]');
  if (card) card.dataset.class = classKey;

  setText('[data-featured-number]', article.number.replace(/^SCP-/i, ''));
  setText('[data-featured-heading]', `${article.number} «${article.title}»`);
  setText('[data-featured-excerpt]', article.excerpt);
  setText('[data-featured-fact-class]', classInfo ? classInfo.label : article.objectClass);
  setText('[data-featured-clearance]', article.clearance);
  setText('[data-featured-author]', article.author);
  setText('[data-featured-date]', formatShortDate(article.createdAt));
  setText('[data-featured-cover-date]', formatShortDate(article.updatedAt));

  const classSlot = document.querySelector('[data-featured-class]');
  if (classSlot) classSlot.innerHTML = classBadgeHtml(article.objectClass, { large: true });

  const statusSlot = document.querySelector('[data-featured-cover-status]');
  if (statusSlot) statusSlot.innerHTML = statusBadgeHtml(article.status);

  const tagsSlot = document.querySelector('[data-featured-tags]');
  if (tagsSlot) {
    tagsSlot.innerHTML = article.tags
      .map((tag) => `<span class="tag">#${escapeHtml(tag)}</span>`)
      .join('');
  }

  const link = document.querySelector('[data-featured-link]');
  if (link) link.setAttribute('href', articleUrl(article));
}

function buildTickerItems(articles) {
  return queryArticles(articles, { sort: 'number' })
    .map((article) => {
      const classInfo = getClassInfo(article.objectClass);
      const statusInfo = getStatusInfo(article.status);
      return `
        <span class="ticker__item">
          <b>${escapeHtml(article.number)}</b>
          <span>${escapeHtml(classInfo ? classInfo.label : article.objectClass)}</span>
          <span class="ticker__status ticker__status--${statusInfo.tone}">${escapeHtml(statusInfo.label)}</span>
        </span>
        <span class="ticker__sep">◆</span>
      `;
    })
    .join('');
}

function renderTicker(articles) {
  const track = document.querySelector('[data-ticker]');
  if (!track) return;
  const items = buildTickerItems(articles);
  if (!items) return;
  track.innerHTML = `<div class="ticker__group">${items}</div><div class="ticker__group" aria-hidden="true">${items}</div>`;
}

function renderLatest(articles) {
  const grid = document.getElementById('latest-grid');
  if (!grid) return;

  if (!articles.length) {
    grid.innerHTML = `
      <div class="state-block">
        <div class="state-block__icon">${icons.fileText}</div>
        <h3 class="state-block__title">Архив пока пуст</h3>
        <p class="state-block__text">В открытом архиве ещё нет документов. Первый сотрудник, опубликовавший статью, заполнит эту страницу.</p>
        <div class="state-block__actions">
          <a class="btn btn--ghost" href="login.html">${icons.lock}<span>Вход для сотрудников</span></a>
        </div>
      </div>
    `;
    return;
  }

  const latest = getLatestArticles(articles, 3);
  grid.innerHTML = articleCardsHtml(latest);
  initReveal(grid);
}

function renderLatestError(message, retry) {
  const grid = document.getElementById('latest-grid');
  if (!grid) return;
  grid.innerHTML = `
    <div class="state-block">
      <div class="state-block__icon">${icons.alert}</div>
      <h3 class="state-block__title">Не удалось загрузить свежие документы</h3>
      <p class="state-block__text">${escapeHtml(message)}</p>
      <div class="state-block__actions">
        <button class="btn btn--ghost" type="button" data-retry>${icons.refresh}<span>Повторить</span></button>
      </div>
    </div>
  `;
  const button = grid.querySelector('[data-retry]');
  if (button) {
    button.addEventListener('click', async () => {
      button.disabled = true;
      button.innerHTML = '<span class="spinner" aria-hidden="true"></span><span>Загрузка…</span>';
      await retry();
    });
  }
}

async function initHome() {
  initChrome();

  const load = async () => {
    try {
      const archive = await loadPublicArchive();
      const { articles } = archive;
      const stats = computeSiteStats(articles);

      setText('[data-stat-total]', String(stats.total).padStart(2, '0'));
      setText('[data-stat-classes]', String(stats.classes).padStart(2, '0'));

      const featured = getFeaturedArticle(articles);
      if (featured) {
        renderHero(featured);
        renderFeatured(featured);
      }
      if (articles.length) renderTicker(articles);
      renderLatest(articles);
    } catch (error) {
      renderLatestError(error.message || 'Неизвестная ошибка.', load);
    }
  };

  await load();
}

initHome();
