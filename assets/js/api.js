/**
 * Минимальный клиент GitHub REST API для работы с содержимым репозитория.
 * Используется только в браузере; токен передаётся вызывающим кодом.
 */

const API_BASE = 'https://api.github.com';

export class ApiError extends Error {
  constructor(message, status = 0, data = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

async function request(path, { token, method = 'GET', body } = {}) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
  } catch (error) {
    throw new ApiError('Не удалось связаться с GitHub. Проверьте подключение к интернету.', 0, null);
  }

  if (response.status === 204) return null;

  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    const message = (data && typeof data.message === 'string' && data.message)
      || `GitHub API: ошибка ${response.status}`;
    throw new ApiError(message, response.status, data);
  }

  return data;
}

function repoPath(owner, repo) {
  return `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
}

function encodeContentPath(path) {
  return String(path).split('/').map(encodeURIComponent).join('/');
}

export const githubApi = {
  getUser(token) {
    return request('/user', { token });
  },

  getRepo(token, owner, repo) {
    return request(repoPath(owner, repo), { token });
  },

  getContent(token, owner, repo, path, ref) {
    const query = ref ? `?ref=${encodeURIComponent(ref)}` : '';
    return request(`${repoPath(owner, repo)}/contents/${encodeContentPath(path)}${query}`, { token });
  },

  putContent(token, owner, repo, path, { message, content, sha, branch }) {
    return request(`${repoPath(owner, repo)}/contents/${encodeContentPath(path)}`, {
      method: 'PUT',
      token,
      body: {
        message,
        content,
        branch,
        ...(sha ? { sha } : {}),
      },
    });
  },

  deleteContent(token, owner, repo, path, { message, sha, branch }) {
    return request(`${repoPath(owner, repo)}/contents/${encodeContentPath(path)}`, {
      method: 'DELETE',
      token,
      body: { message, sha, branch },
    });
  },

  listCollaborators(token, owner, repo) {
    return request(`${repoPath(owner, repo)}/collaborators?affiliation=direct&per_page=100`, { token });
  },

  getCollaboratorPermission(token, owner, repo, username) {
    return request(`${repoPath(owner, repo)}/collaborators/${encodeURIComponent(username)}/permission`, { token });
  },

  inviteCollaborator(token, owner, repo, username) {
    return request(`${repoPath(owner, repo)}/collaborators/${encodeURIComponent(username)}`, {
      method: 'PUT',
      token,
      body: { permission: 'push' },
    });
  },

  removeCollaborator(token, owner, repo, username) {
    return request(`${repoPath(owner, repo)}/collaborators/${encodeURIComponent(username)}`, {
      method: 'DELETE',
      token,
    });
  },

  getPages(token, owner, repo) {
    return request(`${repoPath(owner, repo)}/pages`, { token });
  },
};

/**
 * Преобразует ошибку GitHub API в понятное сообщение для интерфейса.
 */
export function describeApiError(error, context = 'default') {
  if (!(error instanceof ApiError)) {
    return error?.message || 'Неизвестная ошибка.';
  }

  const rateLimited = error.status === 403
    && (
      error.data?.documentation_url?.includes('rate-limit')
      || /rate limit/i.test(error.message || '')
    );

  if (rateLimited) {
    return 'GitHub временно ограничил число запросов. Попробуйте через несколько минут.';
  }

  if (error.status === 0) {
    return 'Не удалось связаться с GitHub. Проверьте подключение к интернету и попробуйте ещё раз.';
  }

  if (error.status === 401) {
    if (context === 'login') {
      return 'Ключ недействителен или истёк. Проверьте, что скопировали его полностью, или создайте новый.';
    }
    return 'Сессия истекла или ключ был отозван. Войдите в терминал заново.';
  }

  if (error.status === 403) {
    if (context === 'login') {
      return 'У ключа недостаточно прав для работы с архивом. Убедитесь, что ключ выдан для этого репозитория и имеет доступ к содержимому (Contents: Read and write).';
    }
    if (context === 'team') {
      return 'Недостаточно прав для управления командой. Для этого ключ должен иметь доступ администратора к репозиторию.';
    }
    return 'У ключа нет прав на запись в репозиторий. Проверьте, что в настройках ключа выдано разрешение Contents: Read and write.';
  }

  if (error.status === 404) {
    if (context === 'login') {
      return 'Репозиторий архива не найден или у ключа нет к нему доступа. Проверьте, что ключ выдан для нужного репозитория.';
    }
    if (context === 'team') {
      return 'Список команды недоступен: нужен доступ администратора к репозиторию.';
    }
    return 'Файл архива не найден в репозитории. Проверьте настройки подключения.';
  }

  if (error.status === 409) {
    return 'Архив был изменён другим сотрудником. Мы обновим данные и попробуем сохранить ещё раз.';
  }

  if (error.status === 422) {
    return 'GitHub отклонил изменения: возможно, файл архива был изменён одновременно с вами. Попробуйте сохранить ещё раз.';
  }

  return error.message || 'Не удалось выполнить запрос к GitHub.';
}
