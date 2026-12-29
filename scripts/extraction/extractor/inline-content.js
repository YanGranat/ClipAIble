// @ts-check
import { cloneWithoutRepeatedNoteTooltips, readDeferredEquation, MATHJAX_COMMON_HTML } from './dom-utils.js';
import { cleanLatexFormula } from './text-utils.js';
import { isIcon, isInteractiveControlLabel, isSubscriptionFormContent } from './filters.js';
import { materializeAnnotationReferences } from './annotations.js';

const MATHML = 'http://www.w3.org/1998/Math/MathML';
const MATH_TOKENS = ['mi', 'mn', 'mo', 'mtext'];
const MATH_GROUPS = ['math', 'semantics', 'mrow', 'mstyle', 'msup', 'msub'];
const MATH_BOOKKEEPING = /^(?:id|about|typeof|data-mw|data-mjx-[\w-]+)$/;
const MATH_LAYOUT = ['mfrac', 'msqrt', 'msubsup', 'mspace', 'mtable', 'mtr', 'mtd'];

/** MathML semantics has one presentation branch. Annotations are alternate forms. */
function presentationChildren(element) {
  const children = Array.from(element.children);
  if (element.localName !== 'semantics') return children;
  return children.slice(0, 1).filter(child => child.namespaceURI === MATHML &&
    !['annotation', 'annotation-xml'].includes(child.localName));
}

/** Render a validated presentation MathML subset with portable inline elements. */
export function renderSimpleMathMl(math, outputDocument = math.ownerDocument, allowLinearLayout = false) {
  try {
    function render(element) {
      if (element.namespaceURI !== MATHML) return null;
      const tag = element.localName;
      if (!MATH_TOKENS.includes(tag) && !MATH_GROUPS.includes(tag) && !(allowLinearLayout && MATH_LAYOUT.includes(tag))) return null;
      for (const attribute of Array.from(element.attributes)) {
        if (attribute.name === 'class' || attribute.name.startsWith('data-semantic-') || attribute.name === 'data-speech-node') continue;
        if (tag === 'math' && (attribute.name === 'xmlns' || attribute.name === 'display' && /^(inline|block)$/.test(attribute.value))) continue;
        if (MATH_BOOKKEEPING.test(attribute.name)) continue;
        if (tag === 'mstyle' && ['displaystyle', 'scriptlevel'].includes(attribute.name)) continue;
        if (tag === 'mo' && attribute.name === 'stretchy' && /^(true|false)$/.test(attribute.value)) continue;
        if (allowLinearLayout && (
          tag === 'mspace' && ['width', 'height', 'depth'].includes(attribute.name) ||
          ['mtable', 'mtd', 'mtr'].includes(tag) && ['columnalign', 'rowalign', 'columnspacing', 'rowspacing'].includes(attribute.name)
        )) continue;
        return null;
      }
      if (MATH_TOKENS.includes(tag)) {
        if (Array.from(element.childNodes).some(node => node.nodeType !== 3) || !element.textContent) return null;
        return outputDocument.createTextNode(element.textContent);
      }
      if (tag === 'mspace') return element.childNodes.length ? null : outputDocument.createTextNode(' ');
      if (Array.from(element.childNodes).some(node => node.nodeType !== 1 && (node.nodeType !== 3 || node.textContent?.trim()))) return null;
      const children = presentationChildren(element);
      if (!children.length || (['msup', 'msub', 'mfrac'].includes(tag) && children.length !== 2) ||
          (tag === 'msubsup' && children.length !== 3)) return null;
      const parts = children.map(render);
      if (parts.some(part => !part)) return null;
      const result = outputDocument.createDocumentFragment();
      const scripted = (name, content) => {
        const node = outputDocument.createElement(name);
        node.append(content);
        return node;
      };
      if (tag === 'msup') result.append(parts[0], scripted('sup', parts[1]));
      else if (tag === 'msub') result.append(parts[0], scripted('sub', parts[1]));
      else if (tag === 'msubsup') result.append(parts[0], scripted('sub', parts[1]), scripted('sup', parts[2]));
      else if (tag === 'mfrac') result.append('(', parts[0], ')/(', parts[1], ')');
      else if (tag === 'msqrt') result.append('√(', ...parts, ')');
      else parts.forEach((part, index) => {
        if (index && tag === 'mtable') result.append(outputDocument.createElement('br'));
        if (index && tag === 'mtr') result.append(' ');
        result.append(part);
      });
      return result;
    }
    if (math.localName !== 'math') return null;
    return render(math);
  } catch (_) {
    return null;
  }
}

