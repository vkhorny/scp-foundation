/**
 * Набор линейных SVG-иконок. Все иконки наследуют цвет текста (currentColor).
 */
function icon(paths, viewBox = '0 0 24 24') {
  return `<svg class="icon" viewBox="${viewBox}" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths}</svg>`;
}

export const icons = {
  arrowRight: icon('<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>'),
  arrowUpRight: icon('<path d="M7 17 17 7"/><path d="M7 7h10v10"/>'),
  arrowLeft: icon('<path d="M19 12H5"/><path d="m11 18-6-6 6-6"/>'),
  chevronDown: icon('<path d="m6 9 6 6 6-6"/>'),
  chevronRight: icon('<path d="m9 18 6-6-6-6"/>'),
  lock: icon('<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/><path d="M12 14v3"/>'),
  shield: icon('<path d="M12 3 5 6v5c0 4.5 3 8.2 7 10 4-1.8 7-5.5 7-10V6l-7-3Z"/><path d="m9 12 2 2 4-4"/>'),
  terminal: icon('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9 3 3-3 3"/><path d="M13 15h4"/>'),
  search: icon('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.2-3.2"/>'),
  eye: icon('<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>'),
  eyeOff: icon('<path d="M3 3l18 18"/><path d="M10.6 5.2A10.8 10.8 0 0 1 12 5c6.4 0 10 7 10 7a17.8 17.8 0 0 1-3.2 4.3"/><path d="M6.3 6.4C3.7 8.2 2 12 2 12s3.6 7 10 7c1.4 0 2.7-.3 3.9-.8"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>'),
  menu: icon('<path d="M4 7h16"/><path d="M4 12h16"/><path d="M4 17h16"/>'),
  close: icon('<path d="M6 6l12 12"/><path d="M18 6 6 18"/>'),
  plus: icon('<path d="M12 5v14"/><path d="M5 12h14"/>'),
  edit: icon('<path d="M4 20h4l11-11a2.8 2.8 0 0 0-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/>'),
  trash: icon('<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="m6 7 1 13h10l1-13"/><path d="M10 11v6"/><path d="M14 11v6"/>'),
  external: icon('<path d="M14 4h6v6"/><path d="M20 4 10 14"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>'),
  check: icon('<path d="m5 12 4.5 4.5L19 7"/>'),
  checkCircle: icon('<circle cx="12" cy="12" r="9"/><path d="m8 12 2.7 2.7L16 9"/>'),
  alert: icon('<path d="M12 4 2.8 20h18.4L12 4Z"/><path d="M12 10v4"/><path d="M12 17.2v.1"/>'),
  info: icon('<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 7.8v.1"/>'),
  logout: icon('<path d="M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h5"/><path d="M15 8l4 4-4 4"/><path d="M19 12H9"/>'),
  fileText: icon('<path d="M6 3h8l4 4v14H6V3Z"/><path d="M14 3v4h4"/><path d="M9 12h6"/><path d="M9 16h6"/>'),
  grid: icon('<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/>'),
  users: icon('<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><path d="M16 5.2a3.2 3.2 0 0 1 0 5.6"/><path d="M17.5 14.1c2.1.8 3.5 2.9 3.5 5.9"/>'),
  clock: icon('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>'),
  copy: icon('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>'),
  refresh: icon('<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 5v6h-6"/>'),
  gitBranch: icon('<circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="8" r="2"/><path d="M6 7v10"/><path d="M18 10c0 4-6 3-9 5"/>'),
  repo: icon('<path d="M5 4h11a2 2 0 0 1 2 2v14H7a2 2 0 0 1-2-2V4Z"/><path d="M5 17a2 2 0 0 1 2-2h11"/><path d="M9 8h6"/>'),
  link: icon('<path d="M10 13a4.5 4.5 0 0 0 6.4.1l2.3-2.3a4.5 4.5 0 0 0-6.4-6.4L11 5.7"/><path d="M14 11a4.5 4.5 0 0 0-6.4-.1l-2.3 2.3a4.5 4.5 0 0 0 6.4 6.4L13 18.3"/>'),
  send: icon('<path d="M21 3 10 14"/><path d="m21 3-7 18-4-8-8-4 19-6Z"/>'),
  bookmark: icon('<path d="M6 4h12v17l-6-4-6 4V4Z"/>'),
  bookOpen: icon('<path d="M3 5.5C5.5 4.5 8.5 4.5 12 6c3.5-1.5 6.5-1.5 9-.5V19c-2.5-1-5.5-1-9 .5-3.5-1.5-6.5-1.5-9-.5V5.5Z"/><path d="M12 6v13.5"/>'),
  filter: icon('<path d="M4 6h16"/><path d="M7 12h10"/><path d="M10 18h4"/>'),
  userPlus: icon('<circle cx="10" cy="8" r="3.2"/><path d="M4 20c0-3.3 2.7-6 6-6 1.2 0 2.3.3 3.2.9"/><path d="M18 9v6"/><path d="M15 12h6"/>'),
  save: icon('<path d="M5 4h11l3 3v13H5V4Z"/><path d="M8 4v5h7V4"/><rect x="8" y="13" width="8" height="7" rx="1"/>'),
  rotateCcw: icon('<path d="M4 10a8 8 0 1 1 2.3 6"/><path d="M4 4v6h6"/>'),
  sliders: icon('<path d="M4 7h10"/><path d="M18 7h2"/><circle cx="16" cy="7" r="2"/><path d="M4 17h2"/><path d="M10 17h10"/><circle cx="8" cy="17" r="2"/>'),
  wifi: icon('<path d="M5 12.5a10 10 0 0 1 14 0"/><path d="M8.5 16a5 5 0 0 1 7 0"/><path d="M12 19.5v.1"/><path d="M2 9a14.5 14.5 0 0 1 20 0"/>'),
};
