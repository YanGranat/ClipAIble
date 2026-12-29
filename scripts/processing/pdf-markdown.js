// @ts-check
import { markdownToHtml } from '../utils/html.js';
import { joinPdfText, readVocabulary } from '../offscreen/pdf/utils/text-join.js';

/** @typedef {import('../types.js').ContentItem} ContentItem */
/** @typedef {{ indent: number, ordered: boolean, number: number, text: string, children: PdfListItem[] }} PdfListItem */

const HEADING = /^(#{1,6})\s+(.+)$/;
const LIST_ITEM = /^([-*+]|\d{1,9}[.)])\s+(.+)$/;
const RULE = /^([-*_])(?:\s*\1){2,}$/;

/** Identify a code fence using the same syntax in the crop and document passes. */
export function readPdfMarkdownFence(line) {
  return line.trim().match(/^(\x60{3,}|~{3,})(.*)$/);
}

export function closesPdfMarkdownFence(open, line) {
  const fence = readPdfMarkdownFence(line);
  return fence && fence[1][0] === open[0] && fence[1].length >= open.length && !fence[2].trim();
}

/** Split each physical cell exactly once, including cells at the table edges. */
function readTableRow(line = '') {
  const text = line.trim();
  const cells = [];
  let cell = '';
  let lastDelimiter = -1;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    const next = text[index + 1];
    if (char === '\\' && (next === '\\' || next === '|')) {
      cell += next === '|' ? '|' : '\\\\';
      index++;
    } else if (char === '|') {
      cells.push(cell.trim());
      cell = '';
      lastDelimiter = index;
    } else {
      cell += char;
    }
  }
  if (lastDelimiter < 0) return null;
  const leading = text.startsWith('|');
  const trailing = lastDelimiter === text.length - 1;
  if (leading) cells.shift();
  if (!trailing) cells.push(cell.trim());
  return { cells, enclosed: leading && trailing };
}

function readTable(lines, start) {
  const header = readTableRow(lines[start]);
  if (!header?.cells.length) return null;
  const separator = readTableRow(lines[start + 1]);
  const width = header.cells.length;
  if (separator?.cells.length !== width || !separator.cells.every(cell => /^:?-{3,}:?$/.test(cell))) return null;

  const rows = [];
  let next = start + 2;
  for (; next < lines.length; next++) {
    const row = readTableRow(lines[next]);
    if (row?.cells.length !== width || (header.enclosed && !row.enclosed)) break;
    rows.push(row.cells);
  }
  return { headers: header.cells, rows, next };
}

const indentOf = line => /^\s*/.exec(line)[0].replace(/\t/g, '    ').length;

/** Give each deeper item to the item above it. */
function nestItems(items) {
  const root = [], open = [];
  for (const item of items) {
    while (open.length && (item.indent < open.at(-1).indent + 2 || open.length >= 24)) open.pop();
    (open.at(-1)?.children || root).push(item);
    open.push(item);
  }
  return root;
}

function renderNested(items) {
  let html = '';
  for (let index = 0; index < items.length;) {
    const { ordered, number } = items[index];
    const tag = ordered ? 'ol' : 'ul';
    html += `<${tag}${ordered && number !== 1 ? ` start="${number}"` : ''}>`;
    for (; index < items.length && items[index].ordered === ordered; index++) {
      html += `<li>${markdownToHtml(items[index].text)}${renderNested(items[index].children)}</li>`;
    }
    html += `</${tag}>`;
  }
  return html;
}

