import { getCachedSession } from './auth.js';
import { getRepoUrl, isRepoConfigured } from './config.js';
import { icons } from './icons.js';
import { escapeHtml, prefersReducedMotion } from './utils.js';

/* ------------------------------------------------------------------ */
/*  Навигация, состояние входа в шапке, анимации появления             */
/* ------------------------------------------------------------------ */

let revealObserver = null;

function ensureRevealObserver() {
  if (revealObserver || typeof IntersectionObserver === 'undefined') return revealObserver;
  revealObserver = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting) {
        entry.target.classList.add('is-visible');
        revealObserver.unobserve(entry.target);
      }
    }
  }, { rootMargin: '0px 0px -6% 0px', threshold: 0.04 });
  return revealObserver;
}

export function initReveal(root = document) {
  const items = root.querySelectorAll('.reveal:not(.is-visible):not([data-reveal-bound])');
  if (!items.length) return;

  if (prefersReducedMotion() || typeof IntersectionObserver === 'undefined') {
    items.forEach((item) => item.classList.add('is-visible'));
    return;
  }

  const observer = ensureRevealObserver();
  items.forEach((item) => {
    item.dataset.revealBound = '1';
    observer.observe(item);
  });
}

export function updateHeaderAuth() {
  const session = getCachedSession();
  document.querySelectorAll('[data-staff-link]').forEach((link) => {
    if (session?.user) {
      link.setAttribute('href', 'staff.html');
      link.classList.add('is-authed');
      link.setAttribute('title', `Терминал сотрудника · ${session.user.login}`);
      link.setAttribute('aria-label', `Терминал сотрудника, выполнен вход как ${session.user.login}`);
      link.innerHTML = `${icons.terminal}<span>Терминал</span><span class="staff-chip">${escapeHtml(session.user.login)}</span>`;
    } else {
      link.setAttribute('href', 'login.html');
      link.classList.remove('is-authed');
      link.setAttribute('title', 'Вход для сотрудников Фонда');
      link.setAttribute('aria-label', 'Вход для сотрудников');
      link.innerHTML = `${icons.lock}<span>Вход для сотрудников</span>`;
    }
  });
}

function initMobileNav() {
  const header = document.querySelector('.site-header');
  const toggle = document.querySelector('.nav-toggle');
  const nav = document.getElementById('main-nav');
  if (!header || !toggle || !nav) return;

  const setOpen = (open) => {
    header.classList.toggle('nav-open', open);
    document.body.classList.toggle('nav-open', open);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? 'Закрыть меню' : 'Открыть меню');
  };

  toggle.addEventListener('click', () => {
    setOpen(!header.classList.contains('nav-open'));
  });

  nav.querySelectorAll('a').forEach((link) => {
    link.addEventListener('click', () => setOpen(false));
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && header.classList.contains('nav-open')) {
      setOpen(false);
      toggle.focus();
    }
  });

  window.addEventListener('resize', () => {
    if (window.innerWidth > 960 && header.classList.contains('nav-open')) setOpen(false);
  });
}

function initHeaderScroll() {
  const header = document.querySelector('.site-header');
  if (!header) return;
  const update = () => header.classList.toggle('is-scrolled', window.scrollY > 12);
  update();
  window.addEventListener('scroll', update, { passive: true });
}

export function initChrome() {
  initMobileNav();
  initHeaderScroll();
  updateHeaderAuth();
  initReveal();
  document.querySelectorAll('[data-year]').forEach((node) => {
    node.textContent = String(new Date().getFullYear());
  });
  if (isRepoConfigured()) {
    document.querySelectorAll('[data-repo-link]').forEach((link) => {
      link.setAttribute('href', getRepoUrl());
    });
  }
}

/* ------------------------------------------------------------------ */
/*  Уведомления (toasts)                                               */
/* ------------------------------------------------------------------ */

const TOAST_ICONS = {
  success: icons.checkCircle,
  error: icons.alert,
  warning: icons.alert,
  info: icons.info,
};

