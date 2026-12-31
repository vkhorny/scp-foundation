import {
  getClassCounts,
  queryArticles,
} from './articles.js';
import { articleCardsHtml } from './components.js';
import {
  OBJECT_CLASSES,
  OBJECT_CLASS_NAMES,
  SORT_OPTIONS,
} from './constants.js';
import { icons } from './icons.js';
import { loadPublicArchive } from './store.js';
import { initChrome, initReveal } from './ui.js';
import { debounce, escapeHtml, pluralize } from './utils.js';

const state = {
  articles: [],
  query: '',
  objectClass: 'all',
  sort: 'newest',
  loaded: false,
};

const elements = {};

const SORT_VALUES = SORT_OPTIONS.map((option) => option.value);

function readStateFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const query = (params.get('q') || '').trim();
  const cls = params.get('class') || 'all';
  const sort = params.get('sort') || 'newest';
  state.query = query;
  state.objectClass = cls in OBJECT_CLASSES ? cls : 'all';
  state.sort = SORT_VALUES.includes(sort) ? sort : 'newest';
}

function syncUrl() {
  const url = new URL(window.location.href);
  if (state.query) url.searchParams.set('q', state.query);
  else url.searchParams.delete('q');
  if (state.objectClass !== 'all') url.searchParams.set('class', state.objectClass);
  else url.searchParams.delete('class');
  if (state.sort !== 'newest') url.searchParams.set('sort', state.sort);
  else url.searchParams.delete('sort');
  window.history.replaceState(null, '', `${url.pathname}${url.search}`);
}

function hasActiveFilters() {
  return Boolean(state.query) || state.objectClass !== 'all' || state.sort !== 'newest';
}

function updateControls() {
  if (elements.search && elements.search.value !== state.query) {
    elements.search.value = state.query;
  }
  if (elements.sort) elements.sort.value = state.sort;
  if (elements.clear) elements.clear.hidden = !state.query;
  if (elements.reset) elements.reset.hidden = !hasActiveFilters();

  elements.filters?.querySelectorAll('[data-class]').forEach((button) => {
    const active = button.dataset.class === state.objectClass;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
  });
}

function updateFilterCounts() {
  if (!elements.filters) return;
  const counts = getClassCounts(state.articles);
  elements.filters.querySelectorAll('[data-class]').forEach((button) => {
    const value = button.dataset.class;
    const counter = button.querySelector('.filter-chip__count');
    if (!counter) return;
    counter.textContent = value === 'all' ? String(state.articles.length) : String(counts[value] || 0);
  });
}

function getCountLabel(count) {
  return `${count} ${pluralize(count, 'документ', 'документа', 'документов')}`;
}

function renderEmptyState() {
  const active = Boolean(state.query) || state.objectClass !== 'all';
  const details = [];
  if (state.query) details.push(`по запросу «${escapeHtml(state.query)}»`);
  if (state.objectClass !== 'all') details.push(`в классе ${escapeHtml(state.objectClass)}`);
  const where = details.length ? ` ${details.join(' ')}` : '';

  elements.grid.innerHTML = `
    <div class="state-block">
      <div class="state-block__icon">${icons.search}</div>
      <h3 class="state-block__title">Документы не найдены</h3>
      <p class="state-block__text">В открытом архиве нет документов${where}. Попробуйте изменить формулировку запроса или сбросить фильтры.</p>
      <div class="state-block__actions">
        ${active ? `<button class="btn btn--primary" type="button" data-empty-reset>${icons.rotateCcw}<span>Сбросить фильтры</span></button>` : ''}
        <a class="btn btn--ghost" href="index.html">На главную</a>
      </div>
    </div>
  `;

  const resetButton = elements.grid.querySelector('[data-empty-reset]');
  if (resetButton) {
    resetButton.addEventListener('click', () => {
      state.query = '';
      state.objectClass = 'all';
      syncUrl();
      updateControls();
      renderResults();
      elements.search?.focus();
    });
  }
}

