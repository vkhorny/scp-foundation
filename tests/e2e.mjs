/**
 * Сквозной сценарий терминала сотрудника и публичных страниц.
 *
 * Запускает локальный сервер (scripts/serve.mjs), открывает сайт в установленном
 * Edge/Chrome через playwright-core и подменяет GitHub API моком в памяти.
 * Реальный репозиторий и токены не используются.
 *
 * Запуск:  npm install && npm run test:e2e
 * Переменные окружения:
 *   E2E_BROWSER — путь к Chromium-совместимому браузеру (если не найден автоматически);
 *   E2E_SHOTS   — папка для скриншотов (по умолчанию не сохраняются);
 *   E2E_HEADED  — 1, чтобы открыть окно браузера.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { SITE_CONFIG } from '../assets/js/config.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// Мок повторяет владельца и имя репозитория из config.js, чтобы тест
// продолжал работать после публикации сайта под реальным аккаунтом.
const OWNER = SITE_CONFIG.repoOwner || 'demo-owner';
const REPO = SITE_CONFIG.repoName || 'scp-foundation';
const SLUG = `${OWNER}/${REPO}`;
const REPO_API = `/repos/${SLUG}`;
const SHOTS = process.env.E2E_SHOTS ? resolve(process.env.E2E_SHOTS) : null;
if (SHOTS) await mkdir(SHOTS, { recursive: true });

async function shoot(page, name) {
  if (!SHOTS) return;
  await page.screenshot({ path: resolve(SHOTS, `${name}.png`), fullPage: false }).catch(() => {});
}

function findBrowser() {
  if (process.env.E2E_BROWSER) return process.env.E2E_BROWSER;
  const candidates = {
    win32: [
      'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
      'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
      'C:/Program Files/Google/Chrome/Application/chrome.exe',
      'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    ],
    darwin: [
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    ],
    linux: ['/usr/bin/microsoft-edge', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'],
  }[process.platform] || [];
  const found = candidates.find((candidate) => existsSync(candidate));
  if (!found) {
    throw new Error('Не найден Edge или Chrome. Укажите путь к браузеру в переменной E2E_BROWSER.');
  }
  return found;
}

function getFreePort() {
  return new Promise((resolvePort, reject) => {
    const probe = createServer();
    probe.unref();
    probe.on('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolvePort(port));
    });
  });
}

async function startServer(port) {
  const child = spawn(process.execPath, [resolve(ROOT, 'scripts/serve.mjs')], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout.on('data', (chunk) => { log += chunk; });
  child.stderr.on('data', (chunk) => { log += chunk; });

  const base = `http://127.0.0.1:${port}`;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (child.exitCode !== null) throw new Error(`Локальный сервер завершился: ${log}`);
    try {
      const response = await fetch(`${base}/index.html`);
      if (response.ok) return { child, base };
    } catch {
      // сервер ещё запускается
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
  }
  child.kill();
  throw new Error(`Локальный сервер не ответил за 6 секунд: ${log}`);
}

const rawArchive = JSON.parse(await readFile(resolve(ROOT, 'data/articles.json'), 'utf8'));
const port = await getFreePort();
const { child: serverProcess, base: BASE } = await startServer(port);

/* ------------------------------------------------------------------ */
/*  Мок GitHub API                                                     */
/* ------------------------------------------------------------------ */

const adminUser = { login: 'archivist', name: 'Николай Соколов', avatar_url: 'https://avatars.githubusercontent.com/u/101?v=4', html_url: 'https://github.com/archivist' };
const editorUser = { login: 'scribe', name: 'Мария Ветрова', avatar_url: '', html_url: 'https://github.com/scribe' };
const readerUser = { login: 'guest', name: 'Гость', avatar_url: '', html_url: 'https://github.com/guest' };
const perms = (p) => ({ admin: false, maintain: false, push: false, triage: false, pull: true, ...p });

const state = {
  archive: structuredClone(rawArchive),
  shaCounter: 0,
  sha: 'sha-0',
  tokens: {
    github_pat_valid: { user: adminUser, permissions: perms({ admin: true, maintain: true, push: true, triage: true }) },
    github_pat_editor: { user: editorUser, permissions: perms({ push: true }) },
    github_pat_reader: { user: readerUser, permissions: perms({}) },
  },
  collaborators: [
    { login: OWNER, avatar_url: '', html_url: `https://github.com/${OWNER}`, permissions: perms({ admin: true, maintain: true, push: true, triage: true }) },
    { login: 'archivist', avatar_url: 'https://avatars.githubusercontent.com/u/101?v=4', html_url: 'https://github.com/archivist', permissions: perms({ admin: true, maintain: true, push: true }) },
    { login: 'colleague', avatar_url: '', html_url: 'https://github.com/colleague', permissions: perms({ push: true }) },
  ],
  requests: [],
  failNextPut: null,
  rejectAll: false,
  networkDown: false,
  inviteCalls: 0,
  blankConfig: false,
};

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, content-type, accept, x-github-api-version',
  'Access-Control-Max-Age': '600',
  'Content-Type': 'application/json; charset=utf-8',
};

