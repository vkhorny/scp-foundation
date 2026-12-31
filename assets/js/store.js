import { ApiError, githubApi } from './api.js';
import { SITE_CONFIG, isRepoConfigured } from './config.js';
import { normalizeArchiveData } from './articles.js';
import { base64ToUtf8, sleep, utf8ToBase64 } from './utils.js';

/**
 * Публичный архив: читается с GitHub Pages (или локального сервера) как JSON.
 * Параметр v=... сбрасывает кеш браузера, чтобы новые публикации были видны сразу.
 */
export async function loadPublicArchive() {
  const url = new URL(SITE_CONFIG.dataPath, document.baseURI);
  url.searchParams.set('v', String(Date.now()));

  let response;
  try {
    response = await fetch(url, { cache: 'no-store' });
  } catch {
    throw new Error('Не удалось загрузить архив. Проверьте подключение к интернету и обновите страницу.');
  }

  if (!response.ok) {
    throw new Error(`Не удалось загрузить архив (ошибка ${response.status}). Попробуйте обновить страницу позже.`);
  }

  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error('Файл архива повреждён или имеет неверный формат.');
  }

  return normalizeArchiveData(data);
}

export class ArchiveConflictError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ArchiveConflictError';
  }
}

export class ArchiveNotFoundError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ArchiveNotFoundError';
  }
}

/**
 * Хранилище для терминала сотрудника.
 *
 * Каждое изменение — это отдельный коммит в data/articles.json через GitHub
 * Contents API. Перед записью файл всегда читается заново, поэтому несколько
 * сотрудников могут работать по очереди без потери чужих правок.
 */
export class GitHubArchiveStore {
  constructor({
    token,
    owner = SITE_CONFIG.repoOwner,
    repo = SITE_CONFIG.repoName,
    branch = SITE_CONFIG.branch,
    dataPath = SITE_CONFIG.dataPath,
  }) {
    if (!isRepoConfigured()) {
      throw new Error('Репозиторий архива не подключён. Заполните repoOwner и repoName в assets/js/config.js.');
    }
    if (!token) throw new Error('Не передан ключ доступа.');
    this.token = token;
    this.owner = owner;
    this.repo = repo;
    this.branch = branch;
    this.dataPath = dataPath;
    this.articles = [];
    this.updatedAt = '';
    this.sha = '';
  }

  async fetchLatest() {
    let file;
    try {
      file = await githubApi.getContent(this.token, this.owner, this.repo, this.dataPath, this.branch);
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        throw new ArchiveNotFoundError('Файл архива не найден в репозитории. Проверьте путь data/articles.json и ветку.');
      }
      throw error;
    }

    if (!file || typeof file.content !== 'string' || Array.isArray(file)) {
      throw new Error('Не удалось прочитать файл архива: GitHub вернул неожиданный формат данных.');
    }

    let parsed;
    try {
      parsed = JSON.parse(base64ToUtf8(file.content));
    } catch {
      throw new Error('Файл архива в репозитории содержит некорректный JSON.');
    }

    return { data: normalizeArchiveData(parsed), sha: file.sha };
  }

  async load() {
    const { data, sha } = await this.fetchLatest();
    this.articles = data.articles;
    this.updatedAt = data.updatedAt;
    this.sha = sha;
    return this.articles;
  }

  /**
   * Выполняет изменение архива и сохраняет его одним коммитом.
   * mutator(currentArticles) должна вернуть либо новый массив статей,
   * либо { articles, result }.
   */
  async commit(mutator, buildMessage) {
    const maxAttempts = 3;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const { data, sha } = await this.fetchLatest();
      const outcome = mutator(data.articles.slice());
      const nextArticles = Array.isArray(outcome) ? outcome : outcome?.articles;
      if (!Array.isArray(nextArticles)) {
        throw new Error('Внутренняя ошибка: изменение архива не вернуло список статей.');
      }
      const result = Array.isArray(outcome) ? undefined : outcome?.result;
      const updatedAt = new Date().toISOString();
      const nextData = {
        schemaVersion: 1,
        updatedAt,
        articles: nextArticles,
      };
      const message = buildMessage(result);
      const content = utf8ToBase64(`${JSON.stringify(nextData, null, 2)}\n`);

      try {
        const response = await githubApi.putContent(
          this.token,
          this.owner,
          this.repo,
          this.dataPath,
          { message, content, sha, branch: this.branch },
        );
        this.articles = nextArticles;
        this.updatedAt = updatedAt;
        this.sha = response?.content?.sha || '';
        return {
          articles: nextArticles,
          updatedAt,
          sha: this.sha,
          result,
          message,
          commitUrl: response?.commit?.html_url || '',
        };
      } catch (error) {
        const isShaConflict = error instanceof ApiError
          && (error.status === 409 || (error.status === 422 && /sha/i.test(error.message || '')));
        if (isShaConflict && attempt < maxAttempts) {
          await sleep(350 * attempt);
          continue;
        }
        throw error;
      }
    }

    throw new Error('Не удалось сохранить изменения после нескольких попыток. Попробуйте ещё раз.');
  }
}
