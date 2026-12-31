import { ApiError, describeApiError, githubApi } from './api.js';
import {
  getClassCounts,
  getFeaturedArticle,
  getRecentlyUpdated,
  parseTags,
  queryArticles,
  readArticleForm,
  removeArticle,
  upsertArticle,
  validateArticleInput,
} from './articles.js';
import {
  AuthError,
  getToken,
  signOut,
  validateStoredSession,
} from './auth.js';
import {
  classBadgeHtml,
  documentSheetHtml,
  statusBadgeHtml,
} from './components.js';
import {
  SITE_CONFIG,
  getRepoSlug,
  getRepoSettingsUrl,
  getRepoUrl,
  isRepoConfigured,
} from './config.js';
import {
  OBJECT_CLASSES,
  STATUSES,
  getClassInfo,
  getDefaultClearance,
} from './constants.js';
import { icons } from './icons.js';
import { ArchiveNotFoundError, GitHubArchiveStore } from './store.js';
import {
  confirmDialog,
  initChrome,
  openModal,
  setButtonLoading,
  showToast,
  updateHeaderAuth,
} from './ui.js';
import {
  debounce,
  escapeHtml,
  formatDateTime,
  formatShortDate,
  getInitials,
  normalizeNumber,
  pluralize,
} from './utils.js';

const FIELD_ORDER = [
  'number',
  'title',
  'objectClass',
  'status',
  'clearance',
  'excerpt',
  'tags',
  'containment',
  'description',
  'addendum',
];

const editorTexts = {
  new: {
    eyebrow: 'Новая публикация',
    title: 'Новый документ',
    subtitle: 'Заполните досье объекта. После публикации документ появится в открытом архиве.',
    mode: '<span class="status-badge status-badge--info"><span class="status-badge__dot" aria-hidden="true"></span>Новый документ</span>',
    submit: 'Опубликовать документ',
  },
  edit: {
    eyebrow: 'Редактирование',
    subtitle: 'Внесите изменения и сохраните — документ обновится в архиве одним коммитом.',
    mode: '<span class="status-badge status-badge--warn"><span class="status-badge__dot" aria-hidden="true"></span>Редактирование</span>',
    submit: 'Сохранить изменения',
  },
};

class FormValidationError extends Error {
  constructor(errors) {
    super('Проверьте заполнение полей.');
    this.name = 'FormValidationError';
    this.errors = errors;
  }
}

const state = {
  token: '',
  user: null,
  repo: null,
  store: null,
  authenticated: false,
  articles: [],
  updatedAt: '',
  view: 'overview',
  saving: false,
  search: '',
  editor: createEditorState(),
  team: {
    loading: false,
    loaded: false,
    error: '',
    members: [],
  },
};

const els = {};

function createEditorState() {
  return {
    mode: 'new',
    originalSlug: null,
    existing: null,
    snapshot: null,
    touched: new Set(),
    showAllErrors: false,
    clearanceManual: false,
  };
}

function cacheElements() {
  els.loading = document.getElementById('staff-loading');
  els.error = document.getElementById('staff-error');
  els.app = document.getElementById('staff-app');
  els.form = document.getElementById('article-form');
  els.submit = document.getElementById('editor-submit');
  els.preview = document.getElementById('editor-preview');
  els.editorError = document.getElementById('editor-error');
  els.editorErrorText = els.editorError?.querySelector('[data-editor-error-text]') || null;
  els.editorTitle = document.querySelector('[data-editor-title]');
  els.editorEyebrow = document.querySelector('[data-editor-eyebrow]');
  els.editorSubtitle = document.querySelector('[data-editor-subtitle]');
  els.editorMode = document.querySelector('[data-editor-mode]');
  els.editorAuthor = document.querySelector('[data-editor-author]');
  els.submitLabel = document.querySelector('[data-submit-label]');
  els.dirtyHint = document.querySelector('[data-dirty-hint]');
  els.docsList = document.getElementById('staff-docs-list');
  els.docsCount = document.getElementById('staff-doc-count-label');
  els.docCountBadge = document.querySelector('[data-doc-count]');
  els.search = document.getElementById('staff-search');
  els.stats = document.getElementById('overview-stats');
  els.recent = document.getElementById('recent-list');
  els.greeting = document.querySelector('[data-greeting]');
  els.teamList = document.getElementById('team-list');
  els.teamRefresh = document.getElementById('team-refresh');
  els.teamInvitePanel = document.getElementById('team-invite-panel');
  els.teamInviteForm = document.getElementById('team-invite-form');
  els.teamInviteInput = document.getElementById('team-username');
  els.teamInviteSubmit = document.getElementById('team-invite-submit');
  els.teamError = document.getElementById('team-error');
}

/* ------------------------------------------------------------------ */
/*  Доступ и загрузка                                                  */
/* ------------------------------------------------------------------ */

function getAuthorName() {
  return state.user?.name || state.user?.login || 'Сотрудник Фонда';
}

function redirectToLogin(reason = '') {
  const suffix = reason ? `&reason=${encodeURIComponent(reason)}` : '';
  window.location.replace(`login.html?next=${encodeURIComponent('staff.html')}${suffix}`);
}

function expireSession(message) {
  signOut();
  updateHeaderAuth();
  showToast(message || 'Сессия истекла. Войдите заново.', { type: 'error', duration: 2400 });
  window.setTimeout(() => redirectToLogin('expired'), 1400);
}

function handleAuthError(error) {
  if (error instanceof ApiError && error.status === 401) {
    expireSession(describeApiError(error, 'default'));
    return true;
  }
  return false;
}

function showGateError({ title, message, retry = false, actions = [] }) {
  els.loading.hidden = true;
  els.app.hidden = true;
  els.error.hidden = false;

  const actionHtml = [
    retry ? `<button class="btn btn--primary" type="button" data-gate-retry>${icons.refresh}<span>Повторить</span></button>` : '',
    ...actions.map((action) => `<a class="btn btn--${action.variant || 'ghost'}" href="${escapeHtml(action.href)}">${escapeHtml(action.label)}</a>`),
  ].join('');

  els.error.innerHTML = `
    <div class="staff-gate__card">
      <span class="staff-gate__icon" aria-hidden="true">${icons.lock}</span>
      <p class="eyebrow eyebrow--center">Служебная зона</p>
      <h1 class="staff-gate__title">${escapeHtml(title)}</h1>
      <p class="staff-gate__text">${escapeHtml(message)}</p>
      <div class="staff-gate__actions">${actionHtml}</div>
    </div>
  `;

  els.error.querySelector('[data-gate-retry]')?.addEventListener('click', () => window.location.reload());
}