function json(route, status, data) {
  return route.fulfill({ status, headers: CORS, body: JSON.stringify(data) });
}

function serializeArchive() {
  return `${JSON.stringify(state.archive, null, 2)}\n`;
}

function sessionFromRequest(request) {
  const auth = request.headers()['authorization'] || '';
  const token = auth.replace(/^Bearer\s+/i, '');
  return { token, session: state.tokens[token] || null };
}

async function handleApi(route) {
  const request = route.request();
  const method = request.method();
  const url = new URL(request.url());
  const path = url.pathname;

  if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });

  let body;
  try { body = request.postDataJSON(); } catch { body = undefined; }
  state.requests.push({ method, path: path + url.search, body });

  if (state.networkDown) return route.abort('failed');

  const { session } = sessionFromRequest(request);
  if (state.rejectAll || !session) {
    return json(route, 401, { message: 'Bad credentials' });
  }

  if (method === 'GET' && path === '/user') return json(route, 200, session.user);

  if (method === 'GET' && path === REPO_API) {
    return json(route, 200, {
      full_name: SLUG,
      html_url: `https://github.com/${SLUG}`,
      default_branch: 'main',
      permissions: session.permissions,
    });
  }

  if (method === 'GET' && path === `${REPO_API}/contents/data/articles.json`) {
    return json(route, 200, {
      type: 'file',
      encoding: 'base64',
      sha: state.sha,
      content: Buffer.from(serializeArchive(), 'utf8').toString('base64'),
    });
  }

  if (method === 'PUT' && path === `${REPO_API}/contents/data/articles.json`) {
    if (!session.permissions.push) return json(route, 403, { message: 'Resource not accessible by personal access token' });
    if (state.failNextPut && state.failNextPut.times > 0) {
      const failure = state.failNextPut;
      failure.times -= 1;
      if (failure.times <= 0) state.failNextPut = null;
      return json(route, failure.status, { message: failure.message });
    }
    if (body.sha !== state.sha) {
      return json(route, 409, { message: `data/articles.json does not match ${body.sha}` });
    }
    state.archive = JSON.parse(Buffer.from(body.content, 'base64').toString('utf8'));
    state.shaCounter += 1;
    state.sha = `sha-${state.shaCounter}`;
    return json(route, 200, {
      content: { sha: state.sha },
      commit: { html_url: `https://github.com/${SLUG}/commit/mock-${state.shaCounter}` },
    });
  }

  if (path === `${REPO_API}/collaborators` && method === 'GET') {
    if (!session.permissions.admin) return json(route, 403, { message: 'Must have admin rights to Repository.' });
    return json(route, 200, state.collaborators);
  }

  const collabPrefix = `${REPO_API}/collaborators/`;
  const collabName = path.startsWith(collabPrefix) ? path.slice(collabPrefix.length) : '';
  if (collabName && !collabName.includes('/')) {
    const username = decodeURIComponent(collabName);
    if (!session.permissions.admin) return json(route, 403, { message: 'Must have admin rights to Repository.' });
    if (method === 'PUT') {
      state.inviteCalls += 1;
      if (username.toLowerCase() === 'ghost-does-not-exist') return json(route, 404, { message: 'Not Found' });
      if (!state.collaborators.some((m) => m.login.toLowerCase() === username.toLowerCase())) {
        state.collaborators.push({ login: username, avatar_url: '', html_url: `https://github.com/${username}`, permissions: perms({ push: true }) });
      }
      return json(route, 201, {});
    }
    if (method === 'DELETE') {
      state.collaborators = state.collaborators.filter((m) => m.login.toLowerCase() !== username.toLowerCase());
      return route.fulfill({ status: 204, headers: CORS });
    }
  }

  return json(route, 404, { message: `Mock не знает маршрут ${method} ${path}` });
}

/* ------------------------------------------------------------------ */
/*  Запуск браузера и контекста                                        */
/* ------------------------------------------------------------------ */

const browser = await chromium.launch({
  executablePath: findBrowser(),
  headless: process.env.E2E_HEADED !== '1',
});

const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
const publicDataPattern = /\/data\/articles\.json(\?.*)?$/;

