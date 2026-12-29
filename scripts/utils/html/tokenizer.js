// @ts-check

/** @type {Record<string, string>} */
const ENTITIES = {
  amp: '&', AMP: '&', lt: '<', LT: '<', gt: '>', GT: '>', quot: '"', QUOT: '"',
  apos: "'", nbsp: ' ', mdash: '—', ndash: '–', hellip: '…', laquo: '«', raquo: '»',
  copy: '©', reg: '®', trade: '™', colon: ':', semi: ';', Tab: '\t', NewLine: '\n'
};

// HTML 4 names. Code points 161 to 255 are consecutive, the rest carry their hexadecimal code point.
const LATIN_NAMES = ('iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro ' +
  'para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil ' +
  'Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave ' +
  'Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml ' +
  'igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml ' +
  'yacute thorn yuml').split(' ');
const SYMBOL_NAMES = ('OElig:152 oelig:153 Scaron:160 scaron:161 Yuml:178 fnof:192 circ:2c6 tilde:2dc Alpha:391 Beta:392 Gamma:393 ' +
  'Delta:394 Epsilon:395 Zeta:396 Eta:397 Theta:398 Iota:399 Kappa:39a Lambda:39b Mu:39c Nu:39d Xi:39e Omicron:39f ' +
  'Pi:3a0 Rho:3a1 Sigma:3a3 Tau:3a4 Upsilon:3a5 Phi:3a6 Chi:3a7 Psi:3a8 Omega:3a9 alpha:3b1 beta:3b2 gamma:3b3 ' +
  'delta:3b4 epsilon:3b5 zeta:3b6 eta:3b7 theta:3b8 iota:3b9 kappa:3ba lambda:3bb mu:3bc nu:3bd xi:3be omicron:3bf ' +
  'pi:3c0 rho:3c1 sigmaf:3c2 sigma:3c3 tau:3c4 upsilon:3c5 phi:3c6 chi:3c7 psi:3c8 omega:3c9 thetasym:3d1 upsih:3d2 ' +
  'piv:3d6 ensp:2002 emsp:2003 thinsp:2009 zwnj:200c zwj:200d lrm:200e rlm:200f ndash:2013 mdash:2014 lsquo:2018 ' +
  'rsquo:2019 sbquo:201a ldquo:201c rdquo:201d bdquo:201e dagger:2020 Dagger:2021 bull:2022 hellip:2026 permil:2030 ' +
  'prime:2032 Prime:2033 lsaquo:2039 rsaquo:203a oline:203e frasl:2044 euro:20ac image:2111 weierp:2118 real:211c ' +
  'trade:2122 alefsym:2135 larr:2190 uarr:2191 rarr:2192 darr:2193 harr:2194 crarr:21b5 lArr:21d0 uArr:21d1 ' +
  'rArr:21d2 dArr:21d3 hArr:21d4 forall:2200 part:2202 exist:2203 empty:2205 nabla:2207 isin:2208 notin:2209 ' +
  'ni:220b prod:220f sum:2211 minus:2212 lowast:2217 radic:221a prop:221d infin:221e ang:2220 and:2227 or:2228 ' +
  'cap:2229 cup:222a int:222b there4:2234 sim:223c cong:2245 asymp:2248 ne:2260 equiv:2261 le:2264 ge:2265 sub:2282 ' +
  'sup:2283 nsub:2284 sube:2286 supe:2287 oplus:2295 otimes:2297 perp:22a5 sdot:22c5 lceil:2308 rceil:2309 ' +
  'lfloor:230a rfloor:230b lang:2329 rang:232a loz:25ca spades:2660 clubs:2663 hearts:2665 diams:2666').split(' ');
LATIN_NAMES.forEach((name, index) => { ENTITIES[name] ??= String.fromCodePoint(161 + index); });
for (const entry of SYMBOL_NAMES) {
  const [name, point] = entry.split(':');
  ENTITIES[name] ??= String.fromCodePoint(parseInt(point, 16));
}

