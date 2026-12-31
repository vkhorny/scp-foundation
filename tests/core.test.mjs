import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { ApiError, describeApiError, githubApi } from '../assets/js/api.js';
import { SITE_CONFIG } from '../assets/js/config.js';
import {
  AuthError,
  getCachedSession,
  normalizeUser,
  signIn,
  signOut,
  validateStoredSession,
} from '../assets/js/auth.js';
import {
  ArchiveNotFoundError,
  GitHubArchiveStore,
} from '../assets/js/store.js';
import { base64ToUtf8, utf8ToBase64 } from '../assets/js/utils.js';

/* ------------------------------------------------------------------ */
/*  Тестовое окружение                                                 */
/* ------------------------------------------------------------------ */

const originalConfig = { ...SITE_CONFIG };
const originalFetch = globalThis.fetch;
const originalSessionStorage = globalThis.sessionStorage;

function createSessionStorageMock() {
  const store = new Map();
  return {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => { store.set(key, String(value)); },
    removeItem: (key) => { store.delete(key); },
    clear: () => { store.clear(); },
    get length() { return store.size; },
  };
}

function jsonResponse(data, status = 200, statusText = 'OK') {
  const body = data === null ? null : JSON.stringify(data);
  return new Response(body, {
    status,
    statusText,
    headers: { 'Content-Type': 'application/json' },
  });
}

function installFetch(handler) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const request = {
      url: String(url),
      method: init.method || 'GET',
      headers: init.headers || {},
      body: init.body ? JSON.parse(init.body) : undefined,
    };
    calls.push(request);
    return handler(request, calls.length - 1);
  };
  return calls;
}

function makeFilePayload(articles, updatedAt = '2026-12-21T09:00:00.000Z', sha = 'blob-sha-1') {
  const data = { schemaVersion: 1, updatedAt, articles };
  return {
    type: 'file',
    encoding: 'base64',
    sha,
    content: utf8ToBase64(`${JSON.stringify(data, null, 2)}\n`),
  };
}

const sampleArticle = {
  slug: 'scp-1420',
  number: 'SCP-1420',
  title: 'Тихий этаж',
  objectClass: 'Euclid',
  status: 'contained',
  clearance: '3/1420',
  tags: ['звук', 'лестница'],
  excerpt: 'Аномальная лестничная площадка, в которой исчезает звук.',
  containment: 'Объект локализован в здании № 4 по Кленовой улице.',
  description: 'SCP-1420 представляет собой аномальную лестничную площадку.',
  addendum: '',
  featured: true,
  author: 'Архив Фонда',
  createdAt: '2026-11-02T10:00:00.000Z',
  updatedAt: '2026-12-21T09:00:00.000Z',
};

SITE_CONFIG.repoOwner = 'test-owner';
SITE_CONFIG.repoName = 'test-repo';

beforeEach(() => {
  globalThis.fetch = originalFetch;
  globalThis.sessionStorage = createSessionStorageMock();
});

after(() => {
  Object.assign(SITE_CONFIG, originalConfig);
  globalThis.fetch = originalFetch;
  globalThis.sessionStorage = originalSessionStorage;
});

/* ------------------------------------------------------------------ */
/*  API-клиент                                                         */
/* ------------------------------------------------------------------ */

test('githubApi передаёт токен, заголовки и корректно кодирует путь содержимого', async () => {
  const calls = installFetch(() => jsonResponse({ ok: true }));

  await githubApi.getContent('tok', 'test-owner', 'test-repo', 'data/articles.json', 'main');

  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'GET');
  assert.equal(calls[0].url, 'https://api.github.com/repos/test-owner/test-repo/contents/data/articles.json?ref=main');
  assert.equal(calls[0].headers.Authorization, 'Bearer tok');
  assert.equal(calls[0].headers.Accept, 'application/vnd.github+json');
  assert.equal(calls[0].headers['X-GitHub-Api-Version'], '2022-11-28');
});

test('githubApi.putContent отправляет JSON с сообщением, контентом, sha и веткой', async () => {
  const calls = installFetch(() => jsonResponse({ content: { sha: 'new-sha' } }));

  await githubApi.putContent('tok', 'o', 'r', 'data/articles.json', {
    message: 'docs: тест',
    content: 'e30=',
    sha: 'old-sha',
    branch: 'main',
  });

  assert.equal(calls[0].method, 'PUT');
  assert.equal(calls[0].url, 'https://api.github.com/repos/o/r/contents/data/articles.json');
  assert.deepEqual(calls[0].body, {
    message: 'docs: тест',
    content: 'e30=',
    branch: 'main',
    sha: 'old-sha',
  });
});

