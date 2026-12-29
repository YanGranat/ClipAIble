/**
 * Build a PDF from positioned text and raw drawing operators.
 * A page is an array of [x, top, size, text, options] rows, or strings with raw content operators.
 * @param {Array<Array<string|[number, number, number, string, {bold?: boolean, turned?: boolean}?]>>} pages
 * @param {{title?: string, prefix?: string}} [options]
 */
export function createPagePdf(pages, { title = '', prefix = '' } = {}) {
  const width = 612, height = 792;
  const literal = text => `(${text.replaceAll('\u2022', '\x95').replace(/([\\()])/g, '\\$1')})`;
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, index) => `${5 + index * 2} 0 R`).join(' ')}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'];
  for (const [index, rows] of pages.entries()) {
    const content = rows.map(row => {
      if (typeof row === 'string') return row;
      const [x, top, size, text, { bold, turned } = {}] = row;
      return `BT /${bold ? 'F2' : 'F1'} ${size} Tf ${turned ? '0 1 -1 0' : '1 0 0 1'} ${x} ${height - top} Tm ${literal(text)} Tj ET`;
    }).join('\n');
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + index * 2} 0 R >>`,
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  }
  if (title) objects.push(`<< /Title ${literal(title)} >>`);
  let file = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = file.length;
    file += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const start = file.length;
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}`;
  file += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R${title ? ` /Info ${objects.length} 0 R` : ''} >>\nstartxref\n${start}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(prefix + file, 'latin1'));
}

/** Set lines of text one below another. */
export function setLines(x, top, lines, { size = 10, pitch = 12, ...options } = {}) {
  return lines.map((text, index) => [x, top + index * pitch, size, text, options]);
}
