// @ts-check
import { calculateLineRight } from './column-detection-helpers.js';

function collectAlternatingHeader(sorted, pageNum, baseFontSize, groups) {
  const first = sorted[0];
  const { viewportHeight: height, viewportWidth: width } = first?.items?.[0] || {};
  const fontSize = first?.fontSize;
  if (!height || !width || !fontSize || fontSize < baseFontSize || first.y >= height * 0.05) return;
  const next = sorted.findIndex(line => line.y - first.y > fontSize * 0.05);
  if (next < 1 || next > 6 || sorted[next].y - first.y < baseFontSize * 2) return;
  const fragments = sorted.slice(0, next).sort((a, b) => a.x - b.x);
  if (fragments.some((line, index) => !/^[\p{Lu}\p{M} ]+$/u.test(line.text || '') ||
    Math.abs(line.fontSize - fontSize) > fontSize * 0.05 ||
    (index && line.x - calculateLineRight(fragments[index - 1], baseFontSize) > fontSize))) return;
  const text = fragments.map(line => line.text.trim()).join(' ');
  const tokens = text.split(/ +/u);
  if (tokens.length < 2 || tokens.length > 6) return;
  const right = calculateLineRight(fragments.at(-1), baseFontSize);
  const side = right < width * 0.25 ? 'left' : fragments[0].x > width * 0.75 ? 'right' : null;
  if (!side) return;
  const key = tokens.sort().join(' ');
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push({ pageNum, text, y: first.y, fontSize, side });
}

/** Match isolated alternating recto/verso headers only when both variants repeat. */
function dedupeAlternatingHeaders(groups, pageCount) {
  return [...groups.values()].flatMap(group => {
    const left = group.filter(line => line.side === 'left');
    const right = group.filter(line => line.side === 'right');
    if (left.length < 2 || right.length < 2 || group.length < Math.ceil(pageCount / 2)) return [];
    const stable = lines => lines.every(line => line.text === lines[0].text && (line.pageNum % 2) === (lines[0].pageNum % 2));
    const fontSizes = group.map(line => line.fontSize);
    const baselines = group.map(line => line.y);
    return left[0].pageNum % 2 !== right[0].pageNum % 2 && stable(left) && stable(right) &&
      Math.max(...fontSizes) - Math.min(...fontSizes) <= Math.min(...fontSizes) * 0.05 &&
      Math.max(...baselines) - Math.min(...baselines) <= Math.min(...fontSizes) * 0.25 ? group : [];
  });
}

/** A changing digit can identify a stable folio only when it tracks the actual page. */
function folioPattern(text, pageNum, pageCount) {
  const numbers = [...text.matchAll(/\d+/g)];
  if (numbers.length > 2 || Number(numbers[0]?.[0]) !== pageNum ||
      (numbers.length === 2 && Number(numbers[1][0]) !== pageCount)) return null;
  const first = numbers[0];
  return text.slice(0, first.index) + '<page>' + text.slice(first.index + first[0].length);
}

const ROMAN = { i: 1, v: 5, x: 10, l: 50, c: 100 };
const readRoman = text => [...text.toLowerCase()].reduce((sum, letter, index, all) => {
  const value = ROMAN[letter], next = ROMAN[all[index + 1]] || 0;
  return sum + (value < next ? -value : value);
}, 0);

