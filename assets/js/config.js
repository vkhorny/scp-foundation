/**
 * Конфигурация подключения к GitHub.
 *
 * repoOwner и repoName заполняются при публикации сайта. Пока они пусты,
 * публичный архив работает, а вход сотрудников отключён с понятным сообщением.
 */
export const SITE_CONFIG = {
  repoOwner: 'vkhorny',
  repoName: 'scp-foundation',
  branch: 'main',
  dataPath: 'data/articles.json',
  repoDefaultBranch: 'main',
};

export function isRepoConfigured() {
  return Boolean(
    SITE_CONFIG.repoOwner
    && SITE_CONFIG.repoName
    && !SITE_CONFIG.repoOwner.includes('YOUR_')
    && !SITE_CONFIG.repoName.includes('YOUR_'),
  );
}

export function getRepoSlug() {
  return isRepoConfigured() ? `${SITE_CONFIG.repoOwner}/${SITE_CONFIG.repoName}` : '';
}

export function getRepoUrl() {
  return isRepoConfigured() ? `https://github.com/${SITE_CONFIG.repoOwner}/${SITE_CONFIG.repoName}` : 'https://github.com';
}

export function getRepoSettingsUrl(section = '') {
  if (!isRepoConfigured()) return 'https://github.com/settings/repositories';
  const suffix = section ? `/${section}` : '';
  return `${getRepoUrl()}${suffix}`;
}

export function getTokenSettingsUrl() {
  return 'https://github.com/settings/personal-access-tokens/new';
}