function showApp() {
  els.loading.hidden = true;
  els.error.hidden = true;
  els.app.hidden = false;
}

/* ------------------------------------------------------------------ */
/*  Шапка терминала и обзор                                            */
/* ------------------------------------------------------------------ */

function renderUser() {
  const user = state.user;
  if (!user) return;

  const avatar = document.querySelector('[data-user-avatar]');
  if (avatar) {
    avatar.innerHTML = '';
    const url = String(user.avatarUrl || '');
    if (url.startsWith('https://avatars.githubusercontent.com/')) {
      const img = document.createElement('img');
      img.src = url;
      img.alt = '';
      img.width = 40;
      img.height = 40;
      img.loading = 'lazy';
      img.referrerPolicy = 'no-referrer';
      avatar.appendChild(img);
      avatar.classList.add('has-image');
    } else {
      avatar.textContent = getInitials(user.name || user.login);
      avatar.classList.remove('has-image');
    }
  }

  document.querySelectorAll('[data-user-name]').forEach((node) => { node.textContent = user.name || user.login; });
  document.querySelectorAll('[data-user-login]').forEach((node) => { node.textContent = `@${user.login}`; });

  if (els.greeting) {
    const firstName = String(user.name || user.login).trim().split(/\s+/)[0];
    els.greeting.textContent = `С возвращением, ${firstName}`;
  }

  const repoSlug = getRepoSlug() || state.repo?.fullName || 'owner/repo';
  document.querySelectorAll('[data-repo-name]').forEach((node) => { node.textContent = repoSlug; });
  document.querySelectorAll('[data-branch]').forEach((node) => { node.textContent = SITE_CONFIG.branch; });

  const repoUrl = getRepoUrl();
  document.querySelectorAll('[data-repo-link], [data-repo-access-link]').forEach((link) => {
    if (link.hasAttribute('data-repo-access-link')) link.setAttribute('href', getRepoSettingsUrl('settings/access'));
    else link.setAttribute('href', repoUrl);
  });

  updateHeaderAuth();
}

function statCardHtml({ label, value, note, icon }) {
  return `
    <article class="stat-card">
      <div class="stat-card__top">
        <span class="stat-card__label">${escapeHtml(label)}</span>
        <span class="stat-card__icon" aria-hidden="true">${icon}</span>
      </div>
      <strong class="stat-card__value">${escapeHtml(value)}</strong>
      <span class="stat-card__note">${escapeHtml(note)}</span>
    </article>
  `;
}

function renderOverview() {
  const articles = state.articles;
  const counts = getClassCounts(articles);
  const usedClasses = Object.values(counts).filter((count) => count > 0).length;
  const featured = getFeaturedArticle(articles);
  const lastUpdated = state.updatedAt || articles.reduce((latest, article) => (
    !latest || new Date(article.updatedAt) > new Date(latest) ? article.updatedAt : latest
  ), '');

  if (els.stats) {
    els.stats.innerHTML = [
      statCardHtml({
        label: 'Документов в архиве',
        value: String(articles.length).padStart(2, '0'),
        note: 'открыты для чтения всем посетителям',
        icon: icons.fileText,
      }),
      statCardHtml({
        label: 'Классов объектов',
        value: String(usedClasses).padStart(2, '0'),
        note: `из ${Object.keys(OBJECT_CLASSES).length} возможных классов`,
        icon: icons.sliders,
      }),
      statCardHtml({
        label: 'Объект месяца',
        value: featured ? featured.number.replace(/^SCP-/i, '') : '—',
        note: featured ? `${featured.number} «${featured.title}»` : 'документ не выбран',
        icon: icons.bookmark,
      }),
      statCardHtml({
        label: 'Последнее обновление',
        value: lastUpdated ? formatShortDate(lastUpdated) : '—',
        note: lastUpdated ? formatDateTime(lastUpdated) : 'изменений пока не было',
        icon: icons.clock,
      }),
    ].join('');
  }

  if (!els.recent) return;
  const recent = getRecentlyUpdated(articles, 5);
  if (!recent.length) {
    els.recent.innerHTML = `
      <div class="state-block state-block--compact">
        <div class="state-block__icon">${icons.fileText}</div>
        <h3 class="state-block__title">В архиве пока нет документов</h3>
        <p class="state-block__text">Создайте первый документ — он сразу появится в открытом архиве после обновления GitHub Pages.</p>
        <div class="state-block__actions">
          <button class="btn btn--primary" type="button" data-action="new">${icons.plus}<span>Новый документ</span></button>
        </div>
      </div>
    `;
    return;
  }

  els.recent.innerHTML = `
    <ul class="recent-items">
      ${recent.map((article) => `
        <li class="recent-item">
          <button class="recent-item__open" type="button" data-action-edit="${escapeHtml(article.slug)}">
            <span class="recent-item__title">${escapeHtml(article.number)} «${escapeHtml(article.title)}»</span>
            <span class="recent-item__meta">
              ${classBadgeHtml(article.objectClass)}
              <span>обновлён ${formatDateTime(article.updatedAt)}</span>
              ${article.featured ? '<span class="recent-item__flag">объект месяца</span>' : ''}
            </span>
          </button>
          <a class="icon-btn icon-btn--sm" href="article.html?slug=${encodeURIComponent(article.slug)}" target="_blank" rel="noopener" aria-label="Открыть документ ${escapeHtml(article.number)} на сайте" title="Открыть на сайте">${icons.eye}</a>
          <button class="icon-btn icon-btn--sm" type="button" data-action-edit="${escapeHtml(article.slug)}" aria-label="Редактировать ${escapeHtml(article.number)}" title="Редактировать">${icons.edit}</button>
        </li>
      `).join('')}
    </ul>
  `;
}

