/**
 * Справочники предметной области: классы объектов, статусы и уровни допуска.
 * Используются и публичными страницами, и терминалом сотрудника.
 */

export const OBJECT_CLASSES = {
  Safe: {
    key: 'safe',
    label: 'Safe',
    ru: 'Безопасный',
    description: 'Объект изучен и надёжно сдерживается. Опасность минимальна.',
    clearance: 2,
  },
  Euclid: {
    key: 'euclid',
    label: 'Euclid',
    ru: 'Эвклид',
    description: 'Поведение объекта непредсказуемо. Сдерживание не гарантировано.',
    clearance: 3,
  },
  Keter: {
    key: 'keter',
    label: 'Keter',
    ru: 'Кетер',
    description: 'Объект представляет угрозу и требует сложных мер сдерживания.',
    clearance: 4,
  },
  Thaumiel: {
    key: 'thaumiel',
    label: 'Thaumiel',
    ru: 'Таумиэль',
    description: 'Объект используется Фондом для сдерживания других аномалий.',
    clearance: 5,
  },
  Apollyon: {
    key: 'apollyon',
    label: 'Apollyon',
    ru: 'Аполлион',
    description: 'Объект невозможно сдержать. Возможна угроза существованию человечества.',
    clearance: 5,
  },
};

export const OBJECT_CLASS_NAMES = Object.keys(OBJECT_CLASSES);

export const STATUSES = {
  contained: { label: 'Содержится', tone: 'ok' },
  monitored: { label: 'Под наблюдением', tone: 'warn' },
  uncontained: { label: 'Не локализован', tone: 'danger' },
  neutralized: { label: 'Нейтрализован', tone: 'muted' },
  studied: { label: 'Изучается', tone: 'info' },
};

export const STATUS_NAMES = Object.keys(STATUSES);

export const SORT_OPTIONS = [
  { value: 'newest', label: 'Сначала новые' },
  { value: 'updated', label: 'Недавно обновлённые' },
  { value: 'number', label: 'По номеру объекта' },
  { value: 'az', label: 'По названию (А–Я)' },
  { value: 'oldest', label: 'Сначала старые' },
];

export const EDITOR_LIMITS = {
  titleMin: 2,
  titleMax: 80,
  excerptMin: 20,
  excerptMax: 280,
  textMin: 20,
  tagsMax: 6,
  tagLengthMax: 24,
};

export function getClassInfo(name) {
  return OBJECT_CLASSES[name] || null;
}

export function getStatusInfo(status) {
  return STATUSES[status] || { label: status || 'Не указан', tone: 'muted' };
}

/**
 * Уровень допуска по умолчанию для класса объекта.
 */
export function getDefaultClearance(objectClass, number) {
  const classInfo = OBJECT_CLASSES[objectClass];
  const level = classInfo ? classInfo.clearance : 2;
  const digits = String(number || '').match(/\d+/)?.[0] || '0000';
  return `${level}/${digits}`;
}