/** Use one expression even when its presentation cannot be projected as rich text. */
function presentationMathText(element) {
  if (element.namespaceURI !== MATHML || ['annotation', 'annotation-xml'].includes(element.localName)) return '';
  const group = text => Array.from(text).length > 1 ? `(${text})` : text;
  const parts = presentationChildren(element).map(presentationMathText).map(text => text.trim());
  // Plain letters side by side would turn a fraction or a root into a product.
  if (element.localName === 'semantics' || element.localName === 'mtr') return parts.join(element.localName === 'mtr' ? ' ' : '');
  if (element.localName === 'mtable') return parts.join('; ');
  if (element.localName === 'msqrt') return '√' + group(parts.join(''));
  if (parts.length === 2) {
    if (element.localName === 'mfrac') return `${group(parts[0])}/${group(parts[1])}`;
    if (element.localName === 'mroot') return `${group(parts[1])}√${group(parts[0])}`;
    if (element.localName === 'msup') return `${parts[0]}^${group(parts[1])}`;
    if (['msub', 'munder'].includes(element.localName)) return `${parts[0]}_${group(parts[1])}`;
  }
  if (parts.length === 3 && ['msubsup', 'munderover'].includes(element.localName)) return `${parts[0]}_${group(parts[1])}^${group(parts[2])}`;
  return Array.from(element.childNodes, child =>
    child.nodeType === 3 ? child.textContent : child.nodeType === 1 ? presentationMathText(child) : '').join('');
}

/** Project simple CommonHTML expressions without using the renderer's layout styles. */
function renderCommonHtmlMath(element, doc) {
  if (element.matches('.mjx-mi,.mjx-mn,.mjx-mo,.mjx-mtext')) {
    const glyphs = Array.from(element.children);
    if (!glyphs.length || !glyphs.every(glyph => glyph.matches('.mjx-char') && !glyph.children.length)) return null;
    const text = glyphs.map(glyph => glyph.textContent).join('');
    return text ? doc.createTextNode(text) : null;
  }
  const fraction = element.matches('.mjx-mfrac');
  const script = element.matches('.mjx-msubsup,.mjx-munderover');
  const children = fraction
    ? [element.querySelector(':scope > .mjx-box > .mjx-numerator'), element.querySelector(':scope > .mjx-box > .mjx-denominator')]
    : Array.from(element.children);
  if (!fraction && !script && !element.matches('.mjx-math,.mjx-mrow,.mjx-numerator,.mjx-denominator,.mjx-base,.mjx-sub,.mjx-sup,.mjx-texatom')) return null;
  if (!children.length || children.some(child => !child) ||
      Array.from(element.childNodes).some(node => node.nodeType === 3 && node.textContent.trim())) return null;
  if (script && (!children[0].matches('.mjx-base') || children.length < 2 || children.length > 3 ||
      !children.slice(1).every(child => child.matches('.mjx-sub,.mjx-sup')) ||
      children.length === 3 && children[1].classList.contains('mjx-sub') === children[2].classList.contains('mjx-sub'))) return null;
  const parts = children.map(child => renderCommonHtmlMath(child, doc));
  if (parts.some(part => !part)) return null;
  const rendered = doc.createDocumentFragment();
  if (fraction) rendered.append('(', parts[0], ')/(', parts[1], ')');
  else if (script) {
    rendered.append(parts[0]);
    children.slice(1).forEach((child, index) => {
      const field = doc.createElement(child.matches('.mjx-sub') ? 'sub' : 'sup');
      field.append(parts[index + 1]);
      rendered.append(field);
    });
  } else rendered.append(...parts);
  return rendered;
}

