export const DOCUMENT_FONT_FAMILIES = Object.freeze([
  '', 'Arial', 'Georgia', 'Times New Roman', 'Verdana', 'Tahoma',
  'Trebuchet MS', 'Palatino Linotype', 'Garamond', 'Courier New', 'Comic Sans MS'
]);

const FONT_SIZE_NAMES = Object.freeze({ small: 24, medium: 31, large: 38, xlarge: 45 });
export const FONT_SIZE_RANGE = Object.freeze({ min: 8, max: 72 });

/** Older versions stored the PDF font size as a name. */
export function convertLegacyFontSize(value) {
  return typeof value === 'string' && Object.hasOwn(FONT_SIZE_NAMES, value) ? FONT_SIZE_NAMES[value] : value;
}

/** @param {unknown} value @returns {number} PDF base font size in pixels */
export function resolveFontSize(value) {
  const size = Number.parseInt(String(convertLegacyFontSize(value)), 10);
  return Number.isNaN(size) ? FONT_SIZE_NAMES.medium : Math.min(FONT_SIZE_RANGE.max, Math.max(FONT_SIZE_RANGE.min, size));
}

export function isDocumentColor(value) {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
}

export function isDocumentFontFamily(value) {
  return DOCUMENT_FONT_FAMILIES.includes(value);
}