// Подмена config.js на пустую конфигурацию — для проверки экрана «Терминал ещё не подключён».
await context.route(/\/assets\/js\/config\.js(\?.*)?$/, (route) => {
  if (!state.blankConfig) return route.fallback();
  return route.fulfill({
    status: 200,
    contentType: 'text/javascript; charset=utf-8',
    body: [
      "export const SITE_CONFIG = { repoOwner: '', repoName: '', branch: 'main', dataPath: 'data/articles.json', repoDefaultBranch: 'main' };",
      'export function isRepoConfigured() { return false; }',
      "export function getRepoSlug() { return ''; }",
      "export function getRepoUrl() { return 'https://github.com'; }",
      "export function getRepoSettingsUrl() { return 'https://github.com/settings/repositories'; }",
      "export function getTokenSettingsUrl() { return 'https://github.com/settings/personal-access-tokens/new'; }",
      '',
    ].join('\n'),
  });
});
await context.route(publicDataPattern, async (route) => {
  const url = new URL(route.request().url());
  if (url.hostname === 'api.github.com') return route.fallback();
  return route.fulfill({
    status: 200,
    contentType: 'application/json; charset=utf-8',
    body: serializeArchive(),
  });
});
await context.route('https://api.github.com/**', handleApi);
await context.route('https://avatars.githubusercontent.com/**', (route) => route.fulfill({
  status: 200,
  contentType: 'image/svg+xml',
  body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" fill="#24303a"/><circle cx="20" cy="20" r="10" fill="#e24a3c"/></svg>',
}));

const page = await context.newPage();
const jsErrors = [];
page.on('pageerror', (error) => jsErrors.push(`[pageerror] ${error.message}`));
page.on('console', (msg) => {
  const text = msg.text();
  if (msg.type() !== 'error') return;
  if (/Failed to load resource/.test(text)) return;
  if (/Content Security Policy|Refused to|CSP/i.test(text)) jsErrors.push(`[csp] ${text}`);
});

const results = [];
async function step(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`PASS  ${name}`);
  } catch (error) {
    results.push({ name, ok: false, error: error.message });
    console.log(`FAIL  ${name}`);
    console.log(`      ${String(error.message).split('\n').slice(0, 5).join('\n      ')}`);
    await shoot(page, `fail-${results.length}`);
  }
}

const apiCalls = (method, part) => state.requests.filter((r) => r.method === method && r.path.includes(part));

async function waitForModalGone() {
  await page.waitForFunction(() => !document.querySelector('.modal-backdrop'), null, { timeout: 4000 });
}

/* ------------------------------------------------------------------ */
/*  Сценарий 1. Вход, обзор, документы                                 */
/* ------------------------------------------------------------------ */

await step('Вход с неверным ключом показывает ошибку и не пускает в терминал', async () => {
  await page.goto(`${BASE}/login.html`, { waitUntil: 'domcontentloaded' });
  await page.fill('#token-input', 'github_pat_wrong');
  await page.click('#login-submit');
  await page.waitForSelector('#login-error:not([hidden])', { timeout: 8000 });
  const text = await page.textContent('#login-error-text');
  assert.match(text, /Ключ недействителен/);
  assert.equal(await page.evaluate(() => sessionStorage.getItem('scp.archive.staff.token')), null);
  assert.equal(new URL(page.url()).pathname, '/login.html');
});

await step('Вход с ключом без прав записи отклоняется с понятным сообщением', async () => {
  await page.fill('#token-input', 'github_pat_reader');
  await page.click('#login-submit');
  await page.waitForSelector('#login-error:not([hidden])', { timeout: 8000 });
  await page.waitForFunction(() => /ролью Write/.test(document.querySelector('#login-error-text')?.textContent || ''), null, { timeout: 8000 });
  assert.equal(await page.evaluate(() => sessionStorage.getItem('scp.archive.staff.token')), null);
});

await step('Вход с валидным ключом открывает терминал и показывает данные сотрудника', async () => {
  await page.fill('#token-input', 'github_pat_valid');
  await page.click('#login-submit');
  await page.waitForURL(/staff\.html$/, { timeout: 10000 });
  await page.waitForSelector('#staff-app:not([hidden])', { timeout: 15000 });
  assert.equal(await page.getAttribute('#staff-app', 'hidden'), null);
  assert.match(await page.textContent('.staff-head [data-user-name]'), /Николай Соколов/);
  assert.match(await page.textContent('.staff-head [data-user-login]'), /@archivist/);
  assert.match(await page.textContent('[data-greeting]'), /С возвращением, Николай/);
  assert.equal(await page.textContent('.console-repo [data-repo-name]'), SLUG);
  assert.equal(await page.textContent('.console-repo [data-branch]'), 'main');
  assert.equal(await page.getAttribute('[data-repo-access-link]', 'href'), `https://github.com/${SLUG}/settings/access`);
  assert.equal(await page.locator('.staff-user__avatar img').count(), 1, 'аватар GitHub должен отображаться');
  assert.equal(await page.evaluate(() => sessionStorage.getItem('scp.archive.staff.token')), 'github_pat_valid');
});

await step('Обзор показывает 4 статистики и последние обновлённые документы', async () => {
  assert.equal(await page.locator('#overview-stats .stat-card').count(), 4);
  assert.equal(await page.locator('#overview-stats .stat-card').first().locator('.stat-card__value').textContent(), '08');
  assert.equal(await page.locator('#overview-stats .stat-card').nth(1).locator('.stat-card__value').textContent(), '05');
  assert.match(await page.locator('#overview-stats .stat-card').nth(2).locator('.stat-card__value').textContent(), /1420/);
  assert.equal(await page.locator('#recent-list .recent-item').count(), 5);
  assert.equal(await page.textContent('[data-doc-count]'), '8');
  await shoot(page, 'staff-overview');
});