/* ------------------------------------------------------------------ */
/*  Список документов                                                  */
/* ------------------------------------------------------------------ */

function renderDocuments() {
  if (els.docCountBadge) els.docCountBadge.textContent = String(state.articles.length);
  if (!els.docsList) return;

  const hasQuery = Boolean(state.search.trim());
  const filtered = queryArticles(state.articles, { query: state.search, sort: 'updated' });

  if (els.docsCount) {
    els.docsCount.textContent = hasQuery
      ? `Найдено ${filtered.length} из ${state.articles.length}`
      : `${state.articles.length} ${pluralize(state.articles.length, 'документ', 'документа', 'документов')} в архиве`;
  }

  if (!state.articles.length) {
    els.docsList.innerHTML = `
      <div class="state-block">
        <div class="state-block__icon">${icons.fileText}</div>
        <h3 class="state-block__title">Архив пуст</h3>
        <p class="state-block__text">В открытом архиве ещё нет ни одного документа. Опубликуйте первый — читатели увидят его после обновления GitHub Pages.</p>
        <div class="state-block__actions">
          <button class="btn btn--primary" type="button" data-action="new">${icons.plus}<span>Новый документ</span></button>
        </div>
      </div>
    `;
    return;
  }

  if (!filtered.length) {
    els.docsList.innerHTML = `
      <div class="state-block">
        <div class="state-block__icon">${icons.search}</div>
        <h3 class="state-block__title">Ничего не найдено</h3>
        <p class="state-block__text">По запросу «${escapeHtml(state.search.trim())}» документов нет. Попробуйте изменить формулировку или сбросьте поиск.</p>
        <div class="state-block__actions">
          <button class="btn btn--ghost" type="button" data-action-clear-search>${icons.close}<span>Сбросить поиск</span></button>
        </div>
      </div>
    `;
    return;
  }

  els.docsList.innerHTML = `
    <div class="doc-table" role="table" aria-label="Документы архива">
      <div class="doc-table__head" role="row">
        <span role="columnheader">Документ</span>
        <span role="columnheader">Класс</span>
        <span role="columnheader">Статус</span>
        <span role="columnheader">Обновлён</span>
        <span role="columnheader" class="visually-hidden">Действия</span>
      </div>
      ${filtered.map((article) => `
        <div class="doc-row" role="row" data-slug="${escapeHtml(article.slug)}">
          <div class="doc-row__main" role="cell">
            <button class="doc-row__title-btn" type="button" data-action-edit="${escapeHtml(article.slug)}">
              <span class="doc-row__number">${escapeHtml(article.number)}</span>
              <span class="doc-row__title">${escapeHtml(article.title)}</span>
            </button>
            <div class="doc-row__sub">
              ${article.tags.slice(0, 3).map((tag) => `<span class="tag">#${escapeHtml(tag)}</span>`).join('')}
              ${article.featured ? '<span class="doc-row__flag">объект месяца</span>' : ''}
            </div>
          </div>
          <div class="doc-row__class" role="cell">${classBadgeHtml(article.objectClass)}</div>
          <div class="doc-row__status" role="cell">${statusBadgeHtml(article.status)}</div>
          <div class="doc-row__date" role="cell">${formatShortDate(article.updatedAt)}</div>
          <div class="doc-row__actions" role="cell">
            <a class="icon-btn icon-btn--sm" href="article.html?slug=${encodeURIComponent(article.slug)}" target="_blank" rel="noopener" aria-label="Открыть ${escapeHtml(article.number)} на сайте" title="Открыть на сайте">${icons.eye}</a>
            <button class="icon-btn icon-btn--sm" type="button" data-action-edit="${escapeHtml(article.slug)}" aria-label="Редактировать ${escapeHtml(article.number)}" title="Редактировать">${icons.edit}</button>
            <button class="icon-btn icon-btn--sm icon-btn--danger" type="button" data-action-delete="${escapeHtml(article.slug)}" aria-label="Удалить ${escapeHtml(article.number)}" title="Удалить">${icons.trash}</button>
          </div>
        </div>
      `).join('')}
    </div>
  `;
}

function renderAll() {
  renderUser();
  renderOverview();
  renderDocuments();
  if (state.view === 'team') renderTeam();
}

/* ------------------------------------------------------------------ */
/*  Навигация по разделам терминала                                    */
/* ------------------------------------------------------------------ */

function isDirty() {
  if (!els.form || state.editor.snapshot === null) return false;
  return JSON.stringify(readArticleForm(els.form)) !== state.editor.snapshot;
}

function updateDirtyHint() {
  if (els.dirtyHint) els.dirtyHint.hidden = !isDirty();
}

function confirmDiscard() {
  return confirmDialog({
    title: 'Сбросить изменения?',
    message: 'В документе есть несохранённые правки. Если продолжить, они будут потеряны.',
    confirmLabel: 'Сбросить правки',
    cancelLabel: 'Остаться в редакторе',
    danger: true,
    icon: icons.alert,
  });
}

function stripEditParam() {
  const url = new URL(window.location.href);
  if (url.searchParams.has('edit')) {
    url.searchParams.delete('edit');
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  }
}

async function switchView(view, { skipGuard = false } = {}) {
  if (!['overview', 'documents', 'editor', 'team'].includes(view)) view = 'overview';
  if (!skipGuard && state.view === 'editor' && view !== 'editor' && isDirty()) {
    const ok = await confirmDiscard();
    if (!ok) return;
  }

  state.view = view;
  document.querySelectorAll('[data-view-panel]').forEach((panel) => {
    panel.hidden = panel.dataset.viewPanel !== view;
  });
  document.querySelectorAll('.console-nav [data-view]').forEach((button) => {
    const active = button.dataset.view === view;
    button.classList.toggle('is-active', active);
    if (active) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });

  if (view !== 'editor') stripEditParam();
  if (view === 'team') loadTeam();
  if (view === 'overview') renderOverview();
  if (view === 'documents') renderDocuments();

  const consoleTop = document.querySelector('.console');
  if (consoleTop) {
    const offset = consoleTop.getBoundingClientRect().top + window.scrollY - 90;
    if (window.scrollY > offset) window.scrollTo({ top: Math.max(offset, 0), behavior: 'auto' });
  }
}