/**
 * Process math elements using semantic markup or the original LaTeX fallback.
 * @param {Element} container - Container element
 */
export function processMathElements(container, runtimeInputs = new Map()) {
  // Find all math-related elements
  const mathElements = container.querySelectorAll(
    '.mwe-math-element, .mathjax, .MathJax, .MathJax_Display, .latex, .katex, mjx-container, math,' + MATHJAX_COMMON_HTML);

  for (const mathEl of Array.from(mathElements)) {
    if (!container.contains(mathEl)) continue;
    // Try to get LaTeX from various sources
    let latex = '';

    const frame = mathEl.matches('.MathJax') ? mathEl : mathEl.querySelector('.MathJax');
    const sourceId = frame?.id.replace(/-Frame$/, '');
    const script = (sourceId ? container.ownerDocument.getElementById(sourceId) : null) ||
      frame?.nextElementSibling || mathEl.nextElementSibling;
    if (script?.tagName === 'SCRIPT' && /^math\/tex(?:;|$)/i.test(script.getAttribute('type') || '')) {
      latex = script.textContent || '';
    }

    // Prefer the original expression over a flattened image label.
    if (!latex && mathEl.hasAttribute('data-mw')) {
      try {
        const source = JSON.parse(mathEl.getAttribute('data-mw'))?.body?.extsrc;
        if (typeof source === 'string') latex = source.trim();
      } catch {
        // Fall through to the presentation and accessible text.
      }
    }
    const img = mathEl.querySelector('img');
    if (!latex && img && img.alt) {
      latex = img.alt;
    }

    // 2. Try math alttext attribute
    const mathTag = mathEl.querySelector('math') || (mathEl.tagName.toLowerCase() === 'math' ? mathEl : null);
    if (!latex && mathTag) {
      latex = mathTag.getAttribute('alttext') || '';
    }

    // 3. Try annotation element
    if (!latex) {
      const annotation = mathEl.querySelector('annotation[encoding="application/x-tex"]');
      if (annotation) {
        latex = annotation.textContent || '';
      }
    }
    // 4. Wikipedia's native MathML keeps the authored formula in its editing data
    if (!latex && mathTag?.hasAttribute('data-mw')) {
      try { latex = String(JSON.parse(mathTag.getAttribute('data-mw') || '').body?.extsrc || ''); } catch { /* The rendered form remains. */ }
    }
    if (!latex) latex = runtimeInputs.get(mathEl) || '';
    const commonHtml = mathEl.matches(MATHJAX_COMMON_HTML) ? mathEl : mathEl.querySelector(MATHJAX_COMMON_HTML);
    const commonVisual = commonHtml?.querySelector('.mjx-math');
    const commonSource = commonVisual?.getAttribute('aria-label')?.trim() || '';

    let semanticMath = mathTag;
    if (!semanticMath && frame?.getAttribute('data-mathml')) {
      const Parser = container.ownerDocument.defaultView?.DOMParser;
      if (Parser) {
        const parsed = new Parser().parseFromString(frame.getAttribute('data-mathml'), 'application/xml');
        if (!parsed.querySelector('parsererror')) semanticMath = parsed.documentElement;
      }
    }
    // A display formula stands on its own line. Inside a paragraph it would otherwise join the words around it.
    if (mathTag === mathEl && mathTag.getAttribute('display') === 'block') {
      if (mathEl.previousSibling?.textContent?.trim()) mathEl.before(container.ownerDocument.createElement('br'));
      if (mathEl.nextSibling?.textContent?.trim()) mathEl.after(container.ownerDocument.createElement('br'));
    }
    const rendered = semanticMath
      ? renderSimpleMathMl(semanticMath, container.ownerDocument, !latex)
      : commonVisual && renderCommonHtmlMath(commonVisual, container.ownerDocument);
    if (rendered) {
      const wrapper = container.ownerDocument.createElement('span');
      wrapper.className = 'math';
      wrapper.appendChild(rendered);
      mathEl.replaceWith(wrapper);
    } else if (latex || commonSource) {
      // Mark the source notation, so that no exporter treats its backslashes and underscores as formatting.
      const formula = container.ownerDocument.createElement('span');
      formula.className = 'math-tex';
      formula.textContent = `$${cleanLatexFormula(latex || commonSource)}$`;
      const joinsBefore = /[\p{L}\p{N}]$/u.test(mathEl.previousSibling?.textContent || '');
      const joinsAfter = /^[\p{L}\p{N}]/u.test(mathEl.nextSibling?.textContent || '');
      mathEl.replaceWith(joinsBefore ? ' ' : '', formula, joinsAfter ? ' ' : '');
    } else {
      const presentation = semanticMath?.namespaceURI === MATHML
        ? presentationMathText(semanticMath)
        : (commonVisual || mathEl.querySelector('mjx-math,.katex-html') || mathEl).textContent;
      mathEl.replaceWith(container.ownerDocument.createTextNode(presentation || ''));
    }
  }
}