function renderResults() {
  if (!state.loaded) return;

  const filtered = queryArticles(state.articles, {
    query: state.query,
    objectClass: state.objectClass,
    sort: state.sort,
  });

  const active = Boolean(state.query) || state.objectClass !== 'all';
  let countText = `Найдено: ${getCountLabel(filtered.length)}`;
  if (active) countText += ` · всего в архиве: ${state.articles.length}`;
  if (elements.count) elements.count.textContent = countText;

  if (!filtered.length) {
    renderEmptyState();
    return;
  }

  elements.grid.innerHTML = articleCardsHtml(filtered, { startIndex: 0 });
  initReveal(elements.grid);
}

function setClassFilter(objectClass, { sync = true } = {}) {
  state.objectClass = objectClass in OBJECT_CLASSES ? objectClass : 'all';
  if (sync) syncUrl();
  updateControls();
  renderResults();
}

function resetAll() {
  state.query = '';
  state.objectClass = 'all';
  state.sort = 'newest';
  syncUrl();
  updateControls();
  renderResults();
}

function renderLoadError(message) {
  if (elements.count) elements.count.textContent = 'Не удалось загрузить архив';
  elements.grid.innerHTML = `
    <div class="state-block">
      <div class="state-block__icon">${icons.alert}</div>
      <h3 class="state-block__title">Архив временно недоступен</h3>
      <p class="state-block__text">${escapeHtml(message)}</p>
      <div class="state-block__actions">
        <button class="btn btn--primary" type="button" data-retry>${icons.refresh}<span>Попробовать снова</span></button>
      </div>
    </div>
  `;
  const retry = elements.grid.querySelector('[data-retry]');
  if (retry) retry.addEventListener('click', () => loadArchive(true));
}

function renderSkeletons(count = 6) {
  elements.grid.innerHTML = Array.from({ length: count }, () => `
    <div class="skeleton-card" aria-hidden="true">
      <div class="skeleton sk-badge"></div>
      <div class="skeleton sk-title"></div>
      <div class="skeleton sk-line"></div>
      <div class="skeleton sk-line"></div>
      <div class="skeleton sk-line"></div>
    </div>
  `).join('');
}

async function loadArchive(isRetry = false) {
  if (isRetry) {
    elements.grid.innerHTML = '<div class="state-block"><div class="state-block__icon">' + icons.refresh + '</div><p class="state-block__text">Загружаем архив…</p></div>';
  }

  try {
    const archive = await loadPublicArchive();
    state.articles = archive.articles;
    state.loaded = true;
    if (elements.total) elements.total.textContent = String(archive.articles.length);
    updateFilterCounts();
    updateControls();
    renderResults();
  } catch (error) {
    state.loaded = false;
    renderLoadError(error.message || 'Неизвестная ошибка.');
  }
}

function bindEvents() {
  elements.search?.addEventListener('input', debounce(() => {
    state.query = elements.search.value.trim();
    syncUrl();
    updateControls();
    renderResults();
  }, 150));

  elements.search?.addEventListener('search', () => {
    state.query = elements.search.value.trim();
    syncUrl();
    updateControls();
    renderResults();
  });

  elements.clear?.addEventListener('click', () => {
    state.query = '';
    if (elements.search) elements.search.value = '';
    syncUrl();
    updateControls();
    renderResults();
    elements.search?.focus();
  });

  elements.sort?.addEventListener('change', () => {
    state.sort = SORT_VALUES.includes(elements.sort.value) ? elements.sort.value : 'newest';
    syncUrl();
    updateControls();
    renderResults();
  });

  elements.filters?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-class]');
    if (!button) return;
    setClassFilter(button.dataset.class);
  });

  elements.reset?.addEventListener('click', resetAll);

  document.addEventListener('keydown', (event) => {
    if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target;
    const tag = target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return;
    event.preventDefault();
    elements.search?.focus();
  });
}

function initArchive() {
  initChrome();

  elements.search = document.getElementById('archive-search');
  elements.clear = document.getElementById('search-clear');
  elements.sort = document.getElementById('archive-sort');
  elements.filters = document.getElementById('class-filters');
  elements.grid = document.getElementById('archive-grid');
  elements.count = document.getElementById('archive-count');
  elements.reset = document.getElementById('archive-reset');
  elements.total = document.querySelector('[data-archive-total]');

  readStateFromUrl();
  updateControls();
  bindEvents();
  loadArchive();
}

initArchive();
