import { AuthError, getCachedSession, signIn, signOut } from './auth.js';
import { getRepoSlug, isRepoConfigured } from './config.js';
import { icons } from './icons.js';
import {
  initChrome,
  setButtonLoading,
  showToast,
  updateHeaderAuth,
} from './ui.js';

function getNextUrl() {
  const params = new URLSearchParams(window.location.search);
  const next = params.get('next') || '';
  return /^staff\.html(\?.*)?$/.test(next) ? next : 'staff.html';
}

function initLogin() {
  initChrome();

  const form = document.getElementById('login-form');
  const formWrap = document.getElementById('login-form-wrap');
  const alreadyBox = document.getElementById('login-already');
  const tokenField = document.getElementById('token-field');
  const tokenInput = document.getElementById('token-input');
  const tokenToggle = document.getElementById('token-toggle');
  const tokenError = document.getElementById('token-error');
  const submitButton = document.getElementById('login-submit');
  const errorBox = document.getElementById('login-error');
  const errorText = document.getElementById('login-error-text');
  const configNote = document.getElementById('login-config-note');
  const logoutButton = document.getElementById('logout-from-login');

  if (!form || !tokenInput || !submitButton) return;

  const repoSlugNodes = document.querySelectorAll('[data-repo-slug]');
  if (isRepoConfigured()) {
    repoSlugNodes.forEach((node) => {
      node.textContent = getRepoSlug();
    });
  } else {
    configNote.hidden = false;
    tokenInput.disabled = true;
    submitButton.disabled = true;
  }

  function clearFormError() {
    errorBox.hidden = true;
    errorText.textContent = '';
  }

  function showFormError(message) {
    errorText.textContent = message;
    errorBox.hidden = false;
  }

  function clearFieldError() {
    tokenField.classList.remove('has-error');
    tokenError.textContent = '';
    tokenInput.removeAttribute('aria-invalid');
  }

  function showFieldError(message) {
    tokenField.classList.add('has-error');
    tokenError.textContent = message;
    tokenInput.setAttribute('aria-invalid', 'true');
  }

  function showAlready(session) {
    const nameNode = alreadyBox.querySelector('[data-session-name]');
    const loginNode = alreadyBox.querySelector('[data-session-login]');
    if (nameNode) nameNode.textContent = session.user.name;
    if (loginNode) loginNode.textContent = `@${session.user.login}`;
    const link = alreadyBox.querySelector('a[href="staff.html"]');
    if (link) link.setAttribute('href', getNextUrl());
    alreadyBox.hidden = false;
    formWrap.hidden = true;
  }

  function showForm() {
    alreadyBox.hidden = true;
    formWrap.hidden = false;
  }

  const existing = getCachedSession();
  if (existing) showAlready(existing);

  const reason = new URLSearchParams(window.location.search).get('reason');
  if (!existing && reason === 'expired') {
    showFormError('Сессия истекла или ключ доступа был отозван. Войдите заново, чтобы продолжить работу в терминале.');
  }

  tokenInput.addEventListener('input', () => {
    clearFieldError();
    clearFormError();
  });

  tokenToggle.addEventListener('click', () => {
    const show = tokenInput.type === 'password';
    tokenInput.type = show ? 'text' : 'password';
    tokenToggle.setAttribute('aria-pressed', String(show));
    tokenToggle.setAttribute('aria-label', show ? 'Скрыть ключ' : 'Показать ключ');
    tokenToggle.innerHTML = show ? icons.eyeOff : icons.eye;
    tokenInput.focus();
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!isRepoConfigured()) return;

    clearFormError();
    clearFieldError();

    const token = tokenInput.value.trim();
    if (!token) {
      showFieldError('Введите служебный ключ доступа.');
      tokenInput.focus();
      return;
    }

    setButtonLoading(submitButton, true, 'Проверяем ключ…');
    tokenInput.disabled = true;

    try {
      const { user } = await signIn(token);
      showToast(`Доступ подтверждён. Добро пожаловать, ${user.name}!`, { type: 'success', duration: 2800 });
      window.location.assign(getNextUrl());
    } catch (error) {
      setButtonLoading(submitButton, false);
      tokenInput.disabled = false;
      const message = error instanceof AuthError
        ? error.message
        : 'Не удалось выполнить вход. Попробуйте ещё раз.';
      showFormError(message);
      tokenInput.focus();
      tokenInput.select();
    }
  });

  logoutButton?.addEventListener('click', () => {
    signOut();
    updateHeaderAuth();
    tokenInput.value = '';
    tokenInput.type = 'password';
    tokenToggle.innerHTML = icons.eye;
    tokenToggle.setAttribute('aria-pressed', 'false');
    tokenToggle.setAttribute('aria-label', 'Показать ключ');
    clearFieldError();
    clearFormError();
    showForm();
    showToast('Сессия завершена. Ключ удалён из этой вкладки.', { type: 'info' });
    window.setTimeout(() => tokenInput.focus(), 50);
  });
}

initLogin();