/** Recover the author's TeX when a publication uses an image to display it. */
export function imageFormula(element) {
  if (!element.matches('img.formula[source],img[data-latex],img[data-tex]') ||
      element.closest('pre,code,[aria-hidden="true"]')) return null;
  const tex = (element.getAttribute('data-latex') || element.getAttribute('data-tex') ||
    element.getAttribute('source') || '').trim();
  if (!tex || tex.length > 4096 || tex.includes('$') || tex !== element.getAttribute('alt')?.trim()) return null;
  const notation = element.ownerDocument.createElement('span');
  notation.className = 'math-tex';
  notation.textContent = '$' + tex + '$';
  if (element.id) notation.id = element.id;
  return notation;
}

const clonedMathInputs = new WeakMap();

function getRenderedMathInputs(root) {
  const wrappers = Array.from(root.querySelectorAll('mjx-container'));
  const inputs = new Map(wrappers.flatMap(wrapper => {
    const tex = clonedMathInputs.get(wrapper);
    return tex ? [[wrapper, tex]] : [];
  }));
  if (!wrappers.length || !root.isConnected) return inputs;
  const view = /** @type {Window & {MathJax?: {startup?: {document?: any}}}} */ (root.ownerDocument.defaultView);
  const mathDocument = view?.MathJax?.startup?.document;
  if (typeof mathDocument?.getMathItemsWithin !== 'function') return inputs;
  try {
    for (const item of mathDocument.getMathItemsWithin([root])) {
      if (item.inputJax?.name === 'TeX' && typeof item.math === 'string' && wrappers.includes(item.typesetRoot)) {
        inputs.set(item.typesetRoot, item.math);
      }
    }
  } catch { /* Continue with the portable markup. */ }
  return inputs;
}

/** Carry runtime notation through clone-based list, quote, or table projection. */
export function preserveClonedMathInputs(root, copies) {
  for (const [original, tex] of getRenderedMathInputs(root)) {
    const copy = copies.get(original);
    if (copy) clonedMathInputs.set(copy, tex);
  }
}

/** Associate rendered math with its source before a flow wrapper is detached. */
export function preserveRangeMathInputs(root, range, fragment) {
  const rendered = Array.from(fragment.querySelectorAll('mjx-container'));
  if (!rendered.length) return;
  const originals = Array.from(root.querySelectorAll('mjx-container')).filter(node => range.intersectsNode(node));
  if (originals.length !== rendered.length) return;
  const inputs = getRenderedMathInputs(root);
  rendered.forEach((copy, index) => {
    const tex = inputs.get(originals[index]);
    if (tex) clonedMathInputs.set(copy, tex);
  });
}

export function encodeOriginalText(element, text) {
  const node = element.ownerDocument.createElement('span');
  node.textContent = text;
  return node.innerHTML;
}

function deferredInlineNotation(document, tex) {
  const notation = document.createElement('span');
  notation.className = 'math';
  const script = /^([_^])\s*\{([+\-]?\d+)\}$/u.exec(tex);
  if (script) {
    const marker = document.createElement(script[1] === '^' ? 'sup' : 'sub');
    marker.textContent = script[2].replace('-', '−');
    notation.append(marker);
    return notation;
  }
  const comparison = /^(?:\{(\\(?:lt|gt|le|ge))\}|(\\(?:lt|gt|le|ge)))\s*([+\-]?\d+(?:\.\d+)?)$/u.exec(tex);
  if (comparison) {
    const signs = { '\\lt': '<', '\\gt': '>', '\\le': '≤', '\\ge': '≥' };
    notation.textContent = signs[comparison[1] || comparison[2]] + comparison[3].replace('-', '−');
  } else notation.textContent = `$${tex}$`;
  return notation;
}