export function decodeEntities(value) {
  return String(value ?? '').replace(/&#(\d+);?|&#x([a-f\d]+);?|&([a-z][a-z\d]+);/gi, (entity, decimal, hex, named) => {
    if (named !== undefined) return Object.hasOwn(ENTITIES, named) ? ENTITIES[named] : entity;
    const point = decimal !== undefined ? Number(decimal) : parseInt(hex, 16);
    return point > 0 && point <= 0x10ffff && !(point >= 0xd800 && point <= 0xdfff)
      ? String.fromCodePoint(point) : '\uFFFD';
  });
}

export function escapeText(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[char]));
}

function richText(value) {
  return String(value).replace(/&(?!(?:#[xX][a-f\d]+|#\d+|[a-z][a-z\d]+);)/gi, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const RAW_TEXT = new Set(['script', 'style', 'iframe', 'noembed', 'noframes', 'noscript', 'textarea', 'xmp']);

/** Quote-aware HTML tokens retain source ranges for attribute-only edits. */
export function tokenizeHtml(value, { skipRawText = false } = {}) {
  const input = String(value ?? '');
  const tokens = [];
  let cursor = 0;
  while (cursor < input.length) {
    const start = input.indexOf('<', cursor);
    if (start < 0) { tokens.push({ type: 'text', raw: input.slice(cursor) }); break; }
    if (start > cursor) tokens.push({ type: 'text', raw: input.slice(cursor, start) });
    if (input.startsWith('<!--', start)) {
      const end = input.indexOf('-->', start + 4);
      tokens.push({ type: 'comment', raw: input.slice(start, end < 0 ? input.length : end + 3) });
      cursor = end < 0 ? input.length : end + 3;
      continue;
    }
    const prefix = input.slice(start).match(/^<(\/?)([a-z][a-z\d:-]*)(?=[\s/>])/i);
    if (!prefix) { tokens.push({ type: 'text', raw: '<' }); cursor = start + 1; continue; }
    let end = start + prefix[0].length;
    let quote = '';
    for (; end < input.length; end++) {
      const char = input[end];
      if (quote) { if (char === quote) quote = ''; }
      else if (char === '"' || char === "'") {
        // DOM serialization can retain a stray quote in an attribute name.
        let previous = end - 1;
        while (previous > start && /\s/.test(input[previous])) previous--;
        if (!skipRawText || input[previous] === '=') quote = char;
      }
      else if (char === '>') break;
    }
    if (end === input.length) {
      if (!skipRawText) tokens.push({ type: 'text', raw: input.slice(start) });
      break;
    }
    const raw = input.slice(start, end + 1);
    const attrs = [];
    const attrRegex = /\s+([^\s/=>"'<]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
    attrRegex.lastIndex = prefix[0].length;
    let match;
    while ((match = attrRegex.exec(raw))) {
      attrs.push({ name: match[1].toLowerCase(), value: match[2] ?? match[3] ?? match[4] ?? '', start: match.index, end: attrRegex.lastIndex });
    }
    const name = prefix[2].toLowerCase();
    const closing = Boolean(prefix[1]);
    tokens.push({ type: 'tag', raw, name, closing, attrs });
    cursor = end + 1;
    if (skipRawText && !closing && RAW_TEXT.has(name)) {
      const endTag = new RegExp(`</${name}(?=[\\t\\n\\f\\r />])[^>]*>`, 'ig');
      endTag.lastIndex = cursor;
      cursor = endTag.exec(input)?.index ?? input.length;
    }
    if (skipRawText && !closing && name === 'plaintext') break;
  }
  return tokens;
}

export function stripAttributes(value, names) {
  const removed = new Set(names.map(name => String(name).toLowerCase()));
  return tokenizeHtml(value).map(token => {
    if (token.type !== 'tag' || token.closing) return token.raw;
    let raw = token.raw;
    for (const attr of token.attrs.slice().reverse()) {
      if (removed.has(attr.name)) raw = raw.slice(0, attr.start) + raw.slice(attr.end);
    }
    return raw;
  }).join('');
}

export function safeLink(value, sourceUrl = '', allowFileProtocol = false) {
  const href = decodeEntities(value).trim();
  if (!href) return null;
  const protocolProbe = href.replace(/[\u0000-\u0020\u007f]/g, '');
  if (/^[a-z][a-z\d+.-]*:/i.test(protocolProbe) && !/^(?:https?:|mailto:|tel:|file:)/i.test(protocolProbe)) return null;
  if (/^file:/i.test(protocolProbe) && !allowFileProtocol) return null;
  if (href.startsWith('#')) return href;
  try {
    const resolved = sourceUrl ? new URL(href, sourceUrl) : new URL(href);
    if (!['http:', 'https:', 'mailto:', 'tel:', ...(allowFileProtocol ? ['file:'] : [])].includes(resolved.protocol)) return null;
    if (/^(?:mailto|tel):$/i.test(resolved.href)) return null; // An address was never filled in.
    // Spaces and quotes that a browser repairs would break the link in Markdown and in a book.
    const valid = /^[a-z][a-z\d+.-]*:/i.test(href) && !/[\s"<>\\^`{|}]|%(?![\da-f]{2})/i.test(href);
    return valid ? href : resolved.href.replace(/[\^{|}]|%(?![\da-f]{2})/gi, encodeURIComponent);
  } catch {
    return !/^[a-z][a-z\d+.-]*:/i.test(protocolProbe) && !href.startsWith('//') ? href : null;
  }
}

const INLINE = new Set('a strong b em i u s del ins code br sub sup mark small span abbr bdi cite q time dfn kbd var samp ruby rt rp'.split(' '));
const BLOCK = new Set([...INLINE, ...'h1 h2 h3 h4 h5 h6 p hr pre blockquote ul ol li table thead tbody tfoot tr th td'.split(' ')]);
const VOID = new Set(['br', 'hr']);
const BLOCK_BOUNDARIES = new Set('p div li tr h1 h2 h3 h4 h5 h6 blockquote ul ol pre table section article'.split(' '));
const DROP = new Set('script style iframe object embed form input button textarea select template'.split(' '));

function safeColor(value) {
  const color = decodeEntities(value).trim();
  if (!/^(?:#[a-f\d]{3,8}|[a-z]+|rgba?\([\d\s.,%]+\)|hsla?\([\d\s.,%+-]+\))$/i.test(color)) return '';
  return /^(?:black|#000|#000000|rgb\(\s*0\s*,\s*0\s*,\s*0\s*\))$/i.test(color) ? 'inherit' : color;
}

/** A short inline rule may carry a chart legend. Rebuild only the visual mark. */
function safeInlineRule(declarations) {
  const property = name => declarations.match(new RegExp('(?:^|;)\\s*' + name + '\\s*:\\s*([^;]+)', 'i'))?.[1].trim() || '';
  if (property('display').toLowerCase() !== 'inline-block' || !/^0(?:px|em)?$/i.test(property('height'))) return '';
  const width = /^(\d+(?:\.\d+)?)(em|px)$/i.exec(property('width'));
  if (!width || +width[1] <= 0 || +width[1] > (width[2].toLowerCase() === 'em' ? 4 : 80)) return '';
  const border = /^([1-4]px)\s+(solid|dotted|dashed)\s*(.+)$/i.exec(property('border-top'));
  const color = border && safeColor(border[3]);
  if (!color) return '';
  return `display: inline-block; vertical-align: middle; width: ${+width[1]}${width[2].toLowerCase()}; height: 0; border-top: ${border[1]} ${border[2]} ${color === 'inherit' ? 'currentColor' : color}`;
}

export function renderRich(value, sourceUrl = '', options = {}, block = false) {
  const allowed = block ? BLOCK : INLINE;
  const stack = [];
  const literal = [];
  let dropped = '';
  let result = '';
  for (const token of tokenizeHtml(value)) {
    if (dropped) { if (token.type === 'tag' && token.closing && token.name === dropped) dropped = ''; continue; }
    if (token.type === 'comment') continue;
    if (token.type === 'text') { result += richText(token.raw); continue; }
    const tag = token.name;
    if (tag === 'pre' || tag === 'code') {
      if (token.closing) {
        const index = literal.lastIndexOf(tag);
        if (index >= 0) literal.length = index;
      } else literal.push(tag);
    }
    if (DROP.has(tag)) { if (!token.closing && !['input', 'embed'].includes(tag)) dropped = tag; continue; }
    if (!allowed.has(tag)) { if (BLOCK_BOUNDARIES.has(tag) && (token.closing || tag === 'br')) result += '<br>'; continue; }
    if (token.closing) {
      const position = stack.lastIndexOf(tag);
      if (position >= 0) while (stack.length > position) result += `</${stack.pop()}>`;
      continue;
    }
    const attrs = [];
    const seen = new Set();
    for (const attr of token.attrs) {
      if (seen.has(attr.name)) continue;
      seen.add(attr.name);
      const name = attr.name;
      let value = decodeEntities(attr.value);
      if (name === 'href' && tag === 'a') {
        const href = safeLink(attr.value, sourceUrl, options.allowFileProtocol);
        attrs.push(`href="${escapeText(href ?? '#')}"`);
        if (href && /^https?:/i.test(href)) attrs.push('target="_blank"', 'rel="noopener noreferrer"');
      } else if ((['id', 'name'].includes(name) && ['a', 'span', 'sub', 'sup'].includes(tag)) || (block && tag === 'li' && name === 'id')) {
        attrs.push(`${name}="${escapeText(value)}"`);
      } else if ((name === 'title' && ['a', 'abbr'].includes(tag)) || (name === 'datetime' && tag === 'time')) {
        attrs.push(`${name}="${escapeText(value)}"`);
      } else if (name === 'dir' && /^(?:ltr|rtl|auto)$/i.test(value)) {
        attrs.push(`dir="${value.toLowerCase()}"`);
      } else if (name === 'role' && tag === 'a' && !literal.length && value.trim() === 'doc-backlink') {
        attrs.push('role="doc-backlink"');
      } else if (name === 'cite' && tag === 'q') {
        const href = safeLink(attr.value, sourceUrl, options.allowFileProtocol);
        if (href) attrs.push(`cite="${escapeText(href)}"`);
      } else if (name === 'class' && ['span', 'code'].includes(tag) && /^[\w -]{1,200}$/.test(value)) {
        attrs.push(`class="${escapeText(value)}"`);
      } else if ((name === 'color' || name === 'style') && tag === 'span') {
        const color = safeColor(name === 'color' ? attr.value : value.match(/(?:^|;)\s*color\s*:\s*([^;]+)/i)?.[1] ?? '');
        const rule = name === 'style' && !literal.length ? safeInlineRule(value) : '';
        const styles = [color && `color: ${color}`, rule].filter(Boolean).join('; ');
        if (styles && !attrs.some(attr => attr.startsWith('style='))) attrs.push(`style="${escapeText(styles)}"`);
      } else if (block && ['colspan', 'rowspan'].includes(name) && ['td', 'th'].includes(tag) && /^[1-9]\d{0,2}$/.test(value)) {
        attrs.push(`${name}="${value}"`);
      } else if (block && name === 'start' && tag === 'ol' && /^-?\d{1,8}$/.test(value)) {
        attrs.push(`start="${value}"`);
      }
    }
    result += `<${tag}${attrs.length ? ' ' + attrs.join(' ') : ''}>`;
    if (!VOID.has(tag)) stack.push(tag);
  }
  while (stack.length) result += `</${stack.pop()}>`;
  return result.trim();
}

export function plainText(value, { preserveBreaks = false, preserveTextNewlines = false } = {}) {
  let dropped = '';
  const text = decodeEntities(tokenizeHtml(value).map(token => {
    if (dropped) { if (token.type === 'tag' && token.closing && token.name === dropped) dropped = ''; return ''; }
    if (token.type === 'text') return preserveBreaks && !preserveTextNewlines ? token.raw.replace(/[\r\n]+/g, ' ') : token.raw;
    // Text without ruby layout keeps the reading in brackets. Authored fallback brackets would repeat them.
    if (token.type === 'tag' && token.name === 'rp') { if (!token.closing) dropped = 'rp'; return ''; }
    if (token.type === 'tag' && token.name === 'rt') return token.closing ? '）' : '（';
    if (token.type === 'tag' && DROP.has(token.name) && !token.closing) { if (!['input', 'embed'].includes(token.name)) dropped = token.name; return ''; }
    if (token.type !== 'tag') return '';
    if (token.name === 'br') return preserveBreaks ? '\n' : ' ';
    if (token.name === 'hr' || BLOCK_BOUNDARIES.has(token.name)) return preserveBreaks ? '\n\n' : ' ';
    return '';
  }).join(''));
  return preserveBreaks
    ? text.replace(/\r\n?/g, '\n').replace(/[\t\f ]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim()
    : text.replace(/\s+/g, ' ').trim();
}
