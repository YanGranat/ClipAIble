// @ts-check
import { tokenizeHtml, decodeEntities } from '../utils/html/tokenizer.js';
import { stripHtml } from '../utils/html.js';

const BLOCKS = /^(?:p|div|h[1-6]|blockquote|pre|table|thead|tbody|tfoot|tr)$/;

/**
 * Split rich text into FB2 paragraphs without a browser DOM. FB2 has no nested blocks, so every
 * paragraph, heading, code line, table row, list item and authored line becomes its own paragraph.
 * @param {string} html - Sanitized rich text
 * @param {string} [id] - Link target of the whole block, placed on its first paragraph
 * @returns {Array<{html: string, prefix: string, id: string, depth: number}>}
 */
export function fb2ListParagraphs(html, id = '') {
  const lists = [], items = [], formatting = [], paragraphs = [];
  let buffer = '', preformatted = false;
  const flush = () => {
    const current = items.at(-1);
    if (stripHtml(buffer).trim() || (current?.first && current.id)) {
      paragraphs.push({ html: buffer + formatting.slice().reverse().map(open => `</${open.name}>`).join(''),
        prefix: current?.first ? current.prefix : '', id: current?.first ? current.id : id, depth: current?.depth || 0 });
      if (current) current.first = false;
      else id = '';
    }
    buffer = '';
  };
  const begin = () => { if (!buffer) buffer = formatting.map(open => open.raw).join(''); };
  const close = name => {
    const index = formatting.map(open => open.source).lastIndexOf(name);
    if (index < 0) return;
    const closing = formatting.splice(index).reverse().map(open => `</${open.name}>`).join('');
    if (buffer) buffer += closing;
  };
  for (const token of tokenizeHtml(html)) {
    if (token.type === 'text') {
      if (lists.length && !items.length) continue;
      const lines = preformatted ? token.raw.split(/\r\n?|\n/) : [token.raw];
      for (const [index, line] of lines.entries()) { if (index) flush(); begin(); buffer += line; }
      continue;
    }
    if (token.type !== 'tag') continue;
    if (token.name === 'ul' || token.name === 'ol') {
      flush();
      if (token.closing) lists.pop();
      else {
        const start = Number(token.attrs.find(attr => attr.name === 'start')?.value.trim() || '1');
        lists.push({ ordered: token.name === 'ol', number: Number.isSafeInteger(start) ? start : 1 });
      }
    } else if (token.name === 'li') {
      flush();
      if (token.closing) items.pop();
      else {
        const list = lists.at(-1);
        items.push({ prefix: list?.ordered ? `${list.number++}. ` : '• ',
          depth: Math.max(0, lists.length - 1), first: true, id: decodeEntities(token.attrs.find(attr => attr.name === 'id')?.value || '') });
      }
    } else if (token.name === 'br' || token.name === 'hr') flush();
    else if (token.name === 'td' || token.name === 'th') { if (!token.closing && stripHtml(buffer).trim()) buffer += ' | '; }
    else if (BLOCKS.test(token.name)) {
      flush();
      const wrapper = token.name === 'pre' ? 'code' : token.name.startsWith('h') ? 'strong' : '';
      if (token.closing) { if (wrapper) close(token.name); }
      else if (wrapper) formatting.push({ source: token.name, name: wrapper, raw: `<${wrapper}>` });
      if (token.name === 'pre') preformatted = !token.closing;
    } else if (preformatted) continue;
    else if (token.closing) close(token.name);
    else { if (buffer) buffer += token.raw; formatting.push({ source: token.name, name: token.name, raw: token.raw }); }
  }
  flush();
  return paragraphs;
}