/** Read one list with its loose items, wrapped lines, nested items and first number. */
function readList(lines, start) {
  const items = [];
  let next = start;
  for (let index = start, separated = false; index < lines.length; index++) {
    const text = lines[index].trim();
    if (!text) { separated = true; continue; }
    const indent = indentOf(lines[index]);
    const marker = RULE.test(text) ? null : LIST_ITEM.exec(text);
    const first = items[0], last = items.at(-1);
    if (marker) {
      const ordered = /^\d/.test(marker[1]);
      if (first && ordered !== first.ordered && indent < first.indent + 2) break;
      items.push({ indent, ordered, number: ordered ? parseInt(marker[1], 10) : 0, text: marker[2], children: [] });
    } else if (HEADING.test(text) || RULE.test(text) || text.startsWith('>') || readPdfMarkdownFence(text) || readTableRow(text)?.enclosed ||
        /^\[(?:Figure|\[pdf-crop:)/.test(text) || (separated && indent < last.indent + 2)) {
      break;
    } else {
      last.text += `${separated ? '<br><br>' : ' '}${text}`;
    }
    separated = false;
    next = index + 1;
  }
  const root = nestItems(items);
  const { ordered, number } = root[0];
  return { next, list: { type: 'list', ordered, ...(ordered && number !== 1 ? { start: number } : {}),
    items: root.map(item => item.children.length ? { html: markdownToHtml(item.text) + renderNested(item.children) } : item.text) } };
}

/** Apply continuation hints only at boundaries that can be joined as prose. */
export function joinPdfMarkdownPages(parts, figures) {
  const figure = text => figures.has(text) || text === '[Figure]';
  const structured = text => HEADING.test(text) || readPdfMarkdownFence(text) || readTableRow(text)?.enclosed;
  const vocabulary = readVocabulary(parts.flatMap(part => part.markdown.split('\n')).map(text => ({ text })));
  let markdown = '';
  for (const part of parts) {
    const next = part.markdown.trim();
    if (!next) continue;
    if (markdown) {
      const lastLine = markdown.slice(markdown.lastIndexOf('\n') + 1).trim();
      const firstLine = next.split('\n', 1)[0].trim();
      if (figure(lastLine) || figure(firstLine) || LIST_ITEM.test(firstLine)) {
        markdown += '\n\n';
      } else if (part.mergeWithPrevious === 'direct' && !structured(lastLine) && /\p{L}[-\u2010\u00ad]$/u.test(lastLine) && /^\p{Ll}/u.test(next)) {
        markdown = joinPdfText(markdown, next, vocabulary);
        continue;
      } else if (part.mergeWithPrevious === 'direct') {
        markdown += structured(lastLine) || structured(firstLine) ? '\n' : ' ';
      } else {
        markdown += part.mergeWithPrevious === 'newline' ? '\n' : '\n\n';
      }
    }
    markdown += next;
  }
  return markdown;
}

/**
 * Parse the page transcription into the shared document model. Only a leading
 * level-one heading can be promoted into or consumed by the document title.
 * @param {string} markdown
 * @param {Map<string, ContentItem>} figures
 * @param {string} fallbackTitle
 * @param {boolean} hasMetadataTitle
 */
export function parsePdfMarkdown(markdown, figures, fallbackTitle, hasMetadataTitle) {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  /** @type {ContentItem[]} */
  const content = [];
  const paragraphs = [];
  let title = fallbackTitle;
  let readingStarted = false;

  function emit(item) {
    content.push(item);
    if (item.type !== 'image') readingStarted = true;
  }

  function flush() {
    if (paragraphs.length) {
      emit({ type: 'paragraph', text: paragraphs.join(' ') });
      paragraphs.length = 0;
    }
  }

  for (let index = 0; index < lines.length; index++) {
    const text = lines[index].trim();
    if (!text) {
      flush();
      continue;
    }

    const fence = readPdfMarkdownFence(text);
    if (fence) {
      flush();
      const code = [];
      while (++index < lines.length && !closesPdfMarkdownFence(fence[1], lines[index])) code.push(lines[index]);
      emit({ type: 'code', format: 'text', text: code.join('\n'), language: fence[2].trim().split(/\s+/)[0] });
      continue;
    }

    const figure = figures.get(text);
    if (figure) {
      flush();
      emit(figure);
      lines[index] = ['[Figure]', figure.caption].filter(Boolean).join('\n\n');
      continue;
    }

    const heading = text.match(HEADING);
    if (heading) {
      flush();
      const level = heading[1].length;
      const label = heading[2].trim();
      if (level === 1 && !readingStarted && lines.slice(index + 1).some(line => line.trim())) {
        const matchesMetadata = label.toLowerCase() === title.trim().toLowerCase();
        const plausibleTitle = label.length > 10 && !/\.pdf$/i.test(label) && !/^\d+[-_]/.test(label);
        if (hasMetadataTitle ? matchesMetadata : plausibleTitle) {
          if (!hasMetadataTitle) title = label;
          readingStarted = true;
          lines[index] = '';
          continue;
        }
      }
      emit({ type: 'heading', level, text: label });
      continue;
    }

    const table = text.includes('|') ? readTable(lines, index) : null;
    if (table) {
      flush();
      emit({ type: 'table', headers: table.headers, rows: table.rows, hasHeaders: true });
      index = table.next - 1;
      continue;
    }

    if (RULE.test(text)) {
      flush();
      continue;
    }

    // A wrapped sentence can continue with a year or a number; only "1." opens a list inside a paragraph.
    if (LIST_ITEM.test(text) && (!paragraphs.length || !/^\d/.test(text) || /^1[.)]/.test(text))) {
      flush();
      const { list, next } = readList(lines, index);
      emit(list);
      index = next - 1;
      continue;
    }

    if (text.startsWith('>')) {
      flush();
      const quote = [];
      for (; index < lines.length && lines[index].trim().startsWith('>'); index++) quote.push(lines[index].trim().replace(/^>\s?/, '').trim());
      index--;
      emit({ type: 'quote', text: quote.join(' ').replace(/\s+/g, ' ').trim() });
      continue;
    }

    paragraphs.push(text);
  }
  flush();
  return { title, content, markdown: lines.join('\n').trim() };
}