/* ------------------------------------------------------------------ */
/*  Редактор: ошибки, счётчики, подсказки                              */
/* ------------------------------------------------------------------ */

function getFieldWrapper(name) {
  return els.form?.querySelector(`[data-field="${name}"]`) || null;
}

function setFieldError(name, message) {
  const wrapper = getFieldWrapper(name);
  if (!wrapper) return;
  wrapper.classList.toggle('has-error', Boolean(message));
  const errorNode = wrapper.querySelector(`[data-error-for="${name}"]`);
  if (errorNode) errorNode.textContent = message || '';
  const control = wrapper.querySelector('.input, .select, .textarea');
  if (control) {
    if (message) control.setAttribute('aria-invalid', 'true');
    else control.removeAttribute('aria-invalid');
  }
}

function applyErrors(errors, { showAll = false } = {}) {
  const allNames = ['number', 'title', 'objectClass', 'status', 'clearance', 'excerpt', 'tags', 'containment', 'description', 'addendum'];
  for (const name of allNames) {
    const message = errors[name] || '';
    if (showAll || state.editor.showAllErrors || state.editor.touched.has(name) || !message) {
      if (!message) setFieldError(name, '');
      else if (showAll || state.editor.showAllErrors || state.editor.touched.has(name)) setFieldError(name, message);
    }
  }
}

function focusFirstError(errors) {
  for (const name of FIELD_ORDER) {
    if (!errors[name]) continue;
    const control = getFieldWrapper(name)?.querySelector('.input, .select, .textarea');
    if (control) {
      control.focus({ preventScroll: true });
      control.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return;
    }
  }
}

function clearEditorError() {
  if (!els.editorError) return;
  els.editorError.hidden = true;
  if (els.editorErrorText) els.editorErrorText.textContent = '';
}

function showEditorError(message) {
  if (!els.editorError || !els.editorErrorText) return;
  els.editorErrorText.textContent = message;
  els.editorError.hidden = false;
}

function updateCounters() {
  const form = els.form;
  if (!form) return;

  const titleLength = form.title.value.trim().length;
  const excerptLength = form.excerpt.value.trim().length;

  const setCounter = (name, text, over = false) => {
    const node = form.querySelector(`[data-counter="${name}"]`);
    if (!node) return;
    node.textContent = text;
    node.classList.toggle('is-over', over);
  };

  setCounter('title', `${titleLength} / 80`, titleLength > 80);
  setCounter('excerpt', `${excerptLength} / 280`, excerptLength > 280);

  for (const name of ['containment', 'description', 'addendum']) {
    const length = form[name].value.trim().length;
    setCounter(name, `${length} ${pluralize(length, 'символ', 'символа', 'символов')}`);
  }
}

function updateClassHint() {
  const hint = els.form?.querySelector('[data-class-hint]');
  if (!hint) return;
  const info = OBJECT_CLASSES[els.form.objectClass.value];
  hint.textContent = info ? info.description : '';
}

function updateAutoClearance(force = false) {
  if (!els.form) return;
  if (!force && state.editor.clearanceManual) return;
  const number = normalizeNumber(els.form.number.value);
  if (!number) {
    if (force) els.form.clearance.value = '';
    return;
  }
  els.form.clearance.value = getDefaultClearance(els.form.objectClass.value, number);
}

function validateForm() {
  const input = readArticleForm(els.form);
  const existing = state.editor.mode === 'edit'
    ? state.articles.find((article) => article.slug === state.editor.originalSlug) || state.editor.existing
    : null;
  const result = validateArticleInput(input, {
    articles: state.articles,
    existing,
    author: getAuthorName(),
  });
  return { result, input };
}

function liveValidate() {
  updateCounters();
  updateDirtyHint();
  const { result } = validateForm();
  applyErrors(result.errors);
  return result;
}

/* ------------------------------------------------------------------ */
/*  Редактор: открытие, заполнение, сброс                              */
/* ------------------------------------------------------------------ */

function setEditorHeading(mode, article = null) {
  const texts = editorTexts[mode];
  if (els.editorEyebrow) els.editorEyebrow.textContent = texts.eyebrow;
  if (els.editorTitle) els.editorTitle.textContent = mode === 'edit' && article ? `${article.number} «${article.title}»` : texts.title;
  if (els.editorSubtitle) els.editorSubtitle.textContent = texts.subtitle;
  if (els.editorMode) els.editorMode.innerHTML = texts.mode;
  // Кнопка пересоздаёт содержимое при загрузке, поэтому ищем подпись заново.
  const submitLabel = els.submit?.querySelector('[data-submit-label]') || els.submitLabel;
  if (submitLabel) submitLabel.textContent = texts.submit;
  if (els.editorAuthor) els.editorAuthor.textContent = mode === 'edit' && article ? article.author : getAuthorName();
}

function setEditorBusy(busy) {
  if (!els.form) return;
  els.form.classList.toggle('is-busy', busy);
  els.form.setAttribute('aria-busy', String(busy));
}

function resetEditorState() {
  state.editor = createEditorState();
  els.form?.reset();
  clearEditorError();
  applyErrors({}, { showAll: true });
  updateDirtyHint();
}

async function openNew() {
  if (state.view === 'editor' && isDirty()) {
    const ok = await confirmDiscard();
    if (!ok) return;
  }

  resetEditorState();
  state.editor.clearanceManual = false;
  formDefaults();
  setEditorBusy(false);
  setButtonLoading(els.submit, false);
  setEditorHeading('new');
  state.editor.snapshot = JSON.stringify(readArticleForm(els.form));
  updateDirtyHint();
  updateCounters();
  updateClassHint();
  await switchView('editor', { skipGuard: true });
  els.form.number.focus();
}

function formDefaults() {
  const form = els.form;
  form.objectClass.value = 'Safe';
  form.status.value = 'contained';
  form.clearance.value = '';
  form.featured.checked = false;
  updateAutoClearance(true);
}