function ensureToastRegion() {
  let region = document.getElementById('toast-region');
  if (!region) {
    region = document.createElement('div');
    region.id = 'toast-region';
    region.className = 'toast-region';
    region.setAttribute('aria-live', 'polite');
    region.setAttribute('aria-atomic', 'false');
    document.body.appendChild(region);
  }
  return region;
}

export function showToast(message, { type = 'success', duration = 4800 } = {}) {
  const region = ensureToastRegion();
  const toast = document.createElement('div');
  toast.className = `toast toast--${type}`;
  toast.setAttribute('role', type === 'error' ? 'alert' : 'status');

  const iconWrap = document.createElement('span');
  iconWrap.className = 'toast__icon';
  iconWrap.setAttribute('aria-hidden', 'true');
  iconWrap.innerHTML = TOAST_ICONS[type] || icons.info;

  const text = document.createElement('p');
  text.className = 'toast__text';
  text.textContent = message;

  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'toast__close';
  close.setAttribute('aria-label', 'Закрыть уведомление');
  close.innerHTML = icons.close;

  let timer = null;
  let removed = false;
  const dismiss = () => {
    if (removed) return;
    removed = true;
    if (timer) clearTimeout(timer);
    toast.classList.add('is-leaving');
    window.setTimeout(() => toast.remove(), 220);
  };

  close.addEventListener('click', dismiss);
  toast.append(iconWrap, text, close);
  region.appendChild(toast);

  if (duration > 0) {
    timer = window.setTimeout(dismiss, duration);
  }

  return { dismiss, element: toast };
}

/* ------------------------------------------------------------------ */
/*  Модальные окна                                                     */
/* ------------------------------------------------------------------ */

let modalCounter = 0;

export function openModal({
  title,
  subtitle = '',
  bodyHtml = '',
  bodyNode = null,
  actions = [],
  size = 'md',
  dismissible = true,
  onClose = null,
} = {}) {
  const previousFocus = document.activeElement;
  const titleId = `modal-title-${++modalCounter}`;
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';

  const dialog = document.createElement('div');
  dialog.className = `modal modal--${size}`;
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-labelledby', titleId);
  dialog.tabIndex = -1;

  const header = document.createElement('div');
  header.className = 'modal__header';

  const headingWrap = document.createElement('div');
  if (subtitle) {
    const eyebrow = document.createElement('p');
    eyebrow.className = 'modal__eyebrow';
    eyebrow.textContent = subtitle;
    headingWrap.appendChild(eyebrow);
  }
  const heading = document.createElement('h2');
  heading.className = 'modal__title';
  heading.id = titleId;
  heading.textContent = title || '';
  headingWrap.appendChild(heading);
  header.appendChild(headingWrap);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'icon-btn modal__close';
  closeBtn.setAttribute('aria-label', 'Закрыть окно');
  closeBtn.innerHTML = icons.close;
  header.appendChild(closeBtn);

  const body = document.createElement('div');
  body.className = 'modal__body';
  if (bodyNode) {
    body.appendChild(bodyNode);
  } else if (bodyHtml) {
    body.innerHTML = bodyHtml;
  }

  dialog.append(header, body);

  let closed = false;
  let handle = null;

  function close() {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKeydown, true);
    backdrop.classList.add('is-closing');
    document.body.classList.remove('modal-open');
    window.setTimeout(() => backdrop.remove(), 160);
    if (previousFocus && typeof previousFocus.focus === 'function') {
      previousFocus.focus({ preventScroll: true });
    }
    if (typeof onClose === 'function') onClose();
  }

  function focusableElements() {
    return Array.from(dialog.querySelectorAll(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    )).filter((el) => el.offsetParent !== null);
  }

  function onKeydown(event) {
    if (event.key === 'Escape' && dismissible) {
      event.preventDefault();
      close();
      return;
    }
    if (event.key !== 'Tab') return;
    const items = focusableElements();
    if (!items.length) {
      event.preventDefault();
      dialog.focus();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  if (actions.length) {
    const footer = document.createElement('div');
    footer.className = 'modal__footer';
    handle = { close, element: dialog, body };

    for (const action of actions) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `btn btn--${action.variant || 'ghost'}${action.className ? ` ${action.className}` : ''}`;
      button.innerHTML = `${action.icon || ''}<span>${escapeHtml(action.label)}</span>`;
      if (action.autofocus) button.dataset.autofocus = '1';
      button.addEventListener('click', () => {
        if (typeof action.onClick === 'function') action.onClick(handle);
        else close();
      });
      footer.appendChild(button);
    }
    dialog.appendChild(footer);
  } else {
    handle = { close, element: dialog, body };
  }

  closeBtn.addEventListener('click', close);
  if (dismissible) {
    backdrop.addEventListener('mousedown', (event) => {
      if (event.target === backdrop) close();
    });
  }

  backdrop.appendChild(dialog);
  document.body.appendChild(backdrop);
  document.body.classList.add('modal-open');
  document.addEventListener('keydown', onKeydown, true);

  window.requestAnimationFrame(() => {
    backdrop.classList.add('is-open');
    const auto = dialog.querySelector('[data-autofocus]');
    if (auto) auto.focus();
    else {
      const items = focusableElements();
      if (items.length) items[0].focus();
      else dialog.focus();
    }
  });

  return handle;
}