await step('Вкладка «Документы»: таблица, поиск и счётчик', async () => {
  await page.click('.console-nav [data-view="documents"]');
  await page.waitForSelector('[data-view-panel="documents"]:not([hidden])');
  assert.equal(await page.locator('#staff-docs-list .doc-row').count(), 8);
  assert.match(await page.textContent('#staff-doc-count-label'), /8 документов в архиве/);

  await page.fill('#staff-search', 'Тихий этаж');
  await page.waitForFunction(() => document.querySelectorAll('#staff-docs-list .doc-row').length === 1, null, { timeout: 3000 });
  assert.match(await page.textContent('#staff-docs-list .doc-row__title'), /Тихий этаж/);
  assert.match(await page.textContent('#staff-doc-count-label'), /Найдено 1 из 8/);

  await page.fill('#staff-search', 'нетакогодокумента');
  await page.waitForSelector('#staff-docs-list .state-block', { timeout: 3000 });
  assert.match(await page.textContent('#staff-docs-list .state-block__title'), /Ничего не найдено/);
  await page.click('[data-action-clear-search]');
  await page.waitForFunction(() => document.querySelectorAll('#staff-docs-list .doc-row').length === 8, null, { timeout: 3000 });
  await shoot(page, 'staff-documents');
});

/* ------------------------------------------------------------------ */
/*  Сценарий 2. Создание документа                                     */
/* ------------------------------------------------------------------ */

const NEW_TITLE = 'Стеклянный маяк';
const NEW_TITLE_2 = 'Стеклянный маяк II';

await step('Кнопка «Новый документ» открывает пустую форму с авто-допуском', async () => {
  await page.click('[data-view-panel="documents"] [data-action="new"]');
  await page.waitForSelector('[data-view-panel="editor"]:not([hidden])');
  assert.equal(await page.textContent('[data-editor-title]'), 'Новый документ');
  assert.equal((await page.textContent('#editor-submit [data-submit-label]')).trim(), 'Опубликовать документ');
  assert.equal(await page.inputValue('#field-class'), 'Safe');
  assert.equal(await page.inputValue('#field-status'), 'contained');
  assert.equal(await page.isVisible('[data-dirty-hint]'), false);
});

await step('Отправка пустой формы показывает ошибки полей и не отправляет PUT', async () => {
  const putBefore = apiCalls('PUT', '/contents/').length;
  await page.click('#editor-submit');
  await page.waitForSelector('#editor-error:not([hidden])');
  assert.match(await page.textContent('[data-error-for="number"]'), /Укажите номер объекта/);
  assert.match(await page.textContent('[data-error-for="title"]'), /Укажите название/);
  assert.match(await page.textContent('[data-error-for="containment"]'), /Опишите условия содержания/);
  assert.match(await page.textContent('[data-error-for="description"]'), /Добавьте описание/);
  assert.match(await page.textContent('[data-error-for="excerpt"]'), /краткое описание/i);
  assert.equal(apiCalls('PUT', '/contents/').length, putBefore);
  await shoot(page, 'staff-editor-errors');
});

await step('Заполнение формы: счётчики, dirty-индикатор и автоматический допуск', async () => {
  await page.fill('#field-number', 'scp 9001');
  await page.selectOption('#field-class', 'Keter');
  await page.waitForFunction(() => document.querySelector('#field-clearance').value === '4/9001', null, { timeout: 3000 });
  await page.fill('#field-title', NEW_TITLE);
  assert.equal((await page.textContent('[data-counter="title"]')).replace(/\s+/g, ' '), '15 / 80');
  await page.fill('#field-excerpt', 'Маяк на скалистом острове, который светит только в те ночи, когда никто не смотрит на море.');
  assert.ok(/\/ 280$/.test(await page.textContent('[data-counter="excerpt"]')));
  await page.fill('#field-tags', 'тест, маяк, море, Маяк');
  await page.fill('#field-containment', '**Зона изоляции:** остров Маячный закрыт для судоходства.\n\n- Периметр патрулируют два катера;\n- Смотрители меняются каждые 14 дней.');
  await page.fill('#field-description', 'Объект представляет собой **каменный маяк** высотой 34 метра.\n\n*Оптика* вращается с интервалом 11 секунд.');
  await page.fill('#field-addendum', '## Дополнение 9001-А: наблюдение\n\nВ ночь на 3 ноября луч маяка был виден с расстояния 40 км.');
  assert.equal(await page.isVisible('[data-dirty-hint]'), true);
  await page.waitForFunction(() => !document.querySelector('[data-field="number"].has-error'), null, { timeout: 3000 });
  assert.equal(await page.locator('#article-form .field.has-error').count(), 0, 'после исправления ошибок не должно оставаться подсвеченных полей');
});