async function openEdit(slug) {
  const article = state.articles.find((item) => item.slug === slug);
  if (!article) {
    showToast('Документ не найден — возможно, он уже удалён из архива.', { type: 'warning' });
    renderAll();
    return;
  }

  if (state.view === 'editor' && isDirty()) {
    const ok = await confirmDiscard();
    if (!ok) return;
  }

  resetEditorState();
  state.editor.mode = 'edit';
  state.editor.originalSlug = article.slug;
  state.editor.existing = article;
  state.editor.clearanceManual = true;

  const form = els.form;
  form.number.value = article.number;
  form.objectClass.value = article.objectClass;
  form.title.value = article.title;
  form.status.value = article.status;
  form.clearance.value = article.clearance;
  form.tags.value = article.tags.join(', ');
  form.excerpt.value = article.excerpt;
  form.containment.value = article.containment;
  form.description.value = article.description;
  form.addendum.value = article.addendum || '';
  form.featured.checked = Boolean(article.featured);

  setEditorBusy(false);
  setButtonLoading(els.submit, false);
  setEditorHeading('edit', article);
  state.editor.snapshot = JSON.stringify(readArticleForm(form));
  updateDirtyHint();
  updateCounters();
  updateClassHint();
  clearEditorError();
  applyErrors({}, { showAll: true });
  await switchView('editor', { skipGuard: true });
  form.number.focus();
}

async function leaveEditor() {
  if (state.view !== 'editor') return;
  if (isDirty()) {
    const ok = await confirmDiscard();
    if (!ok) return;
  }
  resetEditorState();
  await switchView('documents', { skipGuard: true });
}

/* ------------------------------------------------------------------ */
/*  Предпросмотр и сохранение                                          */
/* ------------------------------------------------------------------ */

function cleanPreviewTitle(value) {
  return String(value ?? '').trim().replace(/^[«"“]+/, '').replace(/[»"”]+$/, '').trim();
}

function buildPreviewArticle(input) {
  const existing = state.editor.mode === 'edit' ? state.editor.existing : null;
  const number = normalizeNumber(input.number) || 'SCP-XXXX';
  const title = cleanPreviewTitle(input.title) || 'Без названия';
  const objectClass = input.objectClass in OBJECT_CLASSES ? input.objectClass : 'Safe';
  const status = input.status in STATUSES ? input.status : 'contained';
  const clearance = String(input.clearance || '').trim().toUpperCase() || getDefaultClearance(objectClass, number);
  const now = new Date().toISOString();

  return {
    slug: 'preview',
    number,
    title,
    objectClass,
    status,
    clearance,
    tags: parseTags(input.tags).slice(0, 8),
    excerpt: String(input.excerpt || '').trim() || 'Краткое описание документа появится здесь.',
    containment: String(input.containment || '').trim() || '*Раздел «Условия содержания» пока не заполнен.*',
    description: String(input.description || '').trim() || '*Раздел «Описание» пока не заполнен.*',
    addendum: String(input.addendum || '').trim(),
    featured: Boolean(input.featured),
    author: existing?.author || getAuthorName(),
    updatedBy: getAuthorName(),
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };
}

function openPreview() {
  const input = readArticleForm(els.form);
  const article = buildPreviewArticle(input);
  const classInfo = getClassInfo(article.objectClass) || { key: 'unknown', label: article.objectClass, ru: '' };

  const bodyHtml = `
    <div class="preview-doc">
      <div class="preview-doc__meta">
        ${classBadgeHtml(article.objectClass)}
        ${statusBadgeHtml(article.status)}
        <span class="preview-doc__clearance">Допуск ${escapeHtml(article.clearance)}</span>
        <span class="preview-doc__flag">${icons.eye}<span>Черновик</span></span>
      </div>
      <h3 class="preview-doc__title">${escapeHtml(article.number)} «${escapeHtml(article.title)}»</h3>
      <p class="preview-doc__excerpt">${escapeHtml(article.excerpt)}</p>
      ${article.tags.length ? `<div class="preview-doc__tags">${article.tags.map((tag) => `<span class="tag">#${escapeHtml(tag)}</span>`).join('')}</div>` : ''}
      <div class="preview-doc__sheet doc-sheet" data-class="${classInfo.key}">
        <div class="doc-sheet__top">
          <span class="doc-sheet__file">Предпросмотр документа</span>
          <span class="doc-sheet__class">${escapeHtml(classInfo.label)} · ${escapeHtml(classInfo.ru || '')}</span>
        </div>
        ${documentSheetHtml(article)}
      </div>
    </div>
  `;

  openModal({
    title: 'Предпросмотр документа',
    subtitle: `${article.number} · так документ увидят читатели`,
    size: 'xl',
    bodyHtml,
    actions: [
      {
        label: 'Вернуться к редактированию',
        variant: 'primary',
        icon: icons.edit,
        autofocus: true,
      },
    ],
  });
}

async function handleSubmit(event) {
  event.preventDefault();
  if (state.saving) return;

  clearEditorError();
  state.editor.showAllErrors = true;
  const { result, input } = validateForm();
  if (!result.ok) {
    applyErrors(result.errors, { showAll: true });
    showEditorError('Проверьте выделенные поля — документ пока не сохранён.');
    focusFirstError(result.errors);
    return;
  }

  const isEdit = state.editor.mode === 'edit';
  const originalSlug = state.editor.originalSlug;
  const existingSnapshot = state.editor.existing;
  const author = getAuthorName();

  state.saving = true;
  setEditorBusy(true);
  setButtonLoading(els.submit, true, isEdit ? 'Сохраняем изменения…' : 'Публикуем документ…');

  try {
    const outcome = await state.store.commit(
      (current) => {
        const currentExisting = isEdit
          ? current.find((article) => article.slug === originalSlug) || existingSnapshot
          : null;
        const check = validateArticleInput(input, { articles: current, existing: currentExisting, author });
        if (!check.ok) throw new FormValidationError(check.errors);
        return {
          articles: upsertArticle(current, check.article, originalSlug),
          result: check.article,
        };
      },
      (article) => (isEdit
        ? `docs: обновлён ${article.number} «${article.title}»`
        : `docs: опубликован ${article.number} «${article.title}»`),
    );

    state.articles = outcome.articles;
    state.updatedAt = outcome.updatedAt;
    state.editor.snapshot = JSON.stringify(readArticleForm(els.form));
    state.saving = false;
    setButtonLoading(els.submit, false);
    setEditorBusy(false);
    updateDirtyHint();
    renderAll();

    showToast(
      isEdit
        ? `Документ ${outcome.result.number} обновлён. Изменения появятся на сайте после обновления GitHub Pages — обычно через 1–2 минуты.`
        : `Документ ${outcome.result.number} опубликован. Он появится в архиве после обновления GitHub Pages — обычно через 1–2 минуты.`,
      { type: 'success', duration: 6500 },
    );

    await switchView('documents', { skipGuard: true });
  } catch (error) {
    state.saving = false;
    setButtonLoading(els.submit, false);
    setEditorBusy(false);

    if (error instanceof FormValidationError) {
      applyErrors(error.errors, { showAll: true });
      showEditorError('Пока вы редактировали, архив изменился. Проверьте выделенные поля и сохраните ещё раз.');
      focusFirstError(error.errors);
      return;
    }

    if (handleAuthError(error)) return;

    const message = describeApiError(error, 'default');
    showEditorError(message);
    showToast(message, { type: 'error', duration: 6000 });
  }
}

