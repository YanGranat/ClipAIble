// @ts-check

export const DEFAULT_PDF_OCR_LANGUAGE = 'eng+rus+ukr';

export const PDF_OCR_LANGUAGE_LABELS = Object.freeze({
  chi_sim: 'pdfOcrChineseSimplified',
  deu: 'german',
  eng: 'english',
  fra: 'french',
  ita: 'italian',
  jpn: 'japanese',
  kor: 'korean',
  por: 'portuguese',
  rus: 'russian',
  spa: 'spanish',
  ukr: 'ukrainian'
});

/** @param {unknown} value */
export function normalizePdfOcrLanguage(value) {
  return typeof value === 'string' && Object.hasOwn(PDF_OCR_LANGUAGE_LABELS, value)
    ? value
    : DEFAULT_PDF_OCR_LANGUAGE;
}