/**
 * Sanitize paragraph HTML (remove event handlers, clean up)
 * @param {Element} p - Paragraph element
 * @param {Array<Element|string>} excludedSelectors
 * @param {Element[]|null} referenceRoots
 * @param {boolean} preserveRoot - Retain inline formatting or a link on the selected element
 * @returns {string} - Sanitized HTML
 */
export function serializeReadingHtml(p, excludedSelectors = [], referenceRoots = null, preserveRoot = false) {
  // Clone to avoid modifying original
  const copies = new Map();
  let clone = /** @type {Element} */ (cloneWithoutRepeatedNoteTooltips(p, referenceRoots, excludedSelectors, copies));
  for (const link of clone.querySelectorAll('a.google-anno[href="#"][data-google-interstitial]')) {
    if (!link.id && !link.querySelector('img,math,svg')) link.replaceWith(...link.childNodes);
  }
  if (p.matches('blockquote') && /(?:^|[-_\s])pull[-_]?quote(?:$|[-_\s])/i.test(p.className)) {
    for (const link of clone.querySelectorAll('a[href][aria-label]')) {
      if (/^share (?:on|via|to) /i.test(link.getAttribute('aria-label')) && link.textContent.trim()) {
        link.replaceWith(...link.childNodes);
      }
    }
    for (const mark of clone.querySelectorAll('div,span')) {
      if (/^[“”„«»]$/.test(mark.textContent.trim()) && !mark.querySelector('img,a,svg')) mark.remove();
    }
  }
  if (p.matches('p') && !p.closest('blockquote,figcaption') && !p.querySelector('code,math,video,img')) {
    const lastLink = clone.lastElementChild;
    if (lastLink?.matches('a[href]') && /(?:coupon|promo|discount) codes?$/i.test(lastLink.textContent.trim()) &&
        lastLink.previousSibling?.nodeType === 3 && lastLink.nextSibling === clone.lastChild &&
        /[.!?]\s+\((?:use|try|check out) (?:our|these)\s+$/i.test(lastLink.previousSibling.textContent) &&
        /^\s+to (?:save|get)\b[^()]{1,90}\.\)\s*$/i.test(lastLink.nextSibling?.textContent || '')) {
      lastLink.previousSibling.textContent = lastLink.previousSibling.textContent.replace(/\s+\([^()]+$/, '');
      lastLink.nextSibling.remove();
      lastLink.remove();
    }
    const offer = clone.lastElementChild;
    if (offer?.matches('strong,b') && !offer.nextSibling?.textContent?.trim() &&
        /^for a limited time\b/i.test(offer.textContent.trim()) && offer.textContent.length < 180 &&
        offer.querySelector('a[href*="promo" i],a[href*="/offers/" i],a[rel~="sponsored"]')) offer.remove();
    const breaks = clone.querySelectorAll('br + br');
    const divider = breaks[breaks.length - 1];
    if (divider) {
      const range = clone.ownerDocument.createRange();
      range.selectNodeContents(clone);
      range.setStartBefore(divider.previousElementSibling);
      const tail = range.cloneContents();
      if (/^want more [^?]{1,60}\?\s*(?:check out|visit|see|browse)\b/i.test(tail.textContent.trim()) &&
          tail.textContent.length < 250 && tail.querySelectorAll('a[href]').length >= 2 &&
          tail.querySelector('a[href*="/tag/"],a[href*="/archive"],a[href*="/playlist"]')) range.deleteContents();
    }
  }
  for (const source of [p, ...Array.from(p.querySelectorAll('form'))]) {
    if (!isSubscriptionFormContent(source)) continue;
    const copy = copies.get(source);
    if (copy === clone) clone.replaceChildren();
    else copy?.remove();
  }
  for (const form of Array.from(clone.querySelectorAll('form'))) {
    if (isSubscriptionFormContent(form)) form.remove();
    else form.replaceWith(...form.childNodes);
  }
  for (const label of Array.from(p.querySelectorAll('label,span[id]'))) {
    if (isInteractiveControlLabel(label)) copies.get(label)?.remove();
  }
  if (preserveRoot && p.matches('a,b,i,em,strong,small,sup,sub,span,mark,s,u')) {
    const wrapper = p.ownerDocument.createElement('span');
    clone.removeAttribute('id');
    wrapper.appendChild(clone);
    clone = wrapper;
  }
  materializeAnnotationReferences(clone);
  for (const image of clone.querySelectorAll('img')) {
    const formula = imageFormula(image);
    if (formula) image.replaceWith(formula);
  }

  // Preserve supported semantic math and the original notation fallback.
  for (const source of p.querySelectorAll('script[type^="math/tex"]')) {
    const equation = readDeferredEquation(source);
    const owner = copies.get(source.parentElement);
    if (equation && !equation.display && owner && clone.contains(owner)) {
      owner.replaceChildren(deferredInlineNotation(clone.ownerDocument, equation.tex));
    }
  }
  const mathInputs = new Map(Array.from(getRenderedMathInputs(p), ([original, tex]) => [copies.get(original), tex]));
  processMathElements(clone, mathInputs);

  // Remove event handlers
  const allElements = clone.querySelectorAll('*');
  for (const el of Array.from(allElements)) {
    if (el.tagName === 'SPAN') {
      const style = /** @type {HTMLElement} */ (el).style;
      const bold = style?.fontWeight === 'bold' || Number(style?.fontWeight) >= 600;
      const italic = style?.fontStyle === 'italic';
      if (bold || italic) {
        const wrapper = clone.ownerDocument.createElement(bold ? 'strong' : 'em');
        wrapper.append(...el.childNodes);
        if (bold && italic) {
          const emphasis = clone.ownerDocument.createElement('em');
          emphasis.append(...wrapper.childNodes);
          wrapper.append(emphasis);
        }
        if (el.id || el.hasAttribute('dir')) {
          const anchor = clone.ownerDocument.createElement('span');
          if (el.id) anchor.id = el.id;
          if (el.hasAttribute('dir')) anchor.setAttribute('dir', el.getAttribute('dir'));
          anchor.append(wrapper);
          el.replaceWith(anchor);
        } else {
          el.replaceWith(wrapper);
        }
      }
    }
    // Remove on* attributes
    for (const attr of Array.from(el.attributes)) {
      if (attr.name.startsWith('on')) {
        el.removeAttribute(attr.name);
      }
    }

    // Remove footnotes and icons
    if (isIcon(el)) {
      el.remove();
    }

    // Remove style and script elements that might have slipped through
    if (el.tagName.toLowerCase() === 'style' || el.tagName.toLowerCase() === 'script') {
      el.remove();
    }
    if (el.tagName === 'A') {
      const href = el.getAttribute('href');
      if (href && !href.startsWith('#')) {
        try {
          const absolute = new URL(href, p.ownerDocument.baseURI);
          if (['http:', 'https:', 'mailto:'].includes(absolute.protocol)) el.setAttribute('href', absolute.href);
          else el.removeAttribute('href');
        } catch (_) { el.removeAttribute('href'); }
      }
    }
  }

  // Wikipedia draws the arrow of a single return link with a style sheet, which leaves an empty link in the text.
  for (const link of clone.querySelectorAll('.mw-cite-backlink a[href]')) {
    if (link.textContent?.trim() || link.children.length) continue;
    link.textContent = '↑';
    link.setAttribute('role', 'doc-backlink');
  }

  // Clean empty elements
  const emptyElements = clone.querySelectorAll('span:empty, div:empty');
  for (const empty of Array.from(emptyElements)) {
    if (!empty.id) empty.remove();
  }

  return clone.textContent?.trim() || clone.querySelector('math')
    ? (/** @type {HTMLElement} */ (clone)).innerHTML.trim() : '';
}