/* ------------------------------------------------------------------ */
/*  Удаление и обновление архива                                       */
/* ------------------------------------------------------------------ */

async function deleteArticle(slug) {
  const article = state.articles.find((item) => item.slug === slug);
  if (!article) return;

  const ok = await confirmDialog({
    title: 'Удалить документ из архива?',
    message: `Документ ${article.number} «${article.title}» будет удалён из открытого архива. Запись исчезнет с сайта после обновления GitHub Pages; история коммитов сохранится, но восстановить документ через терминал будет нельзя.`,
    confirmLabel: 'Удалить документ',
    cancelLabel: 'Оставить',
    danger: true,
    icon: icons.trash,
  });
  if (!ok) return;

  try {
    const outcome = await state.store.commit(
      (current) => {
        const target = current.find((item) => item.slug === slug);
        if (!target) throw new Error('Этот документ уже удалён из архива. Список обновлён.');
        return { articles: removeArticle(current, slug), result: target };
      },
      (target) => `docs: удалён ${target.number} «${target.title}»`,
    );

    state.articles = outcome.articles;
    state.updatedAt = outcome.updatedAt;

    if (state.view === 'editor' && state.editor.originalSlug === slug) {
      resetEditorState();
    }
    renderAll();
    showToast(
      `Документ ${article.number} удалён из архива. Изменения появятся на сайте после обновления GitHub Pages.`,
      { type: 'success', duration: 6000 },
    );
  } catch (error) {
    if (handleAuthError(error)) return;
    if (error instanceof ApiError) {
      showToast(describeApiError(error, 'default'), { type: 'error', duration: 6000 });
    } else {
      showToast(error.message || 'Не удалось удалить документ.', { type: 'error' });
      await refreshArchive();
    }
  }
}

async function refreshArchive() {
  if (!state.store) return;
  try {
    await state.store.load();
    state.articles = state.store.articles;
    state.updatedAt = state.store.updatedAt;
    renderAll();
  } catch (error) {
    if (!handleAuthError(error)) {
      showToast(describeApiError(error, 'default'), { type: 'error' });
    }
  }
}

/* ------------------------------------------------------------------ */
/*  Команда: список сотрудников и приглашения                          */
/* ------------------------------------------------------------------ */

function isRepoAdmin() {
  return Boolean(state.repo?.permissions?.admin);
}

function getMemberRole(member) {
  const login = String(member.login || '').toLowerCase();
  if (login === SITE_CONFIG.repoOwner.toLowerCase()) {
    return { label: 'Владелец репозитория', tone: 'owner', note: 'Полный доступ и управление командой' };
  }
  const permissions = member.permissions || {};
  if (permissions.admin) return { label: 'Администратор', tone: 'admin', note: 'Полный доступ, включая управление командой' };
  if (permissions.maintain) return { label: 'Сопровождающий', tone: 'maintain', note: 'Публикация документов и управление репозиторием' };
  if (permissions.push) return { label: 'Сотрудник · Write', tone: 'write', note: 'Публикация и редактирование документов' };
  return { label: 'Только чтение', tone: 'read', note: 'Нет прав на публикацию документов' };
}

function teamAvatarHtml(member) {
  const url = String(member.avatar_url || '');
  if (url.startsWith('https://avatars.githubusercontent.com/')) {
    return `<img class="team-row__avatar" src="${escapeHtml(url)}" alt="" width="42" height="42" loading="lazy" referrerpolicy="no-referrer">`;
  }
  return `<span class="team-row__avatar team-row__avatar--initials" aria-hidden="true">${escapeHtml(getInitials(member.login || 'SC'))}</span>`;
}

function showTeamError(message) {
  if (!els.teamError) return;
  els.teamError.textContent = message;
  els.teamError.hidden = !message;
}

function setTeamBusy(busy) {
  if (els.teamRefresh) {
    els.teamRefresh.disabled = busy;
    els.teamRefresh.classList.toggle('is-spinning', busy);
  }
}