await step('Предпросмотр показывает отрендеренный документ в модальном окне', async () => {
  await page.click('#editor-preview');
  await page.waitForSelector('.modal .doc-sheet');
  assert.match(await page.textContent('.modal__title'), /Предпросмотр документа/);
  assert.match(await page.textContent('.modal .preview-doc__title'), /SCP-9001 «Стеклянный маяк»/);
  const sheetText = await page.textContent('.modal .doc-sheet');
  assert.match(sheetText, /Дополнение 9001-А: наблюдение/);
  assert.equal(await page.locator('.modal #section-containment strong').count(), 1);
  assert.equal(await page.locator('.modal #section-containment li').count(), 2);
  assert.match(await page.textContent('.modal #section-addendum'), /Дополнение 9001-А: наблюдение/);
  await page.waitForTimeout(250);
  await shoot(page, 'staff-preview');
  await page.click('.modal__close');
  await waitForModalGone();
});

await step('Публикация создаёт коммит, закрывает редактор и показывает документ в списке', async () => {
  const putsBefore = apiCalls('PUT', '/contents/').length;
  await page.click('#editor-submit');
  await page.waitForSelector('[data-view-panel="documents"]:not([hidden])', { timeout: 10000 });
  await page.waitForFunction(() => document.querySelectorAll('#staff-docs-list .doc-row').length === 9, null, { timeout: 5000 });

  const puts = apiCalls('PUT', '/contents/');
  assert.equal(puts.length, putsBefore + 1);
  const lastPut = puts.at(-1);
  assert.equal(lastPut.body.message, 'docs: опубликован SCP-9001 «Стеклянный маяк»');
  assert.equal(lastPut.body.sha, 'sha-0');
  assert.equal(lastPut.body.branch, 'main');

  assert.equal(state.archive.articles.length, 9);
  const created = state.archive.articles.find((a) => a.slug === 'scp-9001');
  assert.ok(created, 'документ должен быть в архиве');
  assert.equal(created.number, 'SCP-9001');
  assert.equal(created.title, NEW_TITLE);
  assert.equal(created.objectClass, 'Keter');
  assert.equal(created.clearance, '4/9001');
  assert.deepEqual(created.tags, ['тест', 'маяк', 'море']);
  assert.equal(created.author, 'Николай Соколов');
  assert.equal(created.featured, false);

  assert.match(await page.textContent('#staff-docs-list .doc-row[data-slug="scp-9001"] .doc-row__title'), /Стеклянный маяк/);
  assert.equal(await page.textContent('[data-doc-count]'), '9');
  await shoot(page, 'staff-documents-after-create');
});

await step('Повторное открытие редактора сбрасывает форму и подпись кнопки', async () => {
  await page.click('[data-view-panel="documents"] [data-action="new"]');
  await page.waitForSelector('[data-view-panel="editor"]:not([hidden])');
  assert.equal(await page.inputValue('#field-title'), '');
  assert.equal(await page.inputValue('#field-number'), '');
  assert.equal((await page.textContent('#editor-submit [data-submit-label]')).trim(), 'Опубликовать документ');
  await page.click('#editor-cancel');
  await page.waitForSelector('[data-view-panel="documents"]:not([hidden])');
});

await step('Новый документ появляется на публичных страницах архива и статьи', async () => {
  const pub = await context.newPage();
  pub.on('pageerror', (error) => jsErrors.push(`[pub pageerror] ${error.message}`));
  await pub.goto(`${BASE}/archive.html`, { waitUntil: 'networkidle' });
  await pub.waitForSelector('.doc-card');
  assert.equal(await pub.locator('.doc-card').count(), 9);
  await pub.fill('#archive-search', '9001');
  await pub.waitForFunction(() => document.querySelectorAll('.doc-card').length === 1, null, { timeout: 3000 });
  assert.match(await pub.textContent('.doc-card__title'), /Стеклянный маяк/);

  await pub.goto(`${BASE}/article.html?slug=scp-9001`, { waitUntil: 'networkidle' });
  await pub.waitForSelector('.doc-sheet');
  assert.match(await pub.textContent('.doc-header__title'), /Стеклянный маяк/);
  assert.match(await pub.textContent('.doc-sheet'), /Дополнение 9001-А: наблюдение/);
  await pub.close();
});

/* ------------------------------------------------------------------ */
/*  Сценарий 3. Редактирование, объект месяца, удаление                */
/* ------------------------------------------------------------------ */

