// @ts-check
// ISO 32000 §7.9.4 with compact and trailing-apostrophe offsets from older producers.
const PDF_DATE_PATTERN = /^D:(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?(?:Z|[+-](\d{2})(?:'?(\d{2}))?'?)?$/;

/**
 * Read the calendar date recorded by the PDF producer.
 * @param {string} pdfDate - PDF date string
 * @returns {string} ISO date string or empty string
 */
export function parsePdfDate(pdfDate) {
  if (typeof pdfDate !== 'string' || !pdfDate.trim()) return '';

  const value = pdfDate.trim();
  if (!value.startsWith('D:')) {
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? date.toISOString().split('T')[0] : '';
  }

  const match = PDF_DATE_PATTERN.exec(value);
  if (!match) return '';
  const [, year, month = '01', day = '01', hour = '00', minute = '00', second = '00',
    offsetHour = '00', offsetMinute = '00'] = match;
  if (Number(hour) > 23 || Number(minute) > 59 || Number(second) > 59 ||
      Number(offsetHour) > 23 || Number(offsetMinute) > 59 || year === '0000') return '';

  const calendarDate = `${year}-${month}-${day}`;
  const date = new Date(`${calendarDate}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(`${calendarDate}T`) ? calendarDate : '';
}