function renderTeam() {
  if (!els.teamList) return;

  const admin = isRepoAdmin();
  if (els.teamInvitePanel) els.teamInvitePanel.hidden = !(admin && state.team.loaded);
  setTeamBusy(state.team.loading);

  if (state.team.loading && !state.team.loaded) {
    els.teamList.innerHTML = `
      <div class="team-loading">
        <span class="spinner" aria-hidden="true"></span>
        <span>Загружаем список сотрудников из GitHub…</span>
      </div>
    `;
    return;
  }

  if (state.team.error) {
    els.teamList.innerHTML = `
      <div class="state-block state-block--compact">
        <div class="state-block__icon">${icons.alert}</div>
        <h3 class="state-block__title">Список сотрудников недоступен</h3>
        <p class="state-block__text">${escapeHtml(state.team.error)}</p>
        <div class="state-block__actions">
          <button class="btn btn--ghost btn--sm" type="button" data-team-retry>${icons.refresh}<span>Попробовать снова</span></button>
          <a class="btn btn--ghost btn--sm" href="${escapeHtml(getRepoSettingsUrl('settings/access'))}" target="_blank" rel="noopener noreferrer">${icons.external}<span>Открыть настройки GitHub</span></a>
        </div>
      </div>
    `;
    return;
  }

  const members = state.team.members;
  if (!members.length) {
    els.teamList.innerHTML = `
      <div class="team-empty">
        <p>GitHub не вернул список коллабораторов. Управлять доступом можно в настройках репозитория.</p>
        <a class="text-link" href="${escapeHtml(getRepoSettingsUrl('settings/access'))}" target="_blank" rel="noopener noreferrer">Настройки доступа ${icons.external}</a>
      </div>
    `;
    return;
  }

  const currentLogin = String(state.user?.login || '').toLowerCase();
  const sorted = members.slice().sort((a, b) => {
    const rank = (member) => {
      const login = String(member.login || '').toLowerCase();
      if (login === SITE_CONFIG.repoOwner.toLowerCase()) return 0;
      if (login === currentLogin) return 1;
      return 2;
    };
    return rank(a) - rank(b) || String(a.login).localeCompare(String(b.login));
  });

  els.teamList.innerHTML = `
    <ul class="team-items">
      ${sorted.map((member) => {
        const login = String(member.login || '');
        const role = getMemberRole(member);
        const isSelf = login.toLowerCase() === currentLogin;
        const isOwner = login.toLowerCase() === SITE_CONFIG.repoOwner.toLowerCase();
        const htmlUrl = String(member.html_url || '');
        const profileUrl = htmlUrl.startsWith('https://github.com/') ? htmlUrl : `https://github.com/${encodeURIComponent(login)}`;
        const canRemove = admin && !isSelf && !isOwner;
        return `
          <li class="team-row" data-login="${escapeHtml(login)}">
            ${teamAvatarHtml(member)}
            <div class="team-row__main">
              <div class="team-row__name">
                <strong>${escapeHtml(login)}</strong>
                ${isSelf ? '<span class="team-row__you">это вы</span>' : ''}
              </div>
              <span class="team-row__note">${escapeHtml(role.note)}</span>
            </div>
            <span class="role-badge role-badge--${role.tone}">${escapeHtml(role.label)}</span>
            <div class="team-row__actions">
              <a class="icon-btn icon-btn--sm" href="${escapeHtml(profileUrl)}" target="_blank" rel="noopener noreferrer" aria-label="Профиль ${escapeHtml(login)} на GitHub" title="Профиль на GitHub">${icons.external}</a>
              ${canRemove ? `<button class="icon-btn icon-btn--sm icon-btn--danger" type="button" data-remove-member="${escapeHtml(login)}" aria-label="Отозвать доступ у ${escapeHtml(login)}" title="Отозвать доступ">${icons.trash}</button>` : ''}
            </div>
          </li>
        `;
      }).join('')}
    </ul>
    ${admin ? '' : '<p class="team-note">Управление сотрудниками доступно только администратору репозитория. Вы можете открыть настройки доступа на GitHub.</p>'}
  `;
}

async function loadTeam({ force = false } = {}) {
  if (!els.teamList) return;
  if (state.team.loading) return;
  if (state.team.loaded && !force) {
    renderTeam();
    return;
  }

  state.team.loading = true;
  state.team.error = '';
  showTeamError('');
  if (force) state.team.loaded = false;
  renderTeam();

  try {
    const members = await githubApi.listCollaborators(state.token, SITE_CONFIG.repoOwner, SITE_CONFIG.repoName);
    state.team.members = Array.isArray(members) ? members : [];
    state.team.loaded = true;
  } catch (error) {
    if (handleAuthError(error)) return;
    state.team.loaded = false;
    state.team.error = describeApiError(error, 'team');
  } finally {
    state.team.loading = false;
    if (state.view === 'team') renderTeam();
  }
}

async function handleInvite(event) {
  event.preventDefault();
  showTeamError('');
  const username = els.teamInviteInput.value.trim().replace(/^@/, '');
  if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(username)) {
    showTeamError('Укажите корректный логин на GitHub: латинские буквы, цифры и дефис, до 39 символов.');
    els.teamInviteInput.focus();
    return;
  }

  setButtonLoading(els.teamInviteSubmit, true, 'Отправляем…');
  try {
    await githubApi.inviteCollaborator(state.token, SITE_CONFIG.repoOwner, SITE_CONFIG.repoName, username);
    els.teamInviteInput.value = '';
    showToast(
      `Приглашение отправлено пользователю @${username}. Он сможет публиковать документы после того, как примет приглашение в GitHub.`,
      { type: 'success', duration: 6500 },
    );
    await loadTeam({ force: true });
  } catch (error) {
    if (handleAuthError(error)) return;
    if (error instanceof ApiError && error.status === 404) {
      showTeamError(`Пользователь @${username} не найден на GitHub. Проверьте логин.`);
    } else if (error instanceof ApiError && error.status === 422) {
      showTeamError('Не удалось отправить приглашение: проверьте логин или наличие у пользователя доступа к репозиторию.');
    } else {
      showTeamError(describeApiError(error, 'team'));
    }
  } finally {
    setButtonLoading(els.teamInviteSubmit, false);
  }
}

async function handleRemoveMember(username, button) {
  const ok = await confirmDialog({
    title: 'Отозвать доступ сотрудника?',
    message: `Пользователь @${username} потеряет доступ к репозиторию архива. Его ключ доступа больше не сможет публиковать и изменять документы.`,
    confirmLabel: 'Отозвать доступ',
    cancelLabel: 'Оставить',
    danger: true,
    icon: icons.trash,
  });
  if (!ok) return;

  button.disabled = true;
  try {
    await githubApi.removeCollaborator(state.token, SITE_CONFIG.repoOwner, SITE_CONFIG.repoName, username);
    showToast(`Доступ пользователя @${username} отозван.`, { type: 'success' });
    await loadTeam({ force: true });
  } catch (error) {
    button.disabled = false;
    if (handleAuthError(error)) return;
    showToast(describeApiError(error, 'team'), { type: 'error' });
  }
}

/* ------------------------------------------------------------------ */
/*  События                                                            */
/* ------------------------------------------------------------------ */

function handleLogout() {
  const doLogout = () => {
    signOut();
    updateHeaderAuth();
    window.location.assign('login.html');
  };

  if (state.view === 'editor' && isDirty()) {
    confirmDialog({
      title: 'Выйти без сохранения?',
      message: 'В редакторе остались несохранённые изменения. При выходе они будут потеряны.',
      confirmLabel: 'Выйти',
      cancelLabel: 'Остаться',
      danger: true,
      icon: icons.logout,
    }).then((ok) => { if (ok) doLogout(); });
    return;
  }
  doLogout();
}

function bindEvents() {
  // Навигация терминала.
  document.querySelectorAll('.console-nav [data-view]').forEach((button) => {
    button.addEventListener('click', () => {
      if (button.dataset.view !== state.view) switchView(button.dataset.view);
    });
  });

  // Делегирование действий «Новый документ», «Редактировать», «Удалить».
  document.addEventListener('click', (event) => {
    const newButton = event.target.closest('[data-action="new"]');
    if (newButton) {
      openNew();
      return;
    }

    const editButton = event.target.closest('[data-action-edit]');
    if (editButton) {
      openEdit(editButton.dataset.actionEdit);
      return;
    }

    const deleteButton = event.target.closest('[data-action-delete]');
    if (deleteButton) {
      deleteArticle(deleteButton.dataset.actionDelete);
      return;
    }

    if (event.target.closest('[data-action="goto-documents"]')) {
      switchView('documents');
      return;
    }

    if (event.target.closest('[data-action="back-to-documents"]')) {
      leaveEditor();
      return;
    }

    if (event.target.closest('[data-action-clear-search]')) {
      state.search = '';
      if (els.search) els.search.value = '';
      renderDocuments();
      els.search?.focus();
      return;
    }

    if (event.target.closest('[data-team-retry]')) {
      loadTeam({ force: true });
    }
  });

  els.search?.addEventListener('input', debounce(() => {
    state.search = els.search.value;
    renderDocuments();
  }, 120));

  // Редактор.
  els.form?.addEventListener('submit', handleSubmit);
  els.preview?.addEventListener('click', openPreview);
  document.getElementById('editor-cancel')?.addEventListener('click', leaveEditor);

  els.form?.addEventListener('input', (event) => {
    const name = event.target.name;
    if (name === 'clearance') {
      state.editor.clearanceManual = Boolean(els.form.clearance.value.trim());
    }
    liveValidate();
  });

  els.form?.addEventListener('change', (event) => {
    if (event.target.name === 'objectClass' || event.target.name === 'number') {
      updateAutoClearance();
      updateClassHint();
    }
    liveValidate();
  });

  els.form?.addEventListener('focusout', (event) => {
    const name = event.target.name;
    if (!name) return;
    state.editor.touched.add(name);
    const { result } = validateForm();
    if (result.errors[name]) setFieldError(name, result.errors[name]);
    else setFieldError(name, '');
  });

  // Команда.
  els.teamRefresh?.addEventListener('click', () => loadTeam({ force: true }));
  els.teamInviteForm?.addEventListener('submit', handleInvite);
  els.teamList?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-remove-member]');
    if (button) handleRemoveMember(button.dataset.removeMember, button);
  });

  // Выход.
  document.getElementById('staff-logout')?.addEventListener('click', handleLogout);
  document.getElementById('console-logout')?.addEventListener('click', handleLogout);

  window.addEventListener('beforeunload', (event) => {
    if (state.authenticated && state.view === 'editor' && isDirty()) {
      event.preventDefault();
      event.returnValue = '';
    }
  });
}

/* ------------------------------------------------------------------ */
/*  Старт                                                              */
/* ------------------------------------------------------------------ */

async function initStaff() {
  initChrome();
  cacheElements();
  bindEvents();

  if (!isRepoConfigured()) {
    showGateError({
      title: 'Терминал ещё не подключён',
      message: 'Сайт пока не связан с репозиторием GitHub. Администратору нужно указать repoOwner и repoName в файле assets/js/config.js и опубликовать изменения — после этого вход сотрудников станет доступен.',
      actions: [{ label: 'На главную', href: 'index.html', variant: 'primary' }],
    });
    return;
  }

  if (!getToken()) {
    redirectToLogin();
    return;
  }

  let session = null;
  try {
    session = await validateStoredSession();
  } catch (error) {
    if (error instanceof AuthError) {
      if (error.network) {
        showGateError({
          title: 'GitHub недоступен',
          message: error.message,
          retry: true,
          actions: [{ label: 'На главную', href: 'index.html' }],
        });
        return;
      }
      if (error.status === 401 || error.status === 404) {
        redirectToLogin('expired');
        return;
      }
      showGateError({
        title: 'Доступ не подтверждён',
        message: error.message,
        actions: [
          { label: 'Войти заново', href: 'login.html?next=staff.html', variant: 'primary' },
          { label: 'На главную', href: 'index.html' },
        ],
      });
      return;
    }
    throw error;
  }

  if (!session) {
    redirectToLogin();
    return;
  }

  state.token = session.token;
  state.user = session.user;
  state.repo = session.repo;
  state.store = new GitHubArchiveStore({ token: session.token, branch: SITE_CONFIG.branch });

  try {
    await state.store.load();
    state.articles = state.store.articles;
    state.updatedAt = state.store.updatedAt;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      redirectToLogin('expired');
      return;
    }
    const message = error instanceof ArchiveNotFoundError
      ? error.message
      : describeApiError(error, 'default');
    showGateError({
      title: 'Не удалось загрузить архив',
      message,
      retry: true,
      actions: [{ label: 'На главную', href: 'index.html' }],
    });
    return;
  }

  state.authenticated = true;
  showApp();
  renderAll();
  updateHeaderAuth();

  const editSlug = (new URLSearchParams(window.location.search).get('edit') || '').trim().toLowerCase();
  if (editSlug) {
    const target = state.articles.find((article) => article.slug === editSlug);
    if (target) await openEdit(target.slug);
    else showToast('Документ для редактирования не найден — возможно, он был удалён.', { type: 'warning' });
  }
}

initStaff();