/** Read the outer rows of a page as whole rows: a header is often printed in several pieces. */
function readEdgeRows(pageLines, baseFontSize) {
  const height = pageLines[0]?.items?.[0]?.viewportHeight;
  if (!height) return [];
  const rows = [];
  for (const line of [...pageLines].sort((a, b) => a.y - b.y)) {
    if (!line.text?.trim()) continue;
    const row = rows.at(-1);
    // The parts of one header can stand on slightly different baselines, closer than two lines of text.
    if (row && line.y - row.y <= baseFontSize * 0.6) row.lines.push(line);
    else rows.push({ y: line.y, lines: [line] });
  }
  if (rows.length < 3) return [];
  return ['top', 'bottom'].flatMap(edge => {
    const ordered = edge === 'top' ? rows : [...rows].reverse();
    const gaps = ordered.slice(0, 3).map((row, depth) => {
      const inner = ordered[depth + 1];
      if (!inner) return 0;
      const [upper, lower] = edge === 'top' ? [row, inner] : [inner, row];
      return Math.max(0, lower.y - Math.max(...upper.lines.map(line => line.y)));
    });
    return ordered.slice(0, 3).flatMap((row, depth) => {
      // A header set in two close rows is as far from the text as its inner row.
      const gap = gaps[depth] < baseFontSize * 0.8 ? gaps[depth + 1] || 0 : gaps[depth];
      const stacked = depth > 0 && gaps[depth - 1] < baseFontSize * 0.8;
      const levels = row.lines.map(line => line.y);
      if (edge === 'top' ? row.y > height * 0.13 : row.y < height * 0.87) return [];
      const pieces = [...row.lines].sort((a, b) => a.x - b.x);
      const fontSize = Math.max(...pieces.map(line => line.fontSize || line.items?.[0]?.fontSize || baseFontSize));
      const text = pieces.map(line => line.text.trim()).join(' ');
      const tokens = text.split(/\s+/);
      const numbers = tokens.flatMap((token, index) => {
        const own = pieces.some(line => line.text.trim() === token);
        if (index > 1 && index < tokens.length - 4 && !own) return [];
        const alone = tokens.length === 1 || own || (/^(?:page|p\.?|seite|\u0441\u0442\u0440\.?)$/iu.test(tokens[index - 1] || ''));
        if (/^\d{1,4}$/.test(token)) return [{ value: Number(token), kind: 'arabic', alone }];
        return tokens.length < 14 && /^[ivxlc]{1,7}$/i.test(token) && (index === 0 || index === tokens.length - 1)
          ? [{ value: readRoman(token), kind: 'roman', alone }] : [];
      });
      return [{ edge, depth, y: row.y, levels, gap, stacked, text, fontSize, numbers, cells: pieces.length, pageNum: pieces[0].pageNum }];
    });
  });
}

/**
 * Rows that repeat at one height across the document: the same words, or a page number that advances with the page
 * and may start from any value. Keep rows of tightly packed text and multi-cell tables.
 */
function findRepeatedRows(byPage, pageCount, baseFontSize) {
  const rows = [...byPage.values()].flatMap(pageLines => readEdgeRows(pageLines, baseFontSize));
  const groups = new Map();
  const add = (key, row, alone = true) => {
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ row, alone });
  };
  for (const row of rows) {
    if (row.gap < baseFontSize * 1.35 || row.cells >= 3) continue;
    if (row.fontSize < baseFontSize * (row.depth && !row.stacked ? 0.95 : 1.05)) add(`${row.edge}:${row.text}`, row);
    for (const { value, kind, alone } of row.numbers) {
      const key = kind === 'arabic' && value === row.pageNum ? 'folio' : kind + ':' + (value - row.pageNum);
      add(row.edge + ':' + key, row, alone);
    }
  }
  const found = new Set();
  for (const [key, group] of groups) {
    const repeatedText = !/:(?:folio|(?:arabic|roman):-?\d+)$/.test(key);
    // Rows of one series share a height; recto and verso, or a chapter opening, may use a second one.
    const near = row => group.filter(other => Math.abs(other.row.y - row.y) <= baseFontSize);
    for (const { row } of group) {
      const level = near(row);
      const pages = new Set(level.map(other => other.row.pageNum));
      if (repeatedText) {
        if (pages.size >= 3 && (pages.size >= Math.ceil(pageCount / 2) || row.gap >= baseFontSize * 1.8)) found.add(row);
        continue;
      }
      const alone = level.filter(other => other.alone).length * 2 >= level.length;
      const shifted = !key.endsWith(':folio');
      if (pages.size >= (shifted && !alone ? 5 : 3)) found.add(row);
    }
  }
  // An inner row is part of the header only where the row outside it is one too.
  return [...found].filter(row => row.depth === 0 || rows.some(other => other.pageNum === row.pageNum && other.edge === row.edge &&
    other.depth === row.depth - 1 && found.has(other)))
    .flatMap(({ pageNum, text, levels, fontSize }) => [...new Set(levels)].map(y => ({ pageNum, text, y, fontSize, row: true })));
}

