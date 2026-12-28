// @ts-check
import temml from '../../lib/temml/temml.mjs';
import { decodeEntities, tokenizeHtml } from '../utils/html/tokenizer.js';

const PRESENTATION_ELEMENTS = new Set([
  'math', 'mrow', 'mi', 'mn', 'mo', 'mtext', 'mfrac', 'msqrt', 'mroot',
  'msup', 'msub', 'msubsup', 'mover', 'munder', 'munderover', 'mspace',
  'mstyle', 'mpadded', 'mphantom', 'mtable', 'mtr', 'mtd', 'mmultiscripts',
  'mprescripts', 'none', 'menclose'
]);

/** Render only explicitly extracted equations. Code, prices and ordinary dollar signs stay literal. */
export function renderDocumentMath(html) {
  if (!html.includes('class="math-tex"')) return html;
  return html.replace(/<span class="math-tex">\$([^<]{1,4096}?)\$<\/span>/g, (original, encoded) => {
    try {
      const math = temml.renderToString(decodeEntities(encoded), {
        xml: true, trust: false, throwOnError: true, maxExpand: 300, maxSize: [10, 40]
      });
      if (!math.startsWith('<math ') || !math.endsWith('</math>') || math.length > 65536) return original;
      for (const token of tokenizeHtml(math)) {
        if (token.type === 'text') continue;
        if (token.type !== 'tag' || !PRESENTATION_ELEMENTS.has(token.name)) return original;
        for (const { name, value } of token.attrs) {
          if (name.startsWith('on') || name.includes(':') || /^(?:href|src|id|action|formaction)$/.test(name)) return original;
          if (name === 'style' && /[\\()@]|url/i.test(value)) return original;
        }
      }
      return math;
    } catch {
      return original;
    }
  });
}
