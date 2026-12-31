import { ApiError, describeApiError, githubApi } from './api.js';
import { SITE_CONFIG, isRepoConfigured } from './config.js';

const TOKEN_KEY = 'scp.archive.staff.token';
const USER_KEY = 'scp.archive.staff.user';

export class AuthError extends Error {
  constructor(message, { status = 0, network = false } = {}) {
    super(message);
    this.name = 'AuthError';
    this.status = status;
    this.network = network;
  }
}

export function getToken() {
  try {
    return sessionStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function getCachedUser() {
  try {
    const raw = sessionStorage.getItem(USER_KEY);
    if (!raw) return null;
    const user = JSON.parse(raw);
    return user && user.login ? user : null;
  } catch {
    return null;
  }
}

export function getCachedSession() {
  const token = getToken();
  const user = getCachedUser();
  if (!token || !user) return null;
  return { token, user };
}

export function saveSession(token, user) {
  try {
    sessionStorage.setItem(TOKEN_KEY, token);
    sessionStorage.setItem(USER_KEY, JSON.stringify(user));
  } catch {
    throw new AuthError('Браузер запретил сохранять сессию. Разрешите использование sessionStorage для этого сайта.');
  }
}

export function clearSession() {
  try {
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(USER_KEY);
  } catch {
    // Хранилище может быть недоступно — очищать уже нечего.
  }
}

export function normalizeUser(raw) {
  return {
    login: String(raw?.login || 'staff'),
    name: String(raw?.name || raw?.login || 'Сотрудник'),
    avatarUrl: String(raw?.avatar_url || ''),
    htmlUrl: String(raw?.html_url || (raw?.login ? `https://github.com/${raw.login}` : 'https://github.com')),
  };
}

function canWriteRepo(repo) {
  const permissions = repo?.permissions || {};
  return Boolean(permissions.push || permissions.maintain || permissions.admin);
}

function assertConfigured() {
  if (!isRepoConfigured()) {
    throw new AuthError('Терминал сотрудника ещё не подключён к репозиторию. Администратор должен указать repoOwner и repoName в assets/js/config.js.');
  }
}

/**
 * Полная проверка ключа: GitHub подтверждает личность, а затем наличие прав
 * на редактирование репозитория (роль Write и выше).
 */
export async function signIn(rawToken) {
  assertConfigured();
  const token = String(rawToken ?? '').trim();

  if (!token) {
    throw new AuthError('Введите служебный ключ доступа.');
  }
  if (/\s/.test(token)) {
    throw new AuthError('Ключ доступа не должен содержать пробелов и переносов строк.');
  }

  try {
    const [userRaw, repoRaw] = await Promise.all([
      githubApi.getUser(token),
      githubApi.getRepo(token, SITE_CONFIG.repoOwner, SITE_CONFIG.repoName),
    ]);

    if (!canWriteRepo(repoRaw)) {
      throw new AuthError('У вашей учётной записи GitHub нет прав на редактирование архива. Попросите администратора выдать доступ к репозиторию с ролью Write.');
    }

    const user = normalizeUser(userRaw);
    saveSession(token, user);
    return {
      user,
      repo: {
        fullName: repoRaw.full_name,
        htmlUrl: repoRaw.html_url,
        defaultBranch: repoRaw.default_branch,
        permissions: repoRaw.permissions || {},
      },
    };
  } catch (error) {
    if (error instanceof AuthError) throw error;
    throw new AuthError(describeApiError(error, 'login'), {
      status: error instanceof ApiError ? error.status : 0,
      network: error instanceof ApiError && error.status === 0,
    });
  }
}

/**
 * Проверяет сохранённую сессию при открытии терминала.
 * Возвращает { token, user, repo } либо null, если сессии нет.
 */
export async function validateStoredSession() {
  assertConfigured();
  const token = getToken();
  if (!token) return null;

  try {
    const [userRaw, repoRaw] = await Promise.all([
      githubApi.getUser(token),
      githubApi.getRepo(token, SITE_CONFIG.repoOwner, SITE_CONFIG.repoName),
    ]);

    if (!canWriteRepo(repoRaw)) {
      clearSession();
      throw new AuthError('У вашей учётной записи GitHub больше нет прав на редактирование архива.');
    }

    const user = normalizeUser(userRaw);
    saveSession(token, user);
    return {
      token,
      user,
      repo: {
        fullName: repoRaw.full_name,
        htmlUrl: repoRaw.html_url,
        defaultBranch: repoRaw.default_branch,
        permissions: repoRaw.permissions || {},
      },
    };
  } catch (error) {
    if (error instanceof AuthError) throw error;

    if (error instanceof ApiError && (error.status === 401 || error.status === 404 || error.status === 403)) {
      if (error.status === 401 || error.status === 404) clearSession();
    }
    throw new AuthError(describeApiError(error, error instanceof ApiError && error.status === 403 ? 'login' : 'default'), {
      status: error instanceof ApiError ? error.status : 0,
      network: error instanceof ApiError && error.status === 0,
    });
  }
}

export function signOut() {
  clearSession();
}