test('githubApi: 204 возвращает null, ошибки GitHub превращаются в ApiError', async () => {
  installFetch((request) => {
    if (request.method === 'DELETE') return new Response(null, { status: 204 });
    return jsonResponse({ message: 'Bad credentials' }, 401, 'Unauthorized');
  });

  const removed = await githubApi.removeCollaborator('tok', 'o', 'r', 'user');
  assert.equal(removed, null);

  await assert.rejects(
    () => githubApi.getUser('bad-token'),
    (error) => error instanceof ApiError && error.status === 401 && error.message === 'Bad credentials',
  );
});

test('githubApi: сетевая ошибка превращается в ApiError со статусом 0', async () => {
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };

  await assert.rejects(
    () => githubApi.getUser('tok'),
    (error) => error instanceof ApiError && error.status === 0 && /интернету/.test(error.message),
  );
});

test('describeApiError объясняет типовые ошибки по контекстам', () => {
  assert.match(describeApiError(new ApiError('Bad credentials', 401), 'login'), /Ключ недействителен/);
  assert.match(describeApiError(new ApiError('Bad credentials', 401)), /Сессия истекла/);
  assert.match(describeApiError(new ApiError('Forbidden', 403), 'login'), /недостаточно прав/i);
  assert.match(describeApiError(new ApiError('Forbidden', 403), 'team'), /управления командой/);
  assert.match(describeApiError(new ApiError('Forbidden', 403)), /Contents: Read and write/);
  assert.match(describeApiError(new ApiError('Not Found', 404), 'login'), /не найден/);
  assert.match(describeApiError(new ApiError('Not Found', 404), 'team'), /администратора/);
  assert.match(describeApiError(new ApiError('Not Found', 404)), /Файл архива не найден/);
  assert.match(describeApiError(new ApiError('Conflict', 409)), /изменён другим сотрудником/);
  assert.match(describeApiError(new ApiError('Validation Failed', 422)), /отклонил изменения/);
  assert.match(describeApiError(new ApiError('', 0)), /связаться с GitHub/);
  assert.match(
    describeApiError(new ApiError('API rate limit exceeded', 403)),
    /ограничил число запросов/,
  );
  assert.equal(describeApiError(new Error('Своя ошибка')), 'Своя ошибка');
});

/* ------------------------------------------------------------------ */
/*  Хранилище архива                                                   */
/* ------------------------------------------------------------------ */

test('GitHubArchiveStore.load читает и нормализует data/articles.json', async () => {
  const calls = installFetch(() => jsonResponse(makeFilePayload([sampleArticle], '2026-12-21T09:00:00.000Z', 'sha-1')));
  const store = new GitHubArchiveStore({ token: 'tok' });

  const articles = await store.load();

  assert.equal(calls[0].url, 'https://api.github.com/repos/test-owner/test-repo/contents/data/articles.json?ref=main');
  assert.equal(articles.length, 1);
  assert.equal(articles[0].slug, 'scp-1420');
  assert.equal(articles[0].title, 'Тихий этаж');
  assert.equal(store.sha, 'sha-1');
  assert.equal(store.updatedAt, '2026-12-21T09:00:00.000Z');
});

test('GitHubArchiveStore.load превращает 404 в ArchiveNotFoundError', async () => {
  installFetch(() => jsonResponse({ message: 'Not Found' }, 404, 'Not Found'));
  const store = new GitHubArchiveStore({ token: 'tok' });

  await assert.rejects(() => store.load(), ArchiveNotFoundError);
});

test('GitHubArchiveStore.load сообщает о повреждённом JSON', async () => {
  installFetch(() => jsonResponse({
    type: 'file',
    encoding: 'base64',
    sha: 'x',
    content: utf8ToBase64('{ это не json'),
  }));
  const store = new GitHubArchiveStore({ token: 'tok' });

  await assert.rejects(() => store.load(), /некорректный JSON/);
});