/**
 * Диалог подтверждения. Возвращает Promise<boolean>.
 */
export function confirmDialog({
  title,
  message,
  confirmLabel = 'Подтвердить',
  cancelLabel = 'Отмена',
  danger = false,
  icon = '',
} = {}) {
  return new Promise((resolve) => {
    let settled = false;
    const bodyNode = document.createElement('div');
    bodyNode.className = 'confirm';
    if (icon) {
      const iconWrap = document.createElement('div');
      iconWrap.className = `confirm__icon${danger ? ' confirm__icon--danger' : ''}`;
      iconWrap.innerHTML = icon;
      bodyNode.appendChild(iconWrap);
    }
    const text = document.createElement('p');
    text.className = 'confirm__text';
    text.textContent = message;
    bodyNode.appendChild(text);

    openModal({
      title,
      size: 'sm',
      bodyNode,
      onClose: () => {
        if (!settled) {
          settled = true;
          resolve(false);
        }
      },
      actions: [
        {
          label: cancelLabel,
          variant: 'ghost',
          onClick: (handle) => {
            settled = true;
            handle.close();
            resolve(false);
          },
        },
        {
          label: confirmLabel,
          variant: danger ? 'danger' : 'primary',
          icon: danger ? icons.trash : icons.check,
          onClick: (handle) => {
            settled = true;
            handle.close();
            resolve(true);
          },
        },
      ],
    });
  });
}

/* ------------------------------------------------------------------ */
/*  Кнопки, буфер обмена                                               */
/* ------------------------------------------------------------------ */

export function setButtonLoading(button, loading, loadingLabel = 'Подождите…') {
  if (!button) return;
  if (loading) {
    if (button.dataset.loading === '1') return;
    button.dataset.loading = '1';
    button.dataset.originalHtml = button.innerHTML;
    button.disabled = true;
    button.classList.add('is-loading');
    button.innerHTML = `<span class="spinner" aria-hidden="true"></span><span>${escapeHtml(loadingLabel)}</span>`;
  } else {
    if (button.dataset.loading !== '1') return;
    button.dataset.loading = '0';
    button.disabled = false;
    button.classList.remove('is-loading');
    if (button.dataset.originalHtml) {
      button.innerHTML = button.dataset.originalHtml;
      delete button.dataset.originalHtml;
    }
  }
}

export async function copyToClipboard(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Переходим к резервному способу ниже.
  }

  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.className = 'visually-hidden';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

export function activateNavLink(page) {
  document.querySelectorAll('[data-nav]').forEach((link) => {
    if (link.dataset.nav === page) {
      link.setAttribute('aria-current', 'page');
    } else {
      link.removeAttribute('aria-current');
    }
  });
}