await step('Переход по staff.html?edit=slug открывает документ в редакторе', async () => {
  await page.goto(`${BASE}/staff.html?edit=scp-9001`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#staff-app:not([hidden])', { timeout: 15000 });
  await page.waitForSelector('[data-view-panel="editor"]:not([hidden])', { timeout: 8000 });
  assert.equal(await page.inputValue('#field-title'), NEW_TITLE);
  assert.equal(await page.inputValue('#field-class'), 'Keter');
  assert.equal(await page.inputValue('#field-clearance'), '4/9001');
  assert.equal(await page.inputValue('#field-addendum').then((v) => v.startsWith('## Дополнение 9001-А')), true);
  assert.match(await page.textContent('[data-editor-title]'), /SCP-9001 «Стеклянный маяк»/);
  assert.equal((await page.textContent('#editor-submit [data-submit-label]')).trim(), 'Сохранить изменения');
  assert.match(await page.textContent('[data-editor-mode]'), /Редактирование/);
  assert.equal(await page.textContent('[data-editor-author]'), 'Николай Соколов');
});

await step('Несохранённые правки: уход из редактора требует подтверждения', async () => {
  await page.fill('#field-title', `${NEW_TITLE} — черновик`);
  assert.equal(await page.isVisible('[data-dirty-hint]'), true);
  await page.click('.console-nav [data-view="overview"]');
  await page.waitForSelector('.modal');
  assert.match(await page.textContent('.modal__title'), /Сбросить изменения/);
  await page.click('.modal .btn--ghost');
  await waitForModalGone();
  assert.equal(await page.isVisible('[data-view-panel="editor"]'), true, 'после отмены редактор остаётся открытым');
  assert.equal(await page.inputValue('#field-title'), `${NEW_TITLE} — черновик`);
});

await step('Сохранение изменений и назначение «объекта месяца» одним коммитом', async () => {
  await page.fill('#field-title', NEW_TITLE_2);
  await page.check('#field-featured');
  await page.click('#editor-submit');
  await page.waitForSelector('[data-view-panel="documents"]:not([hidden])', { timeout: 10000 });

  const lastPut = apiCalls('PUT', '/contents/').at(-1);
  assert.equal(lastPut.body.message, 'docs: обновлён SCP-9001 «Стеклянный маяк II»');
  const updated = state.archive.articles.find((a) => a.slug === 'scp-9001');
  assert.equal(updated.title, NEW_TITLE_2);
  assert.equal(updated.featured, true);
  assert.equal(updated.author, 'Николай Соколов', 'автор оригинала сохраняется');
  assert.equal(updated.updatedBy, 'Николай Соколов');

  const featured = state.archive.articles.filter((a) => a.featured);
  assert.deepEqual(featured.map((a) => a.slug), ['scp-9001']);
  assert.equal(await page.locator('.doc-row__flag').count(), 1);
  assert.equal(await page.locator('#staff-docs-list .doc-row[data-slug="scp-9001"] .doc-row__flag').count(), 1);
});

await step('Удаление документа: подтверждение, коммит и обновление списка', async () => {
  await page.click('#staff-docs-list [data-action-delete="scp-9001"]');
  await page.waitForSelector('.modal');
  assert.match(await page.textContent('.modal__title'), /Удалить документ из архива/);
  assert.match(await page.textContent('.modal__body'), /SCP-9001 «Стеклянный маяк II»/);
  await page.click('.modal .btn--danger');
  await waitForModalGone();
  await page.waitForFunction(() => document.querySelectorAll('#staff-docs-list .doc-row').length === 8, null, { timeout: 8000 });
  const lastPut = apiCalls('PUT', '/contents/').at(-1);
  assert.equal(lastPut.body.message, 'docs: удалён SCP-9001 «Стеклянный маяк II»');
  assert.equal(state.archive.articles.length, 8);
  assert.ok(!state.archive.articles.some((a) => a.slug === 'scp-9001'));
  assert.equal(await page.textContent('[data-doc-count]'), '8');
});

/* ------------------------------------------------------------------ */
/*  Сценарий 4. Конфликт, 403, команда                                 */
/* ------------------------------------------------------------------ */

await step('Конфликт 409 при сохранении: терминал повторяет попытку и сохраняет правки', async () => {
  await page.click('#staff-docs-list [data-action-edit="scp-2088"]');
  await page.waitForSelector('[data-view-panel="editor"]:not([hidden])');
  const originalTitle = await page.inputValue('#field-title');
  await page.fill('#field-title', `${originalTitle} · ред.`);
  state.failNextPut = { status: 409, message: 'data/articles.json does not match sha-0', times: 1 };
  const putsBefore = apiCalls('PUT', '/contents/').length;
  const getsBefore = apiCalls('GET', '/contents/').length;

  await page.click('#editor-submit');
  await page.waitForSelector('[data-view-panel="documents"]:not([hidden])', { timeout: 12000 });

  assert.equal(apiCalls('PUT', '/contents/').length, putsBefore + 2, 'должно быть две попытки PUT');
  assert.equal(apiCalls('GET', '/contents/').length, getsBefore + 2, 'перед каждой попыткой архив читается заново');
  assert.equal(state.archive.articles.find((a) => a.slug === 'scp-2088').title, `${originalTitle} · ред.`);
  await page.waitForFunction(() => /обновлён/.test(document.querySelector('.toast .toast__text')?.textContent || ''), null, { timeout: 4000 });
});

await step('Ошибка 403 при сохранении: понятное сообщение, сессия сохраняется', async () => {
  await page.click('#staff-docs-list [data-action-edit="scp-2088"]');
  await page.waitForSelector('[data-view-panel="editor"]:not([hidden])');
  const title = await page.inputValue('#field-title');
  await page.fill('#field-title', `${title}!`);
  state.failNextPut = { status: 403, message: 'Resource not accessible by personal access token', times: 1 };
  await page.click('#editor-submit');
  await page.waitForSelector('#editor-error:not([hidden])', { timeout: 8000 });
  assert.match(await page.textContent('#editor-error'), /Contents: Read and write/);
  assert.equal(await page.isVisible('[data-view-panel="editor"]'), true);
  assert.equal(await page.evaluate(() => sessionStorage.getItem('scp.archive.staff.token')), 'github_pat_valid');
  await shoot(page, 'staff-editor-403');

  await page.click('#editor-cancel');
  await page.waitForSelector('.modal');
  await page.click('.modal .btn--danger');
  await waitForModalGone();
  await page.waitForSelector('[data-view-panel="documents"]:not([hidden])');
});

await step('Вкладка «Сотрудники»: список, приглашение, валидация и отзыв доступа', async () => {
  await page.click('.console-nav [data-view="team"]');
  await page.waitForSelector('#team-list .team-row', { timeout: 8000 });
  assert.equal(await page.locator('#team-list .team-row').count(), 3);
  assert.equal(await page.isVisible('#team-invite-panel'), true);
  assert.match(await page.textContent(`#team-list .team-row[data-login="${OWNER}"]`), /Владелец репозитория/);
  assert.match(await page.textContent('#team-list .team-row[data-login="archivist"]'), /Администратор/);
  assert.match(await page.textContent('#team-list .team-row[data-login="archivist"]'), /это вы/);
  assert.match(await page.textContent('#team-list .team-row[data-login="colleague"]'), /Сотрудник · Write/);
  assert.equal(await page.locator(`#team-list .team-row[data-login="${OWNER}"] [data-remove-member]`).count(), 0, 'владельца нельзя отозвать');
  await page.waitForTimeout(300);
  await shoot(page, 'staff-team');

  await page.fill('#team-username', 'плохой логин!');
  await page.click('#team-invite-submit');
  await page.waitForSelector('#team-error:not([hidden])');
  assert.match(await page.textContent('#team-error'), /корректный логин/i);

  await page.fill('#team-username', 'newbie');
  await page.click('#team-invite-submit');
  await page.waitForFunction(() => document.querySelectorAll('#team-list .team-row').length === 4, null, { timeout: 8000 });
  assert.equal(state.inviteCalls, 1);
  assert.ok(state.collaborators.some((m) => m.login === 'newbie'));
  assert.match(await page.textContent('#team-list .team-row[data-login="newbie"]'), /Сотрудник · Write/);

  await page.click('#team-list [data-remove-member="newbie"]');
  await page.waitForSelector('.modal');
  assert.match(await page.textContent('.modal__body'), /@newbie/);
  await page.click('.modal .btn--danger');
  await waitForModalGone();
  await page.waitForFunction(() => document.querySelectorAll('#team-list .team-row').length === 3, null, { timeout: 8000 });
  assert.ok(!state.collaborators.some((m) => m.login === 'newbie'));
});

await step('Выход из терминала очищает сессию и возвращает на страницу входа', async () => {
  await page.click('#staff-logout');
  await page.waitForURL(/login\.html$/, { timeout: 8000 });
  assert.equal(await page.evaluate(() => sessionStorage.getItem('scp.archive.staff.token')), null);
  assert.equal(await page.evaluate(() => sessionStorage.getItem('scp.archive.staff.user')), null);
  assert.equal(await page.isVisible('#login-form'), true);
  assert.match(await page.getAttribute('[data-staff-link]', 'href'), /login\.html/);
});

/* ------------------------------------------------------------------ */
/*  Сценарий 5. Защита терминала и особые случаи                       */
/* ------------------------------------------------------------------ */

await step('Без сессии staff.html перенаправляет на login.html?next=staff.html', async () => {
  await page.goto(`${BASE}/staff.html`, { waitUntil: 'domcontentloaded' });
  await page.waitForURL(/login\.html\?next=staff\.html/, { timeout: 8000 });
});

await step('Просроченный токен в sessionStorage очищается и ведёт на вход с причиной expired', async () => {
  await page.evaluate(() => {
    sessionStorage.setItem('scp.archive.staff.token', 'github_pat_stale');
    sessionStorage.setItem('scp.archive.staff.user', JSON.stringify({ login: 'archivist', name: 'Николай Соколов' }));
  });
  await page.goto(`${BASE}/staff.html`, { waitUntil: 'domcontentloaded' });
  await page.waitForURL(/login\.html\?next=staff\.html&reason=expired/, { timeout: 8000 });
  await page.waitForSelector('#login-error:not([hidden])');
  assert.match(await page.textContent('#login-error-text'), /Сессия истекла/);
  assert.equal(await page.evaluate(() => sessionStorage.getItem('scp.archive.staff.token')), null);
});

await step('Сетевой сбой при проверке сессии показывает экран ошибки с кнопкой «Повторить»', async () => {
  await page.evaluate(() => {
    sessionStorage.setItem('scp.archive.staff.token', 'github_pat_valid');
    sessionStorage.setItem('scp.archive.staff.user', JSON.stringify({ login: 'archivist', name: 'Николай Соколов' }));
  });
  state.networkDown = true;
  await page.goto(`${BASE}/staff.html`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#staff-error:not([hidden])', { timeout: 10000 });
  assert.match(await page.textContent('#staff-error'), /GitHub недоступен/);
  assert.equal(await page.locator('[data-gate-retry]').count(), 1);
  assert.equal(await page.evaluate(() => sessionStorage.getItem('scp.archive.staff.token')), 'github_pat_valid', 'токен не стирается при сетевой ошибке');

  state.networkDown = false;
  await page.click('[data-gate-retry]');
  await page.waitForSelector('#staff-app:not([hidden])', { timeout: 15000 });
  assert.match(await page.textContent('.staff-head [data-user-name]'), /Николай Соколов/);
});

await step('Сотрудник без прав администратора видит список команды с запасной инструкцией', async () => {
  const editorPage = await context.newPage();
  editorPage.on('pageerror', (error) => jsErrors.push(`[editor pageerror] ${error.message}`));
  try {
    await editorPage.goto(`${BASE}/login.html`, { waitUntil: 'domcontentloaded' });
    await editorPage.fill('#token-input', 'github_pat_editor');
    await editorPage.click('#login-submit');
    await editorPage.waitForSelector('#staff-app:not([hidden])', { timeout: 15000 });
    assert.match(await editorPage.textContent('.staff-head [data-user-name]'), /Мария Ветрова/);
    await editorPage.click('.console-nav [data-view="team"]');
    await editorPage.waitForSelector('#team-list .state-block', { timeout: 8000 });
    assert.match(await editorPage.textContent('#team-list .state-block__title'), /Список сотрудников недоступен/);
    assert.match(await editorPage.textContent('#team-list .state-block__text'), /администратора/);
    assert.equal(await editorPage.isVisible('#team-invite-panel'), false);
    assert.equal(await editorPage.locator('#team-list a[href*="/settings/access"]').count(), 1);
  } finally {
    await editorPage.close();
  }
});

await step('Ошибка 401 во время сохранения: сессия очищается и открывается вход с сообщением', async () => {
  await page.click('.console-nav [data-view="documents"]');
  await page.waitForSelector('[data-view-panel="documents"]:not([hidden])');
  await page.click('#staff-docs-list [data-action-edit="scp-3117"]');
  await page.waitForSelector('[data-view-panel="editor"]:not([hidden])');
  const title = await page.inputValue('#field-title');
  await page.fill('#field-title', `${title} (тест)`);
  state.rejectAll = true;
  await page.click('#editor-submit');
  await page.waitForURL(/login\.html\?next=staff\.html&reason=expired/, { timeout: 12000 });
  state.rejectAll = false;
  assert.equal(await page.evaluate(() => sessionStorage.getItem('scp.archive.staff.token')), null);
  await page.waitForSelector('#login-error:not([hidden])');
  assert.match(await page.textContent('#login-error-text'), /Сессия истекла/);
});

await step('Пустые repoOwner и repoName: терминал показывает «Терминал ещё не подключён»', async () => {
  state.blankConfig = true;
  try {
    await page.goto(`${BASE}/staff.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#staff-error:not([hidden])', { timeout: 8000 });
    assert.match(await page.textContent('#staff-error .staff-gate__title'), /Терминал ещё не подключён/);
    assert.match(await page.textContent('#staff-error .staff-gate__text'), /assets\/js\/config\.js/);
    assert.equal(await page.locator('#staff-error a[href="index.html"]').count(), 1);
    assert.equal(await page.isVisible('#staff-app'), false);
    assert.equal(new URL(page.url()).pathname, '/staff.html', 'без настроенного репозитория редиректа на вход нет');
    await shoot(page, 'staff-not-configured');
  } finally {
    state.blankConfig = false;
  }
});

/* ------------------------------------------------------------------ */
/*  Итог                                                               */
/* ------------------------------------------------------------------ */

await context.close();
await browser.close();
serverProcess.kill();

const failed = results.filter((r) => !r.ok);
console.log('\n────────────────────────────────────────');
console.log(`Пройдено шагов: ${results.filter((r) => r.ok).length} / ${results.length}`);
if (jsErrors.length) {
  console.log(`Ошибки JS/CSP (${jsErrors.length}):`);
  for (const error of jsErrors) console.log('  ', error);
}
if (failed.length) {
  console.log('Проваленные шаги:');
  for (const item of failed) console.log('  -', item.name);
  process.exitCode = 1;
} else if (jsErrors.length) {
  process.exitCode = 1;
} else {
  console.log('E2E: ВСЕ ШАГИ ПРОЙДЕНЫ');
}