test('GitHubArchiveStore.commit сохраняет архив одним коммитом с актуальным sha', async () => {
  const nextArticle = { ...sampleArticle, slug: 'scp-2088', number: 'SCP-2088', title: 'Якорный карман', featured: false };
  let current = [sampleArticle];

  const calls = installFetch((request) => {
    if (request.method === 'GET') return jsonResponse(makeFilePayload(current, '2026-12-21T09:00:00.000Z', 'sha-1'));
    if (request.method === 'PUT') {
      const decoded = JSON.parse(base64ToUtf8(request.body.content));
      current = decoded.articles;
      return jsonResponse({
        content: { sha: 'sha-2' },
        commit: { html_url: 'https://github.com/test-owner/test-repo/commit/abc' },
      }, 200);
    }
    return jsonResponse({ message: 'unexpected' }, 500);
  });

  const store = new GitHubArchiveStore({ token: 'tok' });
  const outcome = await store.commit(
    (articles) => ({ articles: [...articles, nextArticle], result: nextArticle }),
    (article) => `docs: опубликован ${article.number} «${article.title}»`,
  );

  assert.equal(calls.length, 2);
  const put = calls[1];
  assert.equal(put.method, 'PUT');
  assert.equal(put.body.sha, 'sha-1');
  assert.equal(put.body.branch, 'main');
  assert.equal(put.body.message, 'docs: опубликован SCP-2088 «Якорный карман»');

  const written = JSON.parse(base64ToUtf8(put.body.content));
  assert.equal(written.schemaVersion, 1);
  assert.equal(written.articles.length, 2);
  assert.ok(!Number.isNaN(new Date(written.updatedAt).getTime()));

  assert.equal(outcome.result.slug, 'scp-2088');
  assert.equal(outcome.articles.length, 2);
  assert.equal(outcome.sha, 'sha-2');
  assert.equal(outcome.commitUrl, 'https://github.com/test-owner/test-repo/commit/abc');
  assert.equal(store.articles.length, 2);
  assert.equal(store.sha, 'sha-2');
});

test('GitHubArchiveStore.commit повторяет попытку при конфликте 409 и использует свежий sha', async () => {
  let putAttempts = 0;

  const calls = installFetch((request) => {
    if (request.method === 'GET') {
      const sha = putAttempts === 0 ? 'sha-old' : 'sha-fresh';
      return jsonResponse(makeFilePayload([sampleArticle], '2026-12-21T09:00:00.000Z', sha));
    }
    putAttempts += 1;
    if (putAttempts === 1) return jsonResponse({ message: 'is at abc but expected def' }, 409, 'Conflict');
    return jsonResponse({ content: { sha: 'sha-after' } }, 200);
  });

  const store = new GitHubArchiveStore({ token: 'tok' });
  const outcome = await store.commit(
    (articles) => articles.map((article) => ({ ...article, title: 'Тихий этаж (ред. 2)' })),
    () => 'docs: обновлён SCP-1420',
  );

  assert.equal(calls.filter((call) => call.method === 'GET').length, 2);
  assert.equal(calls.filter((call) => call.method === 'PUT').length, 2);
  const puts = calls.filter((call) => call.method === 'PUT');
  assert.equal(puts[0].body.sha, 'sha-old');
  assert.equal(puts[1].body.sha, 'sha-fresh');
  assert.equal(outcome.articles[0].title, 'Тихий этаж (ред. 2)');
  assert.equal(outcome.sha, 'sha-after');
});

test('GitHubArchiveStore.commit пробрасывает ошибки прав и неверные данные mutator', async () => {
  installFetch((request) => {
    if (request.method === 'GET') return jsonResponse(makeFilePayload([sampleArticle], '2026-12-21T09:00:00.000Z', 'sha-1'));
    return jsonResponse({ message: 'Resource not accessible by personal access token' }, 403, 'Forbidden');
  });

  const store = new GitHubArchiveStore({ token: 'readonly' });
  await assert.rejects(
    () => store.commit((articles) => articles, () => 'docs: тест'),
    (error) => error instanceof ApiError && error.status === 403,
  );

  await assert.rejects(
    () => store.commit(() => ({ wrong: true }), () => 'docs: тест'),
    /не вернуло список статей/,
  );
});

/* ------------------------------------------------------------------ */
/*  Авторизация сотрудников                                            */
/* ------------------------------------------------------------------ */

const userPayload = {
  login: 'archivist',
  name: 'Николай Соколов',
  avatar_url: 'https://avatars.githubusercontent.com/u/1?v=4',
  html_url: 'https://github.com/archivist',
};

const repoPayload = {
  full_name: 'test-owner/test-repo',
  html_url: 'https://github.com/test-owner/test-repo',
  default_branch: 'main',
  permissions: { admin: false, maintain: false, push: false, triage: false, pull: true },
};

function repoWithPermissions(permissions) {
  return { ...repoPayload, permissions: { ...repoPayload.permissions, ...permissions } };
}

test('normalizeUser приводит данные GitHub к нужной форме', () => {
  assert.deepEqual(normalizeUser(userPayload), {
    login: 'archivist',
    name: 'Николай Соколов',
    avatarUrl: 'https://avatars.githubusercontent.com/u/1?v=4',
    htmlUrl: 'https://github.com/archivist',
  });
  assert.deepEqual(normalizeUser({ login: 'staff' }), {
    login: 'staff',
    name: 'staff',
    avatarUrl: '',
    htmlUrl: 'https://github.com/staff',
  });
});