/** Identify repeated running text and folios at page edges. */
export function findRunningMargins(lines, pageCount, baseFontSize) {
  if (pageCount < 3) return [];
  const groups = new Map();
  const alternatingHeaders = new Map();
  /** @type {MapConstructor & {groupBy?: <T, K>(items: Iterable<T>, key: (item: T, index: number) => K) => Map<K, T[]>}} */
  const mapConstructor = Map;
  const byPage = mapConstructor.groupBy ? mapConstructor.groupBy(lines, line => line.pageNum) : lines.reduce((map, line) => {
    if (!map.has(line.pageNum)) map.set(line.pageNum, []);
    map.get(line.pageNum).push(line); return map;
  }, new Map());
  for (const [pageNum, pageLines] of byPage) {
    const sorted = [...pageLines].sort((a, b) => a.y - b.y);
    collectAlternatingHeader(sorted, pageNum, baseFontSize, alternatingHeaders);
    for (const line of [sorted[0], sorted.at(-1)]) {
      if (!line) continue;
      const height = line.items?.[0]?.viewportHeight;
      const font = line.fontSize || line.items?.[0]?.fontSize;
      const text = String(line.text || '').trim();
      if (!height || !font || !text) continue;
      const folio = folioPattern(text, pageNum, pageCount);
      if (/^\d+$/.test(text) ? !folio : font >= baseFontSize) continue;
      // A baseline near the edge can belong to a folio in the same size as the body.
      const edge = line.y - font / 2 < height * 0.05 ? 'top' : line.y + (folio ? font / 2 : 0) > height * 0.95 ? 'bottom' : null;
      if (!edge) continue;
      const neighbor = edge === 'top' ? sorted[1] : sorted.at(-2);
      if (!neighbor || Math.abs(neighbor.y - line.y) < baseFontSize * 2) continue;
      const key = `${edge}:${folio || text}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push({ pageNum, text, x: line.x, y: line.y, fontSize: font });
    }
  }
  const repeated = [...groups.values()].flatMap(group => {
    const pages = new Set(group.map(line => line.pageNum));
    const tolerance = Math.min(...group.map(line => line.fontSize));
    return pages.size >= 3 && pages.size >= Math.ceil(pageCount / 2) && Math.max(...group.map(line => line.y)) - Math.min(...group.map(line => line.y)) <= tolerance ? group : [];
  });
  const known = repeated.concat(dedupeAlternatingHeaders(alternatingHeaders, pageCount));
  return known.concat(findRepeatedRows(byPage, pageCount, baseFontSize)
    .filter(row => !known.some(line => line.pageNum === row.pageNum && Math.abs(line.y - row.y) <= baseFontSize * 0.3)));
}

/** Remove isolated folios and headers before they can enter a body paragraph. */
export function withoutRunningMarginLines(lines, candidates) {
  return lines.filter(line => !candidates.some(candidate => candidate.row ? Math.abs(candidate.y - line.y) <= candidate.fontSize * 0.35 :
    !candidate.side && candidate.text === line.text.trim() &&
    Math.abs(candidate.y - line.y) < candidate.fontSize * 0.25 &&
    Math.abs(candidate.x - line.x) < candidate.fontSize * 0.25));
}

export function isRunningMargin(element, candidates) {
  if (!['paragraph', 'heading'].includes(element.type) || !element.lines?.length) return false;
  return candidates.some(line => !line.row && line.pageNum === element.pageNum && line.text === String(element.text || '').trim() &&
    (line.side ? element.lines.every(part => Math.abs(line.y - part.y) <= line.fontSize * 0.05) :
      element.lines.length === 1 && Math.abs(line.y - element.lines[0].y) < line.fontSize));
}