test('signIn отклоняет пустой ключ и ключ с пробелами', async () => {
  installFetch(() => jsonResponse({ message: 'should not be called' }, 500));

  await assert.rejects(() => signIn('   '), (error) => error instanceof AuthError && /Введите/.test(error.message));
  await assert.rejects(() => signIn('ghp_abc def'), (error) => error instanceof AuthError && /пробелов/.test(error.message));
  assert.equal(getCachedSession(), null);
});

test('signIn принимает сотрудника с правом записи и сохраняет сессию в sessionStorage', async () => {
  const calls = installFetch((request) => {
    if (request.url.endsWith('/user')) return jsonResponse(userPayload);
    return jsonResponse(repoWithPermissions({ push: true }));
  });

  const session = await signIn('  github_pat_test  ');

  assert.equal(calls.length, 2);
  assert.ok(calls.every((call) => call.headers.Authorization === 'Bearer github_pat_test'));
  assert.equal(session.user.login, 'archivist');
  assert.equal(session.repo.fullName, 'test-owner/test-repo');
  assert.equal(session.repo.permissions.push, true);

  const cached = getCachedSession();
  assert.equal(cached.token, 'github_pat_test');
  assert.equal(cached.user.name, 'Николай Соколов');
});

test('signIn не пускает пользователя без права записи в репозиторий', async () => {
  installFetch((request) => {
    if (request.url.endsWith('/user')) return jsonResponse(userPayload);
    return jsonResponse(repoPayload);
  });

  await assert.rejects(
    () => signIn('github_pat_readonly'),
    (error) => error instanceof AuthError && /ролью Write/.test(error.message),
  );
  assert.equal(getCachedSession(), null);
});

test('signIn превращает 401 и 404 от GitHub в понятные AuthError', async () => {
  let mode = 401;
  installFetch(() => {
    if (mode === 401) return jsonResponse({ message: 'Bad credentials' }, 401, 'Unauthorized');
    return jsonResponse({ message: 'Not Found' }, 404, 'Not Found');
  });

  await assert.rejects(
    () => signIn('github_pat_bad'),
    (error) => error instanceof AuthError && error.status === 401 && /Ключ недействителен/.test(error.message),
  );

  mode = 404;
  await assert.rejects(
    () => signIn('github_pat_wrong_repo'),
    (error) => error instanceof AuthError && error.status === 404 && /не найден/.test(error.message),
  );
});

test('validateStoredSession возвращает null без токена и проверяет сохранённую сессию', async () => {
  assert.equal(await validateStoredSession(), null);

  sessionStorage.setItem('scp.archive.staff.token', 'github_pat_stored');
  sessionStorage.setItem('scp.archive.staff.user', JSON.stringify({ login: 'archivist' }));

  installFetch((request) => {
    if (request.url.endsWith('/user')) return jsonResponse(userPayload);
    return jsonResponse(repoWithPermissions({ maintain: true, push: true }));
  });

  const session = await validateStoredSession();
  assert.equal(session.token, 'github_pat_stored');
  assert.equal(session.user.login, 'archivist');
  assert.equal(session.repo.permissions.maintain, true);
});

test('validateStoredSession очищает сессию при 401/404 и при отзыве прав', async () => {
  const seed = () => {
    sessionStorage.setItem('scp.archive.staff.token', 'github_pat_stored');
    sessionStorage.setItem('scp.archive.staff.user', JSON.stringify({ login: 'archivist' }));
  };

  seed();
  installFetch(() => jsonResponse({ message: 'Bad credentials' }, 401, 'Unauthorized'));
  await assert.rejects(() => validateStoredSession(), (error) => error instanceof AuthError && error.status === 401);
  assert.equal(sessionStorage.getItem('scp.archive.staff.token'), null);

  seed();
  installFetch((request) => {
    if (request.url.endsWith('/user')) return jsonResponse(userPayload);
    return jsonResponse(repoPayload);
  });
  await assert.rejects(() => validateStoredSession(), (error) => error instanceof AuthError && /больше нет прав/.test(error.message));
  assert.equal(sessionStorage.getItem('scp.archive.staff.token'), null);
});

test('validateStoredSession помечает сетевую ошибку флагом network и не стирает токен', async () => {
  sessionStorage.setItem('scp.archive.staff.token', 'github_pat_stored');
  sessionStorage.setItem('scp.archive.staff.user', JSON.stringify({ login: 'archivist' }));
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };

  await assert.rejects(
    () => validateStoredSession(),
    (error) => error instanceof AuthError && error.network === true && error.status === 0,
  );
  assert.equal(sessionStorage.getItem('scp.archive.staff.token'), 'github_pat_stored');

  signOut();
  assert.equal(sessionStorage.getItem('scp.archive.staff.token'), null);
  assert.equal(sessionStorage.getItem('scp.archive.staff.user'), null);
});
