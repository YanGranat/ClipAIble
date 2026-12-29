// @ts-check
// Generated from the article extraction runtime modules.
export async function extractAutomaticallyInlined(baseUrl, enableDebugInfo = false, selectors = null) {
var clipaibleArticleExtractor = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // scripts/extraction/extractor/extractor-entry.js
  var extractor_entry_exports = {};
  __export(extractor_entry_exports, {
    runExtraction: () => runExtraction
  });

  // scripts/extraction/extractor/debug.js
  function createDebugInfo() {
    return { foundElements: 0, filteredElements: 0, excludedImageCount: 0, processedCount: 0, skippedCount: 0, contentTypes: {} };
  }

  // scripts/extraction/editable-fields.js
  var editors = [
    ["contenteditable", ""],
    ["contenteditable", "true"],
    ["contenteditable", "plaintext-only"],
    ["role", "textbox"],
    ["role", "searchbox"]
  ];
  var staticFields = [
    ["readonly"],
    ["disabled"],
    ["contenteditable", "false"],
    ["aria-readonly", "true"],
    ["aria-disabled", "true"]
  ];
  function selector([key, value]) {
    if (value === void 0) return "[" + key + "]";
    return "[" + key + (key === "role" ? "~=" : "=") + '"' + value + '" i]';
  }
  var ACTIVE_EDITOR_SELECTOR = ":is(" + editors.map(selector).join(",") + "):not(" + staticFields.map(selector).join(",") + ")";

  // scripts/extraction/extractor/dom-utils.js
  var INTERFACE_REGIONS = 'nav,footer,dialog,[role~="navigation"],[role~="dialog"],[role~="alertdialog"],[role~="slider"],[role~="scrollbar"],[aria-modal="true"],.catlinks:is([data-mw-interface],[data-mw="interface"]),#siteSub.noprint,.mw-parser-output :is(.sistersitebox,.sister-box,.ambox)';
  function isClippedAway(style) {
    if (!style || !/^(?:absolute|fixed)$/.test(style.position || "")) return false;
    const point = (value) => /^[01](?:\.\d+)?px$/.test(value || "");
    return point(style.width) && point(style.height) && /hidden|clip/.test(style.overflow || "") || /^rect\((?:[01](?:px)?[,\s]*){4}\)$/.test(style.clip || "") || /^inset\((?:50|100)%\)$/.test(style.clipPath || "");
  }
  function isCollapsedSection(element) {
    if (!element.id || element.closest(INTERFACE_REGIONS + ",aside,form")) return false;
    return Array.from(element.ownerDocument.querySelectorAll('button[aria-expanded="false"][aria-controls]')).some((button) => button.getAttribute("aria-controls") === element.id && !!button.closest("h2,h3,h4,h5,h6") && !button.closest(INTERFACE_REGIONS + ",aside,form") && compareDomOrder(button, element) < 0);
  }
  var MATHJAX_COMMON_HTML = ".mjx-chtml";
  function readInlineEmoji(element) {
    if (!element.matches("img[alt]")) return "";
    if (!element.classList.contains("emoji") && !(element.style?.height === "1em" && element.closest("p,li,blockquote,span") && !element.closest("figure"))) return "";
    const alt = element.getAttribute("alt").trim();
    return /^[\p{Extended_Pictographic}\p{Emoji_Component}\u200d]+$/u.test(alt) && /[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3]/u.test(alt) ? alt : "";
  }
  function isInlineNavigationBar(element) {
    if (!element.matches('.navbar,[role~="toolbar"]') || !element.parentElement || element.closest("pre,code,math,figure") || !element.nextElementSibling?.textContent?.trim()) return false;
    const links = Array.from(element.querySelectorAll("li > a[href]"));
    if (links.length < 2 || element.querySelectorAll("a[href]").length !== links.length) return false;
    return links.every((link) => link.querySelector("abbr[title]") && Array.from(link.textContent?.trim() || "").length === 1) && links.map((link) => link.textContent?.trim()).join("") === element.textContent?.replace(/\s+/g, "");
  }
  function isExternalLinkAdornment(element) {
    const svg = element.closest("svg[data-extlink-placement]");
    if (!svg) return false;
    const placement = svg.getAttribute("data-extlink-placement");
    const link = placement === "after" ? svg.previousElementSibling : placement === "before" ? svg.nextElementSibling : null;
    return link?.matches("a[href][data-extlink]") === true;
  }
  function isPublisherLinkAction(element) {
    const sectionEdit = element.closest(".mw-editsection");
    if (sectionEdit?.querySelector("a[href]") && !sectionEdit.closest("pre,code,math")) return true;
    const link = element.closest("a[href]");
    if (!link) return false;
    const readingContext = "p,blockquote,pre,code,math,figure,figcaption,li,dd,dt,table";
    if (link.matches('[rel~="me"]') && link.querySelector("svg,img,picture") && !link.closest(readingContext)) {
      const label = link.cloneNode(true);
      for (
        const graphic of
        /** @type {Element} */
        label.querySelectorAll("svg,img,picture")
      ) graphic.remove();
      if (!label.textContent?.trim()) return true;
    }
    const caption = link.closest("figcaption");
    const actionLabel = (node) => Array.from(node.classList).some((name) => /^(?:image|media)[-_]download(?:[-_](?:link|button))?$/i.test(name));
    if (caption?.closest("figure")?.querySelector("img,picture") && (actionLabel(link) || link.parentElement !== caption && actionLabel(link.parentElement))) return true;
    const doc = link.ownerDocument;
    try {
      const target = new URL(link.getAttribute("href"), doc.baseURI);
      const parent = link.parentElement;
      const onlyLink = parent?.textContent?.trim() === link.textContent?.trim();
      const isEmbedded = link.closest("blockquote,pre,code,math,figure,figcaption,li,dd,dt,table");
      if (!isEmbedded && (!link.closest("p") || onlyLink)) {
        const editControl = '[rel~="edit"],[class~="edit-link" i],[class~="edit-link-button" i]';
        if ((link.matches(editControl) || onlyLink && parent.matches(editControl)) && (target.pathname.split("/").includes("edit") || target.searchParams.get("action") === "edit")) return true;
        const fragment = getDocumentFragmentTarget(link);
        const skipControl = /(?:^|[-_\s])skip(?:[-_]?(?:link|nav|to[-_]?(?:content|main)))(?:$|[-_\s])/i;
        const skipLabel = /^skip\s+to\s+(?:(?:the|main)\s+)*(?:content|navigation|main)$/i;
        const landmark = 'main,[role~="main"],article,[itemprop~="articleBody"],nav,[role~="navigation"]';
        const markedSkip = skipControl.test(`${link.id} ${link.getAttribute("class") || ""}`);
        const labeledSkip = skipLabel.test(link.textContent.trim());
        if (fragment?.matches(landmark) && compareDomOrder(link, fragment) < 0 && (markedSkip || labeledSkip)) return true;
        if (!fragment && markedSkip && labeledSkip && !link.closest(landmark) && target.hash && target.href.split("#")[0] === doc.URL.split("#")[0]) return true;
      }
      if (link.matches('.button,.btn,[role~="button"]') && !link.closest(`${readingContext},h1,h2,h3,h4,h5,h6,[role~="heading"]`) && target.href.includes("#") && target.href.split("#")[0] === doc.URL.split("#")[0]) {
        const rawFragment = target.hash.slice(1);
        if (!rawFragment) return true;
        const fragment = decodeURIComponent(rawFragment);
        const findDestination = (id) => doc.getElementById(id) || Array.from(doc.getElementsByName(id)).find((node) => node.matches("a"));
        const destination = findDestination(rawFragment) || (fragment !== rawFragment ? findDestination(fragment) : null);
        if (destination === doc.body || destination === doc.documentElement || !destination && /^top$/i.test(fragment)) return true;
      }
      if (["google.com", "www.google.com"].includes(target.hostname) && target.pathname === "/preferences/source") {
        if (link.closest("[data-preferred-source]")) return true;
        const normalizeHost = (hostname) => hostname.toLowerCase().replace(/^www\./, "");
        const source = target.searchParams.get("q");
        const actionLabel2 = /^(?:add (?:us|[^.!?]{1,64}) (?:on|to) Google|(?:follow|prefer) [^.!?]{1,64} on Google)\b/i;
        const labels = [
          link.getAttribute("aria-label"),
          link.textContent,
          ...Array.from(link.querySelectorAll("span,strong,em"), (node) => node.textContent)
        ];
        if (!isEmbedded && (!link.closest("p") || onlyLink) && source && normalizeHost(source) === normalizeHost(new URL(doc.URL).hostname) && labels.some((label) => actionLabel2.test(label?.trim().replace(/\s+/g, " ") || ""))) return true;
      }
      const standalone = !link.closest(readingContext);
      const emailShare = standalone && target.protocol === "mailto:" && !target.pathname && target.searchParams.has("subject") && target.searchParams.has("body");
      const reuseAction = standalone && !link.matches('[rel~="license"]') && /(?:^|[-_\s])syndication(?:$|[-_\s])/i.test(link.getAttribute("data-link-name") || "");
      const labeledShare = standalone && /^(?:share (?:on|via|by))\s+\S/i.test(link.getAttribute("aria-label")?.trim() || "");
      const marked = emailShare || reuseAction || labeledShare || link.hasAttribute("data-social-service") || /(?:^|\/)(?:share|sharer|shareArticle|intent)(?:[./]|$)/i.test(target.pathname);
      if (!marked || link.querySelector("figure,p,blockquote")) return false;
      const urls = [doc.URL, doc.querySelector('link[rel="canonical"]')?.getAttribute("href")].filter(Boolean).map((value) => new URL(value, doc.baseURI));
      for (const value of target.searchParams.values()) {
        for (const address of value.match(/https?:\/\/[^\s<>"']+/g) || []) {
          const shared = new URL(address);
          if (urls.some((url) => url.origin === shared.origin && url.pathname === shared.pathname)) return true;
        }
      }
      return false;
    } catch (_) {
      return false;
    }
  }
  function toAbsoluteUrl(url, baseUrl) {
    if (!url) return "";
    if (url.startsWith("http://") || url.startsWith("https://") || url.startsWith("data:")) {
      return url;
    }
    try {
      return new URL(url, baseUrl).href;
    } catch (e) {
      return url;
    }
  }
  function normalizeImageUrl(url) {
    if (!url) return "";
    try {
      const parsed = new URL(url);
      return parsed.href;
    } catch (e) {
      return url;
    }
  }
  function compareDomOrder(a, b) {
    const position = a.compareDocumentPosition(b);
    if (position & a.DOCUMENT_POSITION_FOLLOWING) {
      return -1;
    }
    if (position & a.DOCUMENT_POSITION_PRECEDING) {
      return 1;
    }
    return 0;
  }
  function safeGetComputedStyle(win, element) {
    try {
      return win.getComputedStyle(element);
    } catch (e) {
      return null;
    }
  }
  function isElementVisible(win, element) {
    const style = safeGetComputedStyle(win, element);
    if (!style) return true;
    if (style.display === "none") return false;
    if (style.visibility === "hidden") return false;
    const rect = element.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return false;
    return true;
  }
  function safeClosest(element, selector2) {
    try {
      return element.closest(selector2);
    } catch (e) {
      return null;
    }
  }
  function isSourceExcluded(element, exclusions = []) {
    if (element.closest(ACTIVE_EDITOR_SELECTOR)) return true;
    return exclusions.some((rule) => {
      try {
        const owner = typeof rule === "string" ? element.closest(rule) : rule.contains(element) ? rule : null;
        return !!owner && !(owner.matches("blockquote.twitter-tweet") && owner.textContent?.trim());
      } catch (_) {
        return true;
      }
    });
  }
  function readLazyMathPair(source, excluded2) {
    const math = source.firstElementChild;
    if (!source.matches("span") || source.children.length !== 1 || math.localName !== "math" || math.namespaceURI !== "http://www.w3.org/1998/Math/MathML" || !math.textContent?.trim() || Array.from(source.childNodes).some((node) => node !== math && (node.nodeType !== 3 || node.textContent?.trim()))) return null;
    const renderer = source.nextElementSibling;
    const placeholder = renderer?.firstElementChild;
    if (!renderer?.matches("mjx-container") || renderer.children.length !== 1 || !placeholder?.matches("mjx-lazy[data-mjx-lazy]") || placeholder.children.length !== 0 || renderer.textContent?.trim() || renderer.closest("pre,code,[hidden]") || excluded2(renderer) || [math, ...math.querySelectorAll("*")].some(excluded2)) return null;
    const win = renderer.ownerDocument.defaultView;
    const style = win && safeGetComputedStyle(win, renderer);
    if (style?.display === "none" || ["hidden", "collapse"].includes(style?.visibility)) return null;
    for (let node = source.nextSibling; node !== renderer; node = node.nextSibling) {
      if (node.nodeType !== 3 || node.textContent?.trim()) return null;
    }
    return { renderer };
  }
  function hasZeroAreaClip(style) {
    if (style.clipPath === "inset(50%)") return true;
    const offsets = /^rect\(([^)]+)\)$/u.exec(style.clip || "")?.[1].trim().split(/[,\s]+/u);
    if (offsets?.length !== 4 || !offsets.every((value) => /^-?(?:\d+(?:\.\d+)?|\.\d+)px$/u.test(value))) return false;
    const [top, right, bottom, left] = offsets.map(Number.parseFloat);
    return right <= left || bottom <= top;
  }
  function isClippedAccessibilityText(source, style, requireZeroArea = false) {
    if (style?.position !== "absolute" && style?.position !== "fixed") return false;
    const clipped = hasZeroAreaClip(style) || !requireZeroArea && [style.overflowX, style.overflowY].every((value) => /^(?:hidden|clip)$/u.test(value));
    if (!clipped) return false;
    const { width, height } = source.getBoundingClientRect();
    return width > 0 && width <= 1 && height > 0 && height <= 1;
  }
  function isCounterBacklinkLabel(source, style, win) {
    if (style?.display !== "none" || source.children.length || !/^\d+$/u.test(source.textContent?.trim() || "")) return false;
    const link = source.parentElement;
    if (!link?.matches("a[href]")) return false;
    const note = link.closest('li[id],[role="doc-footnote"][id],[role="doc-endnote"][id]');
    const target = getDocumentFragmentTarget(link);
    if (!note || !target || note.contains(target)) return false;
    const references = target.matches("a[href]") ? [target] : Array.from(target.querySelectorAll("a[href]"));
    if (!references.some((reference) => getDocumentFragmentTarget(reference) === note)) return false;
    const marker = win.getComputedStyle(link, "::before");
    return marker.display !== "none" && !["hidden", "collapse"].includes(marker.visibility) && /^counter\(/u.test(marker.content);
  }
  function isClippedLinkHint(source, style, win) {
    if (!isClippedAccessibilityText(source, style, true) || source.id || source.children.length) return false;
    const link = source.parentElement;
    if (!link?.matches("a[href]")) return false;
    return Array.from(link.childNodes).some((node) => {
      if (node === source || !node.textContent?.trim()) return false;
      if (node.nodeType === 3) return true;
      if (node.nodeType !== 1) return false;
      const label = (
        /** @type {Element} */
        node
      );
      const labelStyle = safeGetComputedStyle(win, label);
      return isCounterBacklinkLabel(label, labelStyle, win) || labelStyle && labelStyle.display !== "none" && !["hidden", "collapse"].includes(labelStyle.visibility) && !isClippedAccessibilityText(label, labelStyle, true);
    });
  }
  function isHiddenMathSource(source, style) {
    return source.matches("span") && source.firstElementChild?.localName === "math" && (style?.display === "none" || /** @type {HTMLElement} */
    source.style.display === "none" || source.hasAttribute("hidden") || isClippedAccessibilityText(source, style));
  }
  function readDeferredEquation(element) {
    const imageInput = element?.matches('img[role~="math"][data-src],img[role~="math"][data-lazy-src]');
    const source = imageInput ? element.parentElement?.parentElement?.querySelector(':scope > script[type^="math/tex"]') : element;
    if (!source?.matches('script[type="math/tex"],script[type^="math/tex;"]')) return null;
    const equation = source.parentElement;
    const tex = source.textContent.trim();
    if (!tex || equation.closest('[hidden],[inert],[aria-hidden="true"],pre,code,template') || equation.querySelector("math,mjx-container,.MathJax,.katex")) return null;
    const images = equation.querySelectorAll(':scope > * > img[role~="math"]');
    if (images.length !== 1) return null;
    const image = images[0];
    if (imageInput && image !== element || !image.matches("[data-src],[data-lazy-src]") || safeGetComputedStyle(equation.ownerDocument.defaultView, image.parentElement)?.display !== "none") return null;
    return { image, tex, display: /;\s*mode\s*=\s*display\b/i.test(source.getAttribute("type")) };
  }
  function isCopyExcludedLinkHint(source, style) {
    const link = source.parentElement;
    return source.matches('.dont-copy,.no-copy,[data-copy="false"]') && !!link?.matches('a[href][target="_blank"]') && !source.id && !source.querySelector("*") && isClippedAccessibilityText(source, style) && Array.from(link.childNodes).some((node) => node !== source && node.textContent?.trim());
  }
  function cloneReadingContent(element, exclusions = [], copyMap = null, { disclosed = false } = {}) {
    const clone = element.cloneNode(true);
    copyMap?.set(element, clone);
    const win = element.ownerDocument.defaultView;
    const excluded2 = (node) => {
      const region = node.closest(INTERFACE_REGIONS);
      return region && !(disclosed && region === element) || isInlineNavigationBar(node) || isExternalLinkAdornment(node) || isPublisherLinkAction(node) || isSourceExcluded(node, exclusions) || win && isHiddenSlotAssignment(win, node);
    };
    if (excluded2(element)) {
      clone.replaceChildren();
      return clone;
    }
    const comments = [];
    const commentWalker = clone.ownerDocument.createTreeWalker(clone, win?.NodeFilter.SHOW_COMMENT ?? 128);
    while (commentWalker.nextNode()) comments.push(commentWalker.currentNode);
    for (const comment of comments) comment.parentNode.removeChild(comment);
    const originals = Array.from(element.querySelectorAll("*"));
    const copies = Array.from(clone.querySelectorAll("*"));
    const rootStyle = disclosed && win ? safeGetComputedStyle(win, element) : null;
    const hidden2 = (value) => value === "hidden" || value === "collapse";
    const disclosureVisibility = hidden2(rootStyle?.visibility) ? rootStyle.visibility : null;
    const inheritsDisclosureVisibility = new Set(disclosureVisibility ? [element] : []);
    for (let index = 0; index < originals.length; index++) copyMap?.set(originals[index], copies[index]);
    for (let index = 0; index < originals.length; index++) {
      const original = originals[index], copy = copies[index];
      if (excluded2(original)) {
        copy.remove();
        continue;
      }
      const literal = original.closest("pre,code,math,mjx-container,.MathJax,.katex," + MATHJAX_COMMON_HTML);
      const style = original.ownerDocument.defaultView ? safeGetComputedStyle(original.ownerDocument.defaultView, original) : null;
      if (!literal && (isCopyExcludedLinkHint(original, style) || isClippedLinkHint(original, style, win) || original.matches('a[href^="#"]:not([role~="doc-noteref"])') && isClippedAway(style))) {
        copy.remove();
        continue;
      }
      if (!literal && isHiddenMathSource(original, style)) {
        const pair = readLazyMathPair(original, excluded2);
        const rendererCopy = pair && copies[originals.indexOf(pair.renderer, index + 1)];
        if (rendererCopy) {
          rendererCopy.replaceChildren(copy.firstElementChild);
          copy.remove();
          continue;
        }
      }
      if (!literal && isCounterBacklinkLabel(original, style, win)) {
        copy.removeAttribute("style");
        copy.removeAttribute("hidden");
        continue;
      }
      if (!literal && (original.matches("script,style,template,noscript,input,select,textarea") || style?.display === "none" || !style && original.hasAttribute("hidden"))) {
        copy.remove();
        continue;
      }
      const ownVisibility = (
        /** @type {HTMLElement} */
        original.style?.visibility
      );
      if (disclosureVisibility === style?.visibility && !hidden2(ownVisibility) && inheritsDisclosureVisibility.has(original.parentElement)) inheritsDisclosureVisibility.add(original);
      const textHidden = !literal && hidden2(style?.visibility) && !inheritsDisclosureVisibility.has(original);
      if (textHidden) {
        for (const child of Array.from(copy.childNodes)) if (child.nodeType === 3) child.remove();
      }
      const emoji = !literal && !textHidden && readInlineEmoji(original);
      if (emoji) {
        const text = clone.ownerDocument.createElement("span");
        text.textContent = emoji;
        if (original.id) text.id = original.id;
        copyMap?.set(original, text);
        copy.replaceWith(text);
        continue;
      }
      const originalText = original.getAttribute("data-original-text");
      if (!textHidden && originalText?.trim()) copy.textContent = originalText;
      if (!literal && original.matches(".screen-reader-text,.screen-reader-only,.sr-only,.visually-hidden") && original.closest("a") && !original.closest("mjx-assistive-mml") && !original.querySelector("math,mjx-assistive-mml,.MathJax,.katex")) {
        let label = (copy.textContent || "").trim().replace(/\s+/g, " ").toLowerCase();
        if (label.startsWith("(") && label.endsWith(")")) label = label.slice(1, -1).trim();
        if (/^opens(?: in)? a new (?:tab|window)$/.test(label)) {
          copy.remove();
          continue;
        }
      }
      if (!literal && original.matches("div,p") && original.closest("figcaption") && (copy.previousElementSibling || copy.previousSibling?.textContent?.trim()) && style?.display === "block") {
        copy.before(clone.ownerDocument.createElement("br"), "\n");
      }
      if (!original.matches("span,a,button,b,i,em,strong,small,sup,sub") || literal) continue;
      const adjacentText = original.nextSibling?.textContent || "";
      if ((/^(?:left|right|inline-start|inline-end)$/.test(style?.float || "") || original.matches(".dropcap,.drop-cap")) && new RegExp(`^[\\p{Pi}“‘„«"']?\\p{L}\\p{M}*$`, "u").test(original.textContent || "") && /^[\p{L}\p{N}]/u.test(adjacentText)) continue;
      const parentStyle = original.parentElement && original.ownerDocument.defaultView?.getComputedStyle(original.parentElement);
      if (["inline-flex", "inline-grid"].includes(parentStyle?.display)) continue;
      if (!isClippedAway(style) && (["block", "flex", "grid", "table", "table-row"].includes(style?.display) || ["flex", "grid"].includes(parentStyle?.display))) {
        copy.before(clone.ownerDocument.createElement("br"), "\n");
        copy.after(clone.ownerDocument.createElement("br"), "\n");
      } else {
        if (parseFloat(style?.marginInlineStart) > 0) copy.before(" ");
        if (parseFloat(style?.marginInlineEnd) > 0) copy.after(" ");
      }
    }
    return clone;
  }
  function isHiddenSlotAssignment(win, element) {
    for (let slot = element.assignedSlot; slot; slot = slot.assignedSlot) {
      for (let parent = slot; parent; parent = parent.parentElement) {
        if (safeGetComputedStyle(win, parent)?.display === "none") return true;
      }
    }
    return false;
  }
  function readSourceFragmentIds(element, exclusions = []) {
    if (!element || isSourceExcluded(element, exclusions)) return [];
    const copies = /* @__PURE__ */ new Map();
    const root = cloneReadingContent(element, exclusions, copies);
    const document2 = element.ownerDocument;
    const ids = /* @__PURE__ */ new Set();
    for (const [source, copy] of copies) {
      if (!root.contains(copy)) continue;
      if (source.id && document2.getElementById(source.id) === source) ids.add(source.id);
      const name = source.matches("a[name]") ? source.getAttribute("name") : "";
      if (name && !document2.getElementById(name) && [...document2.getElementsByName(name)].find((node) => node.matches("a")) === source) ids.add(name);
    }
    return [...ids];
  }
  function getDocumentFragmentTarget(element) {
    const href = element.getAttribute("href");
    if (!href) return null;
    try {
      const document2 = element.ownerDocument;
      const target = new URL(href, document2.baseURI);
      const source = new URL(document2.URL);
      if (!target.hash || target.origin !== source.origin || target.pathname !== source.pathname || target.search !== source.search) return null;
      const name = decodeURIComponent(target.hash.slice(1));
      return document2.getElementById(name) || Array.from(document2.getElementsByName(name)).find((node) => node.matches("a")) || null;
    } catch (_) {
      return null;
    }
  }
  function isDocumentNoteReference(reference) {
    if (reference.closest("pre,code,math,mjx-container,.MathJax,.katex")) return false;
    if (reference.matches('[data-footnote-ref],[role="doc-noteref"]') || (reference.getAttribute("epub:type") || "").split(/\s+/).includes("noteref")) return true;
    if (!/^\[?\d+\]?$/.test(reference.textContent?.trim() || "")) return false;
    const target = getDocumentFragmentTarget(reference);
    if (!target) return false;
    if (target.closest('[role="doc-footnote"],[role="doc-endnote"],[role="doc-endnotes"]') || ["footnote", "endnote"].some((type) => (target.getAttribute("epub:type") || "").split(/\s+/).includes(type))) return true;
    const carrier = reference.closest("sup");
    if (!carrier) return false;
    return Array.from(target.querySelectorAll("a[href]")).some((backlink) => {
      const destination = getDocumentFragmentTarget(backlink);
      return destination === reference || destination === carrier;
    });
  }
  function cloneWithoutRepeatedNoteTooltips(element, referenceRoots = null, excludedSelectors = [], copyMap = null) {
    const clone = cloneReadingContent(element, excludedSelectors, copyMap);
    for (const reference of Array.from(clone.querySelectorAll("a[href]"))) {
      if (!isDocumentNoteReference(reference)) continue;
      const target = getDocumentFragmentTarget(reference);
      if (!target || element.contains(target)) continue;
      if (referenceRoots && !referenceRoots.some((root) => root.contains(target))) continue;
      if (isSourceExcluded(target, excludedSelectors)) continue;
      const canonical = target.cloneNode(true);
      for (const backlink of Array.from(canonical.querySelectorAll("a"))) {
        if (backlink.getAttribute("role") === "doc-backlink" || /^[\s↩︎↩←↑]+$/.test(backlink.textContent || "")) backlink.remove();
      }
      const noteText = (node) => {
        const copy = node.cloneNode(true);
        const marker = copy.firstElementChild;
        if (marker?.tagName === "SUP" && /^\d+$/.test(marker.textContent?.trim() || "")) marker.remove();
        return (copy.textContent || "").replace(/\s+/g, " ").trim();
      };
      const canonicalText = noteText(canonical);
      const owner = reference.closest("sup") || reference.parentElement;
      for (const tooltip of Array.from(owner?.querySelectorAll('[aria-hidden="true"], [hidden], [role="tooltip"]') || [])) {
        if (canonicalText && noteText(tooltip) === canonicalText) tooltip.remove();
      }
    }
    return clone;
  }
  function readArticleMetadataText(element, exclusions = []) {
    if (!element) return "";
    for (let node = element; node; node = node.parentElement) {
      const style = node.ownerDocument.defaultView?.getComputedStyle(node);
      if (style?.display === "none" || !style && node.hasAttribute("hidden")) return "";
    }
    const clone = cloneWithoutRepeatedNoteTooltips(element, null, exclusions);
    for (const br of clone.querySelectorAll("br")) br.replaceWith(" ");
    for (const control of Array.from(clone.querySelectorAll(".mw-editsection"))) {
      if (!control.closest("pre,code,math,mjx-container,.MathJax,.katex")) control.remove();
    }
    for (const node of Array.from(clone.querySelectorAll("[hidden]"))) {
      if (!node.closest("math, .MathJax, .katex, mjx-container")) node.remove();
    }
    for (const reference of Array.from(clone.querySelectorAll("a[href]"))) {
      const marker = reference.textContent?.trim();
      if (/^h[1-6]$/i.test(element.tagName) && /^(?:back to )?top$/i.test(marker || "") && /^#(?:top(?:[-_]of[-_]page)?|page[-_]top)?$/i.test(reference.getAttribute("href")) && clone.textContent.trim() !== marker) {
        reference.remove();
        continue;
      }
      const target = /^[#\u00b6\u00a7]$/u.test(marker || "") ? getDocumentFragmentTarget(reference) : null;
      if (target && (target === element || target.contains(element) && target.querySelector("h1,h2,h3,h4,h5,h6") === element) && !reference.closest("pre,code,math,mjx-container,.MathJax,.katex")) {
        reference.remove();
        continue;
      }
      if (isDocumentNoteReference(reference)) {
        (reference.closest("sup") || reference).remove();
      }
    }
    return (clone.textContent || "").replace(/\s+/g, " ").trim();
  }

  // scripts/extraction/patterns/exclusion-patterns.js
  var NAVIGATION_PATTERNS = {
    // Patterns that match if text STARTS with them
    startsWith: [
      // English
      /^next:/i,
      /^read\s+more(?:\s*[.!?:;…»›>]+)?\s*$/i,
      /^keep reading/i,
      /^subscribe/i,
      /^sign (in|up)/i,
      /^already have an account/i,
      /^try \d+ days/i,
      /^start (free )?trial/i,
      /^give a gift/i,
      /^manage subscription/i,
      /^essential journalism/i,
      /^support independent journalism/i,
      /^you might also like/i,
      /^you may also like/i,
      /^also in /i,
      /^more in /i,
      /^previous post/i,
      /^next post/i,
      /^related posts?/i,
      /^recommended posts?/i,
      /^subscribe (now|today|for)/i,
      /^support (independent )?journalism/i,
      /^donate (to|now)/i,
      /^give a year of/i,
      /^plus a free/i,
      /^comment on this article/i,
      /^view \/ add comments/i,
      /^published in the print edition/i,
      /^published in the/i,
      /^fuel your wonder/i,
      /^feed your curiosity/i,
      /^expand your mind/i,
      /^access the entire/i,
      /^ad-free/i,
      /^become a member/i,
      /^nautilus members enjoy/i,
      /^log in or join/i,
      // Russian
      /^чтобы прочитать целиком/i,
      /^купите подписку/i,
      /^платный журнал/i,
      /^я уже подписчик/i,
      /^подписка предоставлена/i,
      /^оформить подписку/i,
      /^чтобы читать далее/i,
      /^подпишитесь чтобы/i,
      /^чтобы продолжить/i,
      /^новое и лучшее/i,
      /^первая полоса/i,
      /^рекомендуем/i,
      /^читайте также/i,
      /^похожие статьи/i,
      /^связанные статьи/i,
      /^другие статьи/i,
      /^ещё по теме/i,
      /^по теме/i,
      // Ukrainian
      /^щоб прочитати цілком/i,
      /^купити підписку/i,
      /^платний журнал/i,
      /^я вже передплатник/i,
      /^підписка надана/i,
      /^оформити підписку/i,
      /^щоб читати далі/i,
      /^підпишіться щоб/i,
      /^щоб продовжити/i,
      /^нове і краще/i,
      /^перша смуга/i,
      /^рекомендуємо/i,
      /^читайте також/i,
      /^схожі статті/i,
      /^пов'язані статті/i,
      /^інші статті/i,
      /^ще за темою/i,
      /^за темою/i,
      // German
      /^um weiterzulesen/i,
      /^abonnement kaufen/i,
      /^bezahltes magazin/i,
      /^ich bin bereits abonnent/i,
      /^abonnement bereitgestellt/i,
      /^abonnement abschließen/i,
      /^um weiter zu lesen/i,
      /^abonnieren um/i,
      /^um fortzufahren/i,
      /^neu und besser/i,
      /^erste seite/i,
      /^empfehlen/i,
      /^lesen sie auch/i,
      /^ähnliche artikel/i,
      /^verwandte artikel/i,
      /^andere artikel/i,
      /^mehr zum thema/i,
      /^zum thema/i,
      // French
      /^pour lire en entier/i,
      /^acheter un abonnement/i,
      /^magazine payant/i,
      /^je suis déjà abonné/i,
      /^abonnement fourni/i,
      /^s'abonner/i,
      /^pour continuer à lire/i,
      /^abonnez-vous pour/i,
      /^pour continuer/i,
      /^nouveau et mieux/i,
      /^première page/i,
      /^recommandons/i,
      /^lisez aussi/i,
      /^articles similaires/i,
      /^articles connexes/i,
      /^autres articles/i,
      /^plus sur le sujet/i,
      /^sur le sujet/i,
      // Spanish
      /^para leer completo/i,
      /^comprar suscripción/i,
      /^revista de pago/i,
      /^ya soy suscriptor/i,
      /^suscripción proporcionada/i,
      /^suscribirse/i,
      /^para seguir leyendo/i,
      /^suscríbete para/i,
      /^para continuar/i,
      /^nuevo y mejor/i,
      /^primera página/i,
      /^recomendamos/i,
      /^lee también/i,
      /^artículos similares/i,
      /^artículos relacionados/i,
      /^otros artículos/i,
      /^más sobre el tema/i,
      /^sobre el tema/i,
      // Italian
      /^per leggere completo/i,
      /^acquista abbonamento/i,
      /^rivista a pagamento/i,
      /^sono già abbonato/i,
      /^abbonamento fornito/i,
      /^abbonarsi/i,
      /^per continuare a leggere/i,
      /^abbonati per/i,
      /^per continuare/i,
      /^nuovo e migliore/i,
      /^prima pagina/i,
      /^consigliamo/i,
      /^leggi anche/i,
      /^articoli simili/i,
      /^articoli correlati/i,
      /^altri articoli/i,
      /^altro sull'argomento/i,
      /^sull'argomento/i,
      // Portuguese
      /^para ler completo/i,
      /^comprar assinatura/i,
      /^revista paga/i,
      /^já sou assinante/i,
      /^assinatura fornecida/i,
      /^assinar/i,
      /^para continuar lendo/i,
      /^assine para/i,
      /^para continuar/i,
      /^novo e melhor/i,
      /^primeira página/i,
      /^recomendamos/i,
      /^leia também/i,
      /^artigos similares/i,
      /^artigos relacionados/i,
      /^outros artigos/i,
      /^mais sobre o tema/i,
      /^sobre o tema/i,
      // Chinese
      /^阅读全文/i,
      /^购买订阅/i,
      /^付费杂志/i,
      /^我已经是订阅者/i,
      /^已提供订阅/i,
      /^订阅/i,
      /^继续阅读/i,
      /^订阅以/i,
      /^继续/i,
      /^最新和最佳/i,
      /^头版/i,
      /^推荐/i,
      /^也阅读/i,
      /^相似文章/i,
      /^相关文章/i,
      /^其他文章/i,
      /^更多主题/i,
      /^主题/i,
      // Japanese
      /^全文を読む/i,
      /^購読を購入/i,
      /^有料雑誌/i,
      /^既に購読者です/i,
      /^購読が提供されました/i,
      /^購読する/i,
      /^続きを読む/i,
      /^購読して/i,
      /^続ける/i,
      /^新しくて最高/i,
      /^第一面/i,
      /^おすすめ/i,
      /^こちらも読む/i,
      /^類似記事/i,
      /^関連記事/i,
      /^その他の記事/i,
      /^トピックの詳細/i,
      /^トピック/i,
      // Korean
      /^전체 읽기/i,
      /^구독 구매/i,
      /^유료 잡지/i,
      /^이미 구독자입니다/i,
      /^구독 제공됨/i,
      /^구독하기/i,
      /^계속 읽기/i,
      /^구독하여/i,
      /^계속/i,
      /^새로운 것과 최고/i,
      /^첫 페이지/i,
      /^추천/i,
      /^또한 읽기/i,
      /^유사한 기사/i,
      /^관련 기사/i,
      /^다른 기사/i,
      /^주제에 대해 더/i,
      /^주제/i
    ],
    // Patterns that match if text CONTAINS them
    contains: [
      // English
      /previous\s+post/i,
      /next\s+post/i,
      /related\s+posts?/i,
      /recommended\s+posts?/i,
      /^read\s+more(?:\s*[.!?:;…»›>]+)?\s*$/i,
      /keep\s+reading/i,
      /you\s+might\s+also\s+like/i,
      /you\s+may\s+also\s+like/i,
      /also\s+in\s+/i,
      /^more\s+in\s+/i,
      /next\s+article/i,
      /previous\s+article/i,
      /next:/i,
      /subscribe\s+(now|today|for)/i,
      /sign\s+up/i,
      /start\s+(free\s+)?trial/i,
      /support\s+(independent\s+)?journalism/i,
      /donate\s+(to|now)/i,
      /essential\s+journalism/i,
      /give\s+a\s+gift/i,
      /comment\s+on\s+this\s+article/i,
      /view\s+\/\s+add\s+comments/i,
      /published\s+in\s+the\s+print\s+edition/i,
      // Paywall/subscription messages
      /get\s+access\s+to\s+print\s+and\s+digital/i,
      /subscribe\s+for\s+full\s+access/i,
      /free\s+articles?\s+this\s+month/i,
      /subscribe\s+for\s+less\s+than/i,
      /subscribe\s+or\s+log\s+in\s+to\s+access/i,
      /connect\s+to\s+your\s+subscription/i,
      /you've\s+read\s+(one|your)/i,
      /you've\s+reached\s+your\s+free/i,
      /subscribe\s+or\s+log\s+in\s+to\s+access\s+this\s+pdf/i,
      /download\s+pdf/i,
      // Russian
      /чтобы\s+прочитать\s+целиком/i,
      /купите\s+подписку/i,
      /платный\s+журнал/i,
      /я\s+уже\s+подписчик/i,
      /подписка\s+предоставлена/i,
      /оформить\s+подписку/i,
      /чтобы\s+читать\s+далее/i,
      /подпишитесь\s+чтобы/i,
      /чтобы\s+продолжить/i,
      /новое\s+и\s+лучшее/i,
      /первая\s+полоса/i,
      /рекомендуем/i,
      /читайте\s+также/i,
      /похожие\s+статьи/i,
      /связанные\s+статьи/i,
      /другие\s+статьи/i,
      /ещё\s+по\s+теме/i,
      /по\s+теме/i,
      // Ukrainian
      /щоб\s+прочитати\s+цілком/i,
      /купити\s+підписку/i,
      /платний\s+журнал/i,
      /я\s+вже\s+передплатник/i,
      /підписка\s+надана/i,
      /оформити\s+підписку/i,
      /щоб\s+читати\s+далі/i,
      /підпишіться\s+щоб/i,
      /щоб\s+продовжить/i,
      /нове\s+і\s+краще/i,
      /перша\s+смуга/i,
      /рекомендуємо/i,
      /читайте\s+також/i,
      /схожі\s+статті/i,
      /пов'язані\s+статті/i,
      /інші\s+статті/i,
      /ще\s+за\s+темою/i,
      /за\s+темою/i,
      // German
      /um\s+weiterzulesen/i,
      /abonnement\s+kaufen/i,
      /bezahltes\s+magazin/i,
      /ich\s+bin\s+bereits\s+abonnent/i,
      /abonnement\s+bereitgestellt/i,
      /abonnement\s+abschließen/i,
      /um\s+weiter\s+zu\s+lesen/i,
      /abonnieren\s+um/i,
      /um\s+fortzufahren/i,
      /neu\s+und\s+besser/i,
      /erste\s+seite/i,
      /empfehlen/i,
      /lesen\s+sie\s+auch/i,
      /ähnliche\s+artikel/i,
      /verwandte\s+artikel/i,
      /andere\s+artikel/i,
      /mehr\s+zum\s+thema/i,
      /zum\s+thema/i,
      // French
      /pour\s+lire\s+en\s+entier/i,
      /acheter\s+un\s+abonnement/i,
      /magazine\s+payant/i,
      /je\s+suis\s+déjà\s+abonné/i,
      /abonnement\s+fourni/i,
      /s'abonner/i,
      /pour\s+continuer\s+à\s+lire/i,
      /abonnez-vous\s+pour/i,
      /pour\s+continuer/i,
      /nouveau\s+et\s+mieux/i,
      /première\s+page/i,
      /recommandons/i,
      /lisez\s+aussi/i,
      /articles\s+similaires/i,
      /articles\s+connexes/i,
      /autres\s+articles/i,
      /plus\s+sur\s+le\s+sujet/i,
      /sur\s+le\s+sujet/i,
      // Spanish
      /para\s+leer\s+completo/i,
      /comprar\s+suscripción/i,
      /revista\s+de\s+pago/i,
      /ya\s+soy\s+suscriptor/i,
      /suscripción\s+proporcionada/i,
      /suscribirse/i,
      /para\s+seguir\s+leyendo/i,
      /suscríbete\s+para/i,
      /para\s+continuar/i,
      /nuevo\s+y\s+mejor/i,
      /primera\s+página/i,
      /recomendamos/i,
      /lee\s+también/i,
      /artículos\s+similares/i,
      /artículos\s+relacionados/i,
      /otros\s+artículos/i,
      /más\s+sobre\s+el\s+tema/i,
      /sobre\s+el\s+tema/i,
      // Italian
      /per\s+leggere\s+completo/i,
      /acquista\s+abbonamento/i,
      /rivista\s+a\s+pagamento/i,
      /sono\s+già\s+abbonato/i,
      /abbonamento\s+fornito/i,
      /abbonarsi/i,
      /per\s+continuare\s+a\s+leggere/i,
      /abbonati\s+per/i,
      /per\s+continuare/i,
      /nuovo\s+e\s+migliore/i,
      /prima\s+pagina/i,
      /consigliamo/i,
      /leggi\s+anche/i,
      /articoli\s+simili/i,
      /articoli\s+correlati/i,
      /altri\s+articoli/i,
      /altro\s+sull'argomento/i,
      /sull'argomento/i,
      // Portuguese
      /para\s+ler\s+completo/i,
      /comprar\s+assinatura/i,
      /revista\s+paga/i,
      /já\s+sou\s+assinante/i,
      /assinatura\s+fornecida/i,
      /assinar/i,
      /para\s+continuar\s+lendo/i,
      /assine\s+para/i,
      /para\s+continuar/i,
      /novo\s+e\s+melhor/i,
      /primeira\s+página/i,
      /recomendamos/i,
      /leia\s+também/i,
      /artigos\s+similares/i,
      /artigos\s+relacionados/i,
      /outros\s+artigos/i,
      /mais\s+sobre\s+o\s+tema/i,
      /sobre\s+o\s+tema/i,
      // Chinese
      /阅读全文/i,
      /购买订阅/i,
      /付费杂志/i,
      /我已经是订阅者/i,
      /已提供订阅/i,
      /订阅/i,
      /继续阅读/i,
      /订阅以/i,
      /继续/i,
      /最新和最佳/i,
      /头版/i,
      /推荐/i,
      /也阅读/i,
      /相似文章/i,
      /相关文章/i,
      /其他文章/i,
      /更多主题/i,
      /主题/i,
      // Japanese
      /全文を読む/i,
      /購読を購入/i,
      /有料雑誌/i,
      /既に購読者です/i,
      /購読が提供されました/i,
      /購読する/i,
      /続きを読む/i,
      /購読して/i,
      /続ける/i,
      /新しくて最高/i,
      /第一面/i,
      /おすすめ/i,
      /こちらも読む/i,
      /類似記事/i,
      /関連記事/i,
      /その他の記事/i,
      /トピックの詳細/i,
      /トピック/i,
      // Korean
      /전체\s+읽기/i,
      /구독\s+구매/i,
      /유료\s+잡지/i,
      /이미\s+구독자입니다/i,
      /구독\s+제공됨/i,
      /구독하기/i,
      /계속\s+읽기/i,
      /구독하여/i,
      /계속/i,
      /새로운\s+것과\s+최고/i,
      /첫\s+페이지/i,
      /추천/i,
      /또한\s+읽기/i,
      /유사한\s+기사/i,
      /관련\s+기사/i,
      /다른\s+기사/i,
      /주제에\s+대해\s+더/i,
      /주제/i
    ]
  };
  var PAYWALL_PATTERNS = {
    english: [
      "keep reading",
      "subscribe",
      "sign up",
      "try 30 days",
      "already have an account",
      "start free trial",
      "get access to print and digital",
      "subscribe for full access",
      "free articles this month",
      "subscribe for less than",
      "subscribe or log in to access",
      "connect to your subscription",
      "you've read one",
      "you've read your",
      "you've reached your free"
    ],
    russian: [
      "чтобы прочитать целиком",
      "купите подписку",
      "платный журнал",
      "я уже подписчик",
      "подписка предоставлена",
      "оформить подписку",
      "чтобы читать далее",
      "подпишитесь чтобы",
      "чтобы продолжить"
    ],
    ukrainian: [
      "щоб прочитати цілком",
      "купити підписку",
      "платний журнал",
      "я вже передплатник",
      "підписка надана",
      "оформити підписку",
      "щоб читати далі",
      "підпишіться щоб",
      "щоб продовжити"
    ],
    german: [
      "um weiterzulesen",
      "abonnement kaufen",
      "bezahltes magazin",
      "ich bin bereits abonnent",
      "abonnement bereitgestellt",
      "abonnement abschließen",
      "um weiter zu lesen",
      "abonnieren um",
      "um fortzufahren"
    ],
    french: [
      "pour lire en entier",
      "acheter un abonnement",
      "magazine payant",
      "je suis déjà abonné",
      "abonnement fourni",
      "s'abonner",
      "pour continuer à lire",
      "abonnez-vous pour",
      "pour continuer"
    ],
    spanish: [
      "para leer completo",
      "comprar suscripción",
      "revista de pago",
      "ya soy suscriptor",
      "suscripción proporcionada",
      "suscribirse",
      "para seguir leyendo",
      "suscríbete para",
      "para continuar"
    ],
    italian: [
      "per leggere completo",
      "acquista abbonamento",
      "rivista a pagamento",
      "sono già abbonato",
      "abbonamento fornito",
      "abbonarsi",
      "per continuare a leggere",
      "abbonati per",
      "per continuare"
    ],
    portuguese: [
      "para ler completo",
      "comprar assinatura",
      "revista paga",
      "já sou assinante",
      "assinatura fornecida",
      "assinar",
      "para continuar lendo",
      "assine para",
      "para continuar"
    ],
    chinese: [
      "阅读全文",
      "购买订阅",
      "付费杂志",
      "我已经是订阅者",
      "已提供订阅",
      "订阅",
      "继续阅读",
      "订阅以",
      "继续"
    ],
    japanese: [
      "全文を読む",
      "購読を購入",
      "有料雑誌",
      "既に購読者です",
      "購読が提供されました",
      "購読する",
      "続きを読む",
      "購読して",
      "続ける"
    ],
    korean: [
      "전체 읽기",
      "구독 구매",
      "유료 잡지",
      "이미 구독자입니다",
      "구독 제공됨",
      "구독하기",
      "계속 읽기",
      "구독하여",
      "계속"
    ]
  };
  var RELATED_ARTICLES_PATTERNS = {
    english: [
      "new and best",
      "first page",
      "recommend",
      "read also",
      "similar articles",
      "related articles",
      "other articles",
      "more on topic",
      "on topic"
    ],
    russian: [
      "новое и лучшее",
      "первая полоса",
      "рекомендуем",
      "читайте также",
      "похожие статьи",
      "связанные статьи",
      "другие статьи",
      "ещё по теме",
      "по теме"
    ],
    ukrainian: [
      "нове і краще",
      "перша смуга",
      "рекомендуємо",
      "читайте також",
      "схожі статті",
      "пов'язані статті",
      "інші статті",
      "ще за темою",
      "за темою"
    ],
    german: [
      "neu und besser",
      "erste seite",
      "empfehlen",
      "lesen sie auch",
      "ähnliche artikel",
      "verwandte artikel",
      "andere artikel",
      "mehr zum thema",
      "zum thema"
    ],
    french: [
      "nouveau et mieux",
      "première page",
      "recommandons",
      "lisez aussi",
      "articles similaires",
      "articles connexes",
      "autres articles",
      "plus sur le sujet",
      "sur le sujet"
    ],
    spanish: [
      "nuevo y mejor",
      "primera página",
      "recomendamos",
      "lee también",
      "artículos similares",
      "artículos relacionados",
      "otros artículos",
      "más sobre el tema",
      "sobre el tema"
    ],
    italian: [
      "nuovo e migliore",
      "prima pagina",
      "consigliamo",
      "leggi anche",
      "articoli simili",
      "articoli correlati",
      "altri articoli",
      "altro sull'argomento",
      "sull'argomento"
    ],
    portuguese: [
      "novo e melhor",
      "primeira página",
      "recomendamos",
      "leia também",
      "artigos similares",
      "artigos relacionados",
      "outros artigos",
      "mais sobre o tema",
      "sobre o tema"
    ],
    chinese: [
      "最新和最佳",
      "头版",
      "推荐",
      "也阅读",
      "相似文章",
      "相关文章",
      "其他文章",
      "更多主题",
      "主题"
    ],
    japanese: [
      "新しくて最高",
      "第一面",
      "おすすめ",
      "こちらも読む",
      "類似記事",
      "関連記事",
      "その他の記事",
      "トピックの詳細",
      "トピック"
    ],
    korean: [
      "새로운 것과 최고",
      "첫 페이지",
      "추천",
      "또한 읽기",
      "유사한 기사",
      "관련 기사",
      "다른 기사",
      "주제에 대해 더",
      "주제"
    ]
  };
  var COURSE_AD_PATTERNS = [
    "video + ux training",
    "get video",
    "video training",
    "video course",
    "measure ux & design impact",
    "money-back-guarantee",
    "money back guarantee",
    "get the video course",
    "get video + ux training",
    "use the code",
    "save 20%",
    "save 20% off"
  ];
  var EXCLUDED_CLASSES = [
    "nav",
    "navigation",
    "menu",
    "sidebar",
    "footer",
    "header",
    "ad",
    "advertisement",
    "ads",
    "sponsor",
    "sponsored",
    "advert",
    "comment",
    "comments",
    "disqus",
    "related",
    "related-posts",
    "related-articles",
    "related-articles__title",
    "recommended",
    "also-in",
    "social",
    "share",
    "share-buttons",
    "share-menu",
    "author-bio",
    "author-info",
    "about-author",
    "translation-notice",
    "translation-badge",
    "post-navigation",
    "post-nav",
    "prev",
    "next",
    "previous",
    "read-more",
    "readmore",
    "keep-reading",
    "subscribe",
    "paywall",
    "gate",
    "newsletter",
    "newsletter-signup",
    "subscribe-box",
    "you-might-also-like",
    "you-may-also-like",
    "more-in",
    "next-article",
    "previous-article",
    "article-nav",
    "comment-section",
    "comments-section",
    "view-comments",
    "add-comment",
    "book-cta",
    "course-cta",
    "product-cta",
    "course-ad",
    "product-ad",
    "book-cta__inverted",
    "book-cta__col",
    "component-share-buttons",
    "aria-font-adjusts",
    "font-adjust",
    // Patterns from node-unfluff not previously covered
    "byline",
    "dateline",
    "timestamp",
    "toolbar",
    "toolbox",
    "breadcrumb",
    "breadcrumbs",
    "tag-cloud",
    "tags",
    "tag-list",
    "widget",
    "widgets",
    "promo",
    "promotion",
    "promotional",
    "toc",
    "table-of-contents",
    "contents-nav",
    "modal",
    "popup",
    "overlay",
    "lightbox",
    "cookie",
    "gdpr",
    "consent",
    "tracking"
  ];
  var PAYWALL_CLASSES = [
    "freebie-message",
    "subscribe-text",
    "message--freebie",
    "subscribe-",
    "paywall",
    "subscription",
    "freebie",
    "article-limit",
    "access-message"
  ];
  var LOGO_PATTERNS = [
    "logo",
    "brand",
    "icon",
    "badge",
    "watermark",
    "sprite",
    "spacer",
    "blank",
    "clear",
    "pixel",
    "youtube",
    "facebook",
    "twitter",
    "instagram",
    "linkedin",
    "pinterest",
    "rss",
    "social-media",
    "social-icon",
    "share-icon",
    "share-button",
    "youtube-white-logo",
    "youtube-logo",
    "yt-logo",
    "facebook-logo",
    "twitter-logo",
    "instagram-logo",
    "arrow",
    "chevron",
    "bullet",
    "dot",
    "bg",
    "background",
    "shadow",
    "border",
    "divider",
    "separator",
    "spinner",
    "loader",
    "loading",
    "placeholder",
    "default",
    "avatar",
    "user",
    "profile",
    "gravatar"
  ];
  var TRACKING_PATTERNS = [
    "pixel",
    "tracking",
    "beacon",
    "analytics",
    "facebook.com/tr",
    "doubleclick",
    "googleads"
  ];
  var PLACEHOLDER_PATTERNS = [
    "placeholder",
    "spacer",
    "blank",
    "1x1",
    "pixel.gif"
  ];

  // scripts/extraction/extractor/reading-context.js
  var DECLARED_BODY = '[itemprop~="articleBody"],.instapaper_body';
  var EDITORIAL_CONTAINERS = 'article,[role~="article"],' + DECLARED_BODY;
  var DOCUMENT_CONTENTS = '[role~="doc-toc"],[id="toc" i],nav[data-toc],:is(nav,ol,ul,p)[class~="toc" i]';
  var HEADINGS = "h1,h2,h3,h4,h5,h6";
  var RELATED_HEADING = /^(?:related (?:articles|stories|(?:blog )?posts|topics)|recommended (?:articles|stories|posts)|(?:discover|explore) related topics|most (?:read|viewed)|you (?:may|might) also like|more on (?:this|the) topic|(?:articles from (?:our|this|your) site|from (?:our|this|your) site articles)|also in .+)$/i;
  var RELATED_TOPICS_HEADING = /^(?:(?:discover|explore) )?related topics$/i;
  var ARTICLE_NAVIGATION_LABEL = /^(?:next|previous) (?:article|post|story|entry)$/i;
  var FLAT_RECOMMENDATION_LABELS = 'p,h2,h3,h4,h5,h6,b,strong,span,div[class*="headline" i]';
  var normalizedLabel = (value) => (value || "").trim().replace(/\s+/g, " ").toLowerCase();
  var relatedLabels = new Set(Object.values(RELATED_ARTICLES_PATTERNS).flat().map(normalizedLabel));
  function isSemanticReadingScope(element) {
    return element.matches(EDITORIAL_CONTAINERS + ',main,[role~="main"]');
  }
  function ownHeadings(element) {
    return Array.from(element.querySelectorAll("h1")).filter((heading) => heading.closest(EDITORIAL_CONTAINERS) === element && !heading.closest(INTERFACE_REGIONS));
  }
  function isDocumentHeadline(heading) {
    if (!heading || heading.closest(INTERFACE_REGIONS)) return false;
    const doc = heading.ownerDocument;
    const label = normalizedLabel(readArticleMetadataText(heading));
    const titles = [doc.title, doc.querySelector('meta[property="og:title"]')?.getAttribute("content")].map(normalizedLabel);
    return !!label && titles.some((title) => title === label || [" | ", " — ", " – ", " - "].some((separator) => title.startsWith(label + separator)));
  }
  function isEditorialOwner(element) {
    if (!element?.matches(EDITORIAL_CONTAINERS) || element.closest(INTERFACE_REGIONS)) return false;
    if (element.matches(DECLARED_BODY)) return true;
    const doc = element.ownerDocument;
    const headings = ownHeadings(element);
    if (headings.some(isDocumentHeadline)) return true;
    if (!headings.length && Array.from(element.querySelectorAll("h2,h3,h4,h5,h6")).some((heading) => heading.closest(EDITORIAL_CONTAINERS) === element && isDocumentHeadline(heading))) return true;
    if (headings.length !== 1 || !normalizedLabel(headings[0].textContent) || doc.querySelector('meta[property="og:type"]')?.getAttribute("content")?.toLowerCase() !== "article") return false;
    return !Array.from(doc.querySelectorAll('article,[role~="article"]')).some((other) => other !== element && ownHeadings(other).some((heading) => normalizedLabel(heading.textContent)));
  }
  function isNewsletterEdition(element) {
    if (!element?.matches('.newsletter:is(.main,main,article,[role~="main"],[role~="article"])') || element.closest(INTERFACE_REGIONS + ',aside,form,[role~="complementary"],[hidden],[inert]')) return false;
    const previous = element.previousElementSibling;
    const masthead = previous?.matches("a[href]") && !previous.textContent.trim() ? previous.previousElementSibling : previous;
    const headline = masthead?.matches("h1") ? masthead : masthead?.querySelector("h1");
    if (!isDocumentHeadline(headline) && !Array.from(element.querySelectorAll("h1")).some(isDocumentHeadline)) return false;
    let readingSections = 0;
    for (const section of element.children) {
      if (!section.matches("section,div") || !section.querySelector("h2,h3,h4,h5,h6") || section.querySelector('form,input[type="email"]')) continue;
      const prose = Array.from(section.querySelectorAll("p,li")).filter((node) => !node.closest(INTERFACE_REGIONS + ",aside,form,a[href],[hidden],[inert]") && normalizedLabel(node.textContent).length >= 50);
      if (prose.length >= 2 && ++readingSections >= 2) return true;
    }
    return false;
  }
  function imageAssetDestination(link) {
    try {
      const url = new URL(link.getAttribute("href"), link.ownerDocument.baseURI);
      return /^https?:$/.test(url.protocol) && !url.username && !url.password && /\.(?:avif|gif|jpe?g|png|svg|tiff?|webp)$/i.test(url.pathname) ? url : null;
    } catch {
      return null;
    }
  }
  function isImageRendition(image, destination) {
    const fileStem = (url) => url.pathname.split("/").pop().replace(/\.[^.]+$/, "");
    const destinationStem = fileStem(destination);
    for (const attribute of ["src", "data-src", "data-full-src", "data-original"]) {
      const source = image.getAttribute(attribute);
      if (!source) continue;
      try {
        const url = new URL(source, image.ownerDocument.baseURI);
        if (url.origin !== destination.origin) continue;
        const stem = fileStem(url);
        if (stem === destinationStem || stem.startsWith(destinationStem + "_") || stem.startsWith(destinationStem + "-")) return true;
      } catch {
      }
    }
    return false;
  }
  function findImagePreviewLink(image) {
    if (!image.matches("img")) return null;
    const link = image.closest("a[href]");
    if (!link || link.textContent?.trim() || link.querySelectorAll("img").length !== 1) return null;
    const destination = imageAssetDestination(link);
    if (destination && isImageRendition(image, destination)) return link;
    return null;
  }
  function findImagePreviewCaption(link) {
    const next = link.nextElementSibling;
    const title = normalizedLabel(link.getAttribute("title"));
    if (!next?.matches("div,p,figcaption") || next.querySelector("img,form,button,figure,iframe")) return null;
    const text = normalizedLabel(next.textContent);
    const labels = [next.id, ...next.classList];
    const caption = next.matches("figcaption") || labels.some((label) => /(?:^|[-_])caption(?:$|[-_])/i.test(label));
    return text && (caption || title && text.startsWith(title)) ? next : null;
  }
  function ownsZoomImage(control, image) {
    if (!image?.matches("img") || image.closest("figcaption,form,aside," + INTERFACE_REGIONS) || !control?.matches('button,[role~="button"]') || control.querySelectorAll("img").length !== 1 || control.querySelector('input,select,textarea,button,[role~="button"]')) return false;
    const figure = image.closest("figure");
    if (!figure || !(figure.contains(control) || control.contains(figure))) return false;
    const hints = [
      control.className,
      control.getAttribute("aria-label"),
      control.getAttribute("title"),
      ...control.getAttributeNames().filter((name) => name.startsWith("data-"))
    ].join(" ");
    return /(?:^|[\s_-])(?:lightbox|zoom|enlarge|magnify|fullscreen|full[- ]size|open[- ]modal|modal[- ]trigger)(?:$|[\s_-])/i.test(hints);
  }
  function isEditorialLayoutLabel(region, source, role) {
    if (role === "toc" && region.matches(".toc-exclude,.exclude-from-toc,.no-toc") && !region.matches(DOCUMENT_CONTENTS) && !region.closest(INTERFACE_REGIONS) && region.querySelector("p,blockquote,pre,table")) return true;
    if (role === "lightbox" && region.matches("figure") && source.closest("figure") === region && !region.closest(INTERFACE_REGIONS + ',form,[inert],[hidden],[aria-hidden="true"]') && region.querySelector(":scope > img,:scope > picture > img") && region.querySelector(':scope > button[class*="lightbox" i],:scope > button[aria-haspopup="dialog"]')) return true;
    if ((role === "modal" || role === "lightbox" || role === "button") && source.matches("img,figure")) {
      const image = source.matches("img") ? source : source.querySelector("img");
      if (ownsZoomImage(image?.closest('button,[role~="button"]'), image)) return true;
    }
    if (role === "newsletter" && isNewsletterEdition(region)) return true;
    if (role === "header" && region.matches("table") && !region.closest(INTERFACE_REGIONS + ",header") && Array.from(region.querySelectorAll("th")).some((cell) => cell.closest("table") === region)) {
      const labels = [region.id, ...region.classList].filter((name) => /(?:^|[-_])header(?:$|[-_])/i.test(name));
      if (labels.length && labels.every((name) => /^(?:(?:has|uses|supports)[-_])?(?:sticky|fixed|pinned)[-_]headers?$/i.test(name))) {
        return true;
      }
    }
    if (role === "lightbox" && region.matches("img") && !region.closest(INTERFACE_REGIONS)) {
      const figure = region.closest("figure");
      const labels = [region.id, ...region.classList].filter((name) => /(?:^|[-_])lightbox(?:$|[-_])/i.test(name));
      if (figure && labels.length && labels.every((name) => /^(?:lightbox[-_](?:image|photo|trigger)|(?:image|photo)[-_]lightbox)$/i.test(name)) && (region.getAttribute("alt")?.trim() || figure.querySelector("figcaption")?.textContent?.trim())) return true;
    }
    if ((role === "popup" || role === "lightbox") && !region.closest(INTERFACE_REGIONS + ",[hidden],[inert],form")) {
      if (source.matches("img") && region.contains(source) && !region.querySelector("button,input") && source.closest('article,main,[role~="article"]')) {
        const link = source.closest("a[href]");
        const original = link && imageAssetDestination(link);
        if (original && source.getAttribute("alt")?.trim() && isImageRendition(source, original) && Array.from(region.querySelectorAll("img")).every((img) => link.contains(img) && isImageRendition(img, original))) return true;
      }
      const preview = findImagePreviewLink(source);
      const caption = preview && findImagePreviewCaption(preview);
      if (preview && (region === source || region === preview || region.contains(preview) && region.querySelectorAll("img").length === 1 && !region.querySelector('button,input,form,[role~="button"]') && (caption && region.contains(caption) || !!preview.closest("figure")))) return true;
    }
    if (role === "comment" || role === "comments") {
      const labels = [region.id, ...region.classList].filter((name) => /(?:^|[-_])comments?(?:$|[-_])/i.test(name));
      return labels.length > 0 && labels.every((name) => /^(?:(?:has|with|without)[-_]comments?|comments?[-_](?:enabled|disabled|available))$/i.test(name)) && !region.closest(INTERFACE_REGIONS + ',aside,[role~="complementary"]') && Array.from(region.querySelectorAll("h1")).some(isDocumentHeadline);
    }
    if (role === "toc") {
      const labels = [region.id, ...region.classList].filter((name) => /(?:^|[-_])toc(?:$|[-_])/i.test(name));
      return isSemanticReadingScope(region) && !region.closest(INTERFACE_REGIONS) && !region.matches(DOCUMENT_CONTENTS) && Boolean(region.querySelector("p,pre,blockquote,table")) && labels.length > 0 && labels.every((name) => /^(?:[a-z0-9]+[-_])*(?:has|with|without)[-_]toc(?:[-_]layout)?$/i.test(name));
    }
    if (role === "modal") {
      const scope = region.closest('main,[role~="main"],article,[role~="article"]');
      const isTargetHook = region.classList.contains("modal__target") && [region.id, ...region.classList].filter((name) => /(?:^|[_-])modal(?:$|[_-])/i.test(name)).every((name) => name === "modal__target");
      if (isTargetHook && scope && !region.closest(INTERFACE_REGIONS + ',[hidden],[inert],[aria-hidden="true"],form,aside') && Array.from(scope.querySelectorAll("h1")).some(isDocumentHeadline) && region.querySelectorAll("p").length >= 2) return true;
      if (!isSemanticReadingScope(region) || region.closest(INTERFACE_REGIONS)) return false;
    } else if (role !== "newsletter" && role !== "sidebar" && role !== "header") return false;
    if (region.matches('aside,[role~="complementary"],[role~="banner"]')) return false;
    if (role === "header" && region.closest('main,[role~="main"],article,[role~="article"]') && Array.from(region.querySelectorAll("h1")).some(isDocumentHeadline)) {
      return true;
    }
    if (region.matches("header")) return false;
    if (region.id.toLowerCase() === role || Array.from(region.classList).some((name) => name.toLowerCase() === role)) return false;
    if (role === "sidebar") {
      const labels = [region.id, ...Array.from(region.classList)].filter((name) => /(?:^|[-_])sidebar(?:$|[-_])/i.test(name));
      if (labels.length && labels.every((name) => /^(?:has|no|non|with|without)[-_]sidebar(?:[-_](?:content|layout|body|main))?$/i.test(name))) return true;
    }
    if (role === "modal") {
      const modalLabel = /(?:^|[_-])modal(?:$|[_-])/i;
      const hooks = Array.from(region.classList).filter((name) => modalLabel.test(name));
      if (!modalLabel.test(region.id) && hooks.length && hooks.every((name) => /^js-/i.test(name))) return true;
    }
    const owner = source.closest(EDITORIAL_CONTAINERS);
    return isEditorialOwner(owner) && (region === owner || role !== "newsletter" && region.contains(owner));
  }
  function isReferencedReadingAside(element, roots, tocRoots = []) {
    if (!element.matches('aside[id],[role~="complementary"][id]')) return false;
    const heading = element.querySelector("h2,h3,h4,h5,h6");
    const label = normalizedLabel(heading?.textContent);
    if (!label || !element.querySelector("p,blockquote,ul,ol,figure,table")) return false;
    const articleRoots = roots.filter((root) => !root.matches("body,html"));
    if (!articleRoots.some((root) => root.contains(element))) return false;
    return [...articleRoots, ...tocRoots].some((root) => Array.from(root.querySelectorAll('a[href*="#"]')).some((link) => !element.contains(link) && normalizedLabel(link.textContent) === label && getDocumentFragmentTarget(link) === element));
  }
  function isReadingOwned(element, roots = []) {
    return (roots || []).some((root) => root.contains(element));
  }
  function readDeclaredContents(root, sections = [root]) {
    const candidates = DOCUMENT_CONTENTS + ",div.contents,section.contents,.table-of-content,.table-of-contents";
    const groups = [];
    for (const contents of root.querySelectorAll(candidates)) {
      if (!contents.matches(DOCUMENT_CONTENTS + ",.table-of-content,.table-of-contents") && !/^(?:table of )?contents$/i.test(contents.firstElementChild?.textContent.trim() || "")) continue;
      const links = Array.from(contents.querySelectorAll("a[href]"));
      const headings = links.map((link) => {
        const target = getDocumentFragmentTarget(link);
        const heading = target?.closest(HEADINGS) || target?.firstElementChild;
        const title = (text) => normalizedLabel(text).replace(/[?!.:]+$/, "");
        return heading?.matches(HEADINGS) && sections.some((section) => section.contains(heading)) && !contents.contains(heading) && title(link.textContent) === title(heading.textContent) ? heading : null;
      });
      if (new Set(headings.filter(Boolean)).size >= 2) groups.push({ contents, headings });
    }
    return groups;
  }
  function findContentsHeadings(root) {
    return [...new Set(readDeclaredContents(root).flatMap((group) => group.headings).filter(Boolean))];
  }
  function findSourceContents(root, sections = [root]) {
    const groups = readDeclaredContents(root, sections);
    if (!groups.length) return [];
    const narrativeTargets = sections.flatMap((section) => Array.from(section.querySelectorAll('p a[href*="#"],blockquote a[href*="#"]'), getDocumentFragmentTarget));
    const regions = [];
    for (const { contents, headings } of groups) {
      if (headings.includes(null) || contents.closest('blockquote,pre,figure,[role~="doc-bibliography"],[role~="doc-endnotes"]') || contents.querySelector("p,figure,table,pre,blockquote,math,form,video,audio") || narrativeTargets.some((target) => target && contents.contains(target))) continue;
      const walker = contents.ownerDocument.createTreeWalker(contents, contents.ownerDocument.defaultView.NodeFilter.SHOW_TEXT);
      let navigationOnly = true;
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!/[\p{L}\p{N}]/u.test(node.textContent || "")) continue;
        if (node.parentElement?.closest("a[href]," + HEADINGS + ",script,style,template,button")) continue;
        if (contents.matches(".table-of-content,.table-of-contents") && /^(?:table of )?contents$/i.test(node.textContent.trim())) continue;
        navigationOnly = false;
        break;
      }
      if (navigationOnly) regions.push(contents);
    }
    return regions;
  }
  function ownTextLength(block) {
    const text = block.tagName === "P" ? block.textContent : Array.from(block.childNodes).map((node) => node.nodeType === 3 || node.nodeType === 1 && node.matches("a,b,strong,i,em,span") ? node.textContent : "").join("");
    return text.trim().length;
  }
  function linkedArticlePreview(element) {
    if (!element.matches('article,[role~="article"]') || isEditorialOwner(element) || element.querySelector('article,[role~="article"],table,pre,blockquote,math')) return null;
    const doc = element.ownerDocument;
    const body = Array.from(element.querySelectorAll("p")).filter((node) => !node.closest("figcaption,header,footer") && normalizedLabel(node.textContent).length >= 60);
    if (Array.from(element.querySelectorAll("div")).filter((node) => ownTextLength(node) >= 60).length >= 3) return null;
    if (body.length > 1 || body.some((node) => normalizedLabel(node.textContent).length >= 260)) return null;
    const actions = Array.from(element.querySelectorAll("a[href]")).filter((link) => !link.closest("nav,figcaption,p") && !!normalizedLabel(link.textContent));
    const title = element.querySelector(HEADINGS);
    const tail = actions.at(-1);
    const action = actions.find((link) => link.matches('[rel~="bookmark"]') || title?.contains(link) || title && link.contains(title)) || (actions.length === 1 || tail && title && title.compareDocumentPosition(tail) & title.DOCUMENT_POSITION_FOLLOWING ? tail : null);
    if (!action) return null;
    try {
      const url = new URL(action.getAttribute("href"), doc.baseURI);
      const page = new URL(doc.URL);
      return /^https?:$/.test(url.protocol) && (url.origin !== page.origin || url.pathname !== page.pathname) ? url.href : null;
    } catch {
      return null;
    }
  }
  function findLinkedArticleCards(root, linkedPage, containsLinkedTarget) {
    const regions = [];
    const independentContent = 'p,article,main,h1,figure,table,pre,blockquote,math,video,audio,[role~="doc-bibliography"],[role~="doc-endnotes"]';
    for (const panel of root.querySelectorAll('[data-print-layout="hide" i]')) {
      if (panel.closest("p,blockquote,pre,figcaption,table") || panel.querySelector(independentContent) || containsLinkedTarget(panel)) continue;
      const links = Array.from(panel.querySelectorAll("a[href]"));
      if (links.length !== 1 || !linkedPage(links[0]) || !links[0].querySelector("img,picture")) continue;
      const label = normalizedLabel(panel.textContent);
      if (label.length > 9 && label.length <= 280 && label.endsWith("read more") && Array.from(links[0].querySelectorAll("span,div,small,strong")).some((node) => normalizedLabel(node.textContent) === "read more")) {
        regions.push(panel);
      }
    }
    for (const aside of root.querySelectorAll('aside,[role~="complementary"]')) {
      if (containsLinkedTarget(aside) || aside.querySelector(independentContent) || !aside.querySelector('button,[role~="button"],a[rel~="bookmark"]')) continue;
      const headings = aside.querySelectorAll(HEADINGS);
      if (headings.length !== 1) continue;
      const target = linkedPage(headings[0]);
      const images = Array.from(aside.querySelectorAll("img"));
      if (target && images.length > 0 && images.every((image) => linkedPage(image) === target)) regions.push(aside);
    }
    for (const heading of root.querySelectorAll(HEADINGS)) {
      if (!ARTICLE_NAVIGATION_LABEL.test(normalizedLabel(heading.textContent)) || heading.closest('blockquote,pre,figure,[role~="doc-bibliography"],[role~="doc-endnotes"]')) continue;
      for (let region = heading.parentElement; region && region !== root; region = region.parentElement) {
        if (containsLinkedTarget(region) || region.querySelector(independentContent)) break;
        const headings = Array.from(region.querySelectorAll(HEADINGS));
        const links = Array.from(region.querySelectorAll("a[href]"));
        if (headings[0] !== heading || headings.length > 2 || normalizedLabel(region.textContent).length > 280) break;
        if (!links.length) continue;
        const destinations = new Set(links.map(linkedPage));
        const followsSequence = links.some((link) => link.matches('[rel~="next"],[rel~="prev"]'));
        if (destinations.size === 1 && !destinations.has(null) && !followsSequence && region.querySelector("img,picture")) regions.push(region);
        break;
      }
    }
    return regions;
  }
  var ACCESSORY_EXCLUSIONS = 'figure,pre,blockquote,table,math,[role~="doc-bibliography"],[role~="doc-endnotes"],[role~="doc-toc"]';
  var CARD_CLASS = /(?:^|[-_/])(?:cards?|teaser|preview)(?:$|[-_/])/i;
  var ACTION_PANEL_CLASS = /(?:^|[-_])(?:cta|call[-_]to[-_]action|next[-_]steps)(?:$|[-_])/i;
  var BUTTON_CLASS = /(?:^|[-_])(?:btn|button)(?:$|[-_])/i;
  var PUBLISHER_ACTION_PATH = /(?:^|\/)(?:account|contact|feedback|log[-_]?in|register|sign[-_]?(?:in|up)|subscribe|subscription|newsletter|donate)(?:\/|$)/i;
  var PUBLISHER_ACTION_COPY = /\b(?:contact (?:us|the (?:editor|publisher))|get in touch with the publisher|send (?:us )?feedback|sign (?:in|up)|log in|subscribe|join our newsletter|donate)\b/i;
  var hasClass = (element, pattern) => Array.from(element.classList).some((name) => pattern.test(name));
  function findReplicatedCarouselSlides(root) {
    const carouselSelector = '[aria-roledescription="carousel" i],[class*="carousel" i]';
    const originalSelector = '[role~="tabpanel"][id]:not([id=""])';
    const groups = new Set(Array.from(root.querySelectorAll(originalSelector), (slide) => slide.parentElement));
    const copies = [];
    const sourceAttributes = ["src", "srcset", "data-src", "data-srcset", "data-lazy", "data-lazy-src", "data-original", "data-full-src"];
    const signature = (slide) => {
      const media = Array.from(slide.querySelectorAll("picture source,img"));
      const sources = media.map((element) => sourceAttributes.map((name) => element.getAttribute(name)));
      const caption = normalizedLabel(slide.textContent);
      if (!caption || !sources.some((values) => values.some(Boolean))) return null;
      const presentation = media.map((element) => [
        element.localName,
        element.getAttribute("alt"),
        element.getAttribute("media"),
        element.getAttribute("type"),
        element.getAttribute("sizes")
      ]);
      const links = Array.from(slide.querySelectorAll("a[href]"), (link) => link.getAttribute("href"));
      return JSON.stringify([sources, presentation, caption, links]);
    };
    for (const group of groups) {
      const carousel = group?.closest(carouselSelector);
      if (!carousel || !root.contains(carousel) || !(carousel.matches('[aria-roledescription="carousel" i]') || hasClass(carousel, /(?:^|[-_])carousel(?:$|[-_])/i))) continue;
      const slides = Array.from(group.children);
      const originals = slides.filter((slide) => slide.matches(originalSelector));
      if (originals.length < 2) continue;
      const originalSignatures = new Set(originals.map(signature).filter(Boolean));
      for (const slide of slides) {
        if (slide.matches('[id]:not([id=""])') || slide.querySelector('[id]:not([id=""]),a[name]:not([name=""])')) continue;
        if (slide.getAttribute("aria-hidden") !== "true" && !hasClass(slide, /(?:^|[-_])(?:cloned?|duplicate)(?:$|[-_])/i)) continue;
        if (originalSignatures.has(signature(slide))) copies.push(slide);
      }
    }
    return copies;
  }
  function findRankedStoryLists(root, linkedPage, containsLinkedTarget) {
    return Array.from(root.querySelectorAll(':is(aside,[role~="complementary"]) ol[class]')).filter((list) => {
      if (!hasClass(list, /(?:^|[-_])(?:rank(?:ed|ing)?(?:[-_]?list)?|most[-_]read|trending|popular)(?:$|[-_])/i) || list.closest(ACCESSORY_EXCLUSIONS) || containsLinkedTarget(list)) return false;
      const aside = list.closest('aside,[role~="complementary"]');
      if (!Array.from(aside.parentElement.children).some((sibling) => sibling !== aside && !sibling.matches(INTERFACE_REGIONS) && sibling.querySelectorAll("p").length >= 2)) return false;
      const rows = Array.from(list.children);
      if (rows.length < 3) return false;
      const destinations = /* @__PURE__ */ new Set();
      for (const row of rows) {
        const link = row.firstElementChild;
        if (!row.matches("li") || row.children.length !== 1 || !link.matches("a[href]") || !link.querySelector("img,picture") || !normalizedLabel(link.textContent) || !containsOnlyCardText(row, null, [link])) return false;
        const destination = linkedPage(link);
        if (!destination || imageAssetDestination(link) || getDocumentFragmentTarget(link)) return false;
        destinations.add(destination);
      }
      return destinations.size === rows.length;
    });
  }
  function findIllustratedCardGroups(root, linkedPage, containsLinkedTarget) {
    const groups = /* @__PURE__ */ new Set();
    const cardsByParent = /* @__PURE__ */ new Map();
    const splitLinkCards = /* @__PURE__ */ new Set();
    for (const link of root.querySelectorAll("a[href]:has(img,picture)")) {
      const destination = linkedPage(link);
      if (link.closest(ACCESSORY_EXCLUSIONS) || link.matches('[rel~="next"],[rel~="prev"]') || imageAssetDestination(link) || !destination && link.getAttribute("href")?.trim() !== "#") continue;
      let card = link;
      if (!normalizedLabel(link.textContent) || !link.querySelector("p,h2,h3,h4,h5,h6")) {
        const owner = link.parentElement;
        if (!hasClass(owner, CARD_CLASS)) continue;
        const actions = Array.from(owner.querySelectorAll("a[href]"));
        if (!destination || actions.length !== 2 || !actions.some((action) => action !== link && normalizedLabel(action.textContent) && linkedPage(action) === destination)) continue;
        card = owner;
        splitLinkCards.add(card);
      }
      const wrapper = card.parentElement;
      const parent = wrapper.children.length === 1 && hasClass(wrapper, CARD_CLASS) ? wrapper.parentElement : wrapper;
      if (!parent || parent === root || !root.contains(parent)) continue;
      const cards = cardsByParent.get(parent) || [];
      cards.push(card);
      cardsByParent.set(parent, cards);
    }
    for (const [parent, cards] of cardsByParent) {
      if (cards.length < 2 || containsLinkedTarget(parent)) continue;
      const container = parent.parentElement;
      const header = parent.previousElementSibling;
      const outsideHeading = container !== root && container.children.length === 2 && container.firstElementChild === header && !header?.querySelector("h1,p,img,article," + ACCESSORY_EXCLUSIONS) && header?.querySelectorAll("a[href]").length <= 1 && !containsLinkedTarget(container) ? header.querySelector(HEADINGS) : null;
      const headings = Array.from(parent.querySelectorAll(HEADINGS)).filter((heading2) => !cards.some((card) => card.contains(heading2)));
      const heading = headings.length === 1 ? headings[0] : headings.length === 0 ? outsideHeading : null;
      const label = normalizedLabel(heading?.textContent).replace(/[:：]$/, "");
      const publisherIndex = heading === outsideHeading && /^elsewhere (?:in|on|from)\b/i.test(label) && header.querySelector("a[href]");
      const relatedTopics = RELATED_TOPICS_HEADING.test(label);
      const destinations = new Set(cards.map(linkedPage));
      const placeholderTopics = relatedTopics && destinations.size === 1 && destinations.has(null) && cards.every((card) => card.matches("a[href]") && card.getAttribute("href")?.trim() === "#") && new Set(cards.map((card) => normalizedLabel(card.textContent))).size === cards.length;
      destinations.delete(null);
      if (!RELATED_HEADING.test(label) && !relatedLabels.has(label) && !publisherIndex || destinations.size < 2 && !placeholderTopics || Array.from(parent.querySelectorAll(ACCESSORY_EXCLUSIONS)).some((element) => !relatedTopics || !element.matches("figure") || element.querySelector("figcaption") || !cards.some((card) => card.contains(element))) || !containsOnlyCardText(parent, heading, cards)) continue;
      if (!cards.some((card) => splitLinkCards.has(card)) && !hasClass(parent, CARD_CLASS) && !cards.every((card) => hasClass(card, CARD_CLASS) || hasClass(card.parentElement, CARD_CLASS) || Array.from(card.children).some((child) => hasClass(child, CARD_CLASS)))) continue;
      groups.add(heading === outsideHeading ? container : parent);
    }
    return [...groups];
  }
  function findOverlayCardPanel(label, root, linkedPage, containsLinkedTarget) {
    const titles = 'h2,h3,h4,h5,h6,a[rel~="bookmark"],a[class~="title"]';
    for (let panel = label.parentElement; panel && panel !== root; panel = panel.parentElement) {
      if (panel.querySelector("h1,form,article,main," + ACCESSORY_EXCLUSIONS) || containsLinkedTarget(panel)) return null;
      const headings = Array.from(panel.querySelectorAll(titles)).filter((heading) => heading !== label && !(heading.matches("a") && heading.parentElement.closest(HEADINGS)));
      if (headings.length < 2) continue;
      const destinations = /* @__PURE__ */ new Set();
      const cards = [];
      for (const heading of headings) {
        const link = heading.closest("a[href]") || heading.querySelector("a[href]");
        const destination = link && linkedPage(link);
        if (!destination || imageAssetDestination(link) || link.matches('[rel~="next"],[rel~="prev"]')) return null;
        for (let card = heading.parentElement; card !== panel; card = card.parentElement) {
          if (headings.filter((title) => card.contains(title)).length !== 1 || card.contains(label)) break;
          if (card.querySelector("img,picture") && Array.from(card.querySelectorAll("a[href]")).some((action) => action !== link && !normalizedLabel(action.textContent) && linkedPage(action) === destination)) {
            cards.push(card);
            destinations.add(destination);
            break;
          }
        }
      }
      if (cards.length !== headings.length || destinations.size < 2) continue;
      if (Array.from(panel.querySelectorAll("img,picture,video,iframe,svg")).some((media) => {
        if (cards.some((card) => card.contains(media)) || media.closest('button,[role="button"]')) return false;
        return !(media.matches("svg[width][height]:not([aria-label],[aria-labelledby])") && !media.querySelector("title,desc,text") && ["width", "height"].every((name) => /^(?:[1-9]|[12][0-9]|3[0-2])(?:px)?$/.test(media.getAttribute(name) || "")));
      })) continue;
      if (containsOnlyCardText(panel, label, cards, null, null, true)) return panel;
    }
    return null;
  }
  function findActionPanels(root, linkedPage, containsLinkedTarget) {
    return Array.from(root.querySelectorAll('div[class*="cta"],section[class*="cta"],div[class*="next-steps"],section[class*="next-steps"],[class*="call-to-action"]')).filter((panel) => {
      if (!hasClass(panel, ACTION_PANEL_CLASS) || panel.closest(ACCESSORY_EXCLUSIONS) || panel.querySelector("article,main,h1,img,picture,video," + ACCESSORY_EXCLUSIONS) || containsLinkedTarget(panel)) return false;
      const links = Array.from(panel.querySelectorAll("a[href]"));
      if (links.length < 1 || links.length > 3 || !links.every((link) => {
        if (link.closest("p") || !(link.matches('[role~="button"]') || hasClass(link, BUTTON_CLASS))) return false;
        const destination = linkedPage(link);
        return !!destination && PUBLISHER_ACTION_PATH.test(new URL(destination).pathname);
      })) return false;
      const headings = panel.querySelectorAll(HEADINGS);
      const descriptions = Array.from(panel.querySelectorAll("p"));
      const text = normalizedLabel(panel.textContent);
      return headings.length === 1 && descriptions.length <= 2 && descriptions.every((paragraph) => normalizedLabel(paragraph.textContent).length <= 260) && text.length <= 650 && PUBLISHER_ACTION_COPY.test(text);
    });
  }
  function findRecommendationRegions(root) {
    const linkedTargets = new Set(Array.from(root.querySelectorAll('a[href*="#"]'), getDocumentFragmentTarget));
    for (const heading of findContentsHeadings(root)) linkedTargets.add(heading);
    const containsLinkedTarget = (region) => Array.from(linkedTargets).some((target) => target && region.contains(target));
    const page = new URL(root.ownerDocument.URL);
    page.hash = "";
    function linkedPage(element) {
      const link = element.closest("a[href]") || element.querySelector("a[href]");
      if (!link) return null;
      try {
        const url = new URL(link.getAttribute("href"), root.ownerDocument.baseURI);
        url.hash = "";
        return /^https?:$/.test(url.protocol) && url.href !== page.href ? url.href : null;
      } catch {
        return null;
      }
    }
    const regions = [
      ...findLinkedArticleCards(root, linkedPage, containsLinkedTarget),
      ...findIllustratedCardGroups(root, linkedPage, containsLinkedTarget),
      ...findRankedStoryLists(root, linkedPage, containsLinkedTarget),
      ...findActionPanels(root, linkedPage, containsLinkedTarget)
    ];
    for (const aside of root.querySelectorAll('aside,[role~="complementary"]')) {
      if (aside.closest(ACCESSORY_EXCLUSIONS) || containsLinkedTarget(aside)) continue;
      if (aside.matches("[data-nosnippet]") && aside.querySelector("a[href] img") && !aside.querySelector("p,article,main,figure,table,form")) {
        const label2 = Array.from(aside.querySelectorAll("h2,h3,h4,h5,h6,span,div")).find((node) => !node.closest("a[href]") && /^(?:read more|you (?:may|might) (?:also )?like|latest in .+)$/i.test(normalizedLabel(node.textContent)));
        if (label2 && isLinkCollection(aside, linkedPage, label2)) {
          regions.push(aside);
          continue;
        }
      }
      if (aside.children.length !== 2) continue;
      const [heading, list] = Array.from(aside.children);
      if (!heading.matches(HEADINGS) || heading.tagName === "H1" || !list.matches("ul,ol")) continue;
      const label = normalizedLabel(heading.textContent).replace(/[:：]$/, "");
      if (!RELATED_HEADING.test(label) && !relatedLabels.has(label) && !/^(?:more information|más información)$/i.test(label)) continue;
      if (isLinkCollection(aside, linkedPage, heading)) regions.push(aside);
    }
    for (const panel of root.querySelectorAll('[class*="related"],[class*="recommend"],[class*="suggest"]')) {
      if (panel.children.length !== 2 || panel.closest('blockquote,pre,figure,[role~="doc-bibliography"],[role~="doc-endnotes"]') || Array.from(linkedTargets).some((target) => target && panel.contains(target))) continue;
      const [label, card] = Array.from(panel.children);
      const labelText = normalizedLabel(label.textContent).replace(/[:：]$/, "");
      if (label.querySelector("a[href],img") || !labelText || labelText.length > 80 || !card.matches("a[href]") || !card.querySelector("img,picture,svg,h2,h3,h4,h5,h6") && !relatedLabels.has(labelText) || !linkedPage(card)) continue;
      if (containsOnlyCardText(panel, label, [card])) regions.push(panel);
    }
    for (const action of root.querySelectorAll('a.btn[href],a.button[href],a[role~="button"][href]')) {
      const componentLabel = /(?:^|-)\b(?:promo(?:tion)?|call[-_]to[-_]action|vacancy|cta)(?:$|[-_])/i;
      const panelSelector = ':is(div,section,aside):is([class*="promo"],[class*="call-to-action"],[class*="vacancy"],[class*="cta"]):has(> :first-child:is(h2,h3,h4,h5,h6))';
      const panel = action.closest(panelSelector);
      if (!panel || !root.contains(panel) || panel === root || !linkedPage(action) || !Array.from(panel.classList).some((name) => componentLabel.test(name)) || panel.closest('figure,blockquote,pre,[role~="doc-bibliography"]') || Array.from(linkedTargets).some((target) => target && panel.contains(target))) continue;
      const heading = panel.firstElementChild;
      const descriptions = Array.from(panel.querySelectorAll("p"));
      if (!heading?.matches("h2,h3,h4,h5,h6") || descriptions.length !== 1 || normalizedLabel(descriptions[0].textContent).length > 260 || panel.querySelectorAll("a[href]").length !== 1 || panel.querySelector("article,pre,figure,table,ol,ul,blockquote,math")) continue;
      if (containsOnlyCardText(panel, heading, [action], null, descriptions[0])) regions.push(panel);
    }
    for (const label of Array.from(root.querySelectorAll(HEADINGS))) {
      if (label.tagName === "H1" || !RELATED_HEADING.test(normalizedLabel(label.textContent)) || linkedTargets.has(label) || label.closest("pre,blockquote,figcaption,a")) continue;
      for (let region = label.parentElement; region && region !== root; region = region.parentElement) {
        if (linkedTargets.has(region) || region.querySelector('table,pre,blockquote,math,[role~="doc-bibliography"],[role~="doc-endnotes"]')) break;
        const headings = Array.from(region.querySelectorAll(HEADINGS));
        if (headings[0] !== label) break;
        const cards = headings.slice(1);
        const destinations = cards.map(linkedPage);
        if (destinations.includes(null) || cards.some((heading) => linkedTargets.has(heading))) break;
        if (new Set(destinations).size < 2) continue;
        if (containsOnlyCardText(region, label, cards)) regions.push(region);
        break;
      }
    }
    const previews = Array.from(root.querySelectorAll('article,[role~="article"]'), (element) => ({ element, href: linkedArticlePreview(element) })).filter(({ element, href }) => href && !Array.from(linkedTargets).some((target) => target && element.contains(target)));
    const previewOwners = new Set(previews.map(({ element }) => element));
    for (const { element } of previews) {
      let collection = null;
      for (let region = element.parentElement; region && region !== root; region = region.parentElement) {
        if (linkedTargets.has(region)) break;
        const cards = previews.filter((card) => region.contains(card.element));
        if (new Set(cards.map((card) => card.href)).size < 2) continue;
        const labels = Array.from(region.querySelectorAll(HEADINGS)).filter((node) => !cards.some((card) => card.element.contains(node)));
        if (labels.length > 1 || labels.some((node) => node.tagName === "H1" || linkedTargets.has(node)) || !containsOnlyCardText(region, labels[0], cards.map((card) => card.element), previewOwners)) break;
        collection = region;
      }
      if (collection) regions.push(collection);
    }
    for (const label of root.querySelectorAll(FLAT_RECOMMENDATION_LABELS)) {
      const text = normalizedLabel(label.textContent).replace(/[:：]$/, "");
      const isRecommendation = text === "related" || text === "recommendations" || RELATED_HEADING.test(text) || relatedLabels.has(text);
      if (!isRecommendation && !/^(?:further reading|what we['’]re reading)$/u.test(text) || linkedTargets.has(label) || label.closest('pre,blockquote,figcaption,a,[role~="doc-bibliography"],[role~="doc-endnotes"]')) continue;
      if (label.matches("b,strong,span") && !isStandaloneLine(label)) continue;
      const cardPanel = findOverlayCardPanel(label, root, linkedPage, containsLinkedTarget);
      if (cardPanel) {
        regions.push(cardPanel);
        continue;
      }
      const links = nextFlowElement(label, linkedTargets);
      if (!isRecommendation) {
        const carousel = '[aria-roledescription="carousel"],.swiper,.slick-slider';
        if (links && !containsLinkedTarget(links) && (links.matches(carousel) || links.querySelector(carousel))) {
          const controlsOnly = !normalizedLabel(links.textContent) && !links.querySelector('a[href],img,picture,video,audio,canvas,table,article,svg[role~="img"],svg title');
          if (controlsOnly || isLinkCollection(links, linkedPage)) regions.push(label, links);
        }
        continue;
      }
      const sharedBlock = label.parentElement;
      if (label.matches("b,strong,span") && sharedBlock !== root && sharedBlock.matches("p,div") && sharedBlock.firstElementChild === label && !linkedTargets.has(sharedBlock) && isLinkCollection(sharedBlock, linkedPage, label)) {
        regions.push(sharedBlock);
        continue;
      }
      if (links && !linkedTargets.has(links) && isLinkCollection(links, linkedPage)) regions.push(label, links);
    }
    return [...new Set(regions)];
  }
  function findPublisherAccessoryRegions(root) {
    if (root === root.ownerDocument.body) return findRepeatedAlphabeticalNavigation(root);
    if (!root.matches('article,[role~="article"]') || !isEditorialOwner(root)) return [];
    const bodySelector = DECLARED_BODY + ",.entry-content,.post-content,.article-content,.article-body,.post-body,.wp-block-post-content";
    const bodies = Array.from(root.querySelectorAll(bodySelector)).filter((body2) => body2.closest('article,[role~="article"]') === root && !body2.parentElement?.closest(bodySelector));
    if (bodies.length !== 1 || bodies[0].querySelectorAll("p").length < 2) return [];
    const body = bodies[0];
    const destinations = Array.from(body.querySelectorAll('a[href*="#"]'), getDocumentFragmentTarget).filter(Boolean);
    const panels = [];
    for (let branch = body; branch !== root; branch = branch.parentElement) {
      for (const region of branch.parentElement.children) {
        if (region === branch || destinations.some((target) => region.contains(target)) || region.querySelector('h1,article,table,pre,blockquote,math,[role~="doc-toc"],[role~="doc-bibliography"],[role~="doc-endnotes"]')) continue;
        const links = Array.from(region.querySelectorAll("a[href]"));
        const hasProse = Array.from(region.querySelectorAll("p")).some((paragraph) => !paragraph.closest("a[href]") && normalizedLabel(paragraph.textContent).length >= 80);
        if (hasProse) continue;
        if (!region.querySelector("figure") && links.filter(isPublisherLinkAction).length >= 2) {
          panels.push(region);
          continue;
        }
        const cards = links.filter((link) => link.querySelector("img,picture") && normalizedLabel(link.textContent) && !imageAssetDestination(link) && !getDocumentFragmentTarget(link) && /^https?:\/\//i.test(
          /** @type {HTMLAnchorElement} */
          link.href
        ));
        if (new Set(cards.map((card) => (
          /** @type {HTMLAnchorElement} */
          card.href
        ))).size < 2) continue;
        const cardGroup = cards[0].parentElement;
        if (cards.length !== links.length || !cards.every((card) => cardGroup.contains(card))) continue;
        if (!Array.from(region.querySelectorAll(HEADINGS)).some((heading) => !cards.some((card) => card.contains(heading)))) continue;
        if (Array.from(region.querySelectorAll("figure,img,picture")).every((image) => cards.some((card) => card.contains(image)))) panels.push(region);
      }
    }
    return panels;
  }
  function findEditorialRepetitions(roots, excluded2 = [], publishDate = "") {
    const elements = (selector2) => [...new Set(roots.flatMap((root) => [
      ...root.matches(selector2) ? [root] : [],
      ...root.querySelectorAll(selector2)
    ]))];
    const omitted = [];
    for (const player of elements('[role="application"]')) {
      if (player.querySelector("video,audio") && player.querySelector('[role="slider"]') && !player.querySelector('article,main,figure,figcaption,table,pre,[role="article"]') && /\bplayer\b/i.test(player.getAttribute("aria-label") || "")) omitted.push(player);
    }
    for (const suggestion of elements('[role="link"][aria-label][data-google-interstitial].google-anno-sc')) {
      if (suggestion.querySelector("svg") && !suggestion.querySelector("a[href],p,figure,blockquote,math,pre") && suggestion.textContent.trim() === suggestion.getAttribute("aria-label").trim()) omitted.push(suggestion);
    }
    for (const figure of elements('figure.branding,figure.sponsored,figure[role="banner"],figure.promo,figure.advertisement')) {
      if (figure.querySelector("a[href] img") && !figure.querySelector("figcaption,blockquote,pre,table") && !figure.textContent.trim()) omitted.push(figure);
    }
    if (/^\d{4}-\d\d-\d\d$/.test(publishDate)) {
      for (const stamp of elements('header time[itemprop~="datePublished"][datetime]')) {
        const label = stamp.parentElement;
        if (stamp.dateTime.slice(0, 10) === publishDate && label.childElementCount === 1 && label.matches("div,p,span") && !label.id && label.textContent.trim().length < 90 && /^Published(?:\s+on)?\s*:/i.test(label.textContent.trim())) omitted.push(label);
      }
      for (const label of elements("p").filter((p) => p.textContent.trim()).slice(0, 4)) {
        const match = label.textContent.trim().match(/^Published(?:\s+on)?\s*:\s*(.{6,35})$/i);
        if (match && !label.querySelector("a,img,button") && !label.id && Date.parse(match[1] + " UTC") === Date.parse(publishDate)) omitted.push(label);
      }
    }
    for (const note of elements('[aria-hidden="true"]:is(.sr-only,.screen-reader-text,.visually-hidden)')) {
      if (!note.querySelector("img,math,table,pre") && !note.closest("code,pre,math")) omitted.push(note);
    }
    const pull = /(?:^|[-_\s])pull[-_]?quote(?:$|[-_\s])/i;
    const quotes = elements('[class*="pull" i]').filter((node) => pull.test(node.className) && !node.querySelector("img,picture,table,pre,video,math,form") && !node.closest("nav,footer,dialog"));
    if (quotes.length) {
      const words = (text) => text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
      const prose = elements("p,blockquote").filter((p) => !quotes.some((box) => box.contains(p) || p.contains(box)) && !p.closest('aside,nav,footer,dialog,[hidden],[aria-hidden="true"]') && !excluded2.some((region) => region.contains(p))).map((p) => words(p.textContent));
      for (const box of quotes) {
        const text = words(readArticleMetadataText(box, ["cite,.attribution,figcaption"]));
        if (text.length >= 30 && prose.some((paragraph) => paragraph.includes(text))) omitted.push(box);
      }
    }
    for (const owner of elements('[class*="file-list" i],[class*="download-list" i]')) {
      const links = [...owner.querySelectorAll("a[href]")];
      if (!links.length || owner.querySelector("article,table,blockquote,pre") || [...owner.querySelectorAll("p")].some((p) => p.textContent.trim().length > 80)) continue;
      if (links.every((link) => link.hasAttribute("download") || /^(?:download|save)\b/i.test(link.getAttribute("aria-label") || "") && /\.(?:png|jpe?g|webp|tiff?|gif)(?:[?#]|$)/i.test(link.href))) omitted.push(owner);
    }
    for (const marker of elements("p")) {
      if (marker.childElementCount >= 2 && marker.textContent.length <= 350 && /^(?:as always,\s*)?(?:for more of (?:my|our) work,\s*)?(?:check out|buy|order|read) (?:my|our) (?:new )?(?:book|course|guide)\b/i.test(marker.textContent.trim()) && /\bsubscribe to (?:my|our) (?:personal )?(?:newsletter|channel|podcast)\b/i.test(marker.textContent) && marker.querySelectorAll("a[href]").length >= 2 && !marker.querySelector("img,video,math,code") && !marker.closest("blockquote,figcaption,aside")) {
        omitted.push(marker);
        continue;
      }
      if (!/^[-–—]+\s*end\s*[-–—]+$/i.test(marker.textContent.trim())) continue;
      const heading = marker.nextElementSibling;
      if (!/^((?:news|press|media)\s+contacts?|for media inquiries):?$/i.test(heading?.textContent.trim() || "")) continue;
      const tail = [];
      for (let node = heading; node && tail.length < 12; node = node.nextElementSibling) {
        if (!node.matches("p,h2,h3,h4,h5,h6,address") || node.querySelector("img,figure,table,math") || node.textContent.length > 500) break;
        tail.push(node);
      }
      if (tail.some((node) => node.querySelector('a[href^="mailto:"],a[href^="tel:"]') || /[\w.-]+@[\w.-]+\.\w+/.test(node.textContent))) omitted.push(marker, ...tail);
    }
    return omitted;
  }
  function findRepeatedAlphabeticalNavigation(body) {
    const children = Array.from(body.children);
    const headline = children.findIndex((child) => child.matches("h1"));
    let lastParagraph = children.length - 1;
    while (lastParagraph > headline) {
      const child = children[lastParagraph];
      if (child.matches("p") && normalizedLabel(child.textContent).length >= 80 && !child.querySelector('a[href*="#"]')) break;
      lastParagraph--;
    }
    if (headline < 1 || lastParagraph <= headline) return [];
    const pageUrl = body.ownerDocument.URL.split("#")[0];
    const alphabetDestination = (link) => {
      const label = normalizedLabel(link.textContent);
      if (!new RegExp("^\\p{L}$", "u").test(label) || typeof link.href !== "string") return null;
      const [page, fragment] = link.href.split("#");
      return page !== pageUrl && fragment?.toLowerCase() === label ? link.href : null;
    };
    const indexLinks = (region) => {
      const hrefs = new Set(Array.from(region.querySelectorAll('a[href*="#"]'), alphabetDestination).filter(Boolean));
      if (hrefs.size < 8 || new Set(Array.from(hrefs, (href) => href.split("#")[0])).size !== 1) return "";
      return [...hrefs].sort().join("\n");
    };
    const containsReading = ({ region, links }) => {
      if (region.querySelector(HEADINGS + ",article,blockquote,pre,math,figure,svg,canvas,video,audio,caption,th")) return true;
      const index = new Set(links.split("\n"));
      const blocks = region.matches("table") ? region.querySelectorAll("p,li,dt,dd") : [region];
      return Array.from(blocks).some((block) => {
        const copy = block.cloneNode(true);
        for (const link of copy.querySelectorAll('a[href*="#"]')) {
          if (index.has(alphabetDestination(link))) link.remove();
        }
        return /[\p{L}\p{N}]/u.test(copy.textContent || "");
      });
    };
    const candidates = (regions) => regions.filter((region) => region.matches("table,div,p")).map((region) => ({ region, links: indexLinks(region) })).filter((entry) => entry.links);
    const before = candidates(children.slice(0, headline));
    const after = candidates(children.slice(lastParagraph + 1));
    return [
      ...before.filter((entry) => after.some((other) => entry.links === other.links)),
      ...after.filter((entry) => before.some((other) => entry.links === other.links))
    ].filter((entry) => !containsReading(entry)).map((entry) => entry.region);
  }
  function isWhitespaceNode(node) {
    return node.nodeType === 8 || node.nodeType === 3 && !node.textContent?.trim();
  }
  function isStandaloneLine(label) {
    let before = label.previousSibling;
    let after = label.nextSibling;
    while (before && isWhitespaceNode(before)) before = before.previousSibling;
    while (after && isWhitespaceNode(after)) after = after.nextSibling;
    return (!before || before.nodeName === "BR") && (!after || after.nodeName === "BR");
  }
  function nextFlowElement(label, linkedTargets) {
    for (let parent = label; parent && !isSemanticReadingScope(parent) && !parent.matches("body,html"); parent = parent.parentElement) {
      if (linkedTargets.has(parent)) return null;
      let sibling = parent.nextSibling;
      while (sibling && (isWhitespaceNode(sibling) || sibling.nodeName === "BR")) sibling = sibling.nextSibling;
      if (sibling) return sibling.nodeType === 1 ? (
        /** @type {Element} */
        sibling
      ) : null;
    }
    return null;
  }
  function isLinkCollection(region, linkedPage, label = null) {
    if (region.matches('a,[role~="doc-bibliography"],[role~="doc-endnotes"]') || region.querySelector('pre,blockquote,math,thead,th,[role~="doc-bibliography"],[role~="doc-endnotes"]')) return false;
    const destinations = new Set(Array.from(region.querySelectorAll("a[href]"), (link) => link.textContent?.trim() && linkedPage(link)).filter(Boolean));
    if (destinations.size < 2) return false;
    const walker = region.ownerDocument.createTreeWalker(region, region.ownerDocument.defaultView.NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.textContent?.trim() && !label?.contains(node) && !node.parentElement?.closest("a[href],script,style,template,noscript")) return false;
    }
    return true;
  }
  function containsOnlyCardText(region, label, cards, previewOwners = null, description = null, requireInsideCard = false) {
    const walker = region.ownerDocument.createTreeWalker(region, region.ownerDocument.defaultView.NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent?.trim() || label?.contains(node) || description?.contains(node) || node.parentElement?.closest('script,style,template,noscript,button,[role="button"]')) continue;
      if (previewOwners) {
        if (!previewOwners.has(node.parentElement?.closest('article,[role~="article"]'))) return false;
        continue;
      }
      if (requireInsideCard) {
        if (!cards.some((card) => card.contains(node))) return false;
        continue;
      }
      let count = 0;
      for (let owner = node.parentElement; owner && owner !== region && count === 0; owner = owner.parentElement) {
        count = cards.filter((card) => owner.contains(card)).length;
      }
      if (count !== 1) return false;
    }
    return true;
  }
  function countProseBreaks(element) {
    let count = Array.from(element.querySelectorAll("p,h1,h2,h3,h4,h5,h6")).filter((node) => node.textContent?.trim()).length;
    for (const lineBreak of element.querySelectorAll("br")) {
      let previous = lineBreak.previousSibling;
      while (previous && isWhitespaceNode(previous)) previous = previous.previousSibling;
      if (previous?.nodeName === "BR") count++;
    }
    return count;
  }
  function hasDominantProseCell(rows) {
    const cells = rows.flatMap((row) => Array.from(row.cells));
    const lengths = cells.map((cell) => (cell.textContent || "").replace(/\s+/g, " ").trim().length);
    const total = lengths.reduce((sum, length) => sum + length, 0);
    return cells.some((cell, index) => lengths[index] >= 500 && (rows.length === 1 || lengths[index] >= total * 0.5) && countProseBreaks(cell) >= 3);
  }
  var layoutTables = /* @__PURE__ */ new WeakMap();
  function isLayoutTable(element) {
    if (!element || element.tagName !== "TABLE") return false;
    if (!layoutTables.has(element)) layoutTables.set(element, readTableLayout(element));
    return layoutTables.get(element);
  }
  function readTableLayout(element) {
    const role = element.getAttribute("role");
    if (role === "presentation" || role === "none") return true;
    const table = (
      /** @type {HTMLTableElement} */
      element
    );
    const rows = Array.from(table.rows);
    if (!rows.length || role === "table" || role === "grid" || table.caption || table.tHead || table.getAttribute("summary")?.trim() || rows.some((row) => Array.from(row.cells).some((cell) => cell.tagName === "TH" || cell.hasAttribute("headers")))) return false;
    if (rows.every((row) => row.cells.length === 1 && row.cells[0].colSpan === 1) && table.querySelector("h1,h2,h3")) return true;
    if (hasDominantProseCell(rows)) return true;
    if (rows.length === 1 && Array.from(rows[0].cells).filter((cell) => cell.textContent?.trim()).length === 1 && !table.querySelector('img:not([width="0"]):not([height="1"])') && table.textContent.trim().length >= 100) return true;
    if (rows.length !== 1 || table.getAttribute("border") !== "0" || !table.matches("[cellpadding],[cellspacing]")) return false;
    const readingCells = Array.from(rows[0].cells).filter((cell) => cell.textContent?.trim());
    if (readingCells.length !== 1) return false;
    const paragraphs = Array.from(readingCells[0].querySelectorAll("p")).filter((paragraph) => paragraph.textContent?.trim().length >= 50);
    return paragraphs.length >= 3 || paragraphs.some((paragraph) => paragraph.textContent.trim().length >= 250 && paragraph.querySelectorAll("br + br").length >= 2);
  }
  function isFlowContainer(element) {
    return ["DIV", "ARTICLE", "SECTION", "MAIN", "ASIDE", "BODY", "DL", "DT", "DD", "TD", "TH"].includes(element.tagName);
  }

  // scripts/extraction/extractor/discover.js
  function isArticleContentFigure(win, element) {
    const figure = element.closest("figure");
    if (!figure || !figure.querySelector("img") || !(figure.querySelector("figcaption")?.textContent || "").trim()) return false;
    const body = figure.closest(".post-content, .post__content, .article-content, .entry-content, .article-body, .wysiwyg");
    if (!body) return false;
    const owner = body.closest('article, [itemprop~="articleBody"], .post, .article, .entry');
    if (!owner) return false;
    if (!owner.matches('article, [itemprop~="articleBody"]')) {
      const title = (win.document.title || "").trim().toLowerCase();
      if (!Array.from(owner.querySelectorAll("h1")).some((heading) => {
        const text = (heading.textContent || "").trim().toLowerCase();
        return text.length > 0 && (title === text || [" | ", " — ", " – ", " - "].some((separator) => title.startsWith(text + separator)));
      })) return false;
    }
    for (let node = figure; node && node !== owner; node = node.parentElement) {
      if (node.matches('nav, footer, [role="navigation"], [hidden], [aria-hidden="true"]')) return false;
      if (/(?:^|[\s_-])(?:comments?|related|recommended|recommendations?|newsletter|advertisement|advertising|ads?|sponsored?|social|share|author|byline|contributor)(?:$|[\s_-])/i.test(`${node.id} ${node.getAttribute("class") || ""}`)) return false;
      for (const name of ["data-module", "data-component", "data-type"]) {
        if (/^(?:ad|advertisement)$/i.test(node.getAttribute(name) || "")) return false;
      }
    }
    return Array.from(body.querySelectorAll("p")).some((paragraph) => !paragraph.closest("aside, figure") && (paragraph.textContent || "").trim().length >= 20);
  }
  function isOutsideArticleBody(element, owner) {
    const contentFigure = isArticleContentFigure(owner.ownerDocument.defaultView, element);
    for (let node = element; node && node !== owner; node = node.parentElement) {
      if (node.matches('nav, footer, [role="navigation"], [hidden], [aria-hidden="true"]')) return true;
      if (node.matches('aside, [role="complementary"]') && !contentFigure) return true;
      const labels = `${node.id} ${node.getAttribute("class") || ""}`;
      if (/(?:^|[\s_-])(?:comments?|related|recommended|recommendations?|sidebar|newsletter|advertisement|advertising|ads?|sponsored?|social|share)(?:$|[\s_-])/i.test(labels)) return true;
      for (const name of ["data-module", "data-component", "data-type"]) {
        if (/^(?:ad|advertisement)$/i.test(node.getAttribute(name) || "")) return true;
      }
    }
    return false;
  }
  function findAttachedAbstract(body, headline) {
    const owner = body?.parentElement;
    if (!owner?.matches('article,[role~="article"],.article-content,.post-content') || !isDocumentHeadline(headline) || body.contains(headline) || body.querySelector('.article-abstract,[itemprop~="abstract"]')) return null;
    const landmark = 'article,main,[role~="article"],[role~="main"]';
    if (owner.closest(landmark) !== headline.closest(landmark)) return null;
    const candidates = Array.from(owner.children).filter((node) => node.matches('.article-abstract,[itemprop~="abstract"]') && Boolean(node.compareDocumentPosition(body) & node.DOCUMENT_POSITION_FOLLOWING) && !isOutsideArticleBody(node, owner) && Array.from(node.querySelectorAll("p")).some((paragraph) => readArticleMetadataText(paragraph).length >= 60));
    return candidates.length === 1 ? candidates[0] : null;
  }
  function findSplitArticleBody(scope, win) {
    const ownerSelector = 'article, [itemprop~="articleBody"], .post, .article, .entry';
    const title = (win.document.title || "").trim().toLowerCase();
    const matchesTitle = (owner) => Array.from(owner.querySelectorAll("h1")).some((heading) => {
      const text = (heading.textContent || "").trim().toLowerCase();
      return text.length > 0 && (title === text || [" | ", " — ", " – ", " - "].some((separator) => title.startsWith(text + separator)));
    });
    for (const selector2 of [".post-content", ".post__content", ".article-content", ".entry-content", ".article-body", ".wysiwyg"]) {
      const groups = /* @__PURE__ */ new Map();
      for (const element of Array.from(scope.querySelectorAll(selector2))) {
        let owner = element.closest(ownerSelector);
        if (!owner && scope.matches('main, [role="main"]') && scope.querySelectorAll("h1").length === 1) owner = scope;
        if (!owner || !scope.contains(owner) || isOutsideArticleBody(element, owner)) continue;
        if (!owner.matches('article, [itemprop~="articleBody"]') && !matchesTitle(owner)) continue;
        if (isOutsideArticleBody(owner, scope)) continue;
        if (!groups.has(owner)) groups.set(owner, []);
        groups.get(owner).push(element);
      }
      for (const [owner, matches] of groups) {
        const roots = matches.filter((element) => !matches.some((other) => other !== element && other.contains(element)));
        if (roots.length < 2) continue;
        const textLength = roots.reduce((sum, element) => sum + (element.textContent || "").trim().length, 0);
        if (textLength > 500 && roots.some((element) => element.querySelector("p"))) return { owner, roots };
      }
    }
    return null;
  }
  function findSeparatedArticleBody(headline, win) {
    if (!headline || !isDocumentHeadline(headline)) return null;
    const articleSelector = 'article,[role~="article"]';
    const headlineArticle = headline.closest(articleSelector);
    if (!headlineArticle || headlineArticle.querySelectorAll("p").length > 2) return null;
    const identity = Array.from(headlineArticle.classList).find((name) => /^(?:post|article|entry)[-_]\d{3,}$/i.test(name));
    const proseBlocks = (article) => Array.from(article.querySelectorAll("p,div")).filter((block) => ownTextLength(block) >= 55 && !isOutsideArticleBody(block, article) && safeGetComputedStyle(win, block)?.display !== "none");
    if (!identity && proseBlocks(headlineArticle).length > 2) return null;
    const main = headlineArticle.closest('main,[role~="main"]');
    for (let scope = identity ? headlineArticle.parentElement : main, depth = 0; scope && scope !== win.document.body && depth < (identity ? 6 : 1); scope = scope.parentElement, depth++) {
      const candidates = [];
      for (const article of scope.querySelectorAll(articleSelector)) {
        if (article === headlineArticle || article.contains(headlineArticle) || headlineArticle.contains(article) || isOutsideArticleBody(article, scope) || linkedArticlePreview(article)) continue;
        if (identity ? !article.classList.contains(identity) : compareDomOrder(headlineArticle, article) > 0 || article.querySelector("h1")) continue;
        const prose = proseBlocks(article);
        if (prose.length < 3) continue;
        let proseRoot = prose[0].parentElement;
        while (!prose.every((block) => proseRoot.contains(block))) proseRoot = proseRoot.parentElement;
        candidates.push({ article, proseRoot, headlineArticle });
      }
      if (candidates.length) return candidates.length === 1 ? candidates[0] : null;
    }
    return null;
  }
  function isLinkedStoryCollection(root) {
    if (root.querySelector("h1,article,pre,blockquote,table,math,figcaption,form")) return false;
    const headings = Array.from(root.querySelectorAll("h2,h3,h4"));
    const paragraphs = Array.from(root.querySelectorAll("p"));
    if (headings.length < 3 || headings.length > 12 || headings.length !== paragraphs.length || paragraphs.some((paragraph) => paragraph.textContent.trim().length > 300)) return false;
    const page = new URL(root.ownerDocument.URL);
    const destinations = /* @__PURE__ */ new Set();
    const excerpts = /* @__PURE__ */ new Set();
    for (const heading of headings) {
      const link = heading.closest("a[href]") || heading.querySelector("a[href]");
      if (!link || !root.contains(link)) return false;
      try {
        const destination = new URL(link.getAttribute("href"), link.baseURI);
        if (!/^https?:$/.test(destination.protocol) || destination.origin === page.origin && destination.pathname === page.pathname) return false;
        destinations.add(destination.origin + destination.pathname + destination.search);
      } catch {
        return false;
      }
      let card = heading.parentElement;
      while (card !== root && !card.querySelector("p")) card = card.parentElement;
      const excerpt = card.querySelector("p");
      if (card === root || card.querySelectorAll("p,h2,h3,h4").length !== 2 || excerpt.contains(heading)) return false;
      excerpts.add(excerpt);
    }
    return destinations.size === headings.length && excerpts.size === paragraphs.length;
  }
  function findDetachedStoryCollections(doc, articles) {
    const collections = articles.filter(isLinkedStoryCollection);
    if (!collections.length || !Array.from(doc.querySelectorAll("h1,h2,h3,h4")).some(isDocumentHeadline)) return [];
    const outsideProse = Array.from(doc.querySelectorAll("p")).filter((paragraph) => {
      if ((paragraph.textContent || "").trim().length < 100 || paragraph.closest("figure,form," + INTERFACE_REGIONS) || isOutsideArticleBody(paragraph, doc.body) || collections.some((collection) => collection.contains(paragraph))) return false;
      const style = safeGetComputedStyle(doc.defaultView, paragraph);
      return style?.display !== "none" && style?.visibility !== "hidden";
    });
    if (outsideProse.length < 4) return [];
    return collections.map((collection) => {
      let region = collection;
      while (region.parentElement && !outsideProse.some((paragraph) => region.parentElement.contains(paragraph))) {
        region = region.parentElement;
      }
      return region;
    });
  }
  function isLikelyContentContainer(element) {
    const className = String(element.className || "").toLowerCase();
    const id = (element.id || "").toLowerCase();
    const contentIndicators = [
      "article",
      "content",
      "post",
      "entry",
      "main",
      "story",
      "text"
    ];
    for (const indicator of contentIndicators) {
      if (className.includes(indicator) || id.includes(indicator)) {
        return true;
      }
    }
    return false;
  }
  function calculateStopwordBonus(text) {
    if (!text || text.length < 50) return 0;
    const cjkChars = (text.match(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g) || []).length;
    if (cjkChars > text.length * 0.15) return 10;
    const SW = /* @__PURE__ */ new Set([
      // English
      "the",
      "is",
      "was",
      "are",
      "were",
      "a",
      "an",
      "of",
      "in",
      "to",
      "it",
      "he",
      "she",
      "they",
      "we",
      "that",
      "this",
      "for",
      "with",
      "on",
      "at",
      "by",
      "from",
      "as",
      "but",
      "and",
      "or",
      "not",
      "have",
      "has",
      "had",
      "will",
      "would",
      "could",
      "should",
      "be",
      "been",
      "being",
      "its",
      "his",
      "her",
      "their",
      "our",
      "you",
      "if",
      "do",
      "did",
      // Russian
      "и",
      "в",
      "не",
      "на",
      "что",
      "он",
      "она",
      "они",
      "я",
      "мы",
      "с",
      "по",
      "к",
      "из",
      "как",
      "то",
      "у",
      "но",
      "да",
      "так",
      "если",
      "же",
      "уже",
      "при",
      "или",
      "за",
      "со",
      // Ukrainian
      "і",
      "та",
      "не",
      "на",
      "що",
      "він",
      "вона",
      "вони",
      "я",
      "ми",
      "з",
      "по",
      "до",
      "як",
      "то",
      "у",
      "але",
      "вже",
      "або",
      "ж",
      "за",
      "зі",
      // German
      "der",
      "die",
      "das",
      "und",
      "in",
      "ist",
      "den",
      "zu",
      "von",
      "für",
      "eine",
      "einer",
      "auf",
      "nicht",
      "mit",
      "sich",
      "des",
      "dem",
      "war",
      "sind",
      "an",
      "hat",
      "er",
      "sie",
      "es",
      "als",
      "um",
      "aber",
      "wie",
      "so",
      "oder",
      "noch",
      "wenn",
      // French
      "le",
      "la",
      "les",
      "de",
      "et",
      "en",
      "un",
      "une",
      "dans",
      "est",
      "que",
      "il",
      "elle",
      "on",
      "nous",
      "par",
      "sur",
      "pour",
      "pas",
      "plus",
      "ce",
      "qui",
      "mais",
      "ou",
      "car",
      "ni",
      "si",
      "dont",
      // Spanish
      "el",
      "la",
      "los",
      "las",
      "de",
      "en",
      "y",
      "que",
      "es",
      "un",
      "una",
      "para",
      "con",
      "se",
      "lo",
      "del",
      "su",
      "por",
      "al",
      "le",
      "más",
      "como",
      "pero",
      "sus",
      "si",
      // Italian
      "il",
      "la",
      "di",
      "e",
      "che",
      "in",
      "un",
      "una",
      "per",
      "con",
      "non",
      "si",
      "ha",
      "ma",
      "sono",
      "da",
      "al",
      "lo",
      "le",
      "della",
      "del",
      "come",
      "più",
      // Portuguese
      "o",
      "a",
      "os",
      "as",
      "de",
      "em",
      "e",
      "que",
      "um",
      "uma",
      "para",
      "com",
      "se",
      "na",
      "no",
      "ao",
      "do",
      "da",
      "mais",
      "por",
      "como",
      "mas",
      "já"
    ]);
    const words = text.toLowerCase().match(/[a-zа-яёіїєäöüßàáâèéêìíîòóôùúûñ]{2,}/g) || [];
    if (words.length < 8) return 0;
    const stopCount = words.reduce((acc, w) => acc + (SW.has(w) ? 1 : 0), 0);
    const ratio = stopCount / words.length;
    if (ratio >= 0.18) return 25;
    if (ratio >= 0.12) return 15;
    if (ratio >= 0.08) return 5;
    if (ratio < 0.04 && words.length > 30) return -10;
    return 0;
  }
  function calculateContentScore(win, element) {
    const paragraphs = element.querySelectorAll("p");
    const headings = element.querySelectorAll("h1, h2, h3, h4, h5, h6");
    const links = element.querySelectorAll("a");
    const text = element.textContent || "";
    const textLength = text.length;
    let score = paragraphs.length * 10;
    score += headings.length * 5;
    score += Math.min(textLength / 100, 50);
    try {
      const rect = element.getBoundingClientRect();
      const viewportWidth = win.innerWidth || document.documentElement.clientWidth;
      const viewportHeight = win.innerHeight || document.documentElement.clientHeight;
      if (viewportWidth > 0 && viewportHeight > 0) {
        const centerX = viewportWidth / 2;
        const centerY = viewportHeight / 2;
        const elementCenterX = rect.left + rect.width / 2;
        const elementCenterY = rect.top + rect.height / 2;
        const distanceFromCenter = Math.sqrt(
          Math.pow(elementCenterX - centerX, 2) + Math.pow(elementCenterY - centerY, 2)
        );
        const maxDistance = Math.sqrt(Math.pow(viewportWidth, 2) + Math.pow(viewportHeight, 2));
        const normalizedDistance = maxDistance > 0 ? distanceFromCenter / maxDistance : 0;
        if (normalizedDistance < 0.3) score += 10;
        else if (normalizedDistance < 0.5) score += 5;
        else if (normalizedDistance > 0.8) score *= 0.9;
        const isVisible = rect.top < viewportHeight && rect.bottom > 0 && rect.left < viewportWidth && rect.right > 0;
        if (isVisible) score += 5;
      }
    } catch (e) {
    }
    const id = (element.id || "").toLowerCase();
    const className = String(element.className || "").toLowerCase();
    if (id === "root" || id === "app" || id === "__next" || className.includes("notion-page") || element.hasAttribute("data-reactroot")) {
      if (textLength >= 500) score += 50;
    }
    let navigationLinkLength = 0;
    let totalLinkTextLength = 0;
    for (const link of Array.from(links)) {
      const linkText = (link.textContent || "").trim();
      if (linkText.length > 2 && linkText.length < 200) {
        totalLinkTextLength += linkText.length;
        if (!link.closest("p")) {
          navigationLinkLength += linkText.length;
        }
      }
    }
    const linkDensity = textLength > 0 ? navigationLinkLength / textLength : 0;
    if (linkDensity > 0.3) score *= 0.4;
    else if (linkDensity > 0.2) score *= 0.6;
    else if (linkDensity > 0.1) score *= 0.8;
    const contentLinkRatio = totalLinkTextLength > 0 ? (totalLinkTextLength - navigationLinkLength) / totalLinkTextLength : 0;
    if (contentLinkRatio > 0.7 && links.length > 0) {
      score *= 1.1;
    }
    const commaCount = (text.match(/,/g) || []).length;
    if (commaCount > 10) score *= 1.2;
    else if (commaCount > 5) score *= 1.1;
    const sentenceCount = (text.match(/[.!?]+\s+/g) || []).length;
    if (sentenceCount > 5) score += Math.min(sentenceCount * 2, 30);
    score += calculateStopwordBonus(text);
    if (paragraphs.length > 0) {
      let paragraphBonusTotal = 0;
      let paragraphsChecked = 0;
      for (const p of Array.from(paragraphs)) {
        const pText = (p.textContent || "").trim();
        if (pText.length > 50) {
          paragraphBonusTotal += calculateStopwordBonus(pText);
          paragraphsChecked++;
        }
      }
      if (paragraphsChecked > 0) {
        score += Math.min(paragraphBonusTotal / paragraphsChecked, 30);
      }
    }
    if (paragraphs.length < 3) {
      try {
        const BLOCK2 = /* @__PURE__ */ new Set(["p", "ul", "ol", "table", "blockquote", "pre", "h1", "h2", "h3", "h4", "h5", "h6", "div", "section", "article"]);
        const divs = Array.from(element.querySelectorAll("div")).slice(0, 100);
        let virtualParas = 0;
        for (const div of divs) {
          const hasBlockChild = Array.from(div.children).some((c) => BLOCK2.has(c.tagName.toLowerCase()));
          if (!hasBlockChild && (div.textContent || "").trim().length > 80) {
            virtualParas++;
          }
        }
        if (virtualParas >= 3) {
          score += virtualParas * 6;
        }
      } catch (e) {
      }
    }
    const tagName = element.tagName.toLowerCase();
    if (tagName === "article") score *= 2;
    else if (tagName === "main") score *= 1.5;
    else if (tagName === "section" && paragraphs.length >= 3) score *= 1.2;
    if (isLikelyContentContainer(element)) score += 100;
    if (textLength < 100) score *= 0.5;
    else if (textLength < 200) score *= 0.8;
    const lists = element.querySelectorAll("ul, ol");
    if (lists.length > paragraphs.length * 3 && paragraphs.length < 3) {
      score *= 0.6;
    }
    const textLower = text.toLowerCase();
    if (textLower.includes("get the latest") && textLower.includes("inbox") || textLower.includes("salesforce marketing cloud")) {
      score -= 1e3;
    }
    const emailInputs = element.querySelectorAll('input[type="email"]');
    if (emailInputs.length > 0) {
      const hasNewsletterText = textLower.includes("newsletter") || textLower.includes("subscribe");
      if (hasNewsletterText) score -= 1e3;
      else score -= 50;
    }
    const images = element.querySelectorAll("img");
    if (images.length > 0 && images.length < 20) {
      score += Math.min(images.length * 3, 20);
    }
    let longParagraphs = 0;
    for (const p of Array.from(paragraphs)) {
      if ((p.textContent || "").trim().length > 200) {
        longParagraphs++;
      }
    }
    if (longParagraphs > 3) score += longParagraphs * 5;
    return score;
  }
  var SECTION_HEADINGS = "h1,h2,h3,h4,h5,h6";
  function findDocumentHeadlines(doc) {
    const title = doc.title.trim().toLowerCase();
    const pageTitle = title.split(/\s+[|–—]\s+/)[0];
    const titleWords = (text) => text.normalize("NFKC").match(/[\p{L}\p{M}\p{N}]+/gu)?.join(" ");
    const pageTitleWords = titleWords(pageTitle);
    return Array.from(doc.querySelectorAll("h1")).filter((heading) => {
      if (heading.closest(INTERFACE_REGIONS)) return false;
      const label = readArticleMetadataText(heading).trim().toLowerCase();
      if (isDocumentHeadline(heading)) return true;
      if (!label) return false;
      return title.endsWith(": " + label) || title.startsWith(label + " ") || !!pageTitleWords && titleWords(label) === pageTitleWords || !!pageTitle && (label.startsWith(pageTitle + ". ") || label.startsWith(pageTitle + ": "));
    });
  }
  function findContentsDocument(doc, isExcluded2) {
    const headlines = findDocumentHeadlines(doc);
    if (!headlines.length) return null;
    for (const contents of doc.querySelectorAll(DOCUMENT_CONTENTS)) {
      const destinations = /* @__PURE__ */ new Set();
      for (const link of contents.querySelectorAll('a[href*="#"]')) {
        const target = getDocumentFragmentTarget(link);
        if (!target || target.closest(INTERFACE_REGIONS) || contents.contains(target)) continue;
        const section = target?.closest('section,[role~="doc-chapter"]');
        if (section && !section.contains(contents) && !isExcluded2(section) && section.querySelector("h2,h3,h4,h5,h6") && section.querySelector("p,pre,blockquote,table")) {
          destinations.add(section);
        } else {
          const heading = target.closest(SECTION_HEADINGS);
          if (heading && !headlines.includes(heading) && !isExcluded2(heading) && contents.compareDocumentPosition(heading) & heading.DOCUMENT_POSITION_FOLLOWING && heading.nextElementSibling?.matches("p,pre,blockquote,table,ul,ol,dl,div,section")) {
            destinations.add(heading);
          }
        }
      }
      const chapters = [...destinations].filter((destination) => {
        for (let parent = destination.parentElement; parent; parent = parent.parentElement) {
          if (destinations.has(parent)) return false;
        }
        return true;
      });
      if (chapters.length < 2) continue;
      let owner = chapters[0].parentElement;
      while (owner && !chapters.every((chapter) => owner.contains(chapter))) owner = owner.parentElement;
      if (!owner) continue;
      const commonChapterOwner = owner;
      while (owner && !headlines.some((heading) => owner.contains(heading))) owner = owner.parentElement;
      if (owner === doc.body && commonChapterOwner === doc.body) return owner;
      if (owner && owner !== doc.body && owner !== doc.documentElement && !isExcluded2(owner)) return owner;
    }
    return null;
  }
  function hasSiblingChapters(win, start, owner, isExcluded2) {
    let awaitingProse = false;
    let paragraphs = 0;
    let characters = 0;
    let chapters = 0;
    for (let sibling = start.nextElementSibling; sibling; sibling = sibling.nextElementSibling) {
      if (isOutsideArticleBody(sibling, owner) || sibling.matches('article,[role~="article"],form')) continue;
      const heading = sibling.matches(SECTION_HEADINGS) ? sibling : Array.from(sibling.children).find((child) => child.matches(SECTION_HEADINGS));
      if (heading) {
        awaitingProse = !isExcluded2(heading) && !Array.from(heading.querySelectorAll("a[href]")).some((link) => !getDocumentFragmentTarget(link));
        paragraphs = 0;
        characters = 0;
      }
      if (!awaitingProse) continue;
      const blocks = sibling.matches("p") ? [sibling] : Array.from(sibling.querySelectorAll("p"));
      for (const block of blocks) {
        if (isOutsideArticleBody(block, sibling) || safeGetComputedStyle(win, block)?.display === "none") continue;
        const length = (block.textContent || "").trim().length;
        if (length < 40) continue;
        paragraphs++;
        characters += length;
        if (paragraphs < 2 || characters < 140) continue;
        if (++chapters >= 2) return true;
        awaitingProse = false;
        break;
      }
    }
    return false;
  }
  function findSiblingChapterDocument(win, doc, isExcluded2) {
    for (const headline of findDocumentHeadlines(doc)) {
      for (let start = (
        /** @type {Element} */
        headline
      ); start.parentElement && start !== doc.body; start = start.parentElement) {
        const owner = start.parentElement;
        if ((owner === doc.body || !isExcluded2(owner)) && hasSiblingChapters(win, start, owner, isExcluded2)) return owner;
      }
    }
    return null;
  }
  function hasUnwrappedChapterDocument(win, doc, isExcluded2) {
    if (!doc.body) return false;
    const body = doc.body;
    const children = Array.from(body.children);
    const headlines = children.filter((element) => element.matches("h1"));
    if (headlines.length === 1 && !isExcluded2(headlines[0]) && hasSiblingChapters(win, headlines[0], body, isExcluded2)) return true;
    if (!doc.title.trim() || headlines.length || body.querySelector('main,article,[role~="main"],[role~="article"]')) return false;
    let entry = null;
    let paragraphs = 0;
    let entries = 0;
    for (const child of children) {
      if (child.matches(SECTION_HEADINGS)) {
        entry = child.id && !child.querySelector("a[href]") && !isExcluded2(child) ? child : null;
        paragraphs = 0;
      } else if (entry && child.matches("p") && child.textContent.trim().length >= 55 && safeGetComputedStyle(win, child)?.display !== "none" && !isOutsideArticleBody(child, body) && Array.from(child.querySelectorAll("a[href]")).reduce((sum, link) => sum + link.textContent.trim().length, 0) < child.textContent.trim().length / 2) {
        if (++paragraphs !== 2) continue;
        if (++entries >= 3) return true;
        entry = null;
      }
    }
    return false;
  }
  function findMainContent(win, doc, isExcluded2, debugInfo, pushDebugLog) {
    const confirmedOwner = Array.from(doc.querySelectorAll(EDITORIAL_CONTAINERS)).find((element) => isEditorialOwner(element) && !isExcluded2(element));
    const articles = confirmedOwner ? [] : Array.from(doc.querySelectorAll("article"));
    const storyCollections = findDetachedStoryCollections(doc, articles);
    const isDetachedStoryCollection = (element) => storyCollections.some((collection) => collection.contains(element));
    const main = Array.from(doc.querySelectorAll('main,[role~="main"]')).find((element) => !isExcluded2(element) && safeGetComputedStyle(win, element)?.display !== "none" && Array.from(element.querySelectorAll("h1")).some(isDocumentHeadline)) || doc.querySelector("main") || Array.from(doc.querySelectorAll(".newsletter")).find(isNewsletterEdition);
    const mainOwnsProse = main && Array.from(main.querySelectorAll("p")).filter((paragraph) => !paragraph.closest('article,[role~="article"],figure') && !isOutsideArticleBody(paragraph, main) && (paragraph.textContent || "").trim().length >= 60).length >= 2 && Array.from(main.querySelectorAll("h1")).some(isDocumentHeadline);
    const isForeignPreview = (element) => isDetachedStoryCollection(element) || mainOwnsProse && !!linkedArticlePreview(element);
    const spaSelectors = [
      "#root",
      "#app",
      "#__next",
      "[data-reactroot]",
      "[ng-app]",
      ".notion-page-content",
      ".notion-page"
    ];
    for (const selector2 of confirmedOwner ? [] : spaSelectors) {
      try {
        const spaRoot = doc.querySelector(selector2);
        if (spaRoot) {
          const spaText = (spaRoot.textContent || "").trim();
          if (spaText.length >= 500) {
            const specificContent = Array.from(spaRoot.querySelectorAll('article, main, [role="main"], .article-content, .post-content')).find((element) => !isForeignPreview(element));
            if (specificContent && (specificContent.textContent || "").trim().length >= 500) {
              if (!isExcluded2(specificContent)) return specificContent;
            }
            if (!isExcluded2(spaRoot)) {
              return spaRoot;
            }
          }
        }
      } catch (e) {
      }
    }
    const chapterOwner = confirmedOwner?.parentElement;
    if (confirmedOwner && chapterOwner && main?.contains(chapterOwner) && confirmedOwner.matches('article,[role~="article"]') && !confirmedOwner.querySelector("h2,h3,h4,h5,h6,pre,table,blockquote") && (confirmedOwner.textContent || "").trim().length <= 600 && !isExcluded2(chapterOwner) && hasSiblingChapters(win, confirmedOwner, chapterOwner, isExcluded2)) return chapterOwner;
    const article = confirmedOwner || articles.filter((element) => (element.textContent || "").trim().length > 500 && !isForeignPreview(element) && !element.closest("aside, .related, .related-stories, .sidebar, .comments, nav, footer") && !isExcluded2(element) && safeGetComputedStyle(win, element)?.display !== "none").sort((a, b) => calculateContentScore(win, b) - calculateContentScore(win, a))[0];
    if (article) {
      const articleText = (article.textContent || "").trim();
      if (confirmedOwner || articleText.length > 500) {
        const isRelatedArticle = article.querySelector(".gc__image-placeholder") !== null || article.closest("aside, .related, .sidebar") !== null;
        if (!isRelatedArticle) {
          const hostname2 = win.location?.hostname || "";
          if (hostname2.includes("atavist.com") || hostname2.includes("magazine.atavist.com")) {
            const specificSelectors = [
              ".entry-content",
              ".post-content",
              ".article-body",
              '[class*="content"]',
              '[class*="article"]',
              '[class*="post"]'
            ];
            for (const selector2 of specificSelectors) {
              const specificElement = article.querySelector(selector2);
              if (specificElement) {
                const specificText = (specificElement.textContent || "").trim();
                if (specificText.length > 500) {
                  const className = String(specificElement.className || "").toLowerCase();
                  const isEntryContent = className.includes("entry-content");
                  if (isEntryContent || !isExcluded2(specificElement)) {
                    return specificElement;
                  }
                }
              }
            }
          }
          return article;
        }
      }
    }
    const hostname = win.location?.hostname || "";
    if (hostname.includes("wikipedia.org") || hostname.includes("wikimedia.org")) {
      const parserOutputs = Array.from(doc.querySelectorAll(".mw-parser-output"));
      let bestParserOutput = null;
      let maxTextLength = 0;
      for (const parserOutput of parserOutputs) {
        const textLength = (parserOutput.textContent || "").trim().length;
        if (textLength > maxTextLength) {
          maxTextLength = textLength;
          bestParserOutput = parserOutput;
        }
      }
      if (bestParserOutput && maxTextLength > 500) {
        return bestParserOutput;
      }
    }
    if (main) {
      const mainText = (main.textContent || "").trim();
      if (mainText.length > 100) {
        const splitBody = findSplitArticleBody(main, win);
        if (splitBody) return splitBody.owner;
        const specificContent = main.querySelector(".wysiwyg, .article-content, .post-content");
        if (specificContent && (specificContent.textContent || "").trim().length > 500) {
          if (!isExcluded2(specificContent)) return specificContent;
        }
        if (!isExcluded2(main)) return main;
      }
    }
    const contentsDocument = findContentsDocument(doc, isExcluded2);
    if (contentsDocument) return contentsDocument;
    const contentSelectors = [
      '[role="main"]',
      ".article-content",
      ".post-content",
      ".entry-content",
      ".content",
      ".post-body",
      ".article-body",
      ".entry-body",
      "#content",
      "#main-content",
      "#article-content",
      ".wp-block-post-content",
      ".entry",
      ".post",
      ".prose",
      ".article-text",
      ".story-body",
      ".wysiwyg",
      ".wysiwyg--all-content"
    ];
    for (const selector2 of contentSelectors) {
      try {
        const element = doc.querySelector(selector2);
        if (element) {
          const elementText = (element.textContent || "").trim();
          if (elementText.length > 100) {
            if (!isExcluded2(element)) {
              return element;
            }
          }
        }
      } catch (e) {
      }
    }
    const siblingDocument = findSiblingChapterDocument(win, doc, isExcluded2);
    if (siblingDocument) return siblingDocument;
    if (hasUnwrappedChapterDocument(win, doc, isExcluded2)) return doc.body;
    let candidates = Array.from(doc.querySelectorAll("div, article, main, section, table"));
    if (candidates.length > 500) {
      candidates = candidates.slice(0, 500);
    }
    let bestCandidate = null;
    let maxScore = 0;
    for (const candidate of candidates) {
      if (isExcluded2(candidate) || candidate.closest(INTERFACE_REGIONS) || isDetachedStoryCollection(candidate)) continue;
      const candidateText = (candidate.textContent || "").trim();
      if (candidateText.length < 100) continue;
      const score = calculateContentScore(win, candidate);
      if (score > maxScore) {
        maxScore = score;
        bestCandidate = candidate;
      }
    }
    const ownText = (element) => (element.textContent || "").trim().length;
    const bareText = Array.from(doc.body?.children || []).filter((child) => child.matches("p,pre,h1,h2,h3,h4,h5,h6,blockquote,ul,ol,dl") && !isExcluded2(child) && safeGetComputedStyle(win, child)?.display !== "none").reduce((sum, child) => sum + ownText(child), 0);
    if (bareText >= 1e3 && bareText > (bestCandidate ? ownText(bestCandidate) : 0) * 2) return doc.body;
    return bestCandidate && maxScore > 0 ? bestCandidate : null;
  }

  // node_modules/html-to-image/es/util.js
  function resolveUrl(url, baseUrl) {
    if (url.match(/^[a-z]+:\/\//i)) {
      return url;
    }
    if (url.match(/^\/\//)) {
      return window.location.protocol + url;
    }
    if (url.match(/^[a-z]+:/i)) {
      return url;
    }
    const doc = document.implementation.createHTMLDocument();
    const base = doc.createElement("base");
    const a = doc.createElement("a");
    doc.head.appendChild(base);
    doc.body.appendChild(a);
    if (baseUrl) {
      base.href = baseUrl;
    }
    a.href = url;
    return a.href;
  }
  var uuid = /* @__PURE__ */ (() => {
    let counter = 0;
    const random = () => (
      // eslint-disable-next-line no-bitwise
      `0000${(Math.random() * 36 ** 4 << 0).toString(36)}`.slice(-4)
    );
    return () => {
      counter += 1;
      return `u${random()}${counter}`;
    };
  })();
  function toArray(arrayLike) {
    const arr = [];
    for (let i = 0, l = arrayLike.length; i < l; i++) {
      arr.push(arrayLike[i]);
    }
    return arr;
  }
  var styleProps = null;
  function getStyleProperties(options = {}) {
    if (styleProps) {
      return styleProps;
    }
    if (options.includeStyleProperties) {
      styleProps = options.includeStyleProperties;
      return styleProps;
    }
    styleProps = toArray(window.getComputedStyle(document.documentElement));
    return styleProps;
  }
  function px(node, styleProperty) {
    const win = node.ownerDocument.defaultView || window;
    const val = win.getComputedStyle(node).getPropertyValue(styleProperty);
    return val ? parseFloat(val.replace("px", "")) : 0;
  }
  function getNodeWidth(node) {
    const leftBorder = px(node, "border-left-width");
    const rightBorder = px(node, "border-right-width");
    return node.clientWidth + leftBorder + rightBorder;
  }
  function getNodeHeight(node) {
    const topBorder = px(node, "border-top-width");
    const bottomBorder = px(node, "border-bottom-width");
    return node.clientHeight + topBorder + bottomBorder;
  }
  function getImageSize(targetNode, options = {}) {
    const width = options.width || getNodeWidth(targetNode);
    const height = options.height || getNodeHeight(targetNode);
    return { width, height };
  }
  function createImage(url) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        img.decode().then(() => {
          requestAnimationFrame(() => resolve(img));
        });
      };
      img.onerror = reject;
      img.crossOrigin = "anonymous";
      img.decoding = "async";
      img.src = url;
    });
  }
  async function svgToDataURL(svg) {
    return Promise.resolve().then(() => new XMLSerializer().serializeToString(svg)).then(encodeURIComponent).then((html) => `data:image/svg+xml;charset=utf-8,${html}`);
  }
  async function nodeToDataURL(node, width, height) {
    const xmlns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(xmlns, "svg");
    const foreignObject = document.createElementNS(xmlns, "foreignObject");
    svg.setAttribute("width", `${width}`);
    svg.setAttribute("height", `${height}`);
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
    foreignObject.setAttribute("width", "100%");
    foreignObject.setAttribute("height", "100%");
    foreignObject.setAttribute("x", "0");
    foreignObject.setAttribute("y", "0");
    foreignObject.setAttribute("externalResourcesRequired", "true");
    svg.appendChild(foreignObject);
    foreignObject.appendChild(node);
    return svgToDataURL(svg);
  }
  var isInstanceOfElement = (node, instance) => {
    if (node instanceof instance)
      return true;
    const nodePrototype = Object.getPrototypeOf(node);
    if (nodePrototype === null)
      return false;
    return nodePrototype.constructor.name === instance.name || isInstanceOfElement(nodePrototype, instance);
  };

  // node_modules/html-to-image/es/clone-pseudos.js
  function formatCSSText(style) {
    const content = style.getPropertyValue("content");
    return `${style.cssText} content: '${content.replace(/'|"/g, "")}';`;
  }
  function formatCSSProperties(style, options) {
    return getStyleProperties(options).map((name) => {
      const value = style.getPropertyValue(name);
      const priority = style.getPropertyPriority(name);
      return `${name}: ${value}${priority ? " !important" : ""};`;
    }).join(" ");
  }
  function getPseudoElementStyle(className, pseudo, style, options) {
    const selector2 = `.${className}:${pseudo}`;
    const cssText = style.cssText ? formatCSSText(style) : formatCSSProperties(style, options);
    return document.createTextNode(`${selector2}{${cssText}}`);
  }
  function clonePseudoElement(nativeNode, clonedNode, pseudo, options) {
    const style = window.getComputedStyle(nativeNode, pseudo);
    const content = style.getPropertyValue("content");
    if (content === "" || content === "none") {
      return;
    }
    const className = uuid();
    try {
      clonedNode.className = `${clonedNode.className} ${className}`;
    } catch (err) {
      return;
    }
    const styleElement = document.createElement("style");
    styleElement.appendChild(getPseudoElementStyle(className, pseudo, style, options));
    clonedNode.appendChild(styleElement);
  }
  function clonePseudoElements(nativeNode, clonedNode, options) {
    clonePseudoElement(nativeNode, clonedNode, ":before", options);
    clonePseudoElement(nativeNode, clonedNode, ":after", options);
  }

  // node_modules/html-to-image/es/mimes.js
  var WOFF = "application/font-woff";
  var JPEG = "image/jpeg";
  var mimes = {
    woff: WOFF,
    woff2: WOFF,
    ttf: "application/font-truetype",
    eot: "application/vnd.ms-fontobject",
    png: "image/png",
    jpg: JPEG,
    jpeg: JPEG,
    gif: "image/gif",
    tiff: "image/tiff",
    svg: "image/svg+xml",
    webp: "image/webp"
  };
  function getExtension(url) {
    const match = /\.([^./]*?)$/g.exec(url);
    return match ? match[1] : "";
  }
  function getMimeType(url) {
    const extension = getExtension(url).toLowerCase();
    return mimes[extension] || "";
  }

  // node_modules/html-to-image/es/dataurl.js
  function getContentFromDataUrl(dataURL) {
    return dataURL.split(/,/)[1];
  }
  function isDataUrl(url) {
    return url.search(/^(data:)/) !== -1;
  }
  function makeDataUrl(content, mimeType) {
    return `data:${mimeType};base64,${content}`;
  }
  async function fetchAsDataURL(url, init, process2) {
    const res = await fetch(url, init);
    if (res.status === 404) {
      throw new Error(`Resource "${res.url}" not found`);
    }
    const blob = await res.blob();
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = reject;
      reader.onloadend = () => {
        try {
          resolve(process2({ res, result: reader.result }));
        } catch (error) {
          reject(error);
        }
      };
      reader.readAsDataURL(blob);
    });
  }
  var cache = {};
  function getCacheKey(url, contentType, includeQueryParams) {
    let key = url.replace(/\?.*/, "");
    if (includeQueryParams) {
      key = url;
    }
    if (/ttf|otf|eot|woff2?/i.test(key)) {
      key = key.replace(/.*\//, "");
    }
    return contentType ? `[${contentType}]${key}` : key;
  }
  async function resourceToDataURL(resourceUrl, contentType, options) {
    const cacheKey = getCacheKey(resourceUrl, contentType, options.includeQueryParams);
    if (cache[cacheKey] != null) {
      return cache[cacheKey];
    }
    if (options.cacheBust) {
      resourceUrl += (/\?/.test(resourceUrl) ? "&" : "?") + (/* @__PURE__ */ new Date()).getTime();
    }
    let dataURL;
    try {
      const content = await fetchAsDataURL(resourceUrl, options.fetchRequestInit, ({ res, result }) => {
        if (!contentType) {
          contentType = res.headers.get("Content-Type") || "";
        }
        return getContentFromDataUrl(result);
      });
      dataURL = makeDataUrl(content, contentType);
    } catch (error) {
      dataURL = options.imagePlaceholder || "";
      let msg = `Failed to fetch resource: ${resourceUrl}`;
      if (error) {
        msg = typeof error === "string" ? error : error.message;
      }
      if (msg) {
        console.warn(msg);
      }
    }
    cache[cacheKey] = dataURL;
    return dataURL;
  }

  // node_modules/html-to-image/es/clone-node.js
  async function cloneCanvasElement(canvas) {
    const dataURL = canvas.toDataURL();
    if (dataURL === "data:,") {
      return canvas.cloneNode(false);
    }
    return createImage(dataURL);
  }
  async function cloneVideoElement(video, options) {
    if (video.currentSrc) {
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      canvas.width = video.clientWidth;
      canvas.height = video.clientHeight;
      ctx === null || ctx === void 0 ? void 0 : ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const dataURL2 = canvas.toDataURL();
      return createImage(dataURL2);
    }
    const poster = video.poster;
    const contentType = getMimeType(poster);
    const dataURL = await resourceToDataURL(poster, contentType, options);
    return createImage(dataURL);
  }
  async function cloneIFrameElement(iframe, options) {
    var _a;
    try {
      if ((_a = iframe === null || iframe === void 0 ? void 0 : iframe.contentDocument) === null || _a === void 0 ? void 0 : _a.body) {
        return await cloneNode(iframe.contentDocument.body, options, true);
      }
    } catch (_b) {
    }
    return iframe.cloneNode(false);
  }
  async function cloneSingleNode(node, options) {
    if (isInstanceOfElement(node, HTMLCanvasElement)) {
      return cloneCanvasElement(node);
    }
    if (isInstanceOfElement(node, HTMLVideoElement)) {
      return cloneVideoElement(node, options);
    }
    if (isInstanceOfElement(node, HTMLIFrameElement)) {
      return cloneIFrameElement(node, options);
    }
    return node.cloneNode(isSVGElement(node));
  }
  var isSlotElement = (node) => node.tagName != null && node.tagName.toUpperCase() === "SLOT";
  var isSVGElement = (node) => node.tagName != null && node.tagName.toUpperCase() === "SVG";
  async function cloneChildren(nativeNode, clonedNode, options) {
    var _a, _b;
    if (isSVGElement(clonedNode)) {
      return clonedNode;
    }
    let children = [];
    if (isSlotElement(nativeNode) && nativeNode.assignedNodes) {
      children = toArray(nativeNode.assignedNodes());
    } else if (isInstanceOfElement(nativeNode, HTMLIFrameElement) && ((_a = nativeNode.contentDocument) === null || _a === void 0 ? void 0 : _a.body)) {
      children = toArray(nativeNode.contentDocument.body.childNodes);
    } else {
      children = toArray(((_b = nativeNode.shadowRoot) !== null && _b !== void 0 ? _b : nativeNode).childNodes);
    }
    if (children.length === 0 || isInstanceOfElement(nativeNode, HTMLVideoElement)) {
      return clonedNode;
    }
    await children.reduce((deferred, child) => deferred.then(() => cloneNode(child, options)).then((clonedChild) => {
      if (clonedChild) {
        clonedNode.appendChild(clonedChild);
      }
    }), Promise.resolve());
    return clonedNode;
  }
  function cloneCSSStyle(nativeNode, clonedNode, options) {
    const targetStyle = clonedNode.style;
    if (!targetStyle) {
      return;
    }
    const sourceStyle = window.getComputedStyle(nativeNode);
    if (sourceStyle.cssText) {
      targetStyle.cssText = sourceStyle.cssText;
      targetStyle.transformOrigin = sourceStyle.transformOrigin;
    } else {
      getStyleProperties(options).forEach((name) => {
        let value = sourceStyle.getPropertyValue(name);
        if (name === "font-size" && value.endsWith("px")) {
          const reducedFont = Math.floor(parseFloat(value.substring(0, value.length - 2))) - 0.1;
          value = `${reducedFont}px`;
        }
        if (isInstanceOfElement(nativeNode, HTMLIFrameElement) && name === "display" && value === "inline") {
          value = "block";
        }
        if (name === "d" && clonedNode.getAttribute("d")) {
          value = `path(${clonedNode.getAttribute("d")})`;
        }
        targetStyle.setProperty(name, value, sourceStyle.getPropertyPriority(name));
      });
    }
  }
  function cloneInputValue(nativeNode, clonedNode) {
    if (isInstanceOfElement(nativeNode, HTMLTextAreaElement)) {
      clonedNode.innerHTML = nativeNode.value;
    }
    if (isInstanceOfElement(nativeNode, HTMLInputElement)) {
      clonedNode.setAttribute("value", nativeNode.value);
    }
  }
  function cloneSelectValue(nativeNode, clonedNode) {
    if (isInstanceOfElement(nativeNode, HTMLSelectElement)) {
      const clonedSelect = clonedNode;
      const selectedOption = Array.from(clonedSelect.children).find((child) => nativeNode.value === child.getAttribute("value"));
      if (selectedOption) {
        selectedOption.setAttribute("selected", "");
      }
    }
  }
  function decorate(nativeNode, clonedNode, options) {
    if (isInstanceOfElement(clonedNode, Element)) {
      cloneCSSStyle(nativeNode, clonedNode, options);
      clonePseudoElements(nativeNode, clonedNode, options);
      cloneInputValue(nativeNode, clonedNode);
      cloneSelectValue(nativeNode, clonedNode);
    }
    return clonedNode;
  }
  async function ensureSVGSymbols(clone, options) {
    const uses = clone.querySelectorAll ? clone.querySelectorAll("use") : [];
    if (uses.length === 0) {
      return clone;
    }
    const processedDefs = {};
    for (let i = 0; i < uses.length; i++) {
      const use = uses[i];
      const id = use.getAttribute("xlink:href");
      if (id) {
        const exist = clone.querySelector(id);
        const definition = document.querySelector(id);
        if (!exist && definition && !processedDefs[id]) {
          processedDefs[id] = await cloneNode(definition, options, true);
        }
      }
    }
    const nodes = Object.values(processedDefs);
    if (nodes.length) {
      const ns = "http://www.w3.org/1999/xhtml";
      const svg = document.createElementNS(ns, "svg");
      svg.setAttribute("xmlns", ns);
      svg.style.position = "absolute";
      svg.style.width = "0";
      svg.style.height = "0";
      svg.style.overflow = "hidden";
      svg.style.display = "none";
      const defs = document.createElementNS(ns, "defs");
      svg.appendChild(defs);
      for (let i = 0; i < nodes.length; i++) {
        defs.appendChild(nodes[i]);
      }
      clone.appendChild(svg);
    }
    return clone;
  }
  async function cloneNode(node, options, isRoot) {
    if (!isRoot && options.filter && !options.filter(node)) {
      return null;
    }
    return Promise.resolve(node).then((clonedNode) => cloneSingleNode(clonedNode, options)).then((clonedNode) => cloneChildren(node, clonedNode, options)).then((clonedNode) => decorate(node, clonedNode, options)).then((clonedNode) => ensureSVGSymbols(clonedNode, options));
  }

  // node_modules/html-to-image/es/embed-resources.js
  var URL_REGEX = /url\((['"]?)([^'"]+?)\1\)/g;
  var URL_WITH_FORMAT_REGEX = /url\([^)]+\)\s*format\((["']?)([^"']+)\1\)/g;
  var FONT_SRC_REGEX = /src:\s*(?:url\([^)]+\)\s*format\([^)]+\)[,;]\s*)+/g;
  function toRegex(url) {
    const escaped = url.replace(/([.*+?^${}()|\[\]\/\\])/g, "\\$1");
    return new RegExp(`(url\\(['"]?)(${escaped})(['"]?\\))`, "g");
  }
  function parseURLs(cssText) {
    const urls = [];
    cssText.replace(URL_REGEX, (raw, quotation, url) => {
      urls.push(url);
      return raw;
    });
    return urls.filter((url) => !isDataUrl(url));
  }
  async function embed(cssText, resourceURL, baseURL, options, getContentFromUrl) {
    try {
      const resolvedURL = baseURL ? resolveUrl(resourceURL, baseURL) : resourceURL;
      const contentType = getMimeType(resourceURL);
      let dataURL;
      if (getContentFromUrl) {
        const content = await getContentFromUrl(resolvedURL);
        dataURL = makeDataUrl(content, contentType);
      } else {
        dataURL = await resourceToDataURL(resolvedURL, contentType, options);
      }
      return cssText.replace(toRegex(resourceURL), `$1${dataURL}$3`);
    } catch (error) {
    }
    return cssText;
  }
  function filterPreferredFontFormat(str, { preferredFontFormat }) {
    return !preferredFontFormat ? str : str.replace(FONT_SRC_REGEX, (match) => {
      while (true) {
        const [src, , format] = URL_WITH_FORMAT_REGEX.exec(match) || [];
        if (!format) {
          return "";
        }
        if (format === preferredFontFormat) {
          return `src: ${src};`;
        }
      }
    });
  }
  function shouldEmbed(url) {
    return url.search(URL_REGEX) !== -1;
  }
  async function embedResources(cssText, baseUrl, options) {
    if (!shouldEmbed(cssText)) {
      return cssText;
    }
    const filteredCSSText = filterPreferredFontFormat(cssText, options);
    const urls = parseURLs(filteredCSSText);
    return urls.reduce((deferred, url) => deferred.then((css) => embed(css, url, baseUrl, options)), Promise.resolve(filteredCSSText));
  }

  // node_modules/html-to-image/es/embed-images.js
  async function embedProp(propName, node, options) {
    var _a;
    const propValue = (_a = node.style) === null || _a === void 0 ? void 0 : _a.getPropertyValue(propName);
    if (propValue) {
      const cssString = await embedResources(propValue, null, options);
      node.style.setProperty(propName, cssString, node.style.getPropertyPriority(propName));
      return true;
    }
    return false;
  }
  async function embedBackground(clonedNode, options) {
    ;
    await embedProp("background", clonedNode, options) || await embedProp("background-image", clonedNode, options);
    await embedProp("mask", clonedNode, options) || await embedProp("-webkit-mask", clonedNode, options) || await embedProp("mask-image", clonedNode, options) || await embedProp("-webkit-mask-image", clonedNode, options);
  }
  async function embedImageNode(clonedNode, options) {
    const isImageElement = isInstanceOfElement(clonedNode, HTMLImageElement);
    if (!(isImageElement && !isDataUrl(clonedNode.src)) && !(isInstanceOfElement(clonedNode, SVGImageElement) && !isDataUrl(clonedNode.href.baseVal))) {
      return;
    }
    const url = isImageElement ? clonedNode.src : clonedNode.href.baseVal;
    const dataURL = await resourceToDataURL(url, getMimeType(url), options);
    await new Promise((resolve, reject) => {
      clonedNode.onload = resolve;
      clonedNode.onerror = options.onImageErrorHandler ? (...attributes) => {
        try {
          resolve(options.onImageErrorHandler(...attributes));
        } catch (error) {
          reject(error);
        }
      } : reject;
      const image = clonedNode;
      if (image.decode) {
        image.decode = resolve;
      }
      if (image.loading === "lazy") {
        image.loading = "eager";
      }
      if (isImageElement) {
        clonedNode.srcset = "";
        clonedNode.src = dataURL;
      } else {
        clonedNode.href.baseVal = dataURL;
      }
    });
  }
  async function embedChildren(clonedNode, options) {
    const children = toArray(clonedNode.childNodes);
    const deferreds = children.map((child) => embedImages(child, options));
    await Promise.all(deferreds).then(() => clonedNode);
  }
  async function embedImages(clonedNode, options) {
    if (isInstanceOfElement(clonedNode, Element)) {
      await embedBackground(clonedNode, options);
      await embedImageNode(clonedNode, options);
      await embedChildren(clonedNode, options);
    }
  }

  // node_modules/html-to-image/es/apply-style.js
  function applyStyle(node, options) {
    const { style } = node;
    if (options.backgroundColor) {
      style.backgroundColor = options.backgroundColor;
    }
    if (options.width) {
      style.width = `${options.width}px`;
    }
    if (options.height) {
      style.height = `${options.height}px`;
    }
    const manual = options.style;
    if (manual != null) {
      Object.keys(manual).forEach((key) => {
        style[key] = manual[key];
      });
    }
    return node;
  }

  // node_modules/html-to-image/es/embed-webfonts.js
  var cssFetchCache = {};
  async function fetchCSS(url) {
    let cache2 = cssFetchCache[url];
    if (cache2 != null) {
      return cache2;
    }
    const res = await fetch(url);
    const cssText = await res.text();
    cache2 = { url, cssText };
    cssFetchCache[url] = cache2;
    return cache2;
  }
  async function embedFonts(data, options) {
    let cssText = data.cssText;
    const regexUrl = /url\(["']?([^"')]+)["']?\)/g;
    const fontLocs = cssText.match(/url\([^)]+\)/g) || [];
    const loadFonts = fontLocs.map(async (loc) => {
      let url = loc.replace(regexUrl, "$1");
      if (!url.startsWith("https://")) {
        url = new URL(url, data.url).href;
      }
      return fetchAsDataURL(url, options.fetchRequestInit, ({ result }) => {
        cssText = cssText.replace(loc, `url(${result})`);
        return [loc, result];
      });
    });
    return Promise.all(loadFonts).then(() => cssText);
  }
  function parseCSS(source) {
    if (source == null) {
      return [];
    }
    const result = [];
    const commentsRegex = /(\/\*[\s\S]*?\*\/)/gi;
    let cssText = source.replace(commentsRegex, "");
    const keyframesRegex = new RegExp("((@.*?keyframes [\\s\\S]*?){([\\s\\S]*?}\\s*?)})", "gi");
    while (true) {
      const matches = keyframesRegex.exec(cssText);
      if (matches === null) {
        break;
      }
      result.push(matches[0]);
    }
    cssText = cssText.replace(keyframesRegex, "");
    const importRegex = /@import[\s\S]*?url\([^)]*\)[\s\S]*?;/gi;
    const combinedCSSRegex = "((\\s*?(?:\\/\\*[\\s\\S]*?\\*\\/)?\\s*?@media[\\s\\S]*?){([\\s\\S]*?)}\\s*?})|(([\\s\\S]*?){([\\s\\S]*?)})";
    const unifiedRegex = new RegExp(combinedCSSRegex, "gi");
    while (true) {
      let matches = importRegex.exec(cssText);
      if (matches === null) {
        matches = unifiedRegex.exec(cssText);
        if (matches === null) {
          break;
        } else {
          importRegex.lastIndex = unifiedRegex.lastIndex;
        }
      } else {
        unifiedRegex.lastIndex = importRegex.lastIndex;
      }
      result.push(matches[0]);
    }
    return result;
  }
  async function getCSSRules(styleSheets, options) {
    const ret = [];
    const deferreds = [];
    styleSheets.forEach((sheet) => {
      if ("cssRules" in sheet) {
        try {
          toArray(sheet.cssRules || []).forEach((item, index) => {
            if (item.type === CSSRule.IMPORT_RULE) {
              let importIndex = index + 1;
              const url = item.href;
              const deferred = fetchCSS(url).then((metadata) => embedFonts(metadata, options)).then((cssText) => parseCSS(cssText).forEach((rule) => {
                try {
                  sheet.insertRule(rule, rule.startsWith("@import") ? importIndex += 1 : sheet.cssRules.length);
                } catch (error) {
                  console.error("Error inserting rule from remote css", {
                    rule,
                    error
                  });
                }
              })).catch((e) => {
                console.error("Error loading remote css", e.toString());
              });
              deferreds.push(deferred);
            }
          });
        } catch (e) {
          const inline = styleSheets.find((a) => a.href == null) || document.styleSheets[0];
          if (sheet.href != null) {
            deferreds.push(fetchCSS(sheet.href).then((metadata) => embedFonts(metadata, options)).then((cssText) => parseCSS(cssText).forEach((rule) => {
              inline.insertRule(rule, inline.cssRules.length);
            })).catch((err) => {
              console.error("Error loading remote stylesheet", err);
            }));
          }
          console.error("Error inlining remote css file", e);
        }
      }
    });
    return Promise.all(deferreds).then(() => {
      styleSheets.forEach((sheet) => {
        if ("cssRules" in sheet) {
          try {
            toArray(sheet.cssRules || []).forEach((item) => {
              ret.push(item);
            });
          } catch (e) {
            console.error(`Error while reading CSS rules from ${sheet.href}`, e);
          }
        }
      });
      return ret;
    });
  }
  function getWebFontRules(cssRules) {
    return cssRules.filter((rule) => rule.type === CSSRule.FONT_FACE_RULE).filter((rule) => shouldEmbed(rule.style.getPropertyValue("src")));
  }
  async function parseWebFontRules(node, options) {
    if (node.ownerDocument == null) {
      throw new Error("Provided element is not within a Document");
    }
    const styleSheets = toArray(node.ownerDocument.styleSheets);
    const cssRules = await getCSSRules(styleSheets, options);
    return getWebFontRules(cssRules);
  }
  function normalizeFontFamily(font) {
    return font.trim().replace(/["']/g, "");
  }
  function getUsedFonts(node) {
    const fonts = /* @__PURE__ */ new Set();
    function traverse(node2) {
      const fontFamily = node2.style.fontFamily || getComputedStyle(node2).fontFamily;
      fontFamily.split(",").forEach((font) => {
        fonts.add(normalizeFontFamily(font));
      });
      Array.from(node2.children).forEach((child) => {
        if (child instanceof HTMLElement) {
          traverse(child);
        }
      });
    }
    traverse(node);
    return fonts;
  }
  async function getWebFontCSS(node, options) {
    const rules = await parseWebFontRules(node, options);
    const usedFonts = getUsedFonts(node);
    const cssTexts = await Promise.all(rules.filter((rule) => usedFonts.has(normalizeFontFamily(rule.style.fontFamily))).map((rule) => {
      const baseUrl = rule.parentStyleSheet ? rule.parentStyleSheet.href : null;
      return embedResources(rule.cssText, baseUrl, options);
    }));
    return cssTexts.join("\n");
  }
  async function embedWebFonts(clonedNode, options) {
    const cssText = options.fontEmbedCSS != null ? options.fontEmbedCSS : options.skipFonts ? null : await getWebFontCSS(clonedNode, options);
    if (cssText) {
      const styleNode = document.createElement("style");
      const sytleContent = document.createTextNode(cssText);
      styleNode.appendChild(sytleContent);
      if (clonedNode.firstChild) {
        clonedNode.insertBefore(styleNode, clonedNode.firstChild);
      } else {
        clonedNode.appendChild(styleNode);
      }
    }
  }

  // node_modules/html-to-image/es/index.js
  async function toSvg(node, options = {}) {
    const { width, height } = getImageSize(node, options);
    const clonedNode = await cloneNode(node, options, true);
    await embedWebFonts(clonedNode, options);
    await embedImages(clonedNode, options);
    applyStyle(clonedNode, options);
    const datauri = await nodeToDataURL(clonedNode, width, height);
    return datauri;
  }

  // scripts/utils/config.js
  var CONFIG = {
    // Content processing
    CHUNK_SIZE: 5e4,
    // Characters per chunk for AI extraction
    CHUNK_OVERLAP: 3e3,
    // Overlap between chunks to avoid cut-off content
    MAX_HTML_FOR_ANALYSIS: 45e4,
    // Max HTML characters sent for selector analysis
    TRANSLATION_CHUNK_SIZE: 2e4,
    // Characters per translation batch
    TRANSLATION_BATCH_MAX_FIELDS: 32,
    // Timeouts
    API_TIMEOUT_MS: 10 * 60 * 1e3,
    TRANSLATION_API_TIMEOUT_MS: 10 * 60 * 1e3,
    PROCESSING_INACTIVITY_TIMEOUT_MS: 10 * 60 * 1e3,
    STATE_EXPIRY_MS: 7 * 24 * 60 * 60 * 1e3,
    // 7 days - stale state threshold (increased for very long operations like 1000-page PDFs)
    // Long-running operations timeouts (for very large articles/audio files and large PDFs up to 1000 pages)
    ABSOLUTE_MAX_OPERATION_TIMEOUT_MS: 10 * 24 * 60 * 60 * 1e3,
    // 10 days (240 hours) - absolute maximum (safety limit for stuck operations, supports even larger PDFs)
    OFFScreen_TTS_TIMEOUT_BASE: 60 * 1e3,
    // 60 seconds base timeout
    OFFScreen_TTS_TIMEOUT_PER_CHAR: 100,
    // 100ms per character
    OFFScreen_TTS_TIMEOUT_MAX: 7 * 24 * 60 * 60 * 1e3,
    // 7 days (168 hours) - initial estimate maximum (supports very long audio generation)
    // PDF processing timeouts (for very large PDFs up to 1000 pages)
    PDF_FIRST_PAGE_RENDER_TIMEOUT_MS: 10 * 60 * 1e3,
    // 10 minutes - timeout for first page render (longer for initialization)
    PDF_RENDER_TIMEOUT_MS: 5 * 60 * 1e3,
    // 5 minutes - timeout for PDF page rendering (increased from 60 seconds for 1000-page PDFs)
    PDF_PARSE_TIMEOUT_MS: 5 * 60 * 1e3,
    // 5 minutes - timeout for PDF parsing (increased from 30 seconds for 1000-page PDFs)
    // Audio cleanup
    // Worker inactivity timeout
    WORKER_INACTIVITY_TIMEOUT_MS: 5 * 60 * 1e3,
    // 5 minutes - timeout for worker inactivity
    // Offscreen TTS cleanup timeout
    // Keep-alive
    KEEP_ALIVE_INTERVAL: 1,
    // Minutes (>=1 min per MV3 requirement)
    // State thresholds
    RESET_THRESHOLD_MS: 60 * 1e3,
    // 1 minute - threshold for resetting state on extension reload
    SUMMARY_TIMEOUT_MS: 10 * 60 * 1e3,
    // 10 minutes - timeout for summary generation (will abort and show error)
    KEY_THESES_TIMEOUT_MS: 10 * 60 * 1e3,
    MAX_UPDATE_QUEUE_SIZE: 100,
    // Maximum number of queued state updates (prevents memory leaks)
    // Retry configuration
    RETRY_MAX_ATTEMPTS: 2,
    RETRY_DELAYS: [2e3, 5e3],
    RETRY_MAX_DELAY_MS: 60 * 1e3,
    RETRY_TIMEOUT_MS: 10 * 60 * 1e3,
    // A narration makes many paid requests in a row. A short limit window must not end the whole job.
    SPEECH_RETRY: { maxRetries: 4, delays: [2e3, 5e3, 15e3, 3e4] },
    RETRYABLE_STATUS_CODES: [429, 500, 502, 503, 504],
    // HTTP status codes that trigger retry
    RETRY_NETWORK_ERRORS: true,
    // Retry on network errors (timeout, connection failed, etc.)
    // UI and Event Handling
    UI_DEBOUNCE_DELAY: 500,
    // ms - debounce delay for UI settings saves (popup)
    UI_ASYNC_DEFER_DELAY: 0,
    // ms - delay for deferring async work (0 = next tick)
    // Storage
    STORAGE_SAVE_DEBOUNCE: 5e3,
    // ms - debounce for storage saves (background) - OPTIMIZED: increased from 500ms to 5s to reduce load
    STORAGE_SAVE_DEBOUNCE_AUDIO: 3e3,
    // ms - debounce for audio storage saves (longer to avoid blocking WASM operations)
    // TTS and Audio
    OFFLINE_TTS_RETRY_DELAY: 300,
    // ms - retry delay after native message delivery fails
    // Video Processing
    VIDEO_SUBTITLES_CHECK_INTERVAL: 200,
    // ms - interval for checking subtitle storage
    VIDEO_SUBTITLES_TIMEOUT: 6e4,
    // ms - timeout for subtitle extraction (60 seconds)
    VIDEO_SUBTITLES_RETRY_DELAY_1: 2e3,
    // ms - first retry delay for video subtitles
    VIDEO_SUBTITLES_RETRY_DELAY_2: 1e3,
    // ms - second retry delay for video subtitles
    VIDEO_SUBTITLES_WAIT_INTERVAL: 500,
    // ms - wait interval for video subtitles
    // Extraction
    EXTRACTION_AUTOMATIC_TIMEOUT: 3e4,
    // ms - timeout for automatic extraction (30 seconds)
    // Default values
    DEFAULT_AUDIO_SPEED: 1,
    // Default audio playback speed
    DEFAULT_AUDIO_FORMAT: "mp3",
    // Default audio format
    DEFAULT_RESPEECHER_VOICE: "samantha",
    // Default Respeecher English voice
    // Logging
    LOG_LEVEL: 2,
    // Log level: 0=DEBUG, 1=INFO, 2=WARN, 3=ERROR
    VERBOSE_LOGGING: false,
    // Include detailed content diagnostics during development
    MAX_LOG_DATA_SIZE: 1e5,
    // Maximum size of data object to log (in characters after JSON.stringify), larger objects will be truncated
    LOG_COLLECTION_MAX_SIZE: 1e4
    // Maximum number of logs in memory collection
  };
  function getDocumentLanguageTag(language) {
    const value = typeof language === "string" ? language.trim() : "";
    if (!value || ["auto", "unknown", "not detected"].includes(value.toLowerCase())) return "und";
    const tag = value.replace(/_/g, "-").replace(/^ua(?=-|$)/i, "uk");
    try {
      return Intl.getCanonicalLocales(tag)[0] || "und";
    } catch {
      return "und";
    }
  }
  var documentLanguageNames = new Intl.DisplayNames("en", { type: "language", fallback: "none" });

  // scripts/utils/html/image-bytes.js
  var MAX_IMAGE_BYTES = 50 * 1024 * 1024;
  function imageDataError(code) {
    let message = "The image could not be read.";
    let translationKey = "errorImageUnavailable";
    let translationParams = {};
    if (code === "IMAGE_TOO_LARGE") {
      translationParams = { maxMiB: MAX_IMAGE_BYTES / 1024 / 1024 };
      message = `Image exceeds the ${translationParams.maxMiB} MiB limit.`;
      translationKey = "errorImageTooLarge";
    } else if (code === "IMAGE_UNSAFE_URL" || code === "IMAGE_UNSAFE_REDIRECT") {
      message = "This image URL is not allowed.";
      translationKey = "errorImageUrlBlocked";
    } else if (code === "IMAGE_TIMEOUT") {
      message = "Image processing timed out.";
      translationKey = "errorTimeout";
    } else if (code === "IMAGE_CANCELLED") {
      message = "Image processing was cancelled.";
      translationKey = "statusCancelled";
    }
    return Object.assign(new Error(message), { code, translationKey, translationParams });
  }
  function detectImageMime(bytes) {
    const starts = (values) => values.every((value, index) => bytes[index] === value);
    const ascii = (start, end) => String.fromCharCode(...bytes.subarray(start, end));
    if (starts([137, 80, 78, 71, 13, 10, 26, 10])) return "image/png";
    if (starts([255, 216, 255])) return "image/jpeg";
    if (["GIF87a", "GIF89a"].includes(ascii(0, 6))) return "image/gif";
    if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
    if (ascii(4, 8) === "ftyp" && /avif|avis/.test(ascii(8, 32))) return "image/avif";
    if (starts([66, 77])) return "image/bmp";
    const comments = /^(?:\s*<!--[\s\S]*?-->)+/;
    const svgDoctype = /^\s*<!DOCTYPE\s+svg(?:\s+(?:SYSTEM\s+(?:"[^"]*"|'[^']*')|PUBLIC\s+(?:"[^"]*"|'[^']*')\s+(?:"[^"]*"|'[^']*')))?\s*>/;
    const prefix = new TextDecoder().decode(bytes.subarray(0, 4096)).replace(/^\s*<\?xml[\s\S]*?\?>/, "").replace(comments, "").replace(svgDoctype, "").replace(comments, "");
    if (/^\s*<svg(?:\s|>)/i.test(prefix)) return "image/svg+xml";
    throw imageDataError(bytes.length ? "IMAGE_UNSUPPORTED_TYPE" : "IMAGE_EMPTY");
  }
  async function readImageBytes(response) {
    const declared = response.headers?.get("content-length");
    if (declared && /^\d+$/.test(declared) && Number(declared) > MAX_IMAGE_BYTES) {
      await response.body?.cancel().catch(() => {
      });
      throw imageDataError("IMAGE_TOO_LARGE");
    }
    if (!response.body?.getReader) {
      const bytes2 = new Uint8Array(await response.arrayBuffer());
      if (bytes2.byteLength > MAX_IMAGE_BYTES) throw imageDataError("IMAGE_TOO_LARGE");
      return bytes2;
    }
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_IMAGE_BYTES) {
          await reader.cancel().catch(() => {
          });
          throw imageDataError("IMAGE_TOO_LARGE");
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return bytes;
  }
  function imageDataUrlBytes(url) {
    if (url.length > Math.ceil(MAX_IMAGE_BYTES / 3) * 4 + 512) throw imageDataError("IMAGE_TOO_LARGE");
    const match = url.match(/^data:(image\/[\w.+-]+)((?:;[^\r\n,]*)?),([\s\S]*)$/i);
    if (!match) throw imageDataError("IMAGE_UNSUPPORTED_TYPE");
    let bytes;
    try {
      if (/;base64(?:;|$)/i.test(match[2])) {
        const encoded = match[3].replace(/[\t\r\n ]/g, "");
        if (!/^[a-z\d+/]*={0,2}$/i.test(encoded)) throw new Error("Invalid base64");
        bytes = Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0));
      } else bytes = new TextEncoder().encode(decodeURIComponent(match[3]));
    } catch {
      throw imageDataError("IMAGE_INVALID_DATA");
    }
    if (bytes.byteLength > MAX_IMAGE_BYTES) throw imageDataError("IMAGE_TOO_LARGE");
    return bytes;
  }

  // scripts/extraction/extractor/text-utils.js
  function cleanHeadingText(text) {
    return text ? text.replace(/\uFFFC/g, "").replace(/\s+/g, " ").trim() : "";
  }
  function stripObjMarkers(text) {
    if (!text) return "";
    return text.replace(/\uFFFC/g, "").replace(/\s+/g, " ").trim();
  }
  function cleanLatexFormula(latex) {
    if (!latex) return "";
    const unwrap = (value) => {
      if (!value.startsWith("{")) return value;
      let depth = 0;
      for (let index = 0; index < value.length; index++) {
        if (value[index] === "\\") {
          index++;
          continue;
        }
        if (value[index] === "{") depth++;
        else if (value[index] === "}" && --depth === 0) return index === value.length - 1 ? value.slice(1, -1).trim() : value;
      }
      return value;
    };
    return unwrap(unwrap(latex.trim()).replace(/\\displaystyle(?![a-zA-Z])\s*/g, "").trim());
  }
  function normalizeHeadingForDedup(text) {
    return stripObjMarkers(text).toLowerCase().trim();
  }
  function looksLikeDate(text) {
    const trimmed = text.trim();
    if (trimmed.length > 50) return false;
    const datePatterns = [
      /^\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]\d{2,4}$/,
      // 12/31/2024
      /^\d{4}[\/\-\.]\d{1,2}[\/\-\.]\d{1,2}$/,
      // 2024-12-31
      /^[a-z]+\s+\d{1,2},?\s+\d{4}$/i,
      // January 15, 2024
      /^\d{1,2}\s+[a-z]+\s+\d{4}$/i,
      // 15 January 2024
      /^[a-z]+\s+\d{4}$/i,
      // January 2024
      /^\d{1,2}(st|nd|rd|th)\s+[a-z]+\s+\d{4}$/i
      // 15th January 2024
    ];
    return datePatterns.some((pattern) => pattern.test(trimmed));
  }
  function isRealHeading(element, win) {
    if (!element || !win) {
      return true;
    }
    const text = (element.textContent || "").trim();
    const cleanedText = cleanHeadingText(text);
    const tagName = element.tagName?.toLowerCase() || "unknown";
    let fontStyle = "normal";
    let fontSize = "";
    let fontWeight = "";
    let isItalic = false;
    let result = true;
    let reason = "";
    try {
      const style = win.getComputedStyle(element);
      fontStyle = style.fontStyle || "normal";
      fontSize = style.fontSize || "";
      fontWeight = style.fontWeight || "";
      isItalic = fontStyle === "italic" || fontStyle === "oblique";
      if (isItalic) {
        if (cleanedText.length < 20) {
          result = false;
          reason = `short italic text (${cleanedText.length} chars, italic)`;
        }
      }
    } catch (e) {
      reason = `style check failed: ${e.message}`;
    }
    return result;
  }

  // scripts/extraction/extractor/annotations.js
  var CONTROL_REGION = 'nav,form,input,select,textarea,[role="menu"],[role="menubar"],[role="listbox"],[role="tablist"],[role="navigation"]';
  var CITATION_REFERENCE = '[role="doc-biblioref"],[epub\\:type~="biblioref"],[rel~="citation"],[data-citation],.cite-ref';
  var NOTE_REGION = '[popover],[role~="doc-footnote"],[role~="doc-endnote"],[epub\\:type~="footnote"],[epub\\:type~="endnote"]';
  var NOTE_REFERENCE = '[role~="doc-noteref"],[epub\\:type~="noteref"],[data-footnote-ref]';
  function isAuthoredAnnotation(target) {
    return !!target && !target.matches(CONTROL_REGION) && !target.querySelector(CONTROL_REGION);
  }
  function reuseAnnotationCitations(content, dependencies, document2) {
    const paragraphKey = (item) => {
      if (item.type !== "paragraph" || !item.html?.includes("<a")) return null;
      const fragment = document2.createElement("template");
      fragment.innerHTML = item.html;
      const links = Array.from(fragment.content.querySelectorAll("a[href]"), (link) => link.getAttribute("href"));
      if (!links.length || !links.every((link) => /^https?:\/\//i.test(link))) return null;
      return JSON.stringify([fragment.content.textContent.trim().replace(/\s+/g, " "), links]);
    };
    const bodyParagraphs = /* @__PURE__ */ new Map();
    for (const item of content) {
      const key = paragraphKey(item);
      if (key) bodyParagraphs.set(key, bodyParagraphs.has(key) ? null : item);
    }
    const aliases = /* @__PURE__ */ new Map();
    for (const { target, label, items, citation } of dependencies) {
      if (!items.length) continue;
      const key = citation && target.hasAttribute("popover") && items.length === 1 ? paragraphKey(items[0]) : null;
      const existing = key ? bodyParagraphs.get(key) : null;
      if (existing) {
        existing.id ||= target.id;
        if (existing.id !== target.id) aliases.set("#" + target.id, "#" + existing.id);
        continue;
      }
      content.push({ type: "heading", level: 3, text: label, format: "text", id: target.id }, ...items);
    }
    if (!aliases.size) return;
    const rewrite = (html) => {
      if (!html?.includes("doc-noteref")) return html;
      const fragment = document2.createElement("template");
      fragment.innerHTML = html;
      for (const link of Array.from(fragment.content.querySelectorAll('a[role="doc-noteref"][href]'))) {
        const alias = aliases.get(link.getAttribute("href"));
        if (alias) link.setAttribute("href", alias);
      }
      return fragment.innerHTML;
    };
    for (const item of content) {
      if (item.html) {
        const html = rewrite(item.html);
        if (item.text === item.html) item.text = html;
        item.html = html;
      }
      if (item.caption) item.caption = rewrite(item.caption);
      if (item.headers) item.headers = item.headers.map(rewrite);
      if (item.rows) item.rows = item.rows.map((row) => row.map(rewrite));
      for (const entry of item.items || []) if (typeof entry === "object" && entry.html) entry.html = rewrite(entry.html);
    }
  }
  function emittedReadingIds(content, document2) {
    const ids = /* @__PURE__ */ new Set();
    const fragment = document2.createElement("template");
    for (const item of content) {
      if (item.id) ids.add(item.id);
      const html = [item.html, item.caption, ...item.headers || [], ...(item.rows || []).flat()];
      for (const part of item.items || []) if (typeof part === "object") {
        if (part.id) ids.add(part.id);
        html.push(part.html);
      }
      for (const value of html) {
        if (!value?.includes("id=")) continue;
        fragment.innerHTML = value;
        for (const target of Array.from(fragment.content.querySelectorAll("[id]"))) ids.add(target.id);
      }
    }
    return ids;
  }
  function getAnnotationTarget(reference) {
    if (reference.closest("pre,code,math,mjx-container,.MathJax,.katex")) return null;
    if (reference.tagName === "A" && isDocumentNoteReference(reference)) {
      const target = getDocumentFragmentTarget(reference);
      return isAuthoredAnnotation(target) ? target : null;
    }
    if (!reference.matches('button,[role="button"],a')) return null;
    if (!reference.closest("p,li,h1,h2,h3,h4,h5,h6,td,th,figcaption,blockquote")) return null;
    for (const attribute of ["popovertarget", "aria-describedby", "aria-controls"]) {
      for (const id of (reference.getAttribute(attribute) || "").split(/\s+/).filter(Boolean)) {
        const target = reference.ownerDocument.getElementById(id);
        if (!isAuthoredAnnotation(target) || target.contains(reference)) continue;
        if (attribute !== "popovertarget" && !target.closest(NOTE_REGION) && !reference.matches(`${NOTE_REFERENCE},${CITATION_REFERENCE}`)) continue;
        if (target.textContent?.trim() && (target.matches("p,li,blockquote,pre,[popover]") || target.querySelector("p,li,blockquote,pre"))) return target;
      }
    }
    return null;
  }
  function collectAnnotationTargets(elements, emittedIds, excludedSelectors = [], accept = (reference) => !!reference) {
    const pending = elements.map((owner) => ({ owner, projected: false }));
    const visited = /* @__PURE__ */ new Set(), targets = [], seenTargets = /* @__PURE__ */ new Set();
    while (pending.length) {
      const { owner, projected } = pending.shift();
      if (visited.has(owner)) continue;
      visited.add(owner);
      const references = [owner, ...Array.from(owner.querySelectorAll('a,button,[role="button"]'))];
      for (const reference of references) {
        if (isSourceExcluded(reference, excludedSelectors)) continue;
        const target = getAnnotationTarget(reference);
        if (!target || seenTargets.has(target) || emittedIds.has(target.id) || isSourceExcluded(target, excludedSelectors)) continue;
        if (!projected && !accept(reference)) continue;
        seenTargets.add(target);
        const clone = cloneAnnotationContent(target, excludedSelectors);
        targets.push({
          target,
          clone,
          citation: reference.matches(CITATION_REFERENCE),
          label: reference.textContent?.trim() || reference.getAttribute("aria-label") || "Note"
        });
        pending.push({ owner: clone, projected: true });
      }
    }
    return targets;
  }
  function cloneAnnotationContent(target, exclusions = []) {
    let clone = cloneReadingContent(target, exclusions, null, { disclosed: true });
    for (const nested of Array.from(clone.querySelectorAll("[popover],script,style,template"))) nested.remove();
    for (const attribute of ["id", "popover", "hidden", "aria-hidden", "style", "class", "role"]) clone.removeAttribute(attribute);
    if (["LI", "DD", "DT", "SPAN", "DIALOG"].includes(clone.tagName)) {
      const wrapper = target.ownerDocument.createElement("div");
      wrapper.append(...clone.childNodes);
      clone = wrapper;
    }
    return clone;
  }
  function materializeAnnotationReferences(clone) {
    for (const reference of Array.from(clone.querySelectorAll('button,[role="button"],a'))) {
      if (reference.closest("pre,code,math,mjx-container,.MathJax,.katex")) continue;
      const target = getAnnotationTarget(reference);
      if (!target?.id) {
        if (reference.matches('button,[role="button"]')) reference.remove();
        continue;
      }
      if (reference.tagName === "A" && reference.hasAttribute("href")) continue;
      const anchor = clone.ownerDocument.createElement("a");
      anchor.setAttribute("href", "#" + target.id);
      anchor.setAttribute("role", "doc-noteref");
      const visibleLabel = reference.textContent?.trim();
      anchor.textContent = visibleLabel || reference.getAttribute("aria-label") || "Note";
      if (visibleLabel) reference.replaceWith(anchor);
      else {
        const marker = clone.ownerDocument.createElement("sup");
        marker.append(anchor);
        reference.replaceWith(" ", marker);
      }
    }
  }

  // scripts/extraction/extractor/inline-content.js
  var MATHML = "http://www.w3.org/1998/Math/MathML";
  var MATH_TOKENS = ["mi", "mn", "mo", "mtext"];
  var MATH_GROUPS = ["math", "semantics", "mrow", "mstyle", "msup", "msub"];
  var MATH_BOOKKEEPING = /^(?:id|about|typeof|data-mw|data-mjx-[\w-]+)$/;
  var MATH_LAYOUT = ["mfrac", "msqrt", "msubsup", "mspace", "mtable", "mtr", "mtd"];
  function presentationChildren(element) {
    const children = Array.from(element.children);
    if (element.localName !== "semantics") return children;
    return children.slice(0, 1).filter((child) => child.namespaceURI === MATHML && !["annotation", "annotation-xml"].includes(child.localName));
  }
  function renderSimpleMathMl(math, outputDocument = math.ownerDocument, allowLinearLayout = false) {
    try {
      let render = function(element) {
        if (element.namespaceURI !== MATHML) return null;
        const tag = element.localName;
        if (!MATH_TOKENS.includes(tag) && !MATH_GROUPS.includes(tag) && !(allowLinearLayout && MATH_LAYOUT.includes(tag))) return null;
        for (const attribute of Array.from(element.attributes)) {
          if (attribute.name === "class" || attribute.name.startsWith("data-semantic-") || attribute.name === "data-speech-node") continue;
          if (tag === "math" && (attribute.name === "xmlns" || attribute.name === "display" && /^(inline|block)$/.test(attribute.value))) continue;
          if (MATH_BOOKKEEPING.test(attribute.name)) continue;
          if (tag === "mstyle" && ["displaystyle", "scriptlevel"].includes(attribute.name)) continue;
          if (tag === "mo" && attribute.name === "stretchy" && /^(true|false)$/.test(attribute.value)) continue;
          if (allowLinearLayout && (tag === "mspace" && ["width", "height", "depth"].includes(attribute.name) || ["mtable", "mtd", "mtr"].includes(tag) && ["columnalign", "rowalign", "columnspacing", "rowspacing"].includes(attribute.name))) continue;
          return null;
        }
        if (MATH_TOKENS.includes(tag)) {
          if (Array.from(element.childNodes).some((node) => node.nodeType !== 3) || !element.textContent) return null;
          return outputDocument.createTextNode(element.textContent);
        }
        if (tag === "mspace") return element.childNodes.length ? null : outputDocument.createTextNode(" ");
        if (Array.from(element.childNodes).some((node) => node.nodeType !== 1 && (node.nodeType !== 3 || node.textContent?.trim()))) return null;
        const children = presentationChildren(element);
        if (!children.length || ["msup", "msub", "mfrac"].includes(tag) && children.length !== 2 || tag === "msubsup" && children.length !== 3) return null;
        const parts = children.map(render);
        if (parts.some((part) => !part)) return null;
        const result = outputDocument.createDocumentFragment();
        const scripted = (name, content) => {
          const node = outputDocument.createElement(name);
          node.append(content);
          return node;
        };
        if (tag === "msup") result.append(parts[0], scripted("sup", parts[1]));
        else if (tag === "msub") result.append(parts[0], scripted("sub", parts[1]));
        else if (tag === "msubsup") result.append(parts[0], scripted("sub", parts[1]), scripted("sup", parts[2]));
        else if (tag === "mfrac") result.append("(", parts[0], ")/(", parts[1], ")");
        else if (tag === "msqrt") result.append("√(", ...parts, ")");
        else parts.forEach((part, index) => {
          if (index && tag === "mtable") result.append(outputDocument.createElement("br"));
          if (index && tag === "mtr") result.append(" ");
          result.append(part);
        });
        return result;
      };
      if (math.localName !== "math") return null;
      return render(math);
    } catch (_) {
      return null;
    }
  }
  function presentationMathText(element) {
    if (element.namespaceURI !== MATHML || ["annotation", "annotation-xml"].includes(element.localName)) return "";
    const group = (text) => Array.from(text).length > 1 ? `(${text})` : text;
    const parts = presentationChildren(element).map(presentationMathText).map((text) => text.trim());
    if (element.localName === "semantics" || element.localName === "mtr") return parts.join(element.localName === "mtr" ? " " : "");
    if (element.localName === "mtable") return parts.join("; ");
    if (element.localName === "msqrt") return "√" + group(parts.join(""));
    if (parts.length === 2) {
      if (element.localName === "mfrac") return `${group(parts[0])}/${group(parts[1])}`;
      if (element.localName === "mroot") return `${group(parts[1])}√${group(parts[0])}`;
      if (element.localName === "msup") return `${parts[0]}^${group(parts[1])}`;
      if (["msub", "munder"].includes(element.localName)) return `${parts[0]}_${group(parts[1])}`;
    }
    if (parts.length === 3 && ["msubsup", "munderover"].includes(element.localName)) return `${parts[0]}_${group(parts[1])}^${group(parts[2])}`;
    return Array.from(element.childNodes, (child) => child.nodeType === 3 ? child.textContent : child.nodeType === 1 ? presentationMathText(child) : "").join("");
  }
  function renderCommonHtmlMath(element, doc) {
    if (element.matches(".mjx-mi,.mjx-mn,.mjx-mo,.mjx-mtext")) {
      const glyphs = Array.from(element.children);
      if (!glyphs.length || !glyphs.every((glyph) => glyph.matches(".mjx-char") && !glyph.children.length)) return null;
      const text = glyphs.map((glyph) => glyph.textContent).join("");
      return text ? doc.createTextNode(text) : null;
    }
    const fraction = element.matches(".mjx-mfrac");
    const script = element.matches(".mjx-msubsup,.mjx-munderover");
    const children = fraction ? [element.querySelector(":scope > .mjx-box > .mjx-numerator"), element.querySelector(":scope > .mjx-box > .mjx-denominator")] : Array.from(element.children);
    if (!fraction && !script && !element.matches(".mjx-math,.mjx-mrow,.mjx-numerator,.mjx-denominator,.mjx-base,.mjx-sub,.mjx-sup,.mjx-texatom")) return null;
    if (!children.length || children.some((child) => !child) || Array.from(element.childNodes).some((node) => node.nodeType === 3 && node.textContent.trim())) return null;
    if (script && (!children[0].matches(".mjx-base") || children.length < 2 || children.length > 3 || !children.slice(1).every((child) => child.matches(".mjx-sub,.mjx-sup")) || children.length === 3 && children[1].classList.contains("mjx-sub") === children[2].classList.contains("mjx-sub"))) return null;
    const parts = children.map((child) => renderCommonHtmlMath(child, doc));
    if (parts.some((part) => !part)) return null;
    const rendered = doc.createDocumentFragment();
    if (fraction) rendered.append("(", parts[0], ")/(", parts[1], ")");
    else if (script) {
      rendered.append(parts[0]);
      children.slice(1).forEach((child, index) => {
        const field = doc.createElement(child.matches(".mjx-sub") ? "sub" : "sup");
        field.append(parts[index + 1]);
        rendered.append(field);
      });
    } else rendered.append(...parts);
    return rendered;
  }
  function processMathElements(container, runtimeInputs = /* @__PURE__ */ new Map()) {
    const mathElements = container.querySelectorAll(
      ".mwe-math-element, .mathjax, .MathJax, .MathJax_Display, .latex, .katex, mjx-container, math," + MATHJAX_COMMON_HTML
    );
    for (const mathEl of Array.from(mathElements)) {
      if (!container.contains(mathEl)) continue;
      let latex = "";
      const frame = mathEl.matches(".MathJax") ? mathEl : mathEl.querySelector(".MathJax");
      const sourceId = frame?.id.replace(/-Frame$/, "");
      const script = (sourceId ? container.ownerDocument.getElementById(sourceId) : null) || frame?.nextElementSibling || mathEl.nextElementSibling;
      if (script?.tagName === "SCRIPT" && /^math\/tex(?:;|$)/i.test(script.getAttribute("type") || "")) {
        latex = script.textContent || "";
      }
      if (!latex && mathEl.hasAttribute("data-mw")) {
        try {
          const source = JSON.parse(mathEl.getAttribute("data-mw"))?.body?.extsrc;
          if (typeof source === "string") latex = source.trim();
        } catch {
        }
      }
      const img = mathEl.querySelector("img");
      if (!latex && img && img.alt) {
        latex = img.alt;
      }
      const mathTag = mathEl.querySelector("math") || (mathEl.tagName.toLowerCase() === "math" ? mathEl : null);
      if (!latex && mathTag) {
        latex = mathTag.getAttribute("alttext") || "";
      }
      if (!latex) {
        const annotation = mathEl.querySelector('annotation[encoding="application/x-tex"]');
        if (annotation) {
          latex = annotation.textContent || "";
        }
      }
      if (!latex && mathTag?.hasAttribute("data-mw")) {
        try {
          latex = String(JSON.parse(mathTag.getAttribute("data-mw") || "").body?.extsrc || "");
        } catch {
        }
      }
      if (!latex) latex = runtimeInputs.get(mathEl) || "";
      const commonHtml = mathEl.matches(MATHJAX_COMMON_HTML) ? mathEl : mathEl.querySelector(MATHJAX_COMMON_HTML);
      const commonVisual = commonHtml?.querySelector(".mjx-math");
      const commonSource = commonVisual?.getAttribute("aria-label")?.trim() || "";
      let semanticMath = mathTag;
      if (!semanticMath && frame?.getAttribute("data-mathml")) {
        const Parser = container.ownerDocument.defaultView?.DOMParser;
        if (Parser) {
          const parsed = new Parser().parseFromString(frame.getAttribute("data-mathml"), "application/xml");
          if (!parsed.querySelector("parsererror")) semanticMath = parsed.documentElement;
        }
      }
      if (mathTag === mathEl && mathTag.getAttribute("display") === "block") {
        if (mathEl.previousSibling?.textContent?.trim()) mathEl.before(container.ownerDocument.createElement("br"));
        if (mathEl.nextSibling?.textContent?.trim()) mathEl.after(container.ownerDocument.createElement("br"));
      }
      const rendered = semanticMath ? renderSimpleMathMl(semanticMath, container.ownerDocument, !latex) : commonVisual && renderCommonHtmlMath(commonVisual, container.ownerDocument);
      if (rendered) {
        const wrapper = container.ownerDocument.createElement("span");
        wrapper.className = "math";
        wrapper.appendChild(rendered);
        mathEl.replaceWith(wrapper);
      } else if (latex || commonSource) {
        const formula = container.ownerDocument.createElement("span");
        formula.className = "math-tex";
        formula.textContent = `$${cleanLatexFormula(latex || commonSource)}$`;
        const joinsBefore = /[\p{L}\p{N}]$/u.test(mathEl.previousSibling?.textContent || "");
        const joinsAfter = /^[\p{L}\p{N}]/u.test(mathEl.nextSibling?.textContent || "");
        mathEl.replaceWith(joinsBefore ? " " : "", formula, joinsAfter ? " " : "");
      } else {
        const presentation = semanticMath?.namespaceURI === MATHML ? presentationMathText(semanticMath) : (commonVisual || mathEl.querySelector("mjx-math,.katex-html") || mathEl).textContent;
        mathEl.replaceWith(container.ownerDocument.createTextNode(presentation || ""));
      }
    }
  }
  function imageFormula(element) {
    if (!element.matches("img.formula[source],img[data-latex],img[data-tex]") || element.closest('pre,code,[aria-hidden="true"]')) return null;
    const tex = (element.getAttribute("data-latex") || element.getAttribute("data-tex") || element.getAttribute("source") || "").trim();
    if (!tex || tex.length > 4096 || tex.includes("$") || tex !== element.getAttribute("alt")?.trim()) return null;
    const notation = element.ownerDocument.createElement("span");
    notation.className = "math-tex";
    notation.textContent = "$" + tex + "$";
    if (element.id) notation.id = element.id;
    return notation;
  }
  var clonedMathInputs = /* @__PURE__ */ new WeakMap();
  function getRenderedMathInputs(root) {
    const wrappers = Array.from(root.querySelectorAll("mjx-container"));
    const inputs = new Map(wrappers.flatMap((wrapper) => {
      const tex = clonedMathInputs.get(wrapper);
      return tex ? [[wrapper, tex]] : [];
    }));
    if (!wrappers.length || !root.isConnected) return inputs;
    const view = (
      /** @type {Window & {MathJax?: {startup?: {document?: any}}}} */
      root.ownerDocument.defaultView
    );
    const mathDocument = view?.MathJax?.startup?.document;
    if (typeof mathDocument?.getMathItemsWithin !== "function") return inputs;
    try {
      for (const item of mathDocument.getMathItemsWithin([root])) {
        if (item.inputJax?.name === "TeX" && typeof item.math === "string" && wrappers.includes(item.typesetRoot)) {
          inputs.set(item.typesetRoot, item.math);
        }
      }
    } catch {
    }
    return inputs;
  }
  function preserveClonedMathInputs(root, copies) {
    for (const [original, tex] of getRenderedMathInputs(root)) {
      const copy = copies.get(original);
      if (copy) clonedMathInputs.set(copy, tex);
    }
  }
  function preserveRangeMathInputs(root, range, fragment) {
    const rendered = Array.from(fragment.querySelectorAll("mjx-container"));
    if (!rendered.length) return;
    const originals = Array.from(root.querySelectorAll("mjx-container")).filter((node) => range.intersectsNode(node));
    if (originals.length !== rendered.length) return;
    const inputs = getRenderedMathInputs(root);
    rendered.forEach((copy, index) => {
      const tex = inputs.get(originals[index]);
      if (tex) clonedMathInputs.set(copy, tex);
    });
  }
  function encodeOriginalText(element, text) {
    const node = element.ownerDocument.createElement("span");
    node.textContent = text;
    return node.innerHTML;
  }
  function deferredInlineNotation(document2, tex) {
    const notation = document2.createElement("span");
    notation.className = "math";
    const script = /^([_^])\s*\{([+\-]?\d+)\}$/u.exec(tex);
    if (script) {
      const marker = document2.createElement(script[1] === "^" ? "sup" : "sub");
      marker.textContent = script[2].replace("-", "−");
      notation.append(marker);
      return notation;
    }
    const comparison = /^(?:\{(\\(?:lt|gt|le|ge))\}|(\\(?:lt|gt|le|ge)))\s*([+\-]?\d+(?:\.\d+)?)$/u.exec(tex);
    if (comparison) {
      const signs = { "\\lt": "<", "\\gt": ">", "\\le": "≤", "\\ge": "≥" };
      notation.textContent = signs[comparison[1] || comparison[2]] + comparison[3].replace("-", "−");
    } else notation.textContent = `$${tex}$`;
    return notation;
  }
  function serializeReadingHtml(p, excludedSelectors = [], referenceRoots = null, preserveRoot = false) {
    const copies = /* @__PURE__ */ new Map();
    let clone = (
      /** @type {Element} */
      cloneWithoutRepeatedNoteTooltips(p, referenceRoots, excludedSelectors, copies)
    );
    for (const link of clone.querySelectorAll('a.google-anno[href="#"][data-google-interstitial]')) {
      if (!link.id && !link.querySelector("img,math,svg")) link.replaceWith(...link.childNodes);
    }
    if (p.matches("blockquote") && /(?:^|[-_\s])pull[-_]?quote(?:$|[-_\s])/i.test(p.className)) {
      for (const link of clone.querySelectorAll("a[href][aria-label]")) {
        if (/^share (?:on|via|to) /i.test(link.getAttribute("aria-label")) && link.textContent.trim()) {
          link.replaceWith(...link.childNodes);
        }
      }
      for (const mark of clone.querySelectorAll("div,span")) {
        if (/^[“”„«»]$/.test(mark.textContent.trim()) && !mark.querySelector("img,a,svg")) mark.remove();
      }
    }
    if (p.matches("p") && !p.closest("blockquote,figcaption") && !p.querySelector("code,math,video,img")) {
      const lastLink = clone.lastElementChild;
      if (lastLink?.matches("a[href]") && /(?:coupon|promo|discount) codes?$/i.test(lastLink.textContent.trim()) && lastLink.previousSibling?.nodeType === 3 && lastLink.nextSibling === clone.lastChild && /[.!?]\s+\((?:use|try|check out) (?:our|these)\s+$/i.test(lastLink.previousSibling.textContent) && /^\s+to (?:save|get)\b[^()]{1,90}\.\)\s*$/i.test(lastLink.nextSibling?.textContent || "")) {
        lastLink.previousSibling.textContent = lastLink.previousSibling.textContent.replace(/\s+\([^()]+$/, "");
        lastLink.nextSibling.remove();
        lastLink.remove();
      }
      const offer = clone.lastElementChild;
      if (offer?.matches("strong,b") && !offer.nextSibling?.textContent?.trim() && /^for a limited time\b/i.test(offer.textContent.trim()) && offer.textContent.length < 180 && offer.querySelector('a[href*="promo" i],a[href*="/offers/" i],a[rel~="sponsored"]')) offer.remove();
      const breaks = clone.querySelectorAll("br + br");
      const divider = breaks[breaks.length - 1];
      if (divider) {
        const range = clone.ownerDocument.createRange();
        range.selectNodeContents(clone);
        range.setStartBefore(divider.previousElementSibling);
        const tail = range.cloneContents();
        if (/^want more [^?]{1,60}\?\s*(?:check out|visit|see|browse)\b/i.test(tail.textContent.trim()) && tail.textContent.length < 250 && tail.querySelectorAll("a[href]").length >= 2 && tail.querySelector('a[href*="/tag/"],a[href*="/archive"],a[href*="/playlist"]')) range.deleteContents();
      }
    }
    for (const source of [p, ...Array.from(p.querySelectorAll("form"))]) {
      if (!isSubscriptionFormContent(source)) continue;
      const copy = copies.get(source);
      if (copy === clone) clone.replaceChildren();
      else copy?.remove();
    }
    for (const form of Array.from(clone.querySelectorAll("form"))) {
      if (isSubscriptionFormContent(form)) form.remove();
      else form.replaceWith(...form.childNodes);
    }
    for (const label of Array.from(p.querySelectorAll("label,span[id]"))) {
      if (isInteractiveControlLabel(label)) copies.get(label)?.remove();
    }
    if (preserveRoot && p.matches("a,b,i,em,strong,small,sup,sub,span,mark,s,u")) {
      const wrapper = p.ownerDocument.createElement("span");
      clone.removeAttribute("id");
      wrapper.appendChild(clone);
      clone = wrapper;
    }
    materializeAnnotationReferences(clone);
    for (const image of clone.querySelectorAll("img")) {
      const formula = imageFormula(image);
      if (formula) image.replaceWith(formula);
    }
    for (const source of p.querySelectorAll('script[type^="math/tex"]')) {
      const equation = readDeferredEquation(source);
      const owner = copies.get(source.parentElement);
      if (equation && !equation.display && owner && clone.contains(owner)) {
        owner.replaceChildren(deferredInlineNotation(clone.ownerDocument, equation.tex));
      }
    }
    const mathInputs = new Map(Array.from(getRenderedMathInputs(p), ([original, tex]) => [copies.get(original), tex]));
    processMathElements(clone, mathInputs);
    const allElements = clone.querySelectorAll("*");
    for (const el of Array.from(allElements)) {
      if (el.tagName === "SPAN") {
        const style = (
          /** @type {HTMLElement} */
          el.style
        );
        const bold = style?.fontWeight === "bold" || Number(style?.fontWeight) >= 600;
        const italic = style?.fontStyle === "italic";
        if (bold || italic) {
          const wrapper = clone.ownerDocument.createElement(bold ? "strong" : "em");
          wrapper.append(...el.childNodes);
          if (bold && italic) {
            const emphasis = clone.ownerDocument.createElement("em");
            emphasis.append(...wrapper.childNodes);
            wrapper.append(emphasis);
          }
          if (el.id || el.hasAttribute("dir")) {
            const anchor = clone.ownerDocument.createElement("span");
            if (el.id) anchor.id = el.id;
            if (el.hasAttribute("dir")) anchor.setAttribute("dir", el.getAttribute("dir"));
            anchor.append(wrapper);
            el.replaceWith(anchor);
          } else {
            el.replaceWith(wrapper);
          }
        }
      }
      for (const attr of Array.from(el.attributes)) {
        if (attr.name.startsWith("on")) {
          el.removeAttribute(attr.name);
        }
      }
      if (isIcon(el)) {
        el.remove();
      }
      if (el.tagName.toLowerCase() === "style" || el.tagName.toLowerCase() === "script") {
        el.remove();
      }
      if (el.tagName === "A") {
        const href = el.getAttribute("href");
        if (href && !href.startsWith("#")) {
          try {
            const absolute = new URL(href, p.ownerDocument.baseURI);
            if (["http:", "https:", "mailto:"].includes(absolute.protocol)) el.setAttribute("href", absolute.href);
            else el.removeAttribute("href");
          } catch (_) {
            el.removeAttribute("href");
          }
        }
      }
    }
    for (const link of clone.querySelectorAll(".mw-cite-backlink a[href]")) {
      if (link.textContent?.trim() || link.children.length) continue;
      link.textContent = "↑";
      link.setAttribute("role", "doc-backlink");
    }
    const emptyElements = clone.querySelectorAll("span:empty, div:empty");
    for (const empty of Array.from(emptyElements)) {
      if (!empty.id) empty.remove();
    }
    return clone.textContent?.trim() || clone.querySelector("math") ? (
      /** @type {HTMLElement} */
      clone.innerHTML.trim()
    ) : "";
  }

  // scripts/extraction/extractor/images.js
  function isPlaceholderUrl(url, image) {
    if (!url) return true;
    if (/^data:image\/(?:png|gif);base64,/i.test(url)) {
      try {
        const bytes = atob(url.slice(url.indexOf(",") + 1));
        if (bytes.startsWith("GIF8") && bytes.length >= 10) {
          const width = bytes.charCodeAt(6) | bytes.charCodeAt(7) << 8;
          const height = bytes.charCodeAt(8) | bytes.charCodeAt(9) << 8;
          return width > 0 && height > 0 && width <= 3 && height <= 3;
        }
        if (bytes.startsWith("PNG\r\n\n") && bytes.length >= 24) {
          const read32 = (offset) => bytes.charCodeAt(offset) * 16777216 + (bytes.charCodeAt(offset + 1) << 16) + (bytes.charCodeAt(offset + 2) << 8) + bytes.charCodeAt(offset + 3);
          const width = read32(16), height = read32(20);
          return width > 0 && height > 0 && width <= 3 && height <= 3;
        }
      } catch (_) {
      }
      return false;
    }
    if (/\{\{?\s*(?:width|height|w|h|size)\s*\}?\}/i.test(url)) return true;
    try {
      const basename = decodeURIComponent(new URL(url, "https://example.invalid/").pathname.split("/").pop() || "");
      if (/^(?:placeholder|spacer|blank|transparent|1x1|pixel)\.(?:gif|png|svg|webp)$/i.test(basename)) return true;
      const label = (image?.getAttribute("aria-label") || image?.alt || "").trim().replace(/\s+/g, " ");
      return /^(?:image|photo|picture) (?:is )?(?:unavailable|not available|not found)$/i.test(label) && /(?:^|[-_.])(?:placeholder|fallback)(?:[-_.]|$)/i.test(basename);
    } catch (_) {
      return false;
    }
  }
  function isDecorativeImageUrl(url, patterns) {
    try {
      const basename = decodeURIComponent(new URL(url, "https://example.invalid/").pathname.split("/").pop() || "").toLowerCase();
      const roles = /* @__PURE__ */ new Set(["logo", "favicon", "icon", "avatar", "sprite", "spacer", "social-icon", "share-icon", "share-button"]);
      return (patterns || []).some((pattern) => roles.has(pattern.toLowerCase()) && new RegExp(`(?:^|[_.-])${pattern}(?:$|[_.-])`, "i").test(basename));
    } catch (_) {
      return false;
    }
  }
  function getBestSrcsetUrl(srcset, image, candidates = null) {
    if (!srcset) return null;
    let bestUrl = null;
    let bestSize = 0;
    for (let rest = srcset.trim(); rest; ) {
      const token = rest.split(/\s/, 1)[0];
      const url = token.replace(/,+$/, "");
      rest = rest.slice(token.length);
      let descriptor = "";
      if (url === token) {
        descriptor = rest.split(",", 1)[0];
        rest = rest.slice(descriptor.length);
      }
      rest = rest.replace(/^[\s,]+/, "");
      if (isPlaceholderUrl(url, image)) continue;
      if (descriptor.trim() && !/^(?:\d+w|\d*\.?\d+x)$/.test(descriptor.trim())) continue;
      candidates?.push(url);
      const size = parseFloat(descriptor) || 0;
      if (!bestUrl || size > bestSize) {
        bestSize = size;
        bestUrl = url;
      }
    }
    return bestUrl;
  }
  function imageSourceAlternatives(img, selected, baseUrl) {
    const candidates = [img.currentSrc, img.getAttribute("src")];
    const sizes = [];
    const best = getBestSrcsetUrl(img.getAttribute("srcset"), img, sizes);
    const variants = /* @__PURE__ */ new Set();
    for (const value of [...candidates, best, ...sizes.reverse()]) {
      if (!value || isPlaceholderUrl(value, img)) continue;
      const address = toAbsoluteUrl(value, baseUrl);
      if (/^https?:\/\//i.test(address) && address !== selected) variants.add(address);
      if (variants.size === 3) break;
    }
    return Array.from(variants);
  }
  function extractBestImageUrl(imgElement) {
    if (!imgElement) return null;
    let src = null;
    for (const attr of ["data-full-src", "data-high-res", "data-original-src", "data-srcset", "data-src", "data-lazy-src", "data-original", "data-lazy"]) {
      const value = imgElement.getAttribute(attr);
      const candidate = attr === "data-srcset" ? getBestSrcsetUrl(value, imgElement) : value;
      if (candidate && !/^(?:true|false|null|undefined)$/i.test(candidate.trim()) && !isPlaceholderUrl(candidate, imgElement)) return candidate;
    }
    if (imgElement.currentSrc && !isPlaceholderUrl(imgElement.currentSrc, imgElement)) {
      src = imgElement.currentSrc;
    }
    if (!src) {
      const imgSrc = imgElement.src || imgElement.getAttribute("src");
      if (imgSrc && !isPlaceholderUrl(imgSrc, imgElement)) {
        src = imgSrc;
      }
    }
    if (!src) {
      const srcset = imgElement.getAttribute("srcset");
      if (srcset) {
        src = getBestSrcsetUrl(srcset, imgElement);
      }
    }
    if (!src) {
      const picture = imgElement.closest("picture");
      if (picture) {
        for (const source of Array.from(picture.querySelectorAll("source[srcset]"))) {
          const srcset = source.getAttribute("srcset");
          if (srcset) {
            const candidate = getBestSrcsetUrl(srcset, imgElement);
            if (candidate) {
              src = candidate;
              break;
            }
          }
        }
      }
    }
    if (!src) {
      const parentLink = imgElement.closest("a[href]");
      if (parentLink) {
        const href = parentLink.getAttribute("href");
        if (href && !isPlaceholderUrl(href, imgElement) && (href.match(/\.(jpg|jpeg|png|gif|webp|svg)(\?|$)/i) || href.includes("image"))) {
          src = href;
        }
      }
    }
    return src;
  }
  function getSelectedImageNaturalSize(img) {
    const selectedSource = extractBestImageUrl(img);
    const loadedSource = img.currentSrc || img.src || "";
    const matches = !selectedSource || normalizeImageUrl(toAbsoluteUrl(selectedSource, img.ownerDocument.baseURI)) === normalizeImageUrl(toAbsoluteUrl(loadedSource, img.ownerDocument.baseURI));
    return {
      width: matches ? img.naturalWidth || 0 : 0,
      height: matches ? img.naturalHeight || 0 : 0,
      matchesSource: matches
    };
  }
  function isCollapsedImageLayer(img) {
    if (!img.isConnected || !img.complete || !img.naturalWidth || !img.naturalHeight) return false;
    if (img.getAttribute("alt")?.trim() !== "" || img.title || img.hasAttribute("aria-label") || img.hasAttribute("aria-labelledby") || img.closest("a[href]") || !img.closest("figure")) return false;
    const rect = img.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) return false;
    const win = img.ownerDocument.defaultView;
    const style = safeGetComputedStyle(win, img);
    const collapsed = rect.width <= 0 && style?.width === "0px" || rect.height <= 0 && style?.height === "0px";
    if (!collapsed || !["absolute", "fixed"].includes(style?.position) || !getSelectedImageNaturalSize(img).matchesSource) return false;
    return Array.from(img.parentElement?.children || []).some((sibling) => sibling !== img && sibling.tagName === "IMG" && safeGetComputedStyle(win, sibling)?.position === style.position);
  }
  function isCoveredImagePreview(win, img, source, width, height) {
    if (!img.complete || !/^data:image\/(?:jpeg|png|webp);/i.test(source) || !width || !height || Math.max(width, height) > 96 || img.getAttribute("alt")?.trim() !== "" || img.title || img.closest("a[href]") || img.hasAttribute("aria-label") || img.hasAttribute("aria-labelledby")) return false;
    const style = safeGetComputedStyle(win, img);
    const holder = img.parentElement;
    if (!holder || !style?.filter?.includes("blur(")) return false;
    const preview = img.getBoundingClientRect();
    if (preview.width <= width || preview.height <= height) return false;
    const bounds = holder.getBoundingClientRect();
    const holderStyle = safeGetComputedStyle(win, holder);
    const clips = (value) => ["hidden", "clip"].includes(value);
    const left = clips(holderStyle?.overflowX) ? Math.max(preview.left, bounds.left) : preview.left;
    const right = clips(holderStyle?.overflowX) ? Math.min(preview.right, bounds.right) : preview.right;
    const top = clips(holderStyle?.overflowY) ? Math.max(preview.top, bounds.top) : preview.top;
    const bottom = clips(holderStyle?.overflowY) ? Math.min(preview.bottom, bounds.bottom) : preview.bottom;
    for (let sibling = img.nextElementSibling; sibling; sibling = sibling.nextElementSibling) {
      if (!sibling.matches("img,picture")) continue;
      const replacement = (
        /** @type {HTMLImageElement|null} */
        sibling.matches("img") ? sibling : sibling.querySelector("img")
      );
      if (!replacement?.complete || replacement.naturalWidth < width * 3 || replacement.naturalHeight < height * 3) continue;
      const placement = safeGetComputedStyle(win, sibling);
      const appearance = sibling === replacement ? placement : safeGetComputedStyle(win, replacement);
      if (placement?.position !== "absolute" || placement.visibility !== "visible" || placement.opacity && Number(placement.opacity) < 1 || appearance?.visibility !== "visible" || appearance.opacity && Number(appearance.opacity) < 1 || (Number(placement.zIndex) || 0) < (Number(style.zIndex) || 0)) continue;
      const layer = replacement.getBoundingClientRect();
      if (layer.left <= left && layer.top <= top && layer.right >= right && layer.bottom >= bottom) return true;
    }
    return false;
  }
  function isTrackingPixel(win, img) {
    const selectedSource = extractBestImageUrl(img);
    const { width: naturalWidth, height: naturalHeight } = getSelectedImageNaturalSize(img);
    try {
      const style = safeGetComputedStyle(win, img);
      if (style && (style.display === "none" || style.visibility === "hidden" || style.opacity === "0")) {
        if (naturalWidth > 0 && naturalHeight > 0 && naturalWidth <= 3 && naturalHeight <= 3) {
          return true;
        }
      }
    } catch (e) {
    }
    if (naturalWidth > 0 && naturalHeight > 0 && naturalWidth <= 3 && naturalHeight <= 3) {
      return true;
    }
    try {
      const url = new URL(selectedSource || img.src || "", img.ownerDocument.baseURI);
      return /(?:^|\.)doubleclick\.net$/i.test(url.hostname) || /(?:^|\.)googleadservices\.com$/i.test(url.hostname) || /(?:^|\.)facebook\.com$/i.test(url.hostname) && /^\/tr\/?$/i.test(url.pathname);
    } catch (_) {
      return false;
    }
  }
  function isDecorativeImage(win, img, logoPatterns) {
    if (!img) return false;
    const src = (extractBestImageUrl(img) || img.src || "").toLowerCase();
    const alt = (img.alt || "").toLowerCase();
    const className = String(img.className || "").toLowerCase();
    const id = (img.id || "").toLowerCase();
    const naturalSize = getSelectedImageNaturalSize(img);
    const naturalWidth = naturalSize.width || (naturalSize.matchesSource ? img.width : Number(img.getAttribute("width"))) || 0;
    const naturalHeight = naturalSize.height || (naturalSize.matchesSource ? img.height : Number(img.getAttribute("height"))) || 0;
    if (img.closest('figure.branding,figure[class~="sponsored"],figure[role="banner"]') && img.closest("a[href]") && !img.closest("figure")?.querySelector("figcaption")) return true;
    const linkedPanel = img.closest("a[href]")?.closest("figure")?.parentElement;
    if (linkedPanel && /^(?:advertisement|sponsored|paid promotion)$/i.test(linkedPanel.firstElementChild?.textContent.trim()) && !linkedPanel.querySelector("figcaption") && linkedPanel.querySelectorAll("figure").length === 1) return true;
    if (img.closest('[class*="signature" i]') && naturalWidth === naturalHeight && naturalWidth > 0 && naturalWidth <= 256 && (img.width || naturalWidth) <= 96 && !img.closest("figure")?.querySelector("figcaption")) return true;
    if (img.getAttribute("role") === "separator") return true;
    if (isHeaderBrandImage(img) || isNavigationImage(img) || isLinkLabelIcon(img)) return true;
    if (isCoveredImagePreview(win, img, src, naturalSize.width, naturalSize.height)) return true;
    if (naturalWidth > 0 && naturalHeight > 0 && (naturalWidth > 3 && naturalHeight <= 3 || naturalHeight > 3 && naturalWidth <= 3)) {
      return true;
    }
    if (className.includes("headshot") || id.includes("headshot") || className.includes("author-photo") || className.includes("author-image") || className.includes("byline-thumbnail") || className.includes("contributor-thumbnail")) {
      return true;
    }
    let checkParent = img.parentElement;
    for (let i = 0; i < 5 && checkParent; i++) {
      const parentClass = String(checkParent.className || "").toLowerCase();
      const parentId = (checkParent.id || "").toLowerCase();
      if (parentClass.includes("contributor") || parentClass.includes("byline") || /(?:^|\/)avatars?\//.test(src) && img.closest('header,[class*="author" i],[class*="user-info" i]') || parentClass.includes("author-info") || parentClass.includes("author-bio") || /(?:^|[\s_-])author[-_](?:row|avatar|profile)(?:$|[\s_-])/.test(parentClass)) {
        const portrait = naturalWidth === naturalHeight && naturalWidth <= 256 && !img.closest("figure");
        if (naturalWidth > 0 && naturalHeight > 0 && (portrait || naturalWidth <= 150 && naturalHeight <= 150)) {
          return true;
        }
      }
      checkParent = checkParent.parentElement;
    }
    if (alt && (alt.includes("'s avatar") || alt.includes(" avatar") || alt === "avatar")) {
      if (naturalWidth > 0 && naturalHeight > 0 && naturalWidth <= 50 && naturalHeight <= 50) {
        return true;
      }
    }
    if (isDecorativeImageUrl(src, logoPatterns)) {
      const editorial = img.closest("figure") && !img.closest("a,nav,footer,aside,button") && naturalWidth >= 480 && naturalHeight >= 250 && alt && /[-_]logo[-_]/i.test(src) && img.closest("figure").querySelector('figcaption,[class*="caption" i]');
      if (!editorial) return true;
    }
    if (/^(?:(?:site|company|brand|social)\s+)?(?:logo|icon)$/i.test(alt)) {
      return true;
    }
    if (/(?:^|[\s_-])(?:logo|icon|avatar|social-icon|share-icon|share-button)(?:$|[\s_-])/.test(className)) {
      return true;
    }
    if (naturalWidth > 0 && naturalHeight > 0 && naturalWidth <= 50 && naturalHeight <= 50) {
      if (src.includes("icon") || src.includes("logo") || src.includes("social")) {
        return true;
      }
    }
    return false;
  }
  function isLinkLabelIcon(img) {
    const label = img.closest("a[href]")?.textContent?.trim().toLowerCase();
    if (!label || img.closest("figure,table") || img.alt.trim() && !label.includes(img.alt.trim().toLowerCase())) return false;
    const { width, height } = img.getBoundingClientRect();
    return width > 0 && height > 0 && width <= 40 && height <= 40;
  }
  function leadsHome(img, link) {
    try {
      const doc = img.ownerDocument;
      const target = new URL(link.getAttribute("href"), doc.baseURI);
      return target.origin === new URL(doc.URL).origin && !target.hash && !target.search && /^\/(?:(?:home|index|default)(?:\.\w{2,5})?\/?)?$|\/home\/?$/i.test(target.pathname);
    } catch {
      return false;
    }
  }
  function isNavigationImage(img) {
    const row = img.closest("p");
    if (row && !row.textContent?.trim() && row.nextElementSibling?.tagName === "HR" && row.nextElementSibling.nextElementSibling?.tagName === "H1" && row.querySelectorAll("a[href] > img:only-child").length >= 2 && !row.closest("figure")) return true;
    if (img.alt.trim() || img.title.trim() || img.getAttribute("aria-label")?.trim() || img.closest("figure")) return false;
    const map = img.useMap && Array.from(img.ownerDocument.querySelectorAll("map")).find((node) => "#" + node.name === img.useMap);
    if (map) {
      const page = (value) => {
        try {
          return new URL(value, img.ownerDocument.baseURI).href.split("#")[0];
        } catch {
          return "";
        }
      };
      return new Set(Array.from(map.querySelectorAll("area[href]")).map((area) => page(area.getAttribute("href")))).size >= 3;
    }
    const link = img.closest("a[href]");
    return !!link && !link.textContent?.trim() && leadsHome(img, link);
  }
  function isHeaderBrandImage(img) {
    const link = img.closest("a[href]");
    if (!link || link.textContent?.trim() || !link.closest('header,[role~="banner"],.header') || img.closest('main,article,[role~="main"],[role~="article"],figure')) return false;
    if (!/\blogo\s*$/i.test(img.alt) && !/(?:^|[\s_-])logo(?:$|[\s_-])/i.test(link.className)) return false;
    try {
      const doc = img.ownerDocument;
      const target = new URL(link.getAttribute("href"), doc.baseURI);
      const isHome = target.pathname === "/" || /\/home\/?$/i.test(target.pathname);
      return target.origin === new URL(doc.URL).origin && isHome && !target.hash;
    } catch {
      return false;
    }
  }
  function findWrappedImageCaption(image) {
    const imageObject = image.closest('[itemtype~="https://schema.org/ImageObject"],[itemtype~="http://schema.org/ImageObject"]');
    for (let branch = image; branch.parentElement; branch = branch.parentElement) {
      const group = branch.parentElement;
      if (group.matches("picture")) continue;
      if (group.matches("div") && group.nextElementSibling?.matches("figcaption") && group.children.length >= 2 && Array.from(group.children).every((child) => child.matches("img,picture")) && !group.textContent.trim()) continue;
      if (!group.matches("div,section,p") || group.firstElementChild !== branch) return null;
      if (group.childElementCount === 1 && !group.textContent.trim()) continue;
      const caption = branch.nextElementSibling;
      if (group.childElementCount !== 2 || !caption) return null;
      const images = Array.from(group.querySelectorAll("img"));
      if (images.length !== 1 && !(caption.matches("figcaption") && images.filter((item) => !item.closest('noscript,[hidden],[aria-hidden="true"]') && safeGetComputedStyle(item.ownerDocument.defaultView, item)?.display !== "none").length === 1)) return null;
      const label = (caption.id || "") + " " + (caption.getAttribute("class") || "");
      const nested = Array.from(caption.querySelectorAll('[class*="caption" i], [class*="credit" i]')).filter((node) => /(?:^|[-_\s])(?:caption|credits?)(?:$|[-_\s])/i.test(node.className));
      const captionGroup = nested.length && nested.map((part) => part.textContent).join("").replace(/\s+/g, "") === caption.textContent.replace(/\s+/g, "") && !caption.querySelector("button,input,form,iframe,article,aside");
      const captionParts = group === imageObject ? Array.from(caption.querySelectorAll('[itemprop~="caption"],[itemprop~="author"],[itemprop~="creditText"]')) : [];
      const declaredCaption = captionParts.some((node) => node.matches('[itemprop~="caption"]')) && captionParts.map((node) => node.textContent).join("").replace(/\s+/g, "") === caption.textContent.replace(/\s+/g, "");
      if (!declaredCaption && !captionGroup && !caption.matches('figcaption,[role~="caption"],[itemprop~="caption"]') && !/(?:^|[\s_-])caption(?:$|[\s_-])/i.test(label)) return null;
      const text = caption.textContent.trim();
      return text && group.textContent.trim() === text && !caption.querySelector("img,video,iframe,button,input,form") ? caption : null;
    }
    return null;
  }
  function getImageCaption(img, captionOwners = null, excludedElements = [], selectedIllustration = null) {
    const captionText = (element) => serializeReadingHtml(element, [
      ...excludedElements,
      ".visually-hidden,.sr-only,.screen-reader-text"
    ]).replace(/<!--[\s\S]*?-->/g, "").trim();
    const excluded2 = (element) => excludedElements.some((rule) => {
      try {
        return typeof rule === "string" ? !!element.closest(rule) : rule.contains(element);
      } catch (_) {
        return true;
      }
    });
    const readable = (element) => {
      if (excluded2(element)) return false;
      for (let node = element; node; node = node.parentElement) {
        if (node.matches("[hidden]")) return false;
        const style2 = safeGetComputedStyle(img.ownerDocument.defaultView, node);
        if (style2?.display === "none") return false;
      }
      const style = safeGetComputedStyle(img.ownerDocument.defaultView, element);
      if (style?.visibility === "hidden" || style?.visibility === "collapse") return false;
      return true;
    };
    const figure = img.closest("figure");
    if (figure) {
      for (const figcaption of Array.from(figure.querySelectorAll("figcaption"))) {
        if (figcaption.closest("figure") !== figure || !readable(figcaption)) continue;
        const text = captionText(figcaption);
        if (!text) continue;
        captionOwners?.add(figcaption);
        return text;
      }
      const adjacent = figure.nextElementSibling;
      if (adjacent?.matches("figcaption") && readable(adjacent) && !adjacent.closest("figure") && figure.parentElement.querySelectorAll(":scope > figure").length === 1) {
        const text = captionText(adjacent);
        if (text) {
          captionOwners?.add(adjacent);
          return text;
        }
      }
    }
    for (const id of (img.getAttribute("aria-describedby") || "").split(/\s+/).filter(Boolean)) {
      const description = img.ownerDocument.getElementById(id);
      if (!description || description.contains(img) || !readable(description)) continue;
      const text = captionText(description);
      if (text) {
        captionOwners?.add(description);
        return text;
      }
    }
    const nextSibling = img.nextElementSibling;
    if (nextSibling && readable(nextSibling) && String(nextSibling.className || "").toLowerCase().includes("caption")) {
      const text = captionText(nextSibling);
      if (text) {
        captionOwners?.add(nextSibling);
        return text;
      }
    }
    const parent = img.parentElement;
    if (parent && parent.querySelectorAll("img").length === 1) {
      const captionEl = parent.querySelector(".caption, .image-caption, .photo-caption");
      if (captionEl && readable(captionEl)) {
        const text = captionText(captionEl);
        if (text && captionEl.closest("figure") === figure) {
          captionOwners?.add(captionEl);
          return text;
        }
      }
    }
    const wrappedCaption = !figure && findWrappedImageCaption(img);
    if (wrappedCaption && readable(wrappedCaption)) {
      const text = captionText(wrappedCaption);
      if (text) {
        if (captionOwners) {
          captionOwners.add(wrappedCaption);
          for (const child of wrappedCaption.querySelectorAll("*")) captionOwners.add(child);
        }
        return text;
      }
    }
    if (!figure) {
      const link = img.closest("a[href]");
      const target = link && imageAssetDestination(link);
      if (target && isImageRendition(img, target)) {
        for (let branch = link, depth = 0; branch && depth < 5; branch = branch.parentElement, depth++) {
          const mirror = branch.nextElementSibling;
          if (!mirror || mirror.querySelector("img,form,input,video,article,section") || !Array.from(branch.querySelectorAll("img")).every((other) => link.contains(other))) continue;
          const label = mirror.matches('figcaption,[role="caption"],.caption') ? mirror : mirror.querySelector('figcaption,[role="caption"],.caption-content');
          if (!label || !readable(label) || label.textContent.trim() !== mirror.textContent.trim()) continue;
          const text = captionText(label);
          if (text) {
            captionOwners?.add(mirror);
            captionOwners?.add(label);
            return text;
          }
        }
      }
    }
    const preview = findImagePreviewLink(img);
    const declaredCaption = preview && findImagePreviewCaption(preview);
    if (declaredCaption) {
      const label = (element) => (element?.textContent || "").trim().replace(/\s+/g, " ");
      const originalTitle = label(declaredCaption);
      let caption = readable(declaredCaption) ? declaredCaption : null;
      for (let owner = preview.parentElement; !caption && owner?.querySelectorAll("img").length === 1; owner = owner.parentElement) {
        const mirror = owner.nextElementSibling;
        if (mirror && label(mirror) === originalTitle && readable(mirror)) caption = mirror;
      }
      if (caption) {
        const text = captionText(caption);
        if (text) {
          captionOwners?.add(caption);
          return text;
        }
      }
    }
    if (!figure && selectedIllustration && selectedIllustration !== img) {
      const galleryCard = readGalleryCard(img, selectedIllustration.parentElement) === selectedIllustration;
      const nodes = galleryCard ? selectedIllustration.querySelectorAll("h2,h3,h4,h5,h6,p") : selectedIllustration.children;
      const captions = Array.from(nodes).filter((node) => node.matches("figcaption,p,h2,h3,h4,h5,h6") && compareDomOrder(img, node) < 0 && readable(node));
      const parts = captions.map((node) => {
        const html = captionText(node);
        if (html) captionOwners?.add(node);
        return html;
      }).filter(Boolean);
      if (parts.length) return parts.join("<br>");
    }
    return "";
  }
  function extractMetadataImage(doc, baseUrl, logoPatterns) {
    const featuredImageSelectors = [
      'meta[property="og:image"]',
      'meta[name="twitter:image"]',
      'meta[property="article:image"]',
      'meta[name="image"]'
    ];
    for (const selector2 of featuredImageSelectors) {
      try {
        const element = doc.querySelector(selector2);
        if (element) {
          const content = element.getAttribute("content");
          if (content) {
            const absoluteUrl = toAbsoluteUrl(content, baseUrl);
            if (!isDecorativeImageUrl(absoluteUrl, logoPatterns)) {
              return { src: absoluteUrl, alt: "", caption: "" };
            }
          }
        }
      } catch (e) {
      }
    }
    return null;
  }
  function matchesMetadataImage(source, declared, baseUrl) {
    if (!source || !declared) return false;
    try {
      const original = new URL(declared, baseUrl);
      const rendition = new URL(source, baseUrl);
      if (!/^https?:$/.test(original.protocol) || rendition.origin !== original.origin) return false;
      if (original.href === rendition.href) return true;
      const identity = (url) => [...url.searchParams].filter(([key, value]) => !/^(?:crop|fit|format|fm|itok)$/i.test(key) && !(/^(?:width|height|w|h|coordinates|dpr|quality|q)$/i.test(key) && /^[\d.,]+$/.test(value))).sort();
      const originalQuery = identity(original);
      const renditionQuery = identity(rendition);
      if (JSON.stringify(originalQuery) !== JSON.stringify(renditionQuery)) return false;
      const path = (url) => decodeURIComponent(url.pathname).replace(/(\.(?:png|jpe?g|webp|avif))\.(?:webp|avif)$/i, "$1");
      const a = path(original), b = path(rendition);
      if (a === b) return true;
      const suffix = a.split("/").filter(Boolean).slice(-3);
      return suffix.length === 3 && b.endsWith("/" + suffix.join("/"));
    } catch {
      return false;
    }
  }
  function findMetadataLeadImage(win, headline, body, declaredImage, logoPatterns) {
    if (!headline || !declaredImage || !isDocumentHeadline(headline)) return null;
    const sourceOwner = headline.closest('article,[role~="article"],header');
    const firstParagraph = Array.from(body.querySelectorAll("p")).find((paragraph) => paragraph.textContent?.trim().length >= 55 && !paragraph.closest("figure,form," + INTERFACE_REGIONS));
    if (!firstParagraph) return null;
    const candidates = Array.from(headline.ownerDocument.images).filter((image) => {
      if (compareDomOrder(image, firstParagraph) >= 0 || !sourceOwner?.contains(image) && compareDomOrder(headline, image) >= 0) return false;
      if (image.closest(INTERFACE_REGIONS + ',aside,form,button,[role~="button"],[role~="complementary"],[hidden],[inert]') || !matchesMetadataImage(extractBestImageUrl(image), declaredImage.src, image.baseURI)) return false;
      return isElementVisible(win, image) && !isCollapsedImageLayer(image) && !isTrackingPixel(win, image) && !isDecorativeImage(win, image, logoPatterns);
    });
    return candidates.length === 1 ? candidates[0] : null;
  }
  function readGalleryCard(image, section) {
    for (let card = image.parentElement; card && card !== section; card = card.parentElement) {
      if (card.querySelectorAll("img").length !== 1) break;
      if (card.querySelector('form,button,[role~="button"],article,[role~="article"]')) return null;
      if (!card.querySelector("h2,h3,h4,h5,h6") || !card.querySelector("p")) continue;
      const links = Array.from(card.querySelectorAll("a[href]")).filter((link) => !link.closest("p,figcaption"));
      if (links.length !== 1) continue;
      const destination = imageAssetDestination(links[0]);
      if (destination && isImageRendition(image, destination)) return card;
    }
    return null;
  }
  function isDecorativeInlineGraphic(element) {
    if (!element.matches("svg") || element.matches('[role~="img"],[role~="graphics-document"],[aria-label],[aria-labelledby]') || element.querySelector("title,desc,text,image,foreignObject")) return false;
    if (element.matches('[aria-hidden="true"]') && !element.closest("figure,table,pre,code,math")) {
      const { width, height } = element.getBoundingClientRect();
      if (width > 0 && height > 0 && width <= 32 && height <= 32) return true;
    }
    if (element.closest('[class*="video" i],[class*="player" i]') && /(?:^|[\s_-])(?:play-button|logo)(?:$|[\s_-])/i.test(element.getAttribute("class") || "")) return true;
    if (element.closest('[class*="-meta-"],[class*="__meta"],[class*="byline"]')) {
      const rect = element.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0 && rect.width <= 32 && rect.height <= 32) return true;
    }
    const wrapper = element.parentElement;
    const link = element.closest("a[href]");
    const ornament = wrapper?.matches("p") && wrapper.childElementCount === 1 && !wrapper.textContent?.trim() && element.getAttribute("aria-hidden") === "true";
    if ((link?.textContent?.trim() || ornament) && !element.closest("figure")) {
      const rect = element.getBoundingClientRect();
      const width = rect.width || Number(element.getAttribute("width"));
      const height = rect.height || Number(element.getAttribute("height"));
      if (width > 0 && height > 0 && width <= 24 && height <= 24) return true;
    }
    if (wrapper?.matches("span") && wrapper.childElementCount === 1 && !wrapper.textContent?.trim() && Array.from(wrapper.classList).some((name) => /(?:^|[-_])icon(?:$|[-_])/i.test(name.replace(/([a-z])([A-Z])/g, "$1-$2"))) && wrapper.parentElement?.textContent?.trim()) {
      const rect = element.getBoundingClientRect();
      const width = rect.width || Number(element.getAttribute("width"));
      const height = rect.height || Number(element.getAttribute("height"));
      if (width > 0 && height > 0 && width <= 48 && height <= 48) return true;
    }
    if (!element.closest("p,li,dd,dt,table,figure,h1,h2,h3,h4,h5,h6")) {
      const { width, height } = element.getBoundingClientRect();
      if (width > 0 && height > 0 && width <= 24 && height <= 24) return true;
    }
    if (!element.querySelector("use") || element.querySelector("path,rect,circle,ellipse,line,polygon,polyline")) return false;
    const label = element.closest('h1,h2,h3,h4,h5,h6,a[href],button,[role~="heading"],[role~="button"]');
    return !!label?.textContent?.trim();
  }
  var READING_SCOPE = 'article,[role~="article"],main,[role~="main"]';
  function createDeferredFigureImageRecovery(win, deadline) {
    const doc = win.document;
    let publicSource;
    return async (elements) => {
      const recovered = /* @__PURE__ */ new Map();
      const figures = elements.filter((element) => {
        if (!element.matches('figure[aria-hidden="true"]') || element.children.length || element.textContent?.trim() || element.closest(INTERFACE_REGIONS + ",aside,form,[inert],[hidden]") || !element.closest(READING_SCOPE)) return false;
        const bounds = element.getBoundingClientRect();
        return bounds.width >= 160 && bounds.height >= 90;
      });
      if (!figures.length || typeof win.fetch !== "function") return recovered;
      publicSource ||= readPublicPageSource(win, deadline);
      const source = await publicSource;
      if (!source) return recovered;
      const sourceScopes = Array.from(source.querySelectorAll(READING_SCOPE));
      for (const figure of figures) {
        if (!figure.isConnected || figure.children.length || figure.textContent?.trim()) continue;
        const scope = figure.closest(READING_SCOPE);
        const matching = sourceScopes.filter((candidate) => sameSourceElement(scope, candidate));
        if (matching.length !== 1) continue;
        const fallback = findSourceFigure(figure, scope, matching[0]);
        if (!fallback || fallback.getAttribute("aria-hidden") === "true") continue;
        const images = Array.from(fallback.querySelectorAll("img"));
        if (images.length !== 1 || fallback.querySelector("a[href],video,iframe,canvas,object,form,button")) continue;
        const image = (
          /** @type {HTMLImageElement} */
          images[0]
        );
        const src = extractBestImageUrl(image);
        if (!src || isPlaceholderUrl(src, image)) continue;
        try {
          const address = new URL(src, doc.baseURI);
          if (!/^https?:$/.test(address.protocol) || address.username || address.password) continue;
          const caption = doc.createElement("span");
          caption.textContent = fallback.querySelector("figcaption")?.textContent?.trim() || "";
          recovered.set(figure, { type: "image", src: address.href, alt: image.getAttribute("alt") || "", caption: caption.innerHTML });
        } catch {
        }
      }
      return recovered;
    };
  }
  async function readPublicPageSource(win, deadline) {
    const url = new URL(win.location.href);
    url.hash = "";
    const remaining = Math.min(3e3, deadline - Date.now());
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.search || remaining <= 0) return null;
    const controller = new win.AbortController();
    const timer = win.setTimeout(() => controller.abort(), remaining);
    try {
      const response = await win.fetch(url.href, {
        mode: "same-origin",
        credentials: "omit",
        redirect: "error",
        referrerPolicy: "no-referrer",
        headers: { Accept: "text/html" },
        signal: controller.signal
      });
      const mediaType = response.headers.get("content-type") || "";
      if (!response.ok || response.url !== url.href || !/^text\/html(?:;|$)/i.test(mediaType) || !response.body) return null;
      const reader = response.body.getReader();
      const decoder = new TextDecoder(/charset=([^;\s]+)/i.exec(mediaType)?.[1] || "utf-8");
      const parts = [];
      let totalBytes = 0;
      for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
        totalBytes += chunk.value.byteLength;
        if (totalBytes > 2 * 1024 * 1024) return null;
        parts.push(decoder.decode(chunk.value, { stream: true }));
      }
      parts.push(decoder.decode());
      const source = win.document.createElement("template");
      source.innerHTML = parts.join("");
      const title = source.content.querySelector("title")?.textContent?.trim();
      return title && title === win.document.title.trim() ? source.content : null;
    } catch {
      return null;
    } finally {
      controller.abort();
      win.clearTimeout(timer);
    }
  }
  function sameSourceElement(live, source) {
    return live?.localName === source?.localName && live.id === source.id && live.classList.length === source.classList.length && Array.from(live.classList).every((name) => source.classList.contains(name));
  }
  function findSourceFigure(live, liveScope, sourceScope) {
    const path = [];
    for (let element = live; element !== liveScope; element = element.parentElement) {
      path.unshift(element);
    }
    let source = sourceScope;
    let contextMatches = false;
    for (const element of path) {
      const index = Array.from(element.parentElement.children).indexOf(element);
      source = source.children[index];
      if (!source || !sameSourceElement(element, source)) return null;
      for (const direction of ["previousElementSibling", "nextElementSibling"]) {
        const nearbyText = element[direction]?.textContent?.trim().replace(/\s+/g, " ");
        if (nearbyText && nearbyText.length >= 20 && nearbyText === source[direction]?.textContent?.trim().replace(/\s+/g, " ")) contextMatches = true;
      }
    }
    return contextMatches ? source : null;
  }
  function discoverReadingMedia(bodyRoots, selectedHeroes = []) {
    const mediaSelector = "figure,img,picture,svg,canvas,video,audio,iframe";
    const mediaRoots = /* @__PURE__ */ new Set();
    const featuredRoots = /* @__PURE__ */ new Set();
    const selectedIllustrations = /* @__PURE__ */ new Map();
    const ownerOf = (element) => element.closest("figure") || element.closest("picture") || element;
    const insideBody = (element) => bodyRoots.some((root) => root.contains(element));
    const before = (left, right) => left !== right && !left.contains(right) && compareDomOrder(left, right) < 0;
    for (const root of bodyRoots) {
      for (const element of [...root.matches(mediaSelector) ? [root] : [], ...Array.from(root.querySelectorAll(mediaSelector))]) {
        if (element !== root && isDecorativeInlineGraphic(element)) continue;
        const media = ownerOf(element);
        if (root.contains(media)) mediaRoots.add(media);
      }
    }
    for (const root of bodyRoots) {
      const body = root.closest('[itemprop~="articleBody"]');
      const article = body?.parentElement?.closest("[itemscope][itemtype]");
      if (!(article?.getAttribute("itemtype") || "").split(/\s+/).some((type) => /^https?:\/\/schema\.org\/\w*(?:Article|BlogPosting)$/.test(type))) continue;
      for (const declaration of Array.from(article.querySelectorAll('[itemprop~="image"]'))) {
        if (declaration.parentElement?.closest("[itemscope]") !== article) continue;
        for (const source of declaration.matches("img") ? [declaration] : Array.from(declaration.querySelectorAll("img"))) {
          const media = ownerOf(source);
          if (insideBody(media) || !before(media, body)) continue;
          mediaRoots.add(media);
          featuredRoots.add(media);
        }
      }
    }
    const owners = /* @__PURE__ */ new Map();
    for (const root of bodyRoots) {
      const owner = root.closest('article,[itemprop~="articleBody"]');
      if (!owner) continue;
      if (!owners.has(owner)) owners.set(owner, []);
      owners.get(owner).push(root);
    }
    const headerOf = (element, owner) => {
      for (let node = element.parentElement; node && node !== owner; node = node.parentElement) {
        if (node.tagName === "HEADER" || /(?:^|[\s_-])header(?:$|[\s_-])/i.test(node.getAttribute("class") || "")) return node;
      }
      return null;
    };
    for (const [owner, roots] of owners) {
      const ordered = [...roots].sort(compareDomOrder);
      const narrativeStart = roots.flatMap((root) => [...root.matches("p,blockquote,pre,ul,ol,table") ? [root] : [], ...Array.from(root.querySelectorAll("p,blockquote,pre,ul,ol,table"))]).filter((element) => !element.closest("figure,figcaption") && !headerOf(element, owner)).sort(compareDomOrder)[0];
      for (const element of Array.from(owner.querySelectorAll(mediaSelector))) {
        if (isDecorativeInlineGraphic(element)) continue;
        const media = ownerOf(element);
        if (media.closest('article,[itemprop~="articleBody"]') !== owner) continue;
        const outside = !insideBody(media) && !bodyRoots.some((root) => media.contains(root));
        const leading = outside && before(media, ordered[0]);
        const interleaved = outside && ordered.some((root) => before(root, media)) && ordered.some((root) => before(media, root));
        const header = headerOf(media, owner);
        if (leading || interleaved || header && insideBody(media)) mediaRoots.add(media);
        if (leading || header && narrativeStart && before(media, narrativeStart)) featuredRoots.add(media);
      }
    }
    const scope = bodyRoots[0]?.closest(READING_SCOPE);
    const readingBlock = "p,blockquote,pre,ul,ol,table";
    if (scope && bodyRoots.every((root) => root.closest(READING_SCOPE) === scope) && bodyRoots.some((root) => root.matches(readingBlock) || root.querySelector(readingBlock)) && (isEditorialOwner(scope) || Array.from(scope.querySelectorAll("h1")).some(isDocumentHeadline))) {
      const gallerySections = /* @__PURE__ */ new Map();
      for (const image of scope.querySelectorAll("img")) {
        if (image.closest(READING_SCOPE) !== scope || image.closest(INTERFACE_REGIONS + ',aside,[role~="complementary"],form,[hidden],[inert]')) continue;
        const selected = insideBody(image);
        if (!selected && !bodyRoots.every((root) => before(root, image))) continue;
        const section = image.closest('section,[role~="region"]');
        if (!section || section === scope || !selected && bodyRoots.some((root) => section.contains(root))) continue;
        const card = readGalleryCard(image, section);
        if (!card) continue;
        if (!gallerySections.has(section)) gallerySections.set(section, []);
        gallerySections.get(section).push({ image, card });
      }
      for (const cards of gallerySections.values()) {
        if (cards.length < 2) continue;
        for (const { image, card } of cards) {
          mediaRoots.add(image);
          selectedIllustrations.set(image, card);
        }
      }
    }
    for (const selected of selectedHeroes) {
      if (!selected.matches(mediaSelector) && bodyRoots.some((root) => root !== selected && selected.contains(root))) continue;
      const elements = [...selected.matches(mediaSelector) ? [selected] : [], ...Array.from(selected.querySelectorAll(mediaSelector))];
      const images = elements.filter((element) => element.tagName === "IMG");
      const complementary = selected.closest('aside,[role~="complementary"]');
      if (complementary && selected !== complementary && (selected.matches("img,figure,picture") || images.length === 1)) {
        for (const image of images) {
          selectedIllustrations.set(image, selected);
          const owner = ownerOf(image);
          if (owner !== image && complementary.contains(owner)) selectedIllustrations.set(owner, selected);
        }
      }
      for (const element of elements) {
        if (element !== selected && isDecorativeInlineGraphic(element)) continue;
        const media = ownerOf(element);
        mediaRoots.add(media);
        if (!insideBody(media) && !bodyRoots.some((root) => media.contains(root))) featuredRoots.add(media);
      }
    }
    const backgrounds = /* @__PURE__ */ new Set();
    for (const element of featuredRoots) {
      const parent = element.parentElement;
      if (parent && /(?:^|[\s_-])(?:fixed|sticky)[-_]background(?:$|[\s_-])/i.test(parent.className)) backgrounds.add(parent);
    }
    for (const group of backgrounds) {
      const frames = Array.from(group.children);
      if (frames.length < 3 || !frames.every((frame) => frame.matches("img") && !frame.id && !insideBody(frame)) || new Set(frames.map((frame) => frame.getAttribute("alt"))).size !== 1) continue;
      const first = frames.find((frame) => selectedHeroes.includes(frame)) || frames[0];
      for (const frame of frames) if (frame !== first) {
        featuredRoots.delete(frame);
        mediaRoots.delete(frame);
      }
    }
    return { roots: [...mediaRoots], featuredRoots: [...featuredRoots], selectedIllustrations };
  }
  function hasSourceReadingMedia(roots, logoPatterns = []) {
    const selector2 = "img,svg,canvas,video,audio,iframe";
    return roots.some((root) => [...root.matches(selector2) ? [root] : [], ...Array.from(root.querySelectorAll(selector2))].some((element) => element.tagName !== "IMG" ? !isDecorativeInlineGraphic(element) : !isTrackingPixel(
      element.ownerDocument.defaultView,
      /** @type {HTMLImageElement} */
      element
    ) && !isDecorativeImage(
      element.ownerDocument.defaultView,
      /** @type {HTMLImageElement} */
      element,
      logoPatterns
    )));
  }
  function getEmbeddedMediaItems(element, fallbackSource = "") {
    if (!element || !fallbackSource && !["IFRAME", "VIDEO", "AUDIO"].includes(element.tagName)) return [];
    const base = element.ownerDocument.baseURI;
    const safeUrl = (value) => {
      if (!value || !value.trim()) return null;
      try {
        const url = new URL(value, base);
        return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password ? url : null;
      } catch (_) {
        return null;
      }
    };
    const source = safeUrl(fallbackSource || element.getAttribute("src") || element.querySelector("source[src]")?.getAttribute("src"));
    if (!source && element.matches('video[src^="blob:"][poster]') && !fallbackSource) {
      const frame = safeUrl(element.getAttribute("poster"));
      if (frame) return [{ type: "image", src: frame.href, alt: element.getAttribute("title") || "", caption: "" }];
    }
    if (!source) return [];
    if (fallbackSource && (!/^https?:\/\/[^\s<>]+$/i.test(fallbackSource) || !/\.(?:mp4|m4v|webm|mov|ogv|mp3|m4a|aac|wav|ogg|flac)$/i.test(source.pathname))) return [];
    const escape = (value) => String(value).replace(/[&<>"']/g, (character) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    })[character]);
    const description = (element.getAttribute("title") || element.getAttribute("aria-label") || "").trim();
    const label = description || source.hostname;
    let preview = element.tagName === "VIDEO" ? safeUrl(element.getAttribute("poster"))?.href : null;
    if (element.tagName === "IFRAME" && source.hostname === "datawrapper.dwcdn.net") {
      const chart = source.pathname.match(/^\/([A-Za-z0-9]{5})\/(?:\d+\/?)?$/);
      if (chart) preview = `https://datawrapper.dwcdn.net/${chart[1]}/full.png`;
    }
    const items = [];
    if (preview) items.push({ type: "image", src: preview, alt: description, caption: "" });
    items.push({
      type: "paragraph",
      text: label,
      html: `<a href="${escape(source.href)}">${escape(label)}</a>`
    });
    return items;
  }

  // scripts/extraction/page-address.js
  function hasReadingRoute(url) {
    return /^#!?\//.test(url.hash);
  }
  function isSameReadingPage(first, second) {
    const normalize = (value) => {
      const url = new URL(value);
      if (!hasReadingRoute(url)) url.hash = "";
      return url.href;
    };
    return normalize(first) === normalize(second);
  }

  // scripts/extraction/extractor/graphics.js
  var SVG_NS = "http://www.w3.org/2000/svg";
  var GRAPHIC_SURFACE = "svg:not(svg svg),canvas";
  var CONTROLS = 'button,input,select,textarea,nav,footer,[role="button"],[role="navigation"],' + ACTIVE_EDITOR_SELECTOR;
  var OMIT = "figcaption,script,style,template,noscript,source,iframe,video,audio,object,embed," + CONTROLS;
  var DEFINITIONS = "defs,marker,pattern,linearGradient,radialGradient,clipPath,mask,symbol,title,desc";
  var FAILURE_IMAGE = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aP1sAAAAASUVORK5CYII=";
  var CAPTION_GLYPH_MAX_SIZE = 48;
  function failure() {
    return Object.assign(new Error("The article graphic could not be captured."), {
      code: "GRAPHIC_CAPTURE_FAILED",
      translationKey: "errorImageUnavailable",
      translationParams: {}
    });
  }
  function hidden(element, descendants = false) {
    const win = element.ownerDocument.defaultView;
    for (let node = element; node; node = node.parentElement) {
      const style = win.getComputedStyle(node);
      if (style.display === "none" || style.contentVisibility === "hidden" || style.opacity === "0") return true;
      const absolute = style.position === "absolute" || style.position === "fixed";
      const emptyClip = absolute && /^rect\(0px,0px,0px,0px\)$/.test((style.clip || "").replace(/\s/g, ""));
      if (emptyClip || style.clipPath === "inset(50%)") return true;
      if (node.matches(".katex-mathml,.MJX_Assistive_MathML") && style.position === "absolute" && style.overflow === "hidden") return true;
    }
    return ["hidden", "collapse"].includes(win.getComputedStyle(element).visibility) && (!descendants || !Array.from(element.querySelectorAll("*")).some((node) => !node.closest(DEFINITIONS) && !hidden(node)));
  }
  function controls(element) {
    return !!element.closest(CONTROLS);
  }
  function isRenderedPlaceholder(element) {
    if (element.tagName !== "IMG") return false;
    const image = (
      /** @type {HTMLImageElement} */
      element
    );
    const source = image.currentSrc || image.getAttribute("src");
    return !!source && isPlaceholderUrl(source, image);
  }
  function hasLayeredImages(figure) {
    const bounds = Array.from(figure.querySelectorAll("img")).filter((image) => image.closest("figure") === figure && image.complete && image.naturalWidth && image.naturalHeight && !isRenderedPlaceholder(image) && !controls(image) && !hidden(image)).map((image) => {
      const border = image.getBoundingClientRect(), style = image.ownerDocument.defaultView.getComputedStyle(image);
      if (!(border.width > 0 && border.height > 0)) return null;
      const inset = (side) => parseFloat(style.getPropertyValue(`border-${side}-width`) || "0") + parseFloat(style.getPropertyValue(`padding-${side}`) || "0");
      const horizontal = inset("left") + inset("right"), vertical = inset("top") + inset("bottom");
      const scaleX = border.width / ((parseFloat(style.width) || border.width) + (style.boxSizing === "border-box" ? 0 : horizontal));
      const scaleY = border.height / ((parseFloat(style.height) || border.height) + (style.boxSizing === "border-box" ? 0 : vertical));
      const rect = { left: border.left + inset("left") * scaleX, top: border.top + inset("top") * scaleY, right: border.right - inset("right") * scaleX, bottom: border.bottom - inset("bottom") * scaleY, width: border.width - horizontal * scaleX, height: border.height - vertical * scaleY };
      if (!["contain", "scale-down", "none"].includes(style.objectFit)) return rect;
      const fit = style.objectFit === "none" ? 1 : Math.min(rect.width / image.naturalWidth, rect.height / image.naturalHeight, style.objectFit === "scale-down" ? 1 : Infinity);
      const width = image.naturalWidth * fit, height = image.naturalHeight * fit;
      const positions = (style.objectPosition || "50% 50%").split(/\s+/);
      if (positions.length !== 2) return null;
      const offset = (value, space) => value.endsWith("%") ? parseFloat(value) * space / 100 : value.endsWith("px") ? parseFloat(value) : { left: 0, top: 0, center: space / 2, right: space, bottom: space }[value];
      const x = offset(positions[0], rect.width - width), y = offset(positions[1], rect.height - height);
      return Number.isFinite(x + y) ? { left: Math.max(rect.left, rect.left + x), top: Math.max(rect.top, rect.top + y), right: Math.min(rect.right, rect.left + x + width), bottom: Math.min(rect.bottom, rect.top + y + height) } : null;
    }).filter(Boolean).sort((first, second) => first.left - second.left);
    return bounds.some((first, index) => {
      for (let next = index + 1; next < bounds.length && bounds[next].left < first.right; next++) {
        const second = bounds[next];
        if (Math.min(first.bottom, second.bottom) > Math.max(first.top, second.top)) return true;
      }
      return false;
    });
  }
  function isDecorativeLinkGraphic(graphic) {
    if (graphic && (isExternalLinkAdornment(graphic) || isDecorativeInlineGraphic(graphic))) return true;
    if (graphic?.tagName.toLowerCase() !== "svg" || graphic.getAttribute("aria-hidden") !== "true" || graphic.textContent?.trim() || graphic.hasAttribute("aria-label") || graphic.hasAttribute("aria-labelledby")) return false;
    const link = graphic.closest("a[href]");
    const figure = graphic.closest("figure");
    return !!link?.textContent?.trim() && !(figure && link.contains(figure));
  }
  function isCaptionSvgGlyph(graphic, figure) {
    if (graphic.localName !== "svg" || graphic.closest("figcaption")?.closest("figure") !== figure) return false;
    if (graphic.hasAttribute("role") || graphic.hasAttribute("aria-label") || graphic.hasAttribute("aria-labelledby") || graphic.textContent?.trim() || graphic.querySelector("title,desc,text,image,foreignObject")) return false;
    const { width, height } = graphic.getBoundingClientRect();
    return width > 0 && height > 0 && width <= CAPTION_GLYPH_MAX_SIZE && height <= CAPTION_GLYPH_MAX_SIZE;
  }
  function getGraphicReadingOwner(element, roots) {
    if (!element || !roots?.some((root) => root === element || root.contains(element))) return null;
    const graphic = element.closest(GRAPHIC_SURFACE);
    if (graphic && !roots.some((root) => root === graphic || root.contains(graphic))) return null;
    const pre = graphic?.parentElement;
    const replacesCodeBlock = pre?.tagName === "PRE" && Array.from(pre.childNodes).every((node) => node === graphic || node.nodeType === 8 || node.nodeType === 3 && !node.textContent?.trim());
    if (element.closest("code,math,mjx-container,.MathJax,.katex") || !replacesCodeBlock && element.closest("pre")) return null;
    const figure = element.closest("figure");
    if (!figure && !graphic || isDecorativeLinkGraphic(graphic) || controls(element) || hidden(element, true)) return null;
    if (figure && roots.some((root) => root === figure || root.contains(figure))) {
      const graphics = Array.from(figure.querySelectorAll(GRAPHIC_SURFACE)).filter((node) => node.closest("figure") === figure && !isCaptionSvgGlyph(node, figure) && !isDecorativeLinkGraphic(node) && !controls(node) && !hidden(node, true));
      const layered = hasLayeredImages(figure);
      if (graphics.length || layered) {
        const mixed = !!figure.querySelector("figure") || Array.from(figure.querySelectorAll("p,table,img,blockquote,pre,ul,ol")).some((node) => !(layered && node.tagName === "IMG") && !isRenderedPlaceholder(node) && !node.closest('figcaption,svg,[role="img"]') && !controls(node) && !hidden(node));
        if (!mixed) return figure;
        return graphic;
      }
    }
    if (!graphic || /(?:^|[\s_-])icon(?:$|[\s_-])/i.test(graphic.getAttribute("class") || "")) return null;
    const labelled = replacesCodeBlock || graphic.tagName === "CANVAS" || graphic.matches('[role~="img"],[role~="graphics-document"]') || graphic.hasAttribute("aria-label") || graphic.hasAttribute("aria-labelledby") || !!graphic.querySelector("title") || roots.includes(graphic);
    return labelled ? graphic : null;
  }
  function excluded(element, owner, selectors) {
    if (element.tagName === "IMG" && isCollapsedImageLayer(
      /** @type {HTMLImageElement} */
      element
    )) return true;
    if (isRenderedPlaceholder(element) || hidden(element, true) || isSourceExcluded(element, selectors)) return true;
    for (let node = element; node && node !== owner; node = node.parentElement) {
      if (node.matches(OMIT)) return true;
    }
    return isSourceExcluded(owner, selectors);
  }
  function visibleText(owner, selectors, caption = false) {
    function read(node) {
      if (node.nodeType === 3) return !hidden(node.parentElement) ? node.textContent || "" : "";
      if (node.nodeType !== 1) return "";
      const element = (
        /** @type {Element} */
        node
      );
      if (!caption && element.closest("figcaption") || excluded(element, owner, selectors) || element.matches("script,style,template,noscript,title,desc,defs")) return "";
      if (element.tagName === "IMG") return "\n" + (element.getAttribute("alt") || graphicLabel(element)) + "\n";
      const annotation = element.matches(".katex,.MathJax") ? element.querySelector('annotation[encoding*="tex"]') : null;
      if (annotation?.textContent?.trim()) return " " + annotation.textContent.trim() + " ";
      let text = Array.from(element.childNodes).map(read).join("");
      if (element.namespaceURI !== SVG_NS && !hidden(element)) {
        const pseudo = (name) => {
          const style = element.ownerDocument.defaultView.getComputedStyle(element, name);
          if (style.display === "none" || style.visibility === "hidden") return "";
          return (style.content.match(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g) || []).map((value) => value.slice(1, -1).replace(/\\(?:([a-f\d]{1,6})\s?|([\s\S]))/gi, (_, hex, character) => hex ? String.fromCodePoint(Math.min(parseInt(hex, 16), 1114111)) : character)).join("");
        };
        text = [pseudo("::before"), text, pseudo("::after")].filter(Boolean).join("\n");
      }
      if (element !== owner && element.matches("svg,canvas")) {
        const label = graphicLabel(element);
        if (label && label !== text.trim()) text = label + "\n" + text;
      }
      const display = element.ownerDocument.defaultView.getComputedStyle(element).display;
      return /^(?:block|flex|grid|flow-root|list-item|table)/.test(display) || element.tagName === "BR" || element.localName === "text" ? "\n" + text + "\n" : text;
    }
    return read(owner).replace(/[\t ]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
  }
  function graphicLabel(element) {
    const doc = element.ownerDocument;
    return (element.getAttribute("aria-label") || (element.getAttribute("aria-labelledby") || "").split(/\s+/).map((id) => doc.getElementById(id)?.textContent || "").join(" ") || element.querySelector("title")?.textContent || "").trim();
  }
  function hasCanvasPixels(context, canvas, deadline) {
    for (let top = 0; top < canvas.height; top += 64) {
      if (Date.now() >= deadline) throw imageDataError("IMAGE_TIMEOUT");
      const pixels = context.getImageData(0, top, canvas.width, Math.min(64, canvas.height - top)).data;
      for (let index = 3; index < pixels.length; index += 4) {
        if (pixels[index] !== 0) return true;
      }
    }
    return false;
  }
  function findCanvasLoadingOverlays(win, canvas, roots) {
    const bounds = canvas.getBoundingClientRect();
    const overlays = [];
    for (let branch = canvas; branch?.parentElement; branch = branch.parentElement) {
      const parent = branch.parentElement;
      if (!roots.some((root) => root !== parent && root.contains(parent))) break;
      for (const candidate of parent.children) {
        if (candidate === branch || candidate.id || !candidate.matches('div,span,[role="status"]') || candidate.closest("figcaption,blockquote,pre") || candidate.querySelector("a,img,picture,svg,canvas,figcaption,p") || !/^loading[.\s…]*$/i.test(candidate.textContent.trim()) || win.getComputedStyle(candidate).position !== "absolute" || /** @type {HTMLElement} */
        candidate.offsetParent !== parent) continue;
        const rect = candidate.getBoundingClientRect();
        const x = (rect.left + rect.right) / 2, y = (rect.top + rect.bottom) / 2;
        if (rect.width > 0 && rect.height > 0 && x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom) {
          overlays.push(candidate);
        }
      }
      if (overlays.length || parent.matches("figure") || parent.querySelector(":scope > :is(p,blockquote,pre,table,figcaption,h1,h2,h3,h4,h5,h6)")) break;
    }
    return overlays;
  }
  function unavailableGraphicReference(owner, roots, text, allowPageLink = false) {
    const doc = owner.ownerDocument;
    const link = doc.createElement("a");
    const target = owner.closest("[id]");
    const articleTarget = target?.id && roots.some((root) => root === target || root.contains(target));
    if (articleTarget || allowPageLink) {
      const url = new URL(doc.URL);
      if (["https:", "http:"].includes(url.protocol) && !url.username && !url.password) {
        if (!hasReadingRoute(url)) url.hash = articleTarget ? encodeURIComponent(target.id) : "";
        link.href = url.href;
        link.rel = "external";
      }
    }
    if (!link.hasAttribute("href") && !text) return null;
    link.textContent = text || "Open original graphic";
    const html = link.hasAttribute("href") ? link.outerHTML : link.innerHTML;
    return { type: "paragraph", text: html, html };
  }
  function isBrowserDeferredGraphic(win, graphic) {
    let reportsDeferredLayout = false;
    const options = { get contentVisibilityAuto() {
      reportsDeferredLayout = true;
      return true;
    } };
    const skipped = (node) => node.checkVisibility?.() === true && node.checkVisibility(options) === false;
    if (skipped(graphic)) return true;
    if (win.getComputedStyle(graphic).contentVisibility === "auto" && Array.from(graphic.children).some((child) => !child.matches(DEFINITIONS) && skipped(child))) return true;
    if (reportsDeferredLayout || graphic.checkVisibility?.() !== true) return false;
    const { width, height, top, left, bottom, right } = graphic.getBoundingClientRect();
    const outsideViewport = top >= win.innerHeight || left >= win.innerWidth || bottom < 0 || right < 0;
    if (width || height || !outsideViewport || graphic.localName !== "svg") return false;
    const svg = (
      /** @type {SVGSVGElement} */
      graphic
    );
    const viewBox = svg.viewBox?.baseVal;
    if (!(viewBox?.width > 0 && viewBox?.height > 0)) return false;
    const style = svg.computedStyleMap?.();
    if (!style || ["width", "height", "max-width", "max-height"].some((property) => /^0(?:px|%)?$/.test(String(style.get(property))))) return false;
    for (let node = graphic; node; node = node.parentElement) {
      if (win.getComputedStyle(node).contentVisibility === "auto") return true;
    }
    return false;
  }
  function localReference(value, doc) {
    try {
      const url = new URL(value, doc.baseURI), source = new URL(doc.URL);
      const hash = url.hash;
      url.hash = source.hash = "";
      return hash && url.href === source.href ? hash : null;
    } catch {
      return null;
    }
  }
  function originalImageLayers(owner, included) {
    if (owner.tagName !== "FIGURE" || included.some((node) => node.matches("svg,canvas"))) return [];
    const images = included.filter((node) => node.tagName === "IMG" && node.closest("figure") === owner);
    const sources = [];
    for (const node of images) {
      const image = (
        /** @type {HTMLImageElement} */
        node
      );
      const source = image.currentSrc || image.getAttribute("src");
      if (!source || !image.complete || !image.naturalWidth || !image.naturalHeight) return [];
      const url = new URL(source, image.ownerDocument.baseURI);
      if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return [];
      sources.push(url.href);
    }
    return sources;
  }
  function paintedRectangles(win, owner, elements) {
    const clips = /* @__PURE__ */ new Map();
    const boundary = owner.parentElement;
    const clipsAxis = (value) => /^(hidden|clip|auto|scroll)$/.test(value);
    const clippingBox = (element) => {
      if (!clips.has(element)) {
        const style = win.getComputedStyle(element);
        const horizontal = clipsAxis(style.overflowX || style.overflow);
        const vertical = clipsAxis(style.overflowY || style.overflow);
        clips.set(element, horizontal || vertical ? { horizontal, vertical, rect: element.getBoundingClientRect() } : null);
      }
      return clips.get(element);
    };
    const rectangles = [];
    for (const element of elements) {
      let { left, top, right, bottom } = element.getBoundingClientRect();
      if (right <= left || bottom <= top) continue;
      for (let parent = element.parentElement; parent && parent !== boundary; parent = parent.parentElement) {
        const clip = clippingBox(parent);
        if (clip?.horizontal) {
          left = Math.max(left, clip.rect.left);
          right = Math.min(right, clip.rect.right);
        }
        if (clip?.vertical) {
          top = Math.max(top, clip.rect.top);
          bottom = Math.min(bottom, clip.rect.bottom);
        }
        if (right <= left || bottom <= top) break;
      }
      if (right > left && bottom > top) rectangles.push({ left, top, right, bottom });
    }
    return rectangles;
  }
  async function captureReadingGraphics(win, elements, state, constants) {
    const roots = state.referenceRoots || [];
    const selectors = state.selectionExclusions || [];
    const deadline = state.extractionDeadline ?? Date.now() + CONFIG.EXTRACTION_AUTOMATIC_TIMEOUT;
    const owners = /* @__PURE__ */ new Set();
    for (const element of elements) {
      if (Date.now() >= deadline) throw imageDataError("IMAGE_TIMEOUT");
      const owner = getGraphicReadingOwner(element, roots);
      if (owner) owners.add(owner);
    }
    const graphics = /* @__PURE__ */ new Map();
    const loadingOverlays = (
      /** @type {Set<Element>} */
      /* @__PURE__ */ new Set()
    );
    const result = { graphics, loadingOverlays };
    if (!owners.size) return result;
    const controller = new win.AbortController();
    const timer = win.setTimeout(() => controller.abort(), Math.max(0, deadline - Date.now()));
    const aborted = new Promise((_, reject) => controller.signal.addEventListener("abort", () => reject(imageDataError("IMAGE_TIMEOUT")), { once: true }));
    const bounded = (promise) => Promise.race([promise, aborted]);
    const resources = /* @__PURE__ */ new Map();
    const failedFetches = /* @__PURE__ */ new WeakSet();
    const validateResource = (bytes) => {
      const mime = detectImageMime(bytes);
      if (mime === "image/svg+xml") {
        const xml = new win.DOMParser().parseFromString(new TextDecoder().decode(bytes), "image/svg+xml");
        const externalCss = (value) => /@import/i.test(value) || [...value.matchAll(/url\((['"]?)(.*?)\1\)/g)].some((match) => !match[2].trim().startsWith("#"));
        if (xml.querySelector("parsererror,script,foreignObject") || Array.from(xml.querySelectorAll("*")).some((node) => node.localName === "style" && externalCss(node.textContent || "") || Array.from(node.attributes).some((attribute) => /^on/i.test(attribute.name) || (attribute.name === "href" || attribute.name.endsWith(":href")) && !attribute.value.startsWith("#") || externalCss(attribute.value)))) throw failure();
      }
      return mime;
    };
    const dataUrl = async (url, doc) => {
      if (/^data:image\//i.test(url)) {
        validateResource(imageDataUrlBytes(url));
        return url;
      }
      const absolute = new URL(url, doc.baseURI);
      if (!["https:", "http:", "blob:"].includes(absolute.protocol) || absolute.username || absolute.password) throw failure();
      if (!resources.has(absolute.href)) resources.set(absolute.href, (async () => {
        const response = await win.fetch(absolute.href, { credentials: "omit", signal: controller.signal }).catch((error) => {
          if (!controller.signal.aborted && error?.name === "TypeError") failedFetches.add(error);
          throw error;
        });
        if (!response.ok) throw failure();
        const bytes = await readImageBytes(response), mime = validateResource(bytes);
        return await new Promise((resolve, reject) => {
          const reader = new win.FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = reject;
          reader.readAsDataURL(new win.Blob([bytes], { type: mime }));
        });
      })());
      return bounded(resources.get(absolute.href));
    };
    async function image(url) {
      return bounded(new Promise((resolve, reject) => {
        const img = new win.Image();
        img.onload = () => img.naturalWidth && img.naturalHeight ? resolve(img) : reject(failure());
        img.onerror = () => reject(failure());
        img.src = url;
      }));
    }
    try {
      async function captureOwner(owner, caption, alt) {
        const doc = owner.ownerDocument;
        const nodes = [owner, ...Array.from(owner.querySelectorAll("*"))];
        const included = nodes.filter((node) => !excluded(node, owner, selectors) && !node.closest(DEFINITIONS));
        const surfaces = included.filter((node) => node.matches(GRAPHIC_SURFACE));
        if (surfaces.length && surfaces.every((surface) => isBrowserDeferredGraphic(win, surface))) {
          const reference = unavailableGraphicReference(owner, roots, [caption, alt].filter(Boolean).join("\n"), true);
          if (reference) graphics.set(owner, reference);
          return;
        }
        const rectangles = paintedRectangles(win, owner, owner.tagName === "FIGURE" ? included.slice(1) : included);
        if (!rectangles.length) throw failure();
        const extent = rectangles.reduce((bounds, rect) => ({ left: Math.min(bounds.left, rect.left), top: Math.min(bounds.top, rect.top), right: Math.max(bounds.right, rect.right), bottom: Math.max(bounds.bottom, rect.bottom) }), { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity });
        if (owner.localName === "svg") {
          const viewport = owner.getBoundingClientRect();
          const { overflowX, overflowY } = win.getComputedStyle(owner);
          if (viewport.width && /^(hidden|clip|auto|scroll)$/.test(overflowX)) {
            extent.left = viewport.left;
            extent.right = viewport.right;
          }
          if (viewport.height && /^(hidden|clip|auto|scroll)$/.test(overflowY)) {
            extent.top = viewport.top;
            extent.bottom = viewport.bottom;
          }
        }
        let width = extent.right - extent.left, height = extent.bottom - extent.top;
        if (!Number.isFinite(width * height) || width <= 0 || height <= 0) throw failure();
        const scale = Math.min(1, 32767 / width, 32767 / height, Math.sqrt(2 ** 25 / (width * height)));
        const canvas = doc.createElement("canvas");
        canvas.width = Math.max(1, Math.floor(width * scale));
        canvas.height = Math.max(1, Math.floor(height * scale));
        const context = canvas.getContext("2d");
        if (!context) throw failure();
        const backdrop = [];
        for (let node = owner; node; node = node.parentElement) backdrop.push(win.getComputedStyle(node).backgroundColor);
        if (owner.tagName === "CANVAS") {
          context.drawImage(owner, 0, 0, canvas.width, canvas.height);
          if (!hasCanvasPixels(context, canvas, deadline)) {
            const reference = unavailableGraphicReference(owner, roots, alt);
            if (reference) {
              graphics.set(owner, reference);
              for (const overlay of findCanvasLoadingOverlays(win, owner, roots)) loadingOverlays.add(overlay);
            }
            return;
          }
          context.globalCompositeOperation = "destination-over";
          for (const color of backdrop) {
            context.fillStyle = color;
            context.fillRect(0, 0, canvas.width, canvas.height);
          }
          context.fillStyle = "white";
          context.fillRect(0, 0, canvas.width, canvas.height);
        } else {
          context.fillStyle = "white";
          context.fillRect(0, 0, canvas.width, canvas.height);
          for (const color of backdrop.reverse()) {
            context.fillStyle = color;
            context.fillRect(0, 0, canvas.width, canvas.height);
          }
          const clone = owner.cloneNode(true), copies = [clone, ...Array.from(clone.querySelectorAll("*"))];
          const definitions = doc.createElementNS(SVG_NS, "svg");
          definitions.setAttribute("width", "0");
          definitions.setAttribute("height", "0");
          definitions.style.cssText = "position:absolute;width:0;height:0;overflow:hidden;";
          const definitionRoot = doc.createElementNS(SVG_NS, "defs");
          definitions.append(definitionRoot);
          const referenceScope = doc.createElement("div");
          referenceScope.append(clone, definitions);
          const pseudoRules = [];
          for (let index = 0; index < nodes.length; index++) {
            if (Date.now() >= deadline) throw imageDataError("IMAGE_TIMEOUT");
            const original = nodes[index], copy = copies[index];
            const pseudoReferences = [];
            const style = win.getComputedStyle(original);
            if (copy.style) {
              const declarations = [];
              for (const property of Array.from(copy.style)) {
                if (property.startsWith("--")) copy.style.removeProperty(property);
              }
              for (const property of Array.from(style)) {
                if (property.startsWith("--")) continue;
                const value = style.getPropertyValue(property).replace(/url\((['"]?)(.*?)\1\)/g, (match, quote, url) => {
                  const local = localReference(url, doc);
                  return local ? `url("${local}")` : match;
                });
                if (value) declarations.push(`${property}:${value}!important;`);
                else copy.style.removeProperty(property);
              }
              copy.style.cssText += declarations.join("");
            }
            for (const attribute of Array.from(copy.attributes || [])) if (/^on/i.test(attribute.name)) copy.removeAttribute(attribute.name);
            if ((original === owner || owner.contains(original)) && excluded(original, owner, selectors)) {
              const rect = original.getBoundingClientRect();
              copy.replaceChildren();
              copy.style?.setProperty("visibility", "hidden", "important");
              copy.style?.setProperty("width", rect.width + "px", "important");
              copy.style?.setProperty("height", rect.height + "px", "important");
              for (const attribute of Array.from(copy.attributes)) if (attribute.name !== "style") copy.removeAttribute(attribute.name);
              for (const property of Array.from(copy.style || [])) if (/url\(|@import/i.test(copy.style.getPropertyValue(property))) copy.style.removeProperty(property);
              if ("value" in copy) copy.value = "";
              continue;
            }
            if (original.namespaceURI !== SVG_NS) {
              for (const pseudo of ["::before", "::after"]) {
                const pseudoStyle = win.getComputedStyle(original, pseudo);
                if (!pseudoStyle.content || ["none", "normal"].includes(pseudoStyle.content) || pseudoStyle.display === "none") continue;
                const token = `reading-graphic-${index}-${pseudo.slice(2)}`;
                copy.classList.add(token);
                const declarations = Array.from(pseudoStyle).filter((property) => !property.startsWith("--")).map((property) => `${property}:${pseudoStyle.getPropertyValue(property)}!important;`).join("");
                pseudoReferences.push(...[...declarations.matchAll(/url\(['"]?(#[^)'"\s]+)['"]?\)/g)].map((match) => match[1]));
                pseudoRules.push(`.${token}${pseudo}{${declarations}}`);
              }
            }
            if (original.tagName === "CANVAS") {
              const bitmap = doc.createElement("img");
              bitmap.src = original.toDataURL();
              bitmap.style.cssText = copy.style.cssText;
              copy.replaceWith(bitmap);
              continue;
            }
            if (original.tagName === "IMG") {
              const source = original.currentSrc || original.getAttribute("src");
              if (!source) throw failure();
              let embeddedSource;
              try {
                embeddedSource = await dataUrl(source, doc);
              } catch (error) {
                if (!failedFetches.has(error) || new URL(source, doc.baseURI).origin === new URL(doc.URL).origin) throw error;
                const layers = originalImageLayers(owner, included);
                if (layers.length < 2) throw error;
                state.originalImageLayers ||= /* @__PURE__ */ new Map();
                state.originalImageLayers.set(owner, layers);
                return;
              }
              copy.setAttribute("src", embeddedSource);
              for (const attribute of ["srcset", "sizes", "loading", "crossorigin"]) copy.removeAttribute(attribute);
            }
            for (const attribute of ["href", "xlink:href", "src"]) {
              const value = copy.getAttribute(attribute);
              if (!value) continue;
              if (copy.tagName === "A" || copy.localName === "a") {
                copy.removeAttribute(attribute);
                continue;
              }
              const local = localReference(value, doc);
              if (local) copy.setAttribute(attribute, local);
              else if (copy.localName === "use") throw failure();
              else if (["img", "image", "feImage"].includes(copy.localName)) copy.setAttribute(attribute, await dataUrl(value, doc));
            }
            for (const property of Array.from(copy.style || [])) {
              const value = copy.style.getPropertyValue(property);
              const matches = [...value.matchAll(/url\((['"]?)(.*?)\1\)/g)];
              let embedded = value;
              for (const match of matches) {
                if (match[2].startsWith("#") || match[2].startsWith("data:")) continue;
                if (!/^(?:background|mask|-webkit-mask|border-image|list-style-image)/.test(property)) throw failure();
                embedded = embedded.replace(match[0], `url("${await dataUrl(match[2], doc)}")`);
              }
              if (embedded !== value || copy.style.getPropertyPriority(property) !== "important") {
                copy.style.setProperty(property, embedded, "important");
              }
            }
            const references2 = [...pseudoReferences, ...Array.from(copy.attributes).flatMap((attribute) => {
              const values = [...attribute.value.matchAll(/url\(['"]?(#[^)'"\s]+)['"]?\)/g)].map((match) => match[1]);
              if ((attribute.name === "href" || attribute.name.endsWith(":href")) && attribute.value.startsWith("#")) values.push(attribute.value);
              return values;
            })];
            for (const reference of references2) {
              const id = decodeURIComponent(reference.slice(1));
              if (Array.from(referenceScope.querySelectorAll("[id]")).some((node) => node.id === id)) continue;
              const source = doc.getElementById(id);
              if (!source || source.namespaceURI !== SVG_NS || source.matches("script,foreignObject")) throw failure();
              const definition = source.cloneNode(true);
              definitionRoot.append(definition);
              nodes.push(source, ...Array.from(source.querySelectorAll("*")));
              copies.push(definition, ...Array.from(definition.querySelectorAll("*")));
            }
          }
          const rootRect = owner.getBoundingClientRect(), rootStyle = win.getComputedStyle(owner);
          let matrix = new win.DOMMatrix();
          for (let node = owner; node; node = node.parentElement) {
            const transform = win.getComputedStyle(node).transform;
            if (transform && transform !== "none") matrix = new win.DOMMatrix(transform).multiply(matrix);
          }
          if (!matrix.is2D) throw failure();
          const dimension = (axis) => {
            const sides = axis === "width" ? ["left", "right"] : ["top", "bottom"];
            return parseFloat(rootStyle[axis]) + (rootStyle.boxSizing === "border-box" ? 0 : sides.reduce((total, side) => total + parseFloat(rootStyle.getPropertyValue(`padding-${side}`) || "0") + parseFloat(rootStyle.getPropertyValue(`border-${side}-width`) || "0"), 0));
          };
          const sourceWidth = dimension("width"), sourceHeight = dimension("height");
          const corners = [[0, 0], [sourceWidth, 0], [0, sourceHeight], [sourceWidth, sourceHeight]].map(([x, y]) => ({ x: matrix.a * x + matrix.c * y, y: matrix.b * x + matrix.d * y }));
          const left = Math.min(...corners.map((point) => point.x)), top = Math.min(...corners.map((point) => point.y));
          if (!Number.isFinite(sourceWidth * sourceHeight) || Math.abs(Math.max(...corners.map((point) => point.x)) - left - rootRect.width) > 2 || Math.abs(Math.max(...corners.map((point) => point.y)) - top - rootRect.height) > 2) throw failure();
          const wrapper = doc.createElement("div");
          wrapper.style.cssText = `position:relative;width:${width}px;height:${height}px;overflow:hidden;`;
          clone.style.setProperty("position", "absolute", "important");
          clone.style.setProperty("margin", "0", "important");
          clone.style.setProperty("transform", `matrix(${matrix.a},${matrix.b},${matrix.c},${matrix.d},0,0)`, "important");
          clone.style.setProperty("transform-origin", "0 0", "important");
          clone.style.setProperty("left", rootRect.left - extent.left - left + "px", "important");
          clone.style.setProperty("top", rootRect.top - extent.top - top + "px", "important");
          wrapper.append(clone, definitions);
          if (pseudoRules.length) {
            const styles = doc.createElement("style");
            styles.textContent = pseudoRules.join("\n");
            wrapper.append(styles);
          }
          const svgUrl = await bounded(toSvg(wrapper, {
            width,
            height,
            skipFonts: true,
            includeQueryParams: true,
            includeStyleProperties: [],
            imagePlaceholder: FAILURE_IMAGE,
            fetchRequestInit: { credentials: "omit", signal: controller.signal },
            onImageErrorHandler: () => {
              throw failure();
            }
          }));
          const xml = decodeURIComponent(svgUrl.slice(svgUrl.indexOf(",") + 1));
          if (xml.includes(FAILURE_IMAGE) || /url\(\s*["']?(?:https?:|blob:)/i.test(xml)) throw failure();
          const serialized = new win.DOMParser().parseFromString(xml, "image/svg+xml");
          if (serialized.querySelector("parsererror")) throw failure();
          const serializedElements = Array.from(serialized.querySelectorAll("*"));
          if (serializedElements.some((node) => Array.from(node.attributes).some((attribute) => ["href", "src"].includes(attribute.localName) && /^(?:https?:|blob:)/i.test(attribute.value.trim())))) throw failure();
          const ids = new Set(Array.from(serialized.querySelectorAll("[id]")).map((node) => node.id));
          const references = [...xml.matchAll(/url\(['"]?(#[^)'"\s]+)['"]?\)/g)].map((match) => match[1]);
          references.push(...serializedElements.flatMap((node) => Array.from(node.attributes).filter((attribute) => (attribute.name === "href" || attribute.name.endsWith(":href")) && attribute.value.startsWith("#")).map((attribute) => attribute.value)));
          if (references.some((reference) => !ids.has(decodeURIComponent(reference.slice(1))))) throw failure();
          if (scale < 1) {
            serialized.documentElement.setAttribute("width", String(canvas.width));
            serialized.documentElement.setAttribute("height", String(canvas.height));
          }
          const rendered = await image(scale < 1 ? "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new win.XMLSerializer().serializeToString(serialized)) : svgUrl);
          context.drawImage(rendered, 0, 0, canvas.width, canvas.height);
        }
        const src = canvas.toDataURL("image/png");
        const bytes = imageDataUrlBytes(src);
        if (detectImageMime(bytes) !== "image/png" || bytes.byteLength > MAX_IMAGE_BYTES) throw failure();
        graphics.set(owner, { type: "image", isGraphic: true, src, alt, caption, captionFormat: "text" });
      }
      for (const owner of owners) {
        if (Date.now() >= deadline) throw imageDataError("IMAGE_TIMEOUT");
        if (excluded(owner, owner, selectors)) continue;
        const doc = owner.ownerDocument;
        if (doc.fonts?.ready) await bounded(doc.fonts.ready);
        const captionNode = owner.tagName === "FIGURE" ? Array.from(owner.querySelectorAll("figcaption")).find((node) => node.closest("figure") === owner) : null;
        const caption = captionNode ? visibleText(captionNode, selectors, true) : "";
        const label = graphicLabel(owner);
        const text = visibleText(owner, selectors);
        const alt = [label && label !== text && label !== caption ? label : "", text].filter(Boolean).join("\n");
        try {
          await captureOwner(owner, caption, alt);
        } catch (error) {
          if (controller.signal.aborted || error?.code === "IMAGE_TIMEOUT") throw imageDataError("IMAGE_TIMEOUT");
          const description = [caption, alt].filter(Boolean).join("\n");
          const reference = unavailableGraphicReference(owner, roots, description, Boolean(description));
          if (reference) graphics.set(owner, reference);
        }
      }
      return result;
    } finally {
      win.clearTimeout(timer);
    }
  }

  // scripts/extraction/extractor/filters.js
  var LABELLED_CONTROLS = ':is(input,select,button,[role="radiogroup"],[role="listbox"],[role="tablist"],[role="menu"])[aria-labelledby]';
  function semanticClassNames(element) {
    const hasTaxonomy = element.matches('article:is(.hentry,.type-post),[role~="article"]:is(.hentry,.type-post)');
    return Array.from(element.classList).filter((name) => !name.includes("[") && !/^(?:group|peer)\//.test(name) && !(element.matches("img") && /^(?:block|disable|no)[-_](?:image[-_])?ads$/i.test(name)) && !(hasTaxonomy && /^(?:category|tag|topic|location|byline)-/.test(name))).join(" ").toLowerCase();
  }
  var PROSE_LAYOUT_ROLES = /* @__PURE__ */ new Set(["share", "social", "related", "toolbar", "toc", "byline", "sidebar", "subscribe"]);
  var PROSE_PANEL_LABEL = /(?:^|[-_])(?:ad|advert|advertisement|sponsored|promo|promotion|widget|banner|rail|box|cta|panel|prompt|signup)(?:$|[-_])/;
  var PROSE_INTERFACE_REGIONS = INTERFACE_REGIONS + ',aside,form,[role~="complementary"],[role~="banner"]';
  var PROSE_BOUNDARY = PROSE_INTERFACE_REGIONS + ',[hidden],[inert],[aria-hidden="true"]';
  var NOTES_SECTION = '[data-footnotes],.footnotes,[role~="doc-endnotes"],[role~="doc-footnotes"],math,mjx-container,.MathJax,.katex';
  var READING_LANDMARK = 'article,[role~="article"],[itemprop~="articleBody"],main,[role~="main"]';
  function deferredEquationLayer(element) {
    if (!element.matches('img[role~="math"][data-src],img[role~="math"][data-lazy-src]')) return null;
    return readDeferredEquation(element)?.display ? element.parentElement : null;
  }
  function hasVisibleReadingBarrier(win, batch) {
    if (batch?.hasReadingBarrier !== void 0) return batch.hasReadingBarrier;
    const blocked = Array.from(win.document.querySelectorAll(
      '[aria-modal="true"],[class*="paywall-modal" i],[data-testid*="paywall" i],[class*="payment-wall" i]'
    )).some((node) => {
      const rect = node.getBoundingClientRect();
      const style = safeGetComputedStyle(win, node);
      return rect.height > 1 && rect.width > 1 && style?.visibility !== "hidden" && style?.display !== "none" && (node.getAttribute("aria-modal") === "true" || !!node.querySelector("a[href],button,form"));
    });
    if (batch) batch.hasReadingBarrier = blocked;
    return blocked;
  }
  function isReadingBoxVisible(win, element) {
    if (element.closest(PROSE_BOUNDARY)) return false;
    const bounds = element.getBoundingClientRect();
    if (bounds.width <= 1 || bounds.height <= 1) return false;
    for (let node = element; node; node = node.parentElement) {
      const style = safeGetComputedStyle(win, node);
      if (style?.display === "none" || style?.visibility === "hidden" || style?.opacity === "0" || style?.contentVisibility === "hidden") return false;
      if (node !== element && /^(?:hidden|clip)$/.test(style?.overflowY || "")) {
        const outer = node.getBoundingClientRect();
        if (bounds.top < outer.top || bounds.bottom > outer.bottom + 1) return false;
      }
    }
    return true;
  }
  function isVisibleArticleProse(win, element, readingRoots, batch) {
    return element.matches(":is(p,h2,h3,h4,h5,h6).paywall") && readingRoots.some((root) => root.contains(element)) && !!element.closest('article,[itemprop~="articleBody"],[role~="article"]') && !element.querySelector('button,input,[role~="button"]') && isReadingBoxVisible(win, element) && !hasVisibleReadingBarrier(win, batch);
  }
  function substantialProse(scope) {
    return Array.from(scope.querySelectorAll("p")).filter((paragraph) => {
      const length = (paragraph.textContent || "").trim().length;
      if (length < 60 || paragraph.closest(PROSE_INTERFACE_REGIONS)) return false;
      const linked = Array.from(paragraph.querySelectorAll("a[href]")).reduce((sum, link) => sum + (link.textContent || "").trim().length, 0);
      return length - linked >= length * 0.7;
    });
  }
  function ownsPublicationFlow(region, readingRoots, batch) {
    const cache2 = batch ? batch.publicationFlowOwners ??= /* @__PURE__ */ new WeakMap() : null;
    if (cache2?.has(region)) return cache2.get(region);
    const selected = readingRoots.find((root) => root.contains(region) || region.contains(root));
    const scope = selected?.closest(READING_LANDMARK);
    const landmark = scope?.closest('main,[role~="main"]') || scope;
    const confirmed = isEditorialOwner(scope) ? scope : landmark && Array.from(landmark.querySelectorAll("h1")).some(isDocumentHeadline) ? landmark : null;
    const paragraphs = confirmed ? substantialProse(confirmed) : [];
    const owned = paragraphs.filter((paragraph) => region.contains(paragraph));
    const result = owned.length >= 3 && owned.length >= paragraphs.length * 0.7 ? owned : null;
    cache2?.set(region, result);
    return result;
  }
  function wrapsSharedProse(region, role) {
    return /^share(?:$|-button|-menu)/.test(role) && region.matches("div,section") && !region.closest(PROSE_BOUNDARY) && substantialProse(region).some((paragraph) => paragraph.textContent.trim().length >= 100);
  }
  var PAGE_LAYOUT_ROLES = /* @__PURE__ */ new Set(["nav", "navigation", "menu", "sidebar", "header", "widget", "toc"]);
  var pageProse = /* @__PURE__ */ new WeakMap();
  function readPageProse(document2) {
    if (!pageProse.has(document2)) {
      const paragraphs = !document2.body || document2.querySelector(READING_LANDMARK) ? [] : substantialProse(document2.body);
      const visibleText2 = paragraphs.length ? document2.body.innerText ?? document2.body.textContent : "";
      let discussion = null;
      if (paragraphs.length >= 3 && paragraphs.every((paragraph) => paragraph.closest('[class*="comment" i],[id*="comment" i]'))) {
        discussion = paragraphs[0].parentElement;
        while (!paragraphs.every((paragraph) => discussion.contains(paragraph))) discussion = discussion.parentElement;
      }
      pageProse.set(document2, { paragraphs, total: visibleText2.replace(/\s+/g, " ").length, owners: /* @__PURE__ */ new WeakMap(), discussion });
    }
    return pageProse.get(document2);
  }
  function findDiscussionRoot(document2) {
    return readPageProse(document2).discussion;
  }
  function ownsPageProse(region, role) {
    const isComment = role === "comment" || role === "comments";
    if (!isComment && !PAGE_LAYOUT_ROLES.has(role) || !region.matches("div,section,table,tbody,tr,td,center,font") || region.closest(PROSE_BOUNDARY)) return false;
    const { paragraphs, total, owners, discussion } = readPageProse(region.ownerDocument);
    if (isComment) return !!discussion;
    if (!owners.has(region)) {
      const owned = paragraphs.filter((paragraph) => region.contains(paragraph));
      owners.set(region, owned.length >= 3 && owned.reduce((sum, paragraph) => sum + paragraph.textContent.replace(/\s+/g, " ").length, 0) >= total * 0.6);
    }
    return owners.get(region);
  }
  function isPublicationLayoutRole(win, region, role, readingRoots, batch) {
    if (!PROSE_LAYOUT_ROLES.has(role) || !region.matches('article,main,section,div,[role~="article"],[role~="main"]') || region.closest(PROSE_BOUNDARY) || region.matches(DOCUMENT_CONTENTS) || role === "byline" && !region.matches('article,[role~="article"]')) return false;
    const roleToken = new RegExp("(?:^|[-_])" + role + "(?:$|[-_])");
    const labels = [region.id.toLowerCase(), ...semanticClassNames(region).split(/\s+/)].filter((label) => roleToken.test(label));
    if (!labels.length || labels.some((label) => label === role || PROSE_PANEL_LABEL.test(label))) return false;
    const owned = ownsPublicationFlow(region, readingRoots, batch);
    if (!owned) return false;
    if (role !== "subscribe") return true;
    const cache2 = batch ? batch.publicPublicationContent ??= /* @__PURE__ */ new WeakMap() : null;
    if (cache2?.has(region)) return cache2.get(region);
    const visible = !hasVisibleReadingBarrier(win, batch) && !region.querySelector('form,button,input,[role~="button"]') && owned.every((paragraph) => isReadingBoxVisible(win, paragraph));
    cache2?.set(region, visible);
    return visible;
  }
  function isCaptionedReadingWidget(win, region, readingRoots, batch) {
    const cache2 = batch ? batch.captionedReadingWidgets ??= /* @__PURE__ */ new WeakMap() : null;
    if (cache2?.has(region)) return cache2.get(region);
    const root = readingRoots.find((node) => node !== region && node.contains(region) && !node.matches("body,html") && node.querySelector("p"));
    const image = root && !region.closest(PROSE_BOUNDARY + ",a[href]") && !region.querySelector('a[href],figure,article,form,button,input,[role~="button"],video,audio,iframe') && region.querySelector("img");
    const caption = image && findWrappedImageCaption(image);
    const result = !!(caption && region.contains(caption) && !hasVisibleReadingBarrier(win, batch) && isReadingBoxVisible(win, image) && isReadingBoxVisible(win, caption));
    cache2?.set(region, result);
    return result;
  }
  function readControlLabelIds(document2) {
    const ids = /* @__PURE__ */ new Set();
    for (const control of document2.querySelectorAll(LABELLED_CONTROLS)) {
      for (const id of control.getAttribute("aria-labelledby").trim().split(/\s+/)) {
        if (id) ids.add(id);
      }
    }
    return ids;
  }
  function isInteractiveControlLabel(element, controlLabelIds = null) {
    const label = element.closest("label,[id]");
    if (!label) return false;
    if (label.tagName === "LABEL" && label.getAttribute("for")) return true;
    if (!label.id || !label.contains(element)) return false;
    return (controlLabelIds ?? readControlLabelIds(element.ownerDocument)).has(label.id);
  }
  function compileClassExclusions(names) {
    return names.map((name) => ({
      name,
      word: new RegExp(`\\b${name}\\b`),
      role: new RegExp(`(?:^|[\\s_-])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:$|[\\s_-])`)
    }));
  }
  function matchesNavigationPattern(text, patterns) {
    for (const pattern of patterns) {
      if (pattern.test(text)) {
        return true;
      }
    }
    return false;
  }
  var ICON_LABELS = "a,span,i,em,b,strong,small";
  function hasIconLabel(element) {
    return /(?:^|[\s_-])(?:icon|fa|fas|far|fab)(?:$|[\s_-])/.test(semanticClassNames(element)) || /(?:^|[\s_-])icon(?:$|[\s_-])/.test((element.id || "").toLowerCase());
  }
  function isIcon(element) {
    if (element.closest("pre,code,math,mjx-container,.MathJax,.katex")) return false;
    const tagName = element.tagName.toLowerCase();
    if (tagName === "svg") return true;
    const className = semanticClassNames(element);
    if (hasIconLabel(element)) {
      const label = (element.textContent || "").trim();
      if (!/[\p{L}\p{N}]/u.test(label) || tagName === "i" && /^[a-z]+(?:_[a-z\d]+)*$/.test(label)) return true;
      if (label.length > 25 || !element.matches(ICON_LABELS)) return false;
      const box = element.parentElement?.closest("p,h1,h2,h3,h4,h5,h6,li,dd,dt,td,th,div,section");
      if (!box?.matches("li,div,section")) return false;
      const letters = (node) => (node.textContent || "").replace(/\s+/g, "").length;
      const controls2 = Array.from(box.querySelectorAll(ICON_LABELS)).filter((node) => hasIconLabel(node) && !hasIconLabel(node.parentElement));
      return letters(box) - controls2.reduce((sum, node) => sum + letters(node), 0) <= 3;
    }
    if (/(?:^|\s)(?:material-icons|material-symbols|google-symbols)(?:$|[\s-])/.test(className)) return true;
    if (tagName === "span" || tagName === "i" || tagName === "em" || tagName === "sup") {
      const text = (element.textContent || "").trim();
      if (text.length <= 3 && /[←→↑↓↗↘◀▶▲▼↩]/.test(text)) {
        return true;
      }
      if (tagName === "sup" && text.toLowerCase().includes("open these")) {
        return true;
      }
    }
    if (tagName === "img") {
      const imgElement = (
        /** @type {HTMLImageElement} */
        element
      );
      const alt = (imgElement.alt || "").trim();
      const src = (imgElement.src || "").toLowerCase();
      if (alt === "↩" || /[←→↑↓↗↘↩]/.test(alt) || src.includes("emoji") && alt.includes("arrow")) {
        return true;
      }
    }
    return false;
  }
  function isWidget(win, element) {
    const style = safeGetComputedStyle(win, element);
    if (!style) return false;
    const position = style.position;
    if (position !== "fixed" && position !== "absolute") return false;
    const rect = element.getBoundingClientRect();
    if (rect.width > 400 || rect.height > 400) return false;
    const paragraphs = element.querySelectorAll("p");
    if (paragraphs.length > 2) return false;
    return true;
  }
  function isNavigationParagraph(text, navPatternsStartsWith, paywallPatterns) {
    const textTrimmed = text.trim();
    const textLength = textTrimmed.length;
    if (textLength > 200) {
      return false;
    }
    const linkCount = (textTrimmed.match(/<a\s+/gi) || []).length;
    const textWithoutLinks = textTrimmed.replace(/<[^>]+>/g, "").trim();
    const linkDensity = textWithoutLinks.length > 0 ? linkCount / (textWithoutLinks.length / 50) : linkCount;
    if (linkCount >= 2 && textLength < 100) {
      return true;
    }
    if (navPatternsStartsWith.some((pattern) => pattern.test(textTrimmed))) {
      return true;
    }
    const textLower = text.toLowerCase();
    if (paywallPatterns.some((pattern) => textLower.includes(pattern.toLowerCase()))) {
      return true;
    }
    return false;
  }
  function isSubscriptionFormContent(element) {
    const form = element.closest("form");
    if (!form) return false;
    const emailFields = Array.from(form.querySelectorAll("input")).filter((input) => (input.getAttribute("type") || "").toLowerCase() === "email" || (input.getAttribute("name") || "").toLowerCase() === "email" || /^e-?mail(?: address)?$/i.test((input.getAttribute("aria-label") || "").trim()) || (input.getAttribute("autocomplete") || "").toLowerCase().split(/\s+/).includes("email"));
    if (!emailFields.length) return false;
    const labels = [form.getAttribute("aria-label") || ""];
    for (const id of (form.getAttribute("aria-labelledby") || "").split(/\s+/)) {
      if (id) labels.push(form.ownerDocument.getElementById(id)?.textContent || "");
    }
    const subscription = (label) => /\b(?:sign[\s-]*up|subscribe|subscription)\b/i.test(label);
    const actions = Array.from(form.querySelectorAll('button,input[type="submit"],input[type="button"],[role="button"]'));
    const subscriptionActions = actions.filter((action) => [
      action.textContent || "",
      action.getAttribute("aria-label") || "",
      action.getAttribute("value") || "",
      ...Array.from(action.querySelectorAll("*")).map((part) => part.textContent || "")
    ].some(subscription));
    if (!subscriptionActions.length && !labels.some(subscription)) return false;
    for (const email of emailFields) {
      for (const action of subscriptionActions.length ? subscriptionActions : actions) {
        let component = email.parentElement;
        while (component && component !== form && !component.contains(action)) component = component.parentElement;
        if (!component || element !== form && !component.contains(element)) continue;
        if ((element === form || component === form) && form.querySelector('article,main,[itemprop~="articleBody"]')) continue;
        return true;
      }
    }
    return false;
  }
  var PANEL_HEADING = "h2,h3,h4,h5,h6";
  var FORM_CONTROL = 'button,input[type="submit"],[role="button"]';
  var SUBSCRIBE_PROMPT = /^(?:subscribe|sign[\s-]*up)\b/i;
  var SUBSCRIBE_PREFACE = /^(?:do you want more (?:stories|articles|posts) like this\?\s*(?:then\s*)?)$/i;
  var NEWSLETTER_INVITATION = /^(?:(?:subscribe|sign[\s-]*up)\s+(?:to|for)|join)\s+(?:(?:our|the)\s+)?(?:\S+\s+){0,2}(?:newsletters?|mailing lists?)\b/i;
  var PANEL_PROMPT = /^(?:subscribe|sign[\s-]*up) (?:to|for) [^.!?:]{1,100}$/i;
  var SUBSCRIPTION_PANEL = /^(?:newsletter|subscription)(?: (?:promotion|sign[\s-]*up|form))?$/i;
  var PROTECTED_READING = 'article,main,[role~="article"],[role~="main"],[itemprop~="articleBody"],.instapaper_body,h1,table,pre,blockquote,math';
  function hasSubscriptionIntroduction(panel, form, heading) {
    const introduction = heading?.parentElement;
    if (!introduction || introduction === panel || introduction.contains(form)) return false;
    const descriptions = Array.from(panel.querySelectorAll("p")).filter((node) => !form.contains(node));
    if (descriptions.length !== 1 || !introduction.contains(descriptions[0])) return false;
    const description = descriptions[0].textContent.trim().replace(/\s+/g, " ");
    const newsletterCopy = NEWSLETTER_INVITATION.test(heading.textContent.trim()) && SUBSCRIBE_PROMPT.test(description) && /\b(?:newsletters?|mailing lists?)\b/i.test(description);
    if (description.length > 200 || !(NEWSLETTER_INVITATION.test(description) || /^(?:subscribe|sign[\s-]*up) to (?:get|receive)\b.*\b(?:stories|updates|articles|news)\b/i.test(description) || newsletterCopy)) return false;
    return !Array.from(panel.querySelectorAll('figure,video,canvas,img[alt]:not([alt=""]),a[href]')).some((node) => !form.contains(node));
  }
  function subscriptionPanelWithBackdrop(panel, root, linkedTargets) {
    const view = root.ownerDocument.defaultView;
    const authoredMedia = 'a,figure,video,audio,form,canvas,iframe,img:not([alt=""]),svg[role~="img"],[aria-label],[aria-labelledby]';
    for (let parent = panel.parentElement; parent && parent !== root; parent = parent.parentElement) {
      if (parent.matches(PROTECTED_READING) || [...linkedTargets].some((target) => target && parent.contains(target))) break;
      const ornaments = Array.from(parent.children).filter((node) => node !== panel);
      if (!ornaments.length || Array.from(parent.childNodes).some((node) => node.nodeType === 3 && node.textContent.trim())) break;
      if (!ornaments.every((node) => {
        const style = safeGetComputedStyle(view, node);
        return style?.position === "absolute" && Number(style.zIndex) < 0 && !node.textContent.trim() && !node.matches(authoredMedia) && !node.querySelector(authoredMedia);
      })) break;
      panel = parent;
    }
    return panel;
  }
  function isSingleChildBlock(element) {
    return element?.matches("div,section") && element.childElementCount === 1 && element.textContent.trim() === element.firstElementChild.textContent.trim();
  }
  function findSignupBanner(sibling, linkedTargets) {
    let figure = sibling;
    while (isSingleChildBlock(figure)) {
      if (linkedTargets.has(figure)) return null;
      figure = figure.firstElementChild;
    }
    if (!figure?.matches("figure") || linkedTargets.has(figure) || figure.querySelector("figcaption") || figure.textContent.trim()) return null;
    return Array.from(figure.querySelectorAll("img[alt]")).some((image) => /\b(?:promotional banner|newsletter (?:banner|sign[\s-]*up))\b/i.test(image.getAttribute("alt") || "")) ? figure : null;
  }
  function findPublisherFormRegions(root) {
    const regions = /* @__PURE__ */ new Set();
    const linkedTargets = new Set(Array.from(root.querySelectorAll('a[href*="#"]'), getDocumentFragmentTarget));
    for (const link of Array.from(root.querySelectorAll('a[href="#"]'))) {
      if (link.closest("p,blockquote,pre,figcaption") || linkedTargets.has(link)) continue;
      const action = (link.getAttribute("class") || "").replace(/([a-z])([A-Z])/g, "$1 $2").split(/[\s_-]+/);
      if (action.some((word) => /^(?:show|open|toggle)$/i.test(word)) && action.some((word) => /^comments?$/i.test(word))) regions.add(link);
    }
    for (const form of Array.from(root.querySelectorAll("form"))) {
      const subscription = isSubscriptionFormContent(form);
      const comment = form.querySelector('textarea[name="comment" i]') && form.querySelector(FORM_CONTROL) && form.querySelector('input[name="email" i],input[name="author" i]');
      if (!subscription && !comment || form.querySelector(PROTECTED_READING) || form.closest("blockquote,pre")) continue;
      regions.add(form);
      for (let panel = form.parentElement; panel && panel !== root; panel = panel.parentElement) {
        if (panel.matches(PROTECTED_READING) || panel.querySelector(PROTECTED_READING) || panel.querySelectorAll("form").length !== 1) break;
        const heading = Array.from(panel.querySelectorAll(PANEL_HEADING));
        const label = (panel.getAttribute("aria-label") || "").trim();
        const caption = panel.firstElementChild;
        const isCommentPanel = comment && caption?.matches("p," + PANEL_HEADING) && /^(?:leave a (?:comment|reply)|post a comment)$/i.test(caption.textContent.trim()) && !Array.from(panel.childNodes).some((node) => node !== form && node !== caption && node.textContent?.trim());
        const isSubscriptionPanel = subscription && (SUBSCRIPTION_PANEL.test(label) || heading.length === 1 && PANEL_PROMPT.test(heading[0].textContent.trim()) && compareDomOrder(heading[0], form) < 0 && !form.contains(heading[0]) && Array.from(panel.querySelectorAll("a[href]")).some((link) => /^(?:privacy policy|terms of (?:use|service))$/i.test(link.textContent.trim())) || heading.length === 1 && compareDomOrder(heading[0], form) < 0 && hasSubscriptionIntroduction(panel, form, heading[0]));
        if (!isCommentPanel && !isSubscriptionPanel) continue;
        if (linkedTargets.has(panel) || heading.some((node) => linkedTargets.has(node))) break;
        regions.add(isSubscriptionPanel ? subscriptionPanelWithBackdrop(panel, root, linkedTargets) : panel);
        if (label && isSubscriptionPanel) addPanelSkipControls(panel, label, regions);
        break;
      }
    }
    const paragraphs = root.matches("p") ? [root] : Array.from(root.querySelectorAll("p"));
    for (const paragraph of paragraphs) {
      if (paragraph.closest("blockquote,pre,figcaption,form") || linkedTargets.has(paragraph)) continue;
      const actions = Array.from(paragraph.querySelectorAll("a[href]"));
      const firstAction = actions[0]?.textContent.trim() || "";
      const text = paragraph.textContent.trim().replace(/\s+/g, " ");
      const firstIndex = text.indexOf(firstAction);
      const isPublicationNote = actions.length === 1 && paragraph.closest("aside") && /\b(?:this (?:story|article)|in your inbox)\b/i.test(text) && /\bnewsletter\b/i.test(text);
      if (!SUBSCRIBE_PROMPT.test(firstAction) || firstIndex !== 0 && !SUBSCRIBE_PREFACE.test(text.slice(0, firstIndex).trim()) && !isPublicationNote) continue;
      if (!actions.every((action) => {
        try {
          const pathname = new URL(action.getAttribute("href"), action.baseURI).pathname;
          return /(?:^|[/_-])(?:newsletters?|subscribers?|subscribe|subscriptions?|signup|sign-up)(?:$|[/_.-])/i.test(pathname);
        } catch {
          return false;
        }
      })) continue;
      regions.add(paragraph);
      for (let block = paragraph; block !== root; block = block.parentElement) {
        for (const sibling of [block.previousElementSibling, block.nextElementSibling]) {
          const banner = findSignupBanner(sibling, linkedTargets);
          if (banner) regions.add(banner);
        }
        if (!isSingleChildBlock(block.parentElement) || linkedTargets.has(block.parentElement)) break;
      }
    }
    for (const region of findPublisherWidgets(root, linkedTargets)) regions.add(region);
    for (const region of findPublisherEngagement(root, linkedTargets)) regions.add(region);
    return [...regions];
  }
  function findPublisherEngagement(root, linkedTargets) {
    const regions = [];
    const authoredContext = 'blockquote,pre,figure,figcaption,table,[role~="doc-appendix"]';
    const ownsFragment = (element) => [...linkedTargets].some((target) => target && element.contains(target));
    const normalize = (text) => (text || "").trim().replace(/\s+/g, " ");
    const page = new URL(root.ownerDocument.URL);
    const pagePath = page.pathname.replace(/\/$/, "");
    for (const link of root.querySelectorAll('a[href]:is(.button,.btn,[role~="button"])')) {
      if (!/^(?:leave a (?:comment|reply)|join the discussion)$/i.test(normalize(link.textContent)) || link.closest(authoredContext)) continue;
      const row = link.parentElement;
      if (row === root || !row?.matches("p,div") || row.childElementCount !== 1 || normalize(row.textContent) !== normalize(link.textContent) || ownsFragment(row)) continue;
      const signup = row.previousElementSibling;
      if (!signup || !Array.from(signup.classList).some((name) => /^(?:subscribe|subscription|newsletter)[-_](?:widget|banner|panel|signup)$/i.test(name)) || !Array.from(signup.querySelectorAll('a,button,[role~="button"]')).some((control) => SUBSCRIBE_PROMPT.test(normalize(control.textContent || control.getAttribute("aria-label"))))) continue;
      try {
        const target = new URL(link.getAttribute("href"), link.baseURI);
        if (target.origin === page.origin && [`${pagePath}/comments`, `${pagePath}/discussion`].includes(target.pathname.replace(/\/$/, ""))) regions.push(row);
      } catch {
      }
    }
    const actions = 'a,button,[role~="button"]';
    const countLabel = new RegExp("^\\p{N}[\\p{N}.,\\s]*\\s+(likes?|reactions?|shares?|reposts?|restacks?|comments?)$", "iu");
    const protectedRegion = `${PROTECTED_READING},${authoredContext},h2,h3,h4,h5,h6`;
    for (const control of root.querySelectorAll('a:not([href]),button,[role~="button"]')) {
      if (!countLabel.test(normalize(control.textContent)) || control.closest(`p,${authoredContext}`)) continue;
      for (let panel = control.closest('[class*="facepile" i]'); panel && panel !== root && /\bfacepile\b/i.test(panel.className); panel = panel.parentElement) {
        if (panel.querySelector(protectedRegion + ",p,ul,ol,dl") || ownsFragment(panel)) break;
        if (normalize(panel.textContent) !== normalize(control.textContent)) break;
        const avatarLinks = Array.from(panel.querySelectorAll("a[href]")).filter((link) => !normalize(link.textContent) && link.querySelector("img,picture"));
        if (avatarLinks.length >= 2) {
          regions.push(panel);
          break;
        }
      }
      for (let panel = control.parentElement; panel && panel !== root; panel = panel.parentElement) {
        if (panel.matches(protectedRegion) || panel.querySelector(protectedRegion + ",p,ul,ol,dl") || ownsFragment(panel)) break;
        const controls2 = Array.from(panel.querySelectorAll(actions));
        const labels = controls2.map((node) => normalize(node.textContent).match(countLabel)?.[1]?.toLowerCase().replace(/s$/, ""));
        if (controls2.length > 5 || labels.some((label) => !label)) break;
        if (new Set(labels).size < 2) continue;
        if (!controls2.some((node, index) => {
          if (!node.hasAttribute("href")) return false;
          try {
            const parts = new URL(node.getAttribute("href"), node.baseURI).pathname.split("/").filter(Boolean);
            return parts.at(-1)?.toLowerCase().replace(/s$/, "") === labels[index];
          } catch {
            return false;
          }
        })) continue;
        const textOnly = panel.cloneNode(true);
        textOnly.querySelectorAll(actions).forEach((node) => node.remove());
        if (/[\p{L}\p{N}]/u.test(textOnly.textContent || "")) break;
        for (let wrapper = panel; wrapper && wrapper !== root; wrapper = wrapper.parentElement) {
          const preceding = wrapper.previousElementSibling;
          if (preceding && Array.from(preceding.querySelectorAll("p")).filter((block) => normalize(block.textContent).length >= 60).length >= 2) {
            regions.push(panel);
            break;
          }
          if (normalize(wrapper.parentElement?.textContent) !== normalize(wrapper.textContent)) break;
        }
        break;
      }
    }
    return regions;
  }
  function findPublisherWidgets(root, linkedTargets) {
    const regions = [];
    const ownsFragment = (element) => linkedTargets.has(element) || [...linkedTargets].some((target) => target && element.contains(target));
    const normalize = (text) => (text || "").trim().replace(/\s+/g, " ");
    for (const panel of root.querySelectorAll("p")) {
      if (panel.closest("blockquote,pre,figure,table") || ownsFragment(panel)) continue;
      const links = Array.from(panel.querySelectorAll("a[href]"));
      if (links.length !== 2 || !links.every((link) => link.matches('.btn,.button,[role~="button"]'))) continue;
      const formats = new Set(links.map((link) => normalize(link.textContent).toLowerCase()));
      if (!formats.has("bibtex") || !formats.has("ris")) continue;
      const label = panel.cloneNode(true);
      for (
        const action of
        /** @type {Element} */
        label.querySelectorAll("a[href]")
      ) action.remove();
      if (/^export (?:the )?citation(?: and abstract)?$/i.test(normalize(label.textContent))) regions.push(panel);
    }
    for (const button of root.querySelectorAll("button[aria-label],button[title]")) {
      if (!/^view full[ -]screen$/i.test(normalize(button.getAttribute("aria-label") || button.getAttribute("title")))) continue;
      const controls2 = button.parentElement;
      if (!controls2?.previousElementSibling?.matches('[itemtype~="https://schema.org/ImageObject"],[itemtype~="http://schema.org/ImageObject"]') || ownsFragment(controls2) || controls2.querySelector("a,figure,img,picture,p") || controls2.querySelectorAll("button").length !== 1) continue;
      if (/^view \d+ images?$/i.test(normalize(controls2.textContent))) regions.push(controls2);
    }
    for (const overlay of root.querySelectorAll('[class*="ui-ad" i],[class*="ad-overlay" i],[class*="ad-controls" i]')) {
      if (!Array.from(overlay.classList).some((name) => /(?:^|[-_])(?:ui[-_]ad|ad[-_](?:overlay|controls))(?:$|[-_])/i.test(name)) || overlay.closest("figure,blockquote,pre,table") || overlay.querySelector(PROTECTED_READING + ",p,figure") || ownsFragment(overlay)) continue;
      if (normalize(overlay.textContent).length <= 300) regions.push(overlay);
    }
    for (const label of root.querySelectorAll("p,span,strong")) {
      if (!/^share(?: this (?:article|post))?$/i.test(normalize(label.textContent))) continue;
      const toolbar = label.parentElement;
      if (!toolbar || toolbar === root || toolbar.closest("figure,blockquote,pre,table") || toolbar.querySelector(PROTECTED_READING) || ownsFragment(toolbar)) continue;
      const actions = Array.from(toolbar.querySelectorAll("a[href]"));
      if (actions.length < 2 || !actions.every(isPublisherLinkAction)) continue;
      const text = toolbar.cloneNode(true);
      for (const action of text.querySelectorAll('a[href],button,[role~="button"],svg')) action.remove();
      if (normalize(text.textContent) === normalize(label.textContent)) regions.push(toolbar);
    }
    for (const panel of root.querySelectorAll('[class~="cta-content"],[class~="cta-panel"],[data-component="newsletter-cta"]')) {
      if (panel.querySelector(PROTECTED_READING) || ownsFragment(panel)) continue;
      const labels = Array.from(panel.querySelectorAll('a[href],button,[role="button"]'));
      if (labels.some((action) => SUBSCRIBE_PROMPT.test(normalize(action.textContent || action.getAttribute("aria-label")))) && /\b(?:newsletter|mailing list)\b/i.test(normalize(panel.textContent))) regions.push(panel);
    }
    for (const panel of root.querySelectorAll(':is(section,div):is([class*="cta" i],[class*="subscription" i],[class*="signup" i],[class*="sign-up" i])')) {
      const roles = [...panel.classList].map((name) => name.replace(/([a-z])([A-Z])/g, "$1-$2").toLowerCase());
      const appeal = roles.some((name) => /(?:^|[-_])subscription[-_]plea(?:$|[-_])/.test(name));
      const signup = roles.some((name) => /(?:^|[-_])sign[-_]?up(?:$|[-_])/.test(name));
      if (!appeal && !signup && !roles.some((name) => /(?:^|[-_])cta(?:$|[-_])/.test(name))) continue;
      if (panel.closest("blockquote,pre,figure,table") || panel.querySelector(PROTECTED_READING) || ownsFragment(panel)) continue;
      const actions = Array.from(panel.querySelectorAll('a[href],button,[role~="button"]'));
      const forms = signup ? panel.querySelectorAll("form") : [];
      if (forms.length === 1 && forms[0].querySelector('input[type="email"]') && actions.some((action) => !forms[0].contains(action) && NEWSLETTER_INVITATION.test(normalize(action.textContent))) && Array.from(panel.querySelectorAll("p")).filter((paragraph) => !forms[0].contains(paragraph)).length <= 1) {
        regions.push(panel);
        continue;
      }
      const headings = panel.querySelectorAll(PANEL_HEADING);
      if (headings.length !== 1 || !PANEL_PROMPT.test(normalize(headings[0].textContent))) continue;
      const hasSignup = actions.some((action) => /^(?:subscribe|sign[\s-]*up)$/i.test(normalize(action.textContent || action.getAttribute("aria-label"))));
      const hasLegalTerms = actions.some((action) => action.matches("a[href]") && /^(?:privacy policy|terms of (?:use|service)|information collection notice)$/i.test(normalize(action.textContent)));
      if (hasSignup && (hasLegalTerms || appeal && !panel.querySelector("figure,img,ul,ol"))) regions.push(panel);
    }
    for (const link of root.querySelectorAll("a[href]")) {
      if (!NEWSLETTER_INVITATION.test(normalize(link.textContent)) || link.closest("p,blockquote,pre,figure,figcaption,form")) continue;
      for (let panel = link.parentElement; panel && panel !== root; panel = panel.parentElement) {
        if (panel.matches(PROTECTED_READING) || panel.querySelector(PROTECTED_READING) || ownsFragment(panel)) break;
        if (panel.querySelectorAll("a[href]").length !== 1) break;
        const headings = Array.from(panel.querySelectorAll(PANEL_HEADING));
        const descriptions = Array.from(panel.querySelectorAll("p"));
        if (headings.length > 1 || descriptions.length > 1) break;
        if (headings.length !== 1 || descriptions.length !== 1 || !NEWSLETTER_INVITATION.test(normalize(descriptions[0].textContent)) || panel.querySelector("img,picture,video,canvas,ul,ol,dl,form,input,textarea")) continue;
        const labels = [headings[0], descriptions[0], link];
        const walker = panel.ownerDocument.createTreeWalker(panel, panel.ownerDocument.defaultView.NodeFilter.SHOW_TEXT);
        let hasOtherText = false;
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (normalize(node.textContent) && !labels.some((label) => label.contains(node))) {
            hasOtherText = true;
            break;
          }
        }
        if (!hasOtherText) regions.push(panel);
        break;
      }
    }
    for (const counter of root.querySelectorAll("[data-view-count],[data-view-counter]")) {
      if (counter.closest("p,blockquote,pre,figure,figcaption") || counter.querySelector(PROTECTED_READING) || ownsFragment(counter)) continue;
      const count = normalize(counter.textContent);
      if (new RegExp("^\\p{N}[\\p{N}.,\\s]*(?:(?:page\\s+)?views?)?$", "iu").test(count) && (counter.closest("[data-view-counter-url]") || /\bviews?\b/i.test(count + " " + counter.getAttribute("aria-label")))) {
        regions.push(counter);
      }
    }
    regions.push(...findSearchPreviewLists(root, ownsFragment));
    regions.push(...findPublicationToolPanels(root));
    regions.push(...findPublisherFundingLinks(root, ownsFragment));
    regions.push(...findPublisherFundingControls(root, ownsFragment));
    const headline = Array.from(root.querySelectorAll("h1")).find(isDocumentHeadline);
    if (!headline) return regions;
    const categoryLinks = [...root.querySelectorAll('a[href][rel~="category"]')];
    if (categoryLinks.length) {
      const bodyStart = [...root.querySelectorAll("p,blockquote,pre")].find((block) => compareDomOrder(headline, block) < 0 && normalize(block.textContent));
      if (bodyStart) {
        const groups = new Set(categoryLinks.map((link) => link.closest("li")).filter(Boolean));
        for (const group of groups) {
          if (!root.contains(group) || compareDomOrder(group, bodyStart) >= 0 || ownsFragment(group) || group.matches(PROTECTED_READING) || group.querySelector(PROTECTED_READING + ",img,video,picture,input,button,time")) continue;
          const links = [...group.querySelectorAll("a[href]")];
          if (!links.every((link) => link.matches('[rel~="category"]') && !getDocumentFragmentTarget(link))) continue;
          const walker = group.ownerDocument.createTreeWalker(group, group.ownerDocument.defaultView.NodeFilter.SHOW_TEXT);
          let hasProse = false;
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            if (/[\p{L}\p{N}]/u.test(node.textContent || "") && !node.parentElement?.closest("a[href]")) {
              hasProse = true;
              break;
            }
          }
          if (!hasProse) regions.push(group);
        }
      }
    }
    const topic = headline.previousElementSibling;
    const topicalLabel = topic && (topic.matches("a[href]") || Array.from(topic.classList).some((name) => /(?:^|[-_])(?:kicker|topic|category|rubric)(?:$|[-_])/i.test(name.replace(/([a-z])([A-Z])/g, "$1-$2"))));
    for (const link of root.querySelectorAll("a[href]")) {
      if (compareDomOrder(link, headline) >= 0 || link.closest("p,blockquote,pre,figure,figcaption") || ownsFragment(link)) continue;
      if (link.matches('[rel~="tag"]')) {
        regions.push(link);
        continue;
      }
      const linkedTopic = topicalLabel && topic.contains(link) && !ownsFragment(topic) && (link === topic || topic.querySelectorAll("a[href]").length === 1) && normalize(topic.textContent) === normalize(link.textContent) && !topic.querySelector("img,picture,video,audio");
      const bracketed = /^\[\s*[^\[\]]+\s*\]$/.test(normalize(link.textContent));
      if (!linkedTopic && !bracketed) continue;
      try {
        const href = new URL(link.getAttribute("href"), link.baseURI);
        if (href.origin !== new URL(root.ownerDocument.URL).origin) continue;
        if (linkedTopic && /\/(?:tag|tags|category|topic|topics)\//i.test(href.pathname)) regions.push(topic);
        if (bracketed && /(?:^|\/)search\/?$/i.test(href.pathname) && href.search) regions.push(link);
      } catch {
      }
    }
    return regions;
  }
  function findPublicationToolPanels(root) {
    const panels = [];
    const citationAction = /\bcite this (?:entry|article|page|paper|publication)\b/i;
    const formatAction = /\b(?:pdf|print) (?:version|copy) of this (?:entry|article|page|paper|publication)\b/i;
    const references = Array.from(root.querySelectorAll('p a[href*="#"],blockquote a[href*="#"],[role~="doc-noteref"][href*="#"]'), getDocumentFragmentTarget);
    for (const heading of root.querySelectorAll(PANEL_HEADING)) {
      if (!/^(?:academic|citation|publication|article|entry) tools$/i.test(heading.textContent.trim())) continue;
      const panel = heading.parentElement;
      if (panel === root || panel.childElementCount !== 2 || panel.firstElementChild !== heading || panel.closest('[role~="doc-bibliography"],[role~="doc-endnotes"],[role~="doc-appendix"]') || references.some((target) => target && panel.contains(target))) continue;
      const wrapper = panel.lastElementChild;
      const table = wrapper.matches("table") ? wrapper : wrapper.firstElementChild;
      if (!table?.matches("table") || wrapper.textContent.trim() !== table.textContent.trim() || table.querySelector("th,thead,caption")) continue;
      const rows = Array.from(
        /** @type {HTMLTableElement} */
        table.rows
      );
      if (rows.length < 2 || !rows.every((row) => row.cells.length === 2 && !row.cells[0].textContent.trim() && row.cells[0].querySelector("img,svg") && row.cells[1].querySelector("a[href]"))) continue;
      const labels = Array.from(table.querySelectorAll("a[href]"), (link) => link.textContent.trim());
      if (labels.some((label) => citationAction.test(label)) && labels.some((label) => formatAction.test(label))) panels.push(panel);
    }
    return panels;
  }
  function findPublisherFundingControls(root, ownsFragment) {
    const regions = /* @__PURE__ */ new Set();
    const controlLabels = (control) => [control.textContent, control.getAttribute("aria-label"), control.getAttribute("value")].map((label) => (label || "").trim());
    const fundingAction = /^(?:donate|make a donation|give now)(?:\s+(?:now|today|monthly|annually))?$/i;
    const currencyAmount = new RegExp("(?:\\p{Sc}\\s*\\p{N}|\\p{N}[\\p{N}.,\\s]*\\p{Sc})", "u");
    for (const control of root.querySelectorAll(FORM_CONTROL)) {
      if (!controlLabels(control).some((label) => fundingAction.test(label)) || control.closest('pre,blockquote,figure,[role~="doc-appendix"]')) continue;
      const panel = control.closest('form,section,aside,[role~="region"],.cta-panel');
      if (!panel || panel === root || !root.contains(panel) || regions.has(panel) || ownsFragment(panel) || panel.querySelector(PROTECTED_READING) || panel.textContent.replace(/\s+/g, " ").trim().length > 1200) continue;
      const presetAmounts = Array.from(panel.querySelectorAll(FORM_CONTROL)).filter((option) => controlLabels(option).some((label) => currencyAmount.test(label)));
      const amountInput = panel.querySelector('input[type="number"],input[name*="amount" i]');
      if (presetAmounts.length >= 2 || presetAmounts.length === 1 && amountInput) regions.add(panel);
    }
    return [...regions];
  }
  function findCompactFundingPanel(root, link, ownsFragment) {
    const label = link.textContent.trim().replace(/\s+/g, " ");
    if (!/^(?:donate(?: now)?|make a donation|give now|przekaż darowiznę|前往捐款|捐款支持)$/iu.test(label)) return null;
    try {
      const url = new URL(link.getAttribute("href"), link.baseURI);
      const action = decodeURIComponent(url.pathname);
      if (!/^https?:$/.test(url.protocol) || url.username || url.password || !/(?:\/(?:give|giving|donate|donations?|darowizna)(?:\/|$)|(?:^|[\/_-])darowizn[aeę](?:[\/_-]|$)|\/civicrm\/contribute\/transact\/?$)/iu.test(action)) return null;
    } catch {
      return null;
    }
    const compact = (text) => (text || "").replace(/\s+/g, "");
    const rootSize = compact(root.textContent).length;
    for (let panel = link.parentElement; panel && panel !== root; panel = panel.parentElement) {
      if (panel.matches(PROTECTED_READING) || panel.querySelector(PROTECTED_READING + ",article,img,video,canvas,table,ul,ol,form,button,input") || ownsFragment(panel) || panel.querySelectorAll("a[href]").length !== 1) break;
      const headings = Array.from(panel.querySelectorAll(PANEL_HEADING));
      const descriptions = Array.from(panel.querySelectorAll("p"));
      if (headings.length > 1 || descriptions.length > 2 || panel.querySelector("h1")) break;
      const text = compact(panel.textContent);
      if (text.length > 420 || rootSize - text.length < 420) break;
      if (descriptions.length < (headings.length ? 1 : 2)) continue;
      const parts = Array.from(panel.querySelectorAll(PANEL_HEADING + ",p,a[href]"));
      if (text === compact(parts.map((part) => part.textContent).join(""))) return panel;
    }
    return null;
  }
  function findPublisherFundingLinks(root, ownsFragment) {
    const regions = [];
    for (const link of root.querySelectorAll("a[href]")) {
      if (link.closest('p,blockquote,pre,figure,figcaption,li,table,[role~="doc-appendix"]') || ownsFragment(link)) continue;
      const compactPanel = findCompactFundingPanel(root, link, ownsFragment);
      if (compactPanel) {
        regions.push(compactPanel);
        continue;
      }
      const wrapper = link.parentElement;
      if (!isSingleChildBlock(wrapper) || ownsFragment(wrapper) || link.querySelector("p,article,table,pre,blockquote")) continue;
      const message = link.textContent.trim().replace(/\s+/g, " ");
      if (!/\b(?:donat(?:e|ions?)|funding|fundraising|support)\b/i.test(message) || !/\b(?:please (?:read|help|consider|donate)|help (?:support|keep|fund)|needs? your support)\b/i.test(message)) continue;
      try {
        const destination = new URL(link.getAttribute("href"), link.baseURI);
        if (/\/(?:giving|fundraising|donate|donations?)(?:\/|$)/i.test(destination.pathname)) regions.push(wrapper);
      } catch {
      }
    }
    const opening = Array.from(root.querySelectorAll("p")).find((paragraph) => paragraph.textContent.trim().length >= 80);
    if (!opening) return regions;
    for (const table of root.querySelectorAll("table")) {
      if (table.contains(opening) || compareDomOrder(table, opening) >= 0 || ownsFragment(table) || table.querySelector("th,caption,thead,table")) continue;
      const rows = (
        /** @type {HTMLTableElement} */
        table.rows
      );
      if (rows.length !== 1 || rows[0].cells.length !== 1 || !rows[0].cells[0].hasAttribute("bgcolor")) continue;
      const links = table.querySelectorAll("a[href]");
      const message = table.textContent.trim().replace(/\s+/g, " ");
      if (links.length !== 1 || message.length > 200 || !/\b(?:get funded|(?:receive|secure|apply for) funding)\b/i.test(message)) continue;
      try {
        const destination = new URL(links[0].getAttribute("href"), links[0].baseURI);
        if (/^https?:$/.test(destination.protocol) && destination.origin !== new URL(root.ownerDocument.URL).origin && /\/(?:apply|application)(?:[./-]|$)/i.test(destination.pathname)) regions.push(table);
      } catch {
      }
    }
    return regions;
  }
  function findSearchPreviewLists(root, ownsFragment) {
    const boundary = 'section,[role~="region"]';
    const searchField = 'input[type="search"],[role~="searchbox"]';
    const controls2 = 'button[aria-pressed],[role~="tab"][aria-selected]';
    const protectedList = 'blockquote,pre,figcaption,[role~="doc-bibliography"],[role~="doc-endnotes"]';
    const regions = new Set(Array.from(root.querySelectorAll(searchField), (input) => input.closest(boundary)).filter((region) => region && root.contains(region)));
    const containingRegion = root.closest(boundary);
    if (containingRegion && Array.from(containingRegion.querySelectorAll(searchField)).some((input) => input.closest(boundary) === containingRegion)) regions.add(containingRegion);
    const lists = [];
    for (const region of regions) {
      for (const list of region.querySelectorAll("ul,ol")) {
        if (list.closest(boundary) !== region || list.closest(protectedList) || ownsFragment(list)) continue;
        const rows = Array.from(list.children).filter((child) => child.matches("li"));
        const previewRows = rows.filter((row) => row.querySelector(controls2));
        if (previewRows.length < 3) continue;
        const links = previewRows.map((row) => Array.from(row.querySelectorAll("a[href]")).find((link) => link.closest("li") === row && link.textContent?.trim() && !getDocumentFragmentTarget(link)));
        if (links.some((link) => !link) || new Set(links.map((link) => link.href)).size < 3) continue;
        if (rows.some((row) => (row.firstElementChild || row.textContent?.trim()) && !previewRows.includes(row) && (!row.querySelector('button,[role~="button"]') || row.querySelector("a[href],p,figure")))) continue;
        if (previewRows.some((row, index) => Array.from(row.querySelectorAll("p,blockquote,pre,table,figcaption")).some((block) => !links[index].contains(block) && block.textContent?.trim()))) continue;
        lists.push(list);
      }
    }
    return lists;
  }
  function addPanelSkipControls(panel, label, regions) {
    const wrapper = panel.closest("figure,section");
    if (!wrapper) return;
    const normalize = (text) => text.trim().replace(/\s+/g, " ").toLowerCase();
    const after = "after " + normalize(label);
    for (const link of Array.from(wrapper.querySelectorAll('a[href*="#"]'))) {
      if (!/^skip\b/i.test(link.textContent.trim()) || compareDomOrder(link, panel) >= 0) continue;
      const target = getDocumentFragmentTarget(link);
      if (wrapper.contains(target) && compareDomOrder(panel, target) < 0 && target.matches('[role~="note"]') && normalize(target.getAttribute("aria-label") || target.textContent || "") === after) {
        regions.add(link);
        regions.add(target);
      }
    }
  }
  function findIndexDestinations(document2, readingRoots) {
    const groups = /* @__PURE__ */ new Map();
    for (const link of document2.querySelectorAll('a[href*="#"]')) {
      const group = link.closest('ul,ol,nav,[role~="navigation"],' + DOCUMENT_CONTENTS);
      if (!group) continue;
      const target = getDocumentFragmentTarget(link);
      if (!target || group.contains(target) || !isReadingOwned(target, readingRoots)) continue;
      if (!groups.has(group)) groups.set(group, /* @__PURE__ */ new Set());
      groups.get(group).add(target);
    }
    const owners = /* @__PURE__ */ new Map();
    for (const [group, targets] of groups) {
      if (targets.size < 2) continue;
      for (const target of targets) {
        if (!owners.has(target)) owners.set(target, []);
        owners.get(target).push(group);
      }
    }
    return owners;
  }
  function isExcluded(win, element, constants, readingRoots = [], tocRoots = [], selectedIllustration = false, batch = null) {
    const {
      EXCLUDED_CLASSES: EXCLUDED_CLASSES2,
      PAYWALL_CLASSES: PAYWALL_CLASSES2,
      NAV_PATTERNS_CONTAINS,
      COURSE_AD_PATTERNS: COURSE_AD_PATTERNS2
    } = constants;
    const tagName = element.tagName.toLowerCase();
    const className = semanticClassNames(element);
    const id = (element.id || "").toLowerCase();
    const isSemanticContainer = tagName === "article" || tagName === "main" || isNewsletterEdition(element);
    const isImageOrFigure = tagName === "img" || tagName === "figure";
    const readingOwned = isReadingOwned(element, readingRoots);
    const authoredHeading = readingOwned && /^h[1-6]$/.test(tagName);
    const selectedFlows = readingRoots.filter((root) => root.contains(element) && root.querySelector("p,pre,table,blockquote"));
    const articleOwner = element.closest('article,[role~="article"]');
    const declaredBody = selectedFlows.find((root) => root.matches(DECLARED_BODY));
    const layoutRoles = [
      "nav",
      "navigation",
      "menu",
      "sidebar",
      "related",
      "social",
      "share",
      "header",
      "newsletter",
      "subscribe",
      "comment",
      "comments",
      "tags",
      "tag-list"
    ];
    const panelLabel = /(?:^|[\s_-])(?:widget|banner|rail|box|cta|panel|prompt|promotion|signup)(?:$|[\s_-])/;
    const strongAdRole = (node) => {
      if (!batch) return shouldSkipStronglyExcluded(node, readingRoots);
      if (!batch.adRoles.has(node)) batch.adRoles.set(node, shouldSkipStronglyExcluded(node, readingRoots));
      return batch.adRoles.get(node);
    };
    const hasAuthoredAnchor = (node) => isReadingOwned(node, readingRoots) && (node.matches("h1,h2,h3,h4,h5,h6") || node.matches("section") && node.querySelector(":scope > h1,:scope > h2,:scope > h3,:scope > h4,:scope > h5,:scope > h6"));
    const ownsContentsHeading = (node) => {
      if (!node.matches("div,section,h2,h3,h4,h5,h6")) return false;
      const heading = node.matches("div,section") ? node.firstElementChild : node;
      if (!heading?.matches("h2,h3,h4,h5,h6")) return false;
      const headings = batch ? batch.contentsHeadings ??= new Set(readingRoots.flatMap(findContentsHeadings)) : new Set(readingRoots.flatMap(findContentsHeadings));
      return headings.has(heading);
    };
    const ownsContentsDestination = (node) => {
      if (node.matches(DOCUMENT_CONTENTS + ',nav,[role~="navigation"]') || !isReadingOwned(node, readingRoots) || !node.querySelector("p,pre,figure,table,blockquote,ol,ul")) return false;
      const destinations = batch ? batch.indexDestinations ??= findIndexDestinations(node.ownerDocument, readingRoots) : findIndexDestinations(node.ownerDocument, readingRoots);
      const indexes = (section) => [section, ...section.querySelectorAll("[id]")].flatMap((target) => (destinations.get(target) || []).filter((index) => !section.contains(index)));
      if (indexes(node).length) return true;
      const sectionRoles = Array.from(node.classList).filter((name) => /^toc[-_]\w|[-_]toc$/i.test(name));
      if (!node.id || !sectionRoles.length || !node.parentElement || node.querySelector('nav,[role~="navigation"],form,button') || [...node.children].filter((child) => child.matches("p") && child.textContent.trim().length >= 70).length < 2) return false;
      const indexCounts = /* @__PURE__ */ new Map();
      for (const sibling of node.parentElement.children) {
        if (sibling === node || sibling.tagName !== node.tagName || !sectionRoles.some((role2) => sibling.classList.contains(role2))) continue;
        for (const index of new Set(indexes(sibling))) {
          const count = (indexCounts.get(index) || 0) + 1;
          if (count >= 2) return true;
          indexCounts.set(index, count);
        }
      }
      return false;
    };
    const hasExactRole = (node, role2) => node.id.toLowerCase() === role2 || Array.from(node.classList).some((name) => name.toLowerCase() === role2);
    if (element.closest(INTERFACE_REGIONS) || isPublisherLinkAction(element)) return true;
    const control = element.closest('button,[role="button"],input,select,textarea');
    if (control && !getAnnotationTarget(control)) {
      const figure = element.closest("figure");
      const authoredImage = tagName === "img" && readingOwned && control.matches('button,[role="button"]') && element.getAttribute("alt")?.trim() && figure?.contains(control) && !element.closest("figcaption") && Array.from(figure.querySelectorAll("figcaption")).some((caption) => caption.closest("figure") === figure && caption.textContent?.trim());
      const zoom = readingOwned && isImageOrFigure && ownsZoomImage(control, tagName === "img" ? element : element.querySelector("img"));
      const disclosure = authoredHeading && control === element && element.hasAttribute("aria-expanded") && element.nextElementSibling?.matches(":is(p,ul,ol,pre,blockquote),:has(p,ul,ol,pre,blockquote)");
      if (!authoredImage && !zoom && !disclosure) return true;
    }
    const selectedMedia = readingRoots.some((root) => root.matches("figure,img,picture,svg,canvas") && (root === element || root.contains(element)));
    const illustrationAside = selectedIllustration ? element.closest('aside,[role~="complementary"]') : null;
    const selectedInline = readingRoots.some((root) => root.matches("p,span,div") && !root.querySelector("article,section,p,table,ul,ol,figure,form") && (root === element || root.contains(element)));
    const equationFallback = selectedMedia || readingOwned ? deferredEquationLayer(element) : null;
    for (let ancestor = element; ancestor; ancestor = ancestor.parentElement) {
      const ancestorStyle = safeGetComputedStyle(win, ancestor);
      if (ancestorStyle?.display === "none" && ancestor !== equationFallback && !isCollapsedSection(ancestor)) return true;
      if (isClippedAway(ancestorStyle) && !ancestor.matches("span,a,sup,sub,b,i,em,strong,small,img,picture") && !ancestor.closest(NOTES_SECTION) && !ancestor.querySelector("math,.MathJax,.katex")) return true;
      if (["data-module", "data-component", "data-type"].some((attribute) => ["ad", "advertisement"].includes((ancestor.getAttribute(attribute) || "").toLowerCase()))) return true;
    }
    const style = safeGetComputedStyle(win, element);
    if (!style) {
      return false;
    }
    if (isImageOrFigure) {
      if (style.display === "none" || style.visibility === "hidden") {
        const hasLazySrc = element.hasAttribute("data-src") || element.hasAttribute("data-lazy-src") || element.hasAttribute("data-original") || element.hasAttribute("data-srcset");
        if (hasLazySrc) return false;
        if (tagName === "figure") {
          const img = element.querySelector("img");
          if (img && (img.hasAttribute("data-src") || img.hasAttribute("data-lazy-src"))) {
            return false;
          }
        }
        return true;
      }
    } else {
      if (style.display === "none" || style.visibility === "hidden") {
        return true;
      }
    }
    if (isSubscriptionFormContent(element)) return true;
    if (isInteractiveControlLabel(element, batch?.controlLabelIds)) return true;
    if (tagName === "iframe") {
      const iframeElement = (
        /** @type {HTMLIFrameElement} */
        element
      );
      try {
        const hostname = new URL(iframeElement.src, element.ownerDocument.baseURI).hostname.toLowerCase();
        const adHosts = ["doubleclick.net", "googleadservices.com", "pubmatic.com", "imasdk.googleapis.com"];
        if (adHosts.some((host) => hostname === host || hostname.endsWith("." + host))) return true;
      } catch (_) {
      }
    }
    if (isIcon(element) && !getGraphicReadingOwner(element, readingRoots)) return true;
    if (!readingOwned && (tagName === "aside" || element.getAttribute("role") === "complementary")) {
      return true;
    }
    const text = element.textContent || "";
    const textLower = text.toLowerCase();
    const textTrimmed = text.trim();
    if (!isSemanticContainer && element.querySelector('input[type="email"]')) {
      const hasNewsletterText = textLower.includes("newsletter") || textLower.includes("subscribe") || textLower.includes("signup");
      const isInNavArea = safeClosest(element, "nav, aside, .sidebar, footer, header") !== null;
      if (isInNavArea || hasNewsletterText && textTrimmed.length < 3e3 && substantialProse(element).length < 2) return true;
    }
    const adClasses = ["book-cta", "course-cta", "product-cta", "course-ad", "product-ad"];
    if (adClasses.some((adClass) => className.includes(adClass) || id.includes(adClass))) {
      return true;
    }
    const dataModule = (element.getAttribute("data-module") || "").toLowerCase();
    const dataComponent = (element.getAttribute("data-component") || "").toLowerCase();
    const dataType = (element.getAttribute("data-type") || "").toLowerCase();
    if (dataModule === "ad" || dataModule === "advertisement" || dataComponent === "ad" || dataComponent === "advertisement" || dataType === "ad" || dataType === "advertisement") {
      return true;
    }
    const dataOuter = ((element.getAttribute("data-widget") || "") + (element.getAttribute("data-embed") || "")).toLowerCase();
    if (dataOuter.includes("google") || dataOuter.includes("facebook") || dataOuter.includes("twitter")) {
      return true;
    }
    const hasPaywallLabel = PAYWALL_CLASSES2.some((paywallClass) => className.includes(paywallClass) || id.includes(paywallClass));
    const publicProse = hasPaywallLabel && (isVisibleArticleProse(win, element, readingRoots, batch) || isPublicationLayoutRole(win, element, "subscribe", readingRoots, batch));
    if (hasPaywallLabel && !publicProse) {
      return true;
    }
    const pricePattern = /\$\s*\d{3,4}(\.\d{2})?/;
    const hasPrice = pricePattern.test(text);
    const isCourseAd = COURSE_AD_PATTERNS2.some((pattern) => textLower.includes(pattern));
    if (!readingOwned && hasPrice && isCourseAd) {
      return true;
    }
    const role = element.getAttribute("role") || "";
    if (role === "tab" || safeClosest(element, '[role="tablist"]') !== null) {
      return true;
    }
    if (!readingOwned && !isSemanticContainer && !isImageOrFigure) {
      const isParagraphOrHeading = tagName === "p" || tagName.match(/^h[1-6]$/);
      if (isParagraphOrHeading) {
        if (textTrimmed.length < 200 && matchesNavigationPattern(text, NAV_PATTERNS_CONTAINS)) {
          return true;
        }
      }
    }
    const isSubscriptionCopy = (text2) => text2.includes("sign up to our newsletter") || text2.includes("newsletter") && text2.includes("subscribe");
    if (!readingOwned && !isSemanticContainer && textTrimmed.length < 3e3 && isSubscriptionCopy(textLower) && !Array.from(element.querySelectorAll("h1")).some(isDocumentHeadline) && substantialProse(element).filter((paragraph) => !isSubscriptionCopy((paragraph.textContent || "").toLowerCase())).length < 2) {
      return true;
    }
    if (!readingOwned && (textLower.includes("powered by salesforce") || textLower.includes("marketing cloud"))) {
      return true;
    }
    const exclusionRules = batch?.exclusionRules ?? compileClassExclusions(EXCLUDED_CLASSES2);
    for (const { name: excluded2, word: pattern } of exclusionRules) {
      if (publicProse && (excluded2 === "paywall" || excluded2 === "subscribe")) continue;
      if ((authoredHeading || selectedMedia || selectedInline) && ["header", "article-section-title"].includes(excluded2)) continue;
      if (selectedMedia && excluded2 === "overlay") continue;
      if (excluded2 === "ad" && !strongAdRole(element)) continue;
      const exactPanelId = id === excluded2 && !(authoredHeading && Array.from(element.ownerDocument.querySelectorAll(DOCUMENT_CONTENTS)).some((contents) => Array.from(contents.querySelectorAll('a[href*="#"]')).some((link) => getDocumentFragmentTarget(link) === element)));
      if ((pattern.test(className) || exactPanelId || pattern.test(id) && !hasAuthoredAnchor(element) || className === excluded2 || className.startsWith(excluded2 + "-") || className.endsWith("-" + excluded2)) && !isEditorialLayoutLabel(element, element, excluded2) && !ownsPageProse(element, excluded2) && !wrapsSharedProse(element, excluded2) && !(excluded2 === "toc" && ownsContentsDestination(element)) && !(excluded2.startsWith("related") && ownsContentsHeading(element)) && !(excluded2 === "sidebar" && isReferencedReadingAside(element, readingRoots, tocRoots))) {
        if (excluded2 === "widget" && isCaptionedReadingWidget(win, element, readingRoots, batch)) continue;
        return true;
      }
    }
    if (!isSemanticContainer) {
      let parent = element.parentElement;
      let iterations = 0;
      const maxIterations = 50;
      while (parent && parent !== element.ownerDocument.body && iterations < maxIterations) {
        iterations++;
        const parentClass = semanticClassNames(parent);
        const parentId = (parent.id || "").toLowerCase();
        const parentTag = parent.tagName.toLowerCase();
        if (parentTag === "nav" || parentTag === "footer" || parent.getAttribute("role") === "navigation") return true;
        if (exclusionRules.some(({ name: excluded2, role: role2 }) => {
          if ((authoredHeading || selectedMedia || selectedInline) && ["header", "article-section-title"].includes(excluded2)) return false;
          if (selectedMedia && excluded2 === "overlay") return false;
          if (excluded2 === "sidebar" && illustrationAside && parent.contains(illustrationAside)) return false;
          if (excluded2 === "ad" && !strongAdRole(parent)) return false;
          if (excluded2 === "next" || excluded2 === "prev" || excluded2 === "previous") {
            return parentClass.split(/\s+/).includes(excluded2) || parentId === excluded2;
          }
          const matchingRole = role2.test(parentClass) || parentId === excluded2 || role2.test(parentId) && !hasAuthoredAnchor(parent);
          if (!matchingRole || isEditorialLayoutLabel(parent, element, excluded2) || excluded2 === "toc" && ownsContentsDestination(parent) || excluded2.startsWith("related") && ownsContentsHeading(parent) || excluded2 === "sidebar" && isReferencedReadingAside(parent, readingRoots, tocRoots)) return false;
          if (excluded2 === "widget" && isCaptionedReadingWidget(win, parent, readingRoots, batch)) return false;
          if (excluded2 === "widget" && isImageOrFigure) {
            const figure = element.closest("figure");
            if (figure && readingRoots.includes(figure) && figure.querySelector("figcaption") && figure.querySelectorAll("img").length === 1 && !figure.closest(PROSE_BOUNDARY + ",a[href]") && figure.closest('article,[role~="article"]') === parent.closest('article,[role~="article"]') && figure.closest('article,[role~="article"]') && !hasVisibleReadingBarrier(win, batch)) return false;
          }
          if (excluded2 === "widget" && declaredBody && parent !== declaredBody && parent.contains(declaredBody) && !parent.matches('aside,[role~="complementary"],form,[inert]')) {
            const bodies = batch ? batch.declaredWidgetBodies ??= /* @__PURE__ */ new WeakMap() : null;
            if (!bodies?.has(parent)) bodies?.set(parent, parent.querySelectorAll(DECLARED_BODY).length);
            if ((bodies?.get(parent) ?? parent.querySelectorAll(DECLARED_BODY).length) === 1) return false;
          }
          if (ownsPageProse(parent, excluded2) || wrapsSharedProse(parent, excluded2)) return false;
          if (isPublicationLayoutRole(win, parent, excluded2, readingRoots, batch)) {
            return excluded2 === "subscribe" && !isReadingBoxVisible(win, element);
          }
          if (excluded2 === "overlay" && !parent.matches('aside,dialog,[role~="dialog"],[aria-modal="true"],[inert]') && selectedFlows.some((root) => parent.contains(root)) && Array.from(parent.querySelectorAll('h1,[itemprop~="headline"]')).some(isDocumentHeadline)) return false;
          if (excluded2 === "widget" && articleOwner && !parent.matches('aside,[role~="complementary"],form,[inert]') && selectedFlows.some((root) => articleOwner.contains(root))) {
            const bodyWrapper = articleOwner.contains(parent) && /(?:^|\s)widget[-_]+(?:body|content)(?:$|\s)/.test(parentClass) && !panelLabel.test(parentClass.replace(/(?:^|\s)widget[-_]+(?:body|content)(?=$|\s)/g, " ")) && selectedFlows.some((root) => root !== parent && parent.contains(root));
            const articleWrapper = parent.childElementCount === 1 && parent.firstElementChild === articleOwner && (articleOwner.querySelector("h1") || selectedFlows.some((root) => root.querySelectorAll("p").length >= 4 && root.textContent.trim().length >= 450));
            const ownsReadingFlow = !parent.closest(PROSE_BOUNDARY) && ownsPublicationFlow(parent, readingRoots, batch);
            if (bodyWrapper || articleWrapper || ownsReadingFlow) return false;
          }
          const wrapsSelectedFlow = layoutRoles.includes(excluded2) && !hasExactRole(parent, excluded2) && !panelLabel.test(parentClass + " " + parentId) && !parent.matches('aside,header,form,[role~="complementary"],[role~="banner"],[inert]') && selectedFlows.some((root) => root !== parent && parent.contains(root));
          return !wrapsSelectedFlow;
        })) return true;
        const isClearAd = strongAdRole(parent);
        if (isClearAd || parentTag === "aside" && parent !== illustrationAside && !isReadingOwned(parent, readingRoots) && !isArticleContentFigure(win, element)) {
          return true;
        }
        parent = parent.parentElement;
      }
    }
    return false;
  }
  function shouldSkipStronglyExcluded(element, readingRoots = []) {
    const className = semanticClassNames(element);
    const id = (element.id || "").toLowerCase();
    const labels = [id, ...className.split(/\s+/)];
    const adLabel = /(?:^|[-_])(?:ads|advertisement|sponsor|sponsored|(?:paid|partner|promo)[-_]ad)(?:$|[-_])|^ad(?:$|[-_])/;
    if (labels.some((label) => adLabel.test(label))) return true;
    if (!labels.some((label) => /\bad\b/.test(label))) return false;
    const boundary = 'aside,form,button,nav,[role~="complementary"],[role~="navigation"],[hidden],[inert]';
    if (element.closest(boundary)) return true;
    const paragraphs = (node) => Array.from(node.querySelectorAll("p")).filter((paragraph) => !paragraph.closest(boundary) && (paragraph.textContent || "").trim().length >= 60);
    const prose = paragraphs(element);
    return prose.length < 2 || !readingRoots.some((root) => root === element || root.contains(element) && paragraphs(root).filter((paragraph) => !element.contains(paragraph)).length <= 1);
  }

  // scripts/extraction/extractor/spa.js
  var ARTICLE_OWNER = 'article, [role="article"]';
  var BUSY_REGION = '[aria-busy="true"]';
  var STATIC_DATA_SCRIPT_TYPES = /* @__PURE__ */ new Set(["application/json", "application/ld+json"]);
  var ANCILLARY_CONTENT = 'nav, aside, header, footer, form, dialog, [role="navigation"], [hidden], [inert]';
  var HIDDEN_READING_CONTENT = `${ANCILLARY_CONTENT}, [aria-hidden="true"], details:not([open])`;
  function hasPendingReadingLayout(owner) {
    if (!owner || owner.closest(HIDDEN_READING_CONTENT)) return false;
    const win = owner.ownerDocument.defaultView;
    if (!win || owner.getBoundingClientRect().width === 0) return false;
    const style = win.getComputedStyle(owner);
    if (style.visibility !== "visible" || style.contentVisibility === "hidden") return false;
    let paragraphs = 0;
    let textLength = 0;
    for (const paragraph of owner.querySelectorAll("p")) {
      const text = paragraph.textContent?.trim();
      if (!text || text.length < 32 || paragraph.closest(HIDDEN_READING_CONTENT)) continue;
      if (isReadingBoxVisible(win, paragraph)) return false;
      paragraphs++;
      textLength += text.length;
    }
    return paragraphs >= 2 && textLength >= 100;
  }
  function hasCompleteStaticArticle(doc, article) {
    if (!article || doc.readyState !== "complete" || isSpaPage(doc)) return false;
    if (doc.querySelector("iframe, frame, object, embed")) return false;
    if (Array.from(doc.scripts).some((script) => !STATIC_DATA_SCRIPT_TYPES.has(script.type.trim().toLowerCase()))) return false;
    if (!Array.from(article.querySelectorAll("p")).some((paragraph) => paragraph.textContent?.trim() && !paragraph.closest(ANCILLARY_CONTENT))) return false;
    const elements = doc.getElementsByTagName("*");
    for (const element of elements) {
      if (element.getAttributeNames().some((name) => name.toLowerCase().startsWith("on"))) return false;
    }
    return true;
  }
  function hasLongUnmarkedText(doc) {
    if (doc.readyState !== "complete" || !doc.body || isSpaPage(doc)) return false;
    const length = (text) => (text || "").replace(/\s+/g, " ").trim().length;
    const linked = Array.from(doc.links).reduce((sum, link) => sum + length(link.textContent), 0);
    return length(doc.body.innerText ?? doc.body.textContent) - linked >= 3e3;
  }
  async function waitForContentLoad(doc, { layoutOnly = false } = {}) {
    const MAX_WAIT_TIME = 5e3;
    const CHECK_INTERVAL = 200;
    const MIN_CONTENT_LENGTH = 500;
    const SETTLE_DELAY = 300;
    const contentSelectors = [
      // Semantic HTML
      '[role="main"]',
      // Common content classes
      ".article-content",
      ".post-content",
      ".entry-content",
      "#content",
      "#main-content",
      "#article-content",
      // SPA framework roots
      "#root",
      "#app",
      "#__next",
      "[data-reactroot]",
      "[ng-app]",
      "[data-vue-app]",
      // Notion specific
      ".notion-page-content",
      ".notion-page",
      // Generic patterns
      '[class*="article"]',
      '[class*="content"]'
    ];
    function hasContent() {
      const article = doc.querySelector("article");
      const main = doc.querySelector("main");
      if (article && (article.textContent || "").trim().length >= MIN_CONTENT_LENGTH) {
        return true;
      }
      if (main && (main.textContent || "").trim().length >= MIN_CONTENT_LENGTH) {
        return true;
      }
      for (const selector2 of contentSelectors) {
        try {
          const el = doc.querySelector(selector2);
          if (el && (el.textContent || "").trim().length >= MIN_CONTENT_LENGTH) {
            return true;
          }
        } catch (e) {
        }
      }
      const paragraphs = doc.querySelectorAll("p");
      let totalTextLength = 0;
      const paragraphArray = Array.from(paragraphs).slice(0, 10);
      for (const p of paragraphArray) {
        totalTextLength += (p.textContent || "").trim().length;
      }
      if (totalTextLength >= MIN_CONTENT_LENGTH) {
        return true;
      }
      return false;
    }
    let pendingLayout = false;
    function readyToRead() {
      const main = doc.querySelector('main, [role="main"]');
      const articles = (main || doc).querySelectorAll(ARTICLE_OWNER);
      const article = articles.length === 1 ? articles[0] : null;
      pendingLayout = hasPendingReadingLayout(main) || hasPendingReadingLayout(article);
      if (pendingLayout) return false;
      if (layoutOnly) return true;
      if ([doc.body, main, article].some((owner) => owner?.closest(BUSY_REGION))) return false;
      return hasContent() || hasCompleteStaticArticle(doc, article) || hasLongUnmarkedText(doc);
    }
    if (readyToRead()) {
      return true;
    }
    const startTime = Date.now();
    while (Date.now() - startTime < MAX_WAIT_TIME) {
      await new Promise((resolve) => setTimeout(resolve, CHECK_INTERVAL));
      if (readyToRead()) {
        await new Promise((resolve) => setTimeout(resolve, SETTLE_DELAY));
        if (readyToRead()) return true;
      }
    }
    return !pendingLayout;
  }
  function isSpaPage(doc) {
    const spaIndicators = [
      "#root",
      // React
      "#__next",
      // Next.js
      "#app",
      // Vue
      "[ng-app]",
      // Angular
      "[data-reactroot]",
      // React
      "[data-vue-app]",
      // Vue
      ".notion-app-inner"
      // Notion
    ];
    for (const selector2 of spaIndicators) {
      try {
        if (doc.querySelector(selector2)) {
          return true;
        }
      } catch (e) {
      }
    }
    return false;
  }

  // scripts/utils/html/tokenizer.js
  var ENTITIES = {
    amp: "&",
    AMP: "&",
    lt: "<",
    LT: "<",
    gt: ">",
    GT: ">",
    quot: '"',
    QUOT: '"',
    apos: "'",
    nbsp: " ",
    mdash: "—",
    ndash: "–",
    hellip: "…",
    laquo: "«",
    raquo: "»",
    copy: "©",
    reg: "®",
    trade: "™",
    colon: ":",
    semi: ";",
    Tab: "	",
    NewLine: "\n"
  };
  var LATIN_NAMES = "iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml".split(" ");
  var SYMBOL_NAMES = "OElig:152 oelig:153 Scaron:160 scaron:161 Yuml:178 fnof:192 circ:2c6 tilde:2dc Alpha:391 Beta:392 Gamma:393 Delta:394 Epsilon:395 Zeta:396 Eta:397 Theta:398 Iota:399 Kappa:39a Lambda:39b Mu:39c Nu:39d Xi:39e Omicron:39f Pi:3a0 Rho:3a1 Sigma:3a3 Tau:3a4 Upsilon:3a5 Phi:3a6 Chi:3a7 Psi:3a8 Omega:3a9 alpha:3b1 beta:3b2 gamma:3b3 delta:3b4 epsilon:3b5 zeta:3b6 eta:3b7 theta:3b8 iota:3b9 kappa:3ba lambda:3bb mu:3bc nu:3bd xi:3be omicron:3bf pi:3c0 rho:3c1 sigmaf:3c2 sigma:3c3 tau:3c4 upsilon:3c5 phi:3c6 chi:3c7 psi:3c8 omega:3c9 thetasym:3d1 upsih:3d2 piv:3d6 ensp:2002 emsp:2003 thinsp:2009 zwnj:200c zwj:200d lrm:200e rlm:200f ndash:2013 mdash:2014 lsquo:2018 rsquo:2019 sbquo:201a ldquo:201c rdquo:201d bdquo:201e dagger:2020 Dagger:2021 bull:2022 hellip:2026 permil:2030 prime:2032 Prime:2033 lsaquo:2039 rsaquo:203a oline:203e frasl:2044 euro:20ac image:2111 weierp:2118 real:211c trade:2122 alefsym:2135 larr:2190 uarr:2191 rarr:2192 darr:2193 harr:2194 crarr:21b5 lArr:21d0 uArr:21d1 rArr:21d2 dArr:21d3 hArr:21d4 forall:2200 part:2202 exist:2203 empty:2205 nabla:2207 isin:2208 notin:2209 ni:220b prod:220f sum:2211 minus:2212 lowast:2217 radic:221a prop:221d infin:221e ang:2220 and:2227 or:2228 cap:2229 cup:222a int:222b there4:2234 sim:223c cong:2245 asymp:2248 ne:2260 equiv:2261 le:2264 ge:2265 sub:2282 sup:2283 nsub:2284 sube:2286 supe:2287 oplus:2295 otimes:2297 perp:22a5 sdot:22c5 lceil:2308 rceil:2309 lfloor:230a rfloor:230b lang:2329 rang:232a loz:25ca spades:2660 clubs:2663 hearts:2665 diams:2666".split(" ");
  LATIN_NAMES.forEach((name, index) => {
    ENTITIES[name] ??= String.fromCodePoint(161 + index);
  });
  for (const entry of SYMBOL_NAMES) {
    const [name, point] = entry.split(":");
    ENTITIES[name] ??= String.fromCodePoint(parseInt(point, 16));
  }
  function decodeEntities(value) {
    return String(value ?? "").replace(/&#(\d+);?|&#x([a-f\d]+);?|&([a-z][a-z\d]+);/gi, (entity, decimal, hex, named) => {
      if (named !== void 0) return Object.hasOwn(ENTITIES, named) ? ENTITIES[named] : entity;
      const point = decimal !== void 0 ? Number(decimal) : parseInt(hex, 16);
      return point > 0 && point <= 1114111 && !(point >= 55296 && point <= 57343) ? String.fromCodePoint(point) : "�";
    });
  }
  var INLINE = new Set("a strong b em i u s del ins code br sub sup mark small span abbr bdi cite q time dfn kbd var samp ruby rt rp".split(" "));
  var BLOCK = /* @__PURE__ */ new Set([...INLINE, ..."h1 h2 h3 h4 h5 h6 p hr pre blockquote ul ol li table thead tbody tfoot tr th td".split(" ")]);
  var BLOCK_BOUNDARIES = new Set("p div li tr h1 h2 h3 h4 h5 h6 blockquote ul ol pre table section article".split(" "));
  var DROP = new Set("script style iframe object embed form input button textarea select template".split(" "));

  // scripts/extraction/extractor/metadata.js
  var GENERIC_HEADINGS = /* @__PURE__ */ new Set(["home", "about", "contact", "blog", "news", "archive"]);
  function isValidArticleTitle(h1Element) {
    if (!h1Element || !h1Element.textContent) return false;
    const text = readArticleMetadataText(h1Element);
    if (text.length < 5) return false;
    return !GENERIC_HEADINGS.has(text.toLowerCase());
  }
  function extractAuthorFromUrl(url) {
    if (!url) return null;
    try {
      const profileMatch = url.match(/\/(?:profile|author)\/([^\/\?]+)/i);
      if (profileMatch) {
        const slug = profileMatch[1];
        const parts = slug.split(/[-_]/);
        if (parts.length > 1) {
          const name2 = parts.map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase()).join(" ");
          if (name2.length > 2 && name2.length < 100) return name2;
        }
        const camelCaseMatch = slug.match(/^([a-z]+)([A-Z][a-z]*)$/);
        if (camelCaseMatch) {
          const name2 = [
            camelCaseMatch[1].charAt(0).toUpperCase() + camelCaseMatch[1].slice(1).toLowerCase(),
            camelCaseMatch[2].charAt(0).toUpperCase() + camelCaseMatch[2].slice(1).toLowerCase()
          ].join(" ");
          if (name2.length > 2 && name2.length < 100) return name2;
        }
        const name = slug.charAt(0).toUpperCase() + slug.slice(1).toLowerCase();
        if (name.length > 2 && name.length < 100) return name;
      }
    } catch (e) {
    }
    return null;
  }
  function getMonthNumber(monthName) {
    const months = {
      "january": "01",
      "jan": "01",
      "february": "02",
      "feb": "02",
      "march": "03",
      "mar": "03",
      "april": "04",
      "apr": "04",
      "may": "05",
      "june": "06",
      "jun": "06",
      "july": "07",
      "jul": "07",
      "august": "08",
      "aug": "08",
      "september": "09",
      "sep": "09",
      "sept": "09",
      "october": "10",
      "oct": "10",
      "november": "11",
      "nov": "11",
      "december": "12",
      "dec": "12"
    };
    const name = monthName.toLowerCase();
    return Object.hasOwn(months, name) ? months[name] : null;
  }
  function validatedCalendarDate(date) {
    const value = /* @__PURE__ */ new Date(`${date}T00:00:00Z`);
    return Number.isFinite(value.getTime()) && value.toISOString().slice(0, 10) === date ? date : null;
  }
  function parseDateToISO(dateStr, language = "") {
    const input = dateStr?.trim();
    if (!input) return null;
    const isoMatch = input.match(/^\d{4}-\d{2}-\d{2}(?=$|[Tt\s])/);
    if (isoMatch) return validatedCalendarDate(isoMatch[0]);
    if (/^\d{4}(?:-\d{2})?$/.test(input)) {
      return /^\d{4}(?:-(?:0[1-9]|1[0-2]))?$/.test(input) ? input : null;
    }
    const namedDate = input.match(/\b(?<day>\d{1,2})(?:st|nd|rd|th)?\s+(?<name>[a-z]+)\s+(?<year>\d{4})\b/i) || input.match(/\b(?<name>[a-z]+)\s+(?<day>\d{1,2})(?:st|nd|rd|th)?,?\s+(?<year>\d{4})\b/i);
    if (namedDate?.groups) {
      const { day: day2, name, year: year2 } = namedDate.groups;
      const month2 = getMonthNumber(name);
      if (month2) return validatedCalendarDate(`${year2}-${month2}-${day2.padStart(2, "0")}`);
    }
    const monthYear = input.match(/^(?:published\s+(?:in\s+)?)?([a-z]+)\s+(\d{4})$/i);
    if (monthYear) {
      const month2 = getMonthNumber(monthYear[1]);
      if (month2) return `${monthYear[2]}-${month2}`;
    }
    const isoParts = (year2, month2, day2) => validatedCalendarDate(`${year2}-${month2.padStart(2, "0")}-${day2.padStart(2, "0")}`);
    const yearFirst = input.match(/(?<!\d)(\d{4})\s*[年년./-]\s*(\d{1,2})\s*[月월./-]\s*(\d{1,2})(?!\d)/);
    if (yearFirst) return isoParts(yearFirst[1], yearFirst[2], yearFirst[3]);
    const yearLast = input.match(/(?<![\d.])(\d{1,2})([./-])(\d{1,2})\2(\d{4})(?!\d)/);
    if (yearLast) {
      const monthFirst = yearLast[2] !== "." && Number(yearLast[1]) <= 12 && /^(?:|en|en-us)$/i.test(language.trim());
      return monthFirst ? isoParts(yearLast[4], yearLast[1], yearLast[3]) : isoParts(yearLast[4], yearLast[3], yearLast[1]);
    }
    if (!/\d{4}/.test(input) || !(input.match(/[a-z]+/gi) || []).some(getMonthNumber)) return null;
    const date = new Date(input);
    if (!Number.isFinite(date.getTime())) return null;
    const year = String(date.getFullYear()).padStart(4, "0");
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return validatedCalendarDate(`${year}-${month}-${day}`);
  }
  function readPublicationDate(root, selectors) {
    for (const selector2 of selectors) {
      for (const element of root.querySelectorAll(selector2)) {
        const parsed = readDateElement(element);
        if (parsed) return parsed;
      }
    }
    return "";
  }
  function readDateElement(element) {
    if (element.closest(ACTIVE_EDITOR_SELECTOR)) return "";
    return parseDateToISO(
      element.getAttribute("content") || element.getAttribute("datetime") || readArticleMetadataText(element),
      element.ownerDocument.documentElement.lang
    );
  }
  function readStructuredArticleMetadata(doc, baseUrl, headline = findArticleTitleElement(doc)) {
    const records = [];
    for (const script of Array.from(doc.querySelectorAll('script[type="application/ld+json"]'))) {
      if (script.closest(ACTIVE_EDITOR_SELECTOR)) continue;
      try {
        const data = JSON.parse(script.textContent || "");
        const pending = [data];
        while (pending.length) {
          const record = pending.shift();
          if (!record || typeof record !== "object") continue;
          if (Array.isArray(record)) {
            pending.push(...record);
            continue;
          }
          records.push(record);
          pending.push(...Object.values(record).filter((value) => value && typeof value === "object"));
        }
      } catch (_) {
      }
    }
    const absoluteId = (value) => {
      try {
        return typeof value === "string" && value.trim() ? new URL(value, baseUrl).href : "";
      } catch (_) {
        return "";
      }
    };
    const pageIdentity = (value) => {
      try {
        const url = new URL(value, baseUrl);
        if (!["http:", "https:"].includes(url.protocol)) return "";
        url.hash = "";
        return url.href;
      } catch (_) {
        return "";
      }
    };
    const pages = new Set([baseUrl, doc.URL, doc.querySelector('link[rel="canonical"]')?.getAttribute("href")].filter(Boolean).map(pageIdentity).filter(Boolean));
    const byId = /* @__PURE__ */ new Map();
    const conflictingIds = /* @__PURE__ */ new Set();
    const comparable = (value) => {
      if (Array.isArray(value)) return value.map(comparable);
      if (!value || typeof value !== "object") return value;
      return Object.fromEntries(Object.keys(value).sort().map((key) => [key, key === "@id" ? absoluteId(value[key]) : comparable(value[key])]));
    };
    for (const record of records) {
      const id = absoluteId(record["@id"]);
      if (!id) continue;
      byId.set(id, { ...byId.get(id), ...record });
    }
    const resolve = (value) => value && typeof value === "object" && value["@id"] ? { ...byId.get(absoluteId(value["@id"])), ...value } : value;
    const values = (value) => Array.isArray(value) ? value : [value];
    const identities = (value) => values(value).flatMap((item) => {
      const resolved = resolve(item);
      return typeof resolved === "string" ? [resolved] : resolved?.url ? values(resolved.url).filter((url) => typeof url === "string") : typeof resolved?.["@id"] === "string" ? [resolved["@id"]] : [];
    });
    const matchesPage = (value) => identities(value).some((identity) => pages.has(pageIdentity(identity)));
    const metadataValue = (field, value) => {
      if (field === "url" || field === "mainEntityOfPage") return identities(value).map((identity) => pageIdentity(identity) || absoluteId(identity));
      if (field === "datePublished" && typeof value === "string") return parseDateToISO(value);
      if (field === "author") return values(value).map((author) => {
        if (typeof author === "string") return byId.get(absoluteId(author))?.name || author;
        return resolve(author)?.name || absoluteId(author?.["@id"]);
      });
      return comparable(value);
    };
    const assertions = /* @__PURE__ */ new Map();
    for (const record of records) {
      const id = absoluteId(record["@id"]);
      if (!id) continue;
      const previous = assertions.get(id) || {};
      for (const field of ["author", "datePublished", "url", "mainEntityOfPage", "name", "headline"]) {
        if (record[field] === void 0) continue;
        const value = JSON.stringify(metadataValue(field, record[field]));
        if (previous[field] !== void 0 && previous[field] !== value) conflictingIds.add(id);
        previous[field] = value;
      }
      assertions.set(id, previous);
    }
    const hasType = (record, pattern) => values(record?.["@type"]).some((type) => typeof type === "string" && pattern.test(type));
    const currentPageSubjects = /* @__PURE__ */ new Set();
    const inlineSubjects = /* @__PURE__ */ new Set();
    for (const record of records) {
      if (!hasType(record, /WebPage$/) || !matchesPage(record.url || record["@id"])) continue;
      for (const subject of values(record.mainEntity)) {
        const id = absoluteId(typeof subject === "string" ? subject : subject?.["@id"]);
        if (id) currentPageSubjects.add(id);
        if (subject && typeof subject === "object") inlineSubjects.add(subject);
      }
    }
    const title = ((headline ? readArticleMetadataText(headline) : doc.title) || "").replace(/\s+/g, " ").trim();
    const candidates = [];
    const seenIds = /* @__PURE__ */ new Set();
    for (const source of records) {
      const record = resolve(source);
      const articleType = hasType(record, /(?:Article|BlogPosting)$/);
      const pageTitleMatches = [record.headline, record.name].some((name) => typeof name === "string" && [name, decodeEntities(name)].some((text) => text.replace(/\s+/g, " ").trim() === title));
      const currentEditorialPage = !articleType && hasType(record, /WebPage$/) && pageTitleMatches && matchesPage(record.url || record["@id"]) && (record.author || record.datePublished);
      if (!articleType && !currentEditorialPage) continue;
      const id = absoluteId(record["@id"]);
      if (id && conflictingIds.has(id)) continue;
      if (id && seenIds.has(id)) continue;
      if (id) seenIds.add(id);
      let rank;
      if (currentEditorialPage) {
        rank = 1;
      } else if (identities(record.mainEntityOfPage).length) {
        if (!matchesPage(record.mainEntityOfPage)) continue;
        rank = 4;
      } else if (id && currentPageSubjects.has(id) || inlineSubjects.has(source)) {
        rank = 4;
      } else if (identities(record.url).length) {
        if (!matchesPage(record.url)) continue;
        rank = 3;
      } else if (id && pageIdentity(id)) {
        if (!pages.has(pageIdentity(id))) continue;
        rank = 2;
      } else if (id) continue;
      else rank = 0;
      candidates.push({ record, rank, headlineMatches: pageTitleMatches });
    }
    candidates.sort((a, b) => b.rank - a.rank || Number(b.headlineMatches) - Number(a.headlineMatches));
    const chosen = candidates[0];
    const empty = { author: "", publishDate: "" };
    if (!chosen || candidates.some((candidate, index) => index > 0 && candidate.rank === chosen.rank && candidate.headlineMatches === chosen.headlineMatches && JSON.stringify(comparable([candidate.record.author, candidate.record.datePublished])) !== JSON.stringify(comparable([chosen.record.author, chosen.record.datePublished])))) return empty;
    const article = chosen.record;
    const names = values(article.author).map((author) => {
      if (typeof author === "string") {
        if (conflictingIds.has(absoluteId(author))) return "";
        const referenced = byId.get(absoluteId(author));
        return referenced?.name || (/^(?:https?:|urn:|#)/i.test(author) ? "" : author);
      }
      if (conflictingIds.has(absoluteId(author?.["@id"]))) return "";
      return resolve(author)?.name;
    }).filter((name) => typeof name === "string").map((name) => name.trim()).filter(Boolean);
    return { author: names.join(", "), publishDate: typeof article.datePublished === "string" ? parseDateToISO(article.datePublished) || "" : "" };
  }
  function isMetadataCandidateDisplayed(element) {
    if (element.closest(ACTIVE_EDITOR_SELECTOR)) return false;
    for (let node = element; node; node = node.parentElement) {
      const style = safeGetComputedStyle(element.ownerDocument.defaultView, node);
      if (style?.display === "none" || !style && node.hasAttribute("hidden")) return false;
    }
    return true;
  }
  function isArticleAuthorCandidate(element) {
    if (!isMetadataCandidateDisplayed(element) || element.closest("figure, figcaption")) return false;
    for (let node = element; node; node = node.parentElement) {
      const types = (node.getAttribute("itemtype") || "").split(/\s+/);
      if (types.some((type) => /^https?:\/\/schema\.org\/(ImageObject|VideoObject|AudioObject)\/?$/.test(type))) return false;
    }
    return true;
  }
  function ownsArticleByline(element, title) {
    if (!isArticleAuthorCandidate(element)) return false;
    const article = element.closest('article,[role~="article"]');
    const headlineArticle = title?.closest('article,[role~="article"]');
    if (article && headlineArticle && article !== headlineArticle) return false;
    if (!element.closest('aside,[role~="complementary"]')) return true;
    return element.matches('a[rel~="author"]') && article === (headlineArticle ?? null);
  }
  var CATEGORY_LINKS = '[rel~="category"],[rel~="tag"],.postcategory,a[href*="/category/"],a[href*="/tag/"]';
  var BYLINE_EXTRAS = 'time,[itemprop~="datePublished"],' + CATEGORY_LINKS;
  function readAuthorProfileName(element, baseUrl) {
    const readLabel = (node) => {
      if (node.closest(BYLINE_EXTRAS)) return "";
      const text = readArticleMetadataText(node, [BYLINE_EXTRAS]).replace(/^by\s+/i, "").trim();
      if (!node.querySelector("br")) return text;
      const date = text.match(new RegExp("\\s+(\\d{1,2}\\s+\\p{L}{3,12}\\s+\\d{4}|\\p{L}{3,12}\\s+\\d{1,2},?\\s+\\d{4}|\\d{4}-\\d\\d-\\d\\d)$", "u"));
      return date && Number.isFinite(Date.parse(date[1])) ? text.slice(0, date.index).trim() : text;
    };
    const label = readLabel(element);
    const anchor = element.closest("a[href]");
    const initials = label.replace(/[\s.\u00b7-]/g, "");
    if (!anchor || !new RegExp("^\\p{Lu}{1,4}$", "u").test(initials)) return label;
    let identity;
    try {
      identity = new URL(anchor.getAttribute("href"), baseUrl).href;
    } catch (_) {
      return label;
    }
    for (const candidate of Array.from(element.ownerDocument.querySelectorAll("a[href]"))) {
      if (!isArticleAuthorCandidate(candidate)) continue;
      try {
        if (new URL(candidate.getAttribute("href"), baseUrl).href !== identity) continue;
      } catch (_) {
        continue;
      }
      const name = readLabel(candidate);
      const words = name.match(/[\p{L}\p{M}]+/gu) || [];
      if (words.length < 2 || name.length >= 100) continue;
      const letters = words.map((word) => Array.from(word)[0].toUpperCase());
      if (letters.join("") === initials || letters[0] + letters[letters.length - 1] === initials || initials.length === 1 && letters[0] === initials) return name;
    }
    return label;
  }
  function readResponsiveAuthorName(link) {
    if (link.closest('[hidden],[inert],[aria-hidden="true"],template,' + ACTIVE_EDITOR_SELECTOR)) return "";
    for (let node = link; node; node = node.parentElement) {
      if (
        /** @type {HTMLElement} */
        node.style?.display === "none"
      ) return "";
    }
    const profile = (
      /** @type {HTMLAnchorElement} */
      link.href
    );
    const name = (link.textContent || "").trim().replace(/\s+/g, " ");
    if (!profile || !name) return "";
    const confirmed = Array.from(link.ownerDocument.querySelectorAll("a[href]")).some((candidate) => {
      if (candidate === link || /** @type {HTMLAnchorElement} */
      candidate.href !== profile || !isArticleAuthorCandidate(candidate)) return false;
      const label = readArticleMetadataText(candidate).replace(/^by\s+/i, "");
      return label === name || label.startsWith(name + " ");
    });
    return confirmed ? name : "";
  }
  function readAuthorLabel(element, baseUrl) {
    const label = element.tagName === "META" ? element.getAttribute("content") || "" : readAuthorProfileName(element, baseUrl);
    const name = label.replace(/^by\s+/i, "").trim();
    if (new RegExp("\\p{L}", "u").test(name) && !/^https?:/i.test(name) && name.length < 100) return name;
    return element.tagName === "A" ? extractAuthorFromUrl(element.getAttribute("href") || "") || "" : "";
  }
  function readHeadlineByline(title, baseUrl) {
    if (!isDocumentHeadline(title)) return "";
    for (let scope = title.parentElement, depth = 0; scope && depth < 4; scope = scope.parentElement, depth++) {
      if (scope.matches('body,main,article,[role~="main"],[role~="article"]')) break;
      if (scope.querySelectorAll("h1").length > 1) break;
      const candidates = Array.from(scope.querySelectorAll('[class*="author-date"],[class*="author_date"],[class~="byline"]')).filter((group2) => !group2.contains(title) && group2.querySelector("a[href]"));
      const visible = candidates.filter(isArticleAuthorCandidate);
      const groups = visible.length ? visible : candidates;
      const [group] = groups;
      if (!group || !groups.every((candidate) => group.contains(candidate))) continue;
      const names = Array.from(group.querySelectorAll("a[href]")).filter((link) => !link.closest(BYLINE_EXTRAS)).map((link) => isArticleAuthorCandidate(link) ? readAuthorProfileName(link, baseUrl) : readResponsiveAuthorName(link)).filter((name) => /^[\p{L}\p{M}][\p{L}\p{M} .’'\-·]{1,98}$/u.test(name));
      if (names.length) return [...new Set(names)].join(", ");
    }
    return "";
  }
  function extractMetadata(doc, baseUrl, titleElement = findArticleTitleElement(doc)) {
    const metadata = {
      title: titleElement ? cleanHeadingText(readArticleMetadataText(titleElement)) : doc.title || "",
      author: "",
      publishDate: ""
    };
    const structured = readStructuredArticleMetadata(doc, baseUrl, titleElement);
    metadata.author = readHeadlineByline(titleElement, baseUrl);
    const authorSelectors = [
      'meta[name="author"]',
      'meta[name="citation_author"]',
      'meta[property="article:author"]',
      'a[rel~="author"]',
      ".author",
      ".byline",
      ".meta-author",
      '[itemprop~="author"]'
    ];
    for (const selector2 of authorSelectors) {
      if (metadata.author) break;
      try {
        if (!selector2.startsWith("meta[") && structured.author) break;
        const elements = Array.from(doc.querySelectorAll(selector2)).filter((element) => !element.closest(ACTIVE_EDITOR_SELECTOR));
        if (selector2 === 'meta[name="citation_author"]') {
          const names = elements.map((element) => (element.getAttribute("content") || "").normalize("NFC").replace(/\s+/g, " ").trim()).filter((name) => name && !/^https?:/i.test(name) && name.length < 100);
          if (names.length) {
            metadata.author = [...new Set(names)].join(", ");
            break;
          }
        }
        if (selector2 === 'a[rel~="author"]') {
          const names = elements.filter((element) => ownsArticleByline(element, titleElement)).map((element) => readAuthorLabel(element, baseUrl)).filter(Boolean);
          if (names.length) metadata.author = [...new Set(names)].join(", ");
          continue;
        }
        for (const element of elements) {
          if (element.tagName !== "META" && !ownsArticleByline(element, titleElement)) continue;
          if (element.matches(".byline") && element.querySelector(CATEGORY_LINKS) && element.querySelector("a[href]") && !element.querySelector('[rel~="author"],[itemprop~="author"],.author') && Array.from(element.querySelectorAll("a[href]")).every((link) => link.closest(BYLINE_EXTRAS + ',[href*="#comment"]'))) continue;
          const author = readAuthorLabel(element, baseUrl);
          if (author) {
            metadata.author = author;
            break;
          }
        }
        if (metadata.author) break;
      } catch (e) {
      }
    }
    if (!metadata.author) metadata.author = structured.author;
    if (!metadata.author) {
      for (const element of Array.from(doc.querySelectorAll('a[href*="/author/"], a[href*="/profile/"]'))) {
        try {
          if (new URL(element.getAttribute("href"), baseUrl).origin !== new URL(baseUrl).origin) continue;
          if (!ownsArticleByline(element, titleElement)) continue;
          const text = readAuthorProfileName(element, baseUrl);
          if (text && !text.startsWith("http") && text.length < 100) {
            metadata.author = text;
            break;
          }
        } catch (_) {
        }
      }
    }
    metadata.publishDate = readPublicationDate(doc, [
      'meta[property="article:published_time"]',
      'meta[name="datePublished"]',
      'meta[name="citation_date"]',
      '[itemprop="datePublished"]',
      "time[pubdate]"
    ]) || structured.publishDate || readPublicationDate(doc, ['meta[name="date"]']);
    if (!metadata.publishDate) {
      const article = titleElement?.closest("article, main");
      const titleHeader = titleElement?.closest("header");
      const header = article?.contains(titleHeader) ? titleHeader : article?.querySelector(":scope > header");
      if (header) metadata.publishDate = readPublicationDate(header, ["time[datetime]", ".published", ".date", ".meta-date"]);
      if (!metadata.publishDate && article) {
        const next = titleElement?.nextElementSibling;
        metadata.publishDate = next?.matches("time[datetime],.published,.meta-date") && readDateElement(next) || readPublicationDate(article, [":scope > .published", ":scope > .meta-date"]);
      }
    }
    return metadata;
  }
  function findArticleTitleElement(doc) {
    const isCandidate = (heading) => !heading.closest(INTERFACE_REGIONS + ',aside,form,figure,blockquote,[role~="complementary"]') && isMetadataCandidateDisplayed(heading) && isValidArticleTitle(heading);
    const matchedHeadline = Array.from(doc.querySelectorAll("h1,h2,h3,h4,h5,h6")).find((heading) => isDocumentHeadline(heading) && isCandidate(heading));
    if (matchedHeadline) return matchedHeadline;
    for (const selector2 of ["article h1", "main h1", "h1"]) {
      const heading = Array.from(doc.querySelectorAll(selector2)).find(isCandidate);
      if (heading) return heading;
    }
    return Array.from(doc.querySelectorAll("h1")).find((heading) => isDocumentHeadline(heading) && isMetadataCandidateDisplayed(heading) && !GENERIC_HEADINGS.has(readArticleMetadataText(heading).toLowerCase())) || null;
  }
  function resolveVisibleByline(doc, headline, candidate, current) {
    if (!headline || typeof candidate !== "string" || !candidate.trim() || candidate.length > 450) return current;
    const compact = (value) => value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
    const names = candidate.split(/\s*(?:,|;| & | and )\s*/i).map(compact).filter(Boolean);
    if (!names.length || names.some((name) => name.length < 2) || compact(candidate) === compact(current)) return current;
    const scope = headline.closest('article,[role~="article"],main,[role~="main"]') || doc;
    const labels = [];
    for (const element of scope.querySelectorAll('[rel~="author"],[itemprop~="author"],[class*="author" i],[class*="byline" i]')) {
      if (element.matches("article,main,img,svg") || element.closest('footer,nav,aside,form,[hidden],[aria-hidden="true"]') || element.querySelector("article,h1,figure,table") || element.textContent.length > 1200 || !ownsArticleByline(element, headline) || element.closest("article") !== headline.closest("article")) continue;
      const text = readArticleMetadataText(element, [BYLINE_EXTRAS]);
      if (text) labels.push(text.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu) || []);
    }
    const matches = (name) => labels.some((words) => words.some((word, index) => {
      let part = word;
      while (part.length < name.length && index + 1 < words.length) part += words[++index];
      return part === name;
    }));
    if (names.length === 1 && current && matches(compact(current)) && !compact(current).startsWith(names[0])) return current;
    return names.every(matches) ? candidate.trim() : current;
  }
  function findRepeatedMastheadMetadata(headline, { author, publishDate }) {
    if (!headline || !isDocumentHeadline(headline)) return { elements: [], authorUrl: "" };
    const articleHeader = /(?:^|[-_])(?:article|post|entry)[-_]+(?:header|masthead)(?:$|[-_])/i;
    const ignored = "figure,figcaption,aside,blockquote,pre,table,ol,ul,form,nav,footer";
    const anchors = '[id]:not([id=""]),a[name]:not([name=""])';
    const readingTime = /^(?:\d+\s*(?:min(?:ute)?s?\.?\s+(?:to\s+)?read|min(?:ute)?s?\.?\s+(?:de lectura|de lecture)|мин(?:ут[аы]?)?\.?\s+(?:на\s+)?чтени[яе])|reading time\s*:?\s*\d+\s*min(?:ute)?s?)$/iu;
    const ageLabel = /^this (?:article|post) is (?:more than |over )?\d+\s+(?:days?|weeks?|months?|years?) old\.?$/i;
    const isDerivedLabel = (text) => readingTime.test(text) || Boolean(publishDate && ageLabel.test(text));
    const candidates = /* @__PURE__ */ new Set();
    for (const direction of ["previousElementSibling", "nextElementSibling"]) {
      for (let sibling = headline[direction]; sibling; sibling = sibling[direction]) {
        if (!isDerivedLabel(readArticleMetadataText(sibling))) break;
        candidates.add(sibling);
      }
    }
    const readingLandmark = 'article,main,body,[role~="article"],[role~="main"],[itemprop~="articleBody"]';
    for (let parent = headline.parentElement, depth = 0; parent && !parent.matches(readingLandmark); parent = parent.parentElement, depth++) {
      const declaredHeader = parent.matches("header") || Array.from(parent.classList).some((name) => articleHeader.test(name.replace(/([a-z])([A-Z])/g, "$1-$2")));
      if (!declaredHeader && depth < 2 && !parent.querySelector(readingLandmark + ",section,figure,h2,h3,h4,h5,h6")) {
        for (const label of parent.querySelectorAll("p,span")) {
          if (isDerivedLabel(readArticleMetadataText(label))) candidates.add(label);
        }
      }
      if (!declaredHeader) continue;
      for (const node of parent.querySelectorAll('time,p,span,div,a[href],[itemprop~="author"]')) candidates.add(node);
    }
    const normalize = (text) => text.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
    const authorKey = normalize(author || "");
    const elements = [];
    const bylines = [];
    for (const node of candidates) {
      if (node.contains(headline) || headline.contains(node) || node.closest(ignored) || node.matches(anchors) || node.querySelector(`${anchors},${ignored},img,video,picture,iframe,h1,h2,h3,h4,h5,h6`) || !isMetadataCandidateDisplayed(node)) continue;
      const text = readArticleMetadataText(node);
      const links2 = node.matches("a[href]") ? [node] : Array.from(node.querySelectorAll("a[href]"));
      if (!links2.length && (isDerivedLabel(text) || publishDate && looksLikeDate(text) && parseDateToISO(text) === publishDate)) {
        elements.push(node);
        continue;
      }
      if (!authorKey || normalize(text.replace(/^by\s+/i, "")) !== authorKey) continue;
      const hasByline = /^by\s+/i.test(text) || node.matches('[itemprop~="author"],.author,.byline,.meta-author');
      if (!links2.length) {
        if (hasByline) elements.push(node);
        continue;
      }
      if (links2.length !== 1 || normalize(readArticleMetadataText(links2[0]).replace(/^by\s+/i, "")) !== authorKey) continue;
      try {
        const url = new URL(links2[0].getAttribute("href"), node.baseURI);
        const page = new URL(node.ownerDocument.URL);
        const authorProfile = links2[0].matches('[rel~="author"],[itemprop~="author"]') || /\/(?:authors?|contributors?|people|person|staff)\/[^/]+/i.test(url.pathname);
        if (!hasByline && !authorProfile) continue;
        if (/^https?:$/.test(url.protocol) && !url.username && !url.password && (url.origin !== page.origin || url.pathname !== page.pathname || url.search !== page.search)) bylines.push({ node, href: url.href });
      } catch (_) {
      }
    }
    const links = new Set(bylines.map((byline) => byline.href));
    if (links.size === 1) elements.push(...bylines.map((byline) => byline.node));
    return { elements, authorUrl: links.size === 1 ? bylines[0].href : "" };
  }
  function readPrintedMasthead(item, metadata) {
    if (item?.type !== "paragraph" || item.id || item.sourceFragmentIds?.length) return null;
    const match = item.html?.trim().match(/^<(b|strong)>([^<]{5,180})<\/\1>\s*<br\s*\/?>\s*by\s*(?:<br\s*\/?>\s*)?([^<>]{2,100})$/i);
    if (!match) return null;
    const plain = (value) => decodeEntities(value).replace(/\s+/g, " ").trim();
    const title = plain(match[2]), author = plain(match[3]);
    if (!metadata.title?.includes(title) || !/^[\p{L}\p{M} .’'-]+$/u.test(author) || !new RegExp("\\p{L}", "u").test(author)) return null;
    if (metadata.author && metadata.author !== author) return null;
    return { title, author };
  }
  function isPressContact(item, author) {
    if (!author || item?.type !== "paragraph" || item.id || item.sourceFragmentIds?.length) return false;
    const html = item.html || "";
    if (html.length > 1400 || !/href=["'](?:mailto|tel):/i.test(html)) return false;
    const lines = html.split(/<br\s*\/?>/i).map((line) => decodeEntities(line.replace(/<[^>]+>/g, "")).trim());
    return lines.length >= 4 && lines[0].toLowerCase() === "by " + author.toLowerCase() && lines.some((line) => /^(?:media|press) contacts?:?$/i.test(line));
  }

  // scripts/extraction/constants/content-thresholds.js
  var CONTENT_THRESHOLDS = {
    // Minimum length for valid content
    MIN_CONTENT_LENGTH: 100,
    // Length for "substantial" content (main article)
    SUBSTANTIAL_CONTENT_LENGTH: 500,
    // Minimum paragraph length
    MIN_PARAGRAPH_LENGTH: 10,
    // Minimum heading length
    MIN_HEADING_LENGTH: 3,
    // Standfirst/subtitle length range
    MIN_STANDFIRST_LENGTH: 50,
    MAX_STANDFIRST_LENGTH: 500,
    // Short paragraph threshold (for navigation detection)
    SHORT_PARAGRAPH_THRESHOLD: 200,
    // Very short paragraph (likely metadata)
    VERY_SHORT_PARAGRAPH: 100,
    // Author metadata max length
    MAX_AUTHOR_METADATA_LENGTH: 100,
    // Word count metadata max length
    MAX_WORD_COUNT_METADATA_LENGTH: 150
  };
  var IMAGE_THRESHOLDS = {
    // Minimum dimensions for featured image
    FEATURED_IMAGE_MIN_WIDTH: 400,
    FEATURED_IMAGE_MIN_HEIGHT: 300,
    // Author photo dimensions (typically small)
    AUTHOR_PHOTO_MAX_SIZE: 250,
    AUTHOR_PHOTO_SMALL_SIZE: 150,
    // Tracking pixel max size
    TRACKING_PIXEL_MAX_SIZE: 3,
    // Small icon max size
    SMALL_ICON_MAX_SIZE: 50,
    // Very small image (likely decorative)
    VERY_SMALL_IMAGE_SIZE: 100
  };
  var SCORING_THRESHOLDS = {
    // Minimum score for content candidate
    MIN_CONTENT_SCORE: 10,
    // Good enough score (early exit)
    GOOD_ENOUGH_SCORE: 100,
    // Link density thresholds
    HIGH_LINK_DENSITY: 1,
    MEDIUM_LINK_DENSITY: 0.7,
    LOW_LINK_DENSITY: 0.5,
    // Comma count bonuses
    HIGH_COMMA_COUNT: 10,
    MEDIUM_COMMA_COUNT: 5,
    // Sentence count bonus threshold
    MIN_SENTENCE_COUNT: 5
  };
  var CONTENT_SELECTORS = [
    '[role="main"]',
    ".article-content",
    ".post-content",
    ".entry-content",
    ".content",
    ".post-body",
    ".article-body",
    ".entry-body",
    "#content",
    "#main-content",
    "#article-content",
    ".wp-block-post-content",
    ".entry",
    ".post",
    // Additional common patterns
    ".prose",
    ".article-text",
    ".story-body",
    ".article-body-content",
    ".wysiwyg",
    ".wysiwyg--all-content",
    // Al Jazeera uses this
    '[class*="article"]',
    '[class*="content"]',
    '[id*="article"]',
    '[id*="content"]'
  ];
  var STANDFIRST_SELECTORS = [
    ".standfirst",
    ".subtitle",
    ".deck",
    '[class*="excerpt"]',
    ".lede",
    ".intro",
    ".article__subhead",
    '[class*="standfirst"]',
    '[class*="subtitle"]',
    '[class*="deck"]',
    '[class*="intro"]',
    '[class*="summary"]',
    '[class*="subhead"]'
  ];
  var AUTHOR_SELECTORS = [
    'meta[name="author"]',
    'meta[name="citation_author"]',
    // Noema uses this
    'meta[property="article:author"]',
    '[rel="author"]',
    ".author",
    ".byline",
    ".meta-author",
    ".meta-text.meta-author",
    '[itemprop="author"]',
    'a[rel="author"]',
    'a[href*="/author/"]',
    // Link to author page
    'a[href*="/profile/"]'
    // Link to profile page
  ];
  var DATE_SELECTORS = [
    'meta[property="article:published_time"]',
    'meta[name="datePublished"]',
    'meta[name="date"]',
    'meta[name="citation_date"]',
    // Noema uses this
    "time[datetime]",
    "time[pubdate]",
    '[itemprop="datePublished"]',
    ".published",
    ".date",
    ".meta-date",
    ".meta-text.meta-date",
    "span.meta-date"
  ];
  var FEATURED_IMAGE_SELECTORS = [
    'meta[property="og:image"]',
    'meta[name="twitter:image"]',
    'meta[property="article:image"]',
    'meta[name="image"]',
    '[itemprop="image"]'
  ];

  // scripts/extraction/extractor/standfirst.js
  function extractStandfirst(mainContent, titleElement = null) {
    if (!mainContent) {
      return { text: null, element: null };
    }
    const isNewsletterCandidate = (element) => {
      for (let node = element; node; node = node.parentElement) {
        if (/(?:^|[\s_-])newsletter(?:$|[\s_-])/i.test(`${node.id} ${node.getAttribute("class") || ""}`) && !isEditorialLayoutLabel(node, element, "newsletter")) return true;
        if (node === mainContent) break;
      }
      return false;
    };
    const isInlineCandidate = (element) => {
      if (element.closest(INTERFACE_REGIONS)) return false;
      if (!element.matches("p,div,span") || element.querySelector("h1,h2,h3,h4,h5,h6,p,div,ul,ol,menu,dl,dt,dd,table,pre,blockquote,figure,figcaption,img,picture,svg,canvas,iframe,video,audio,object,embed,details,summary,article,aside,section,header,footer,nav,main,form,hr,address,button,input,select,textarea")) return false;
      for (let node = element; node; node = node.parentElement) {
        if (node.matches('[hidden],[aria-hidden="true"],[inert]')) return false;
        if (node.tagName === "DETAILS" && !node.hasAttribute("open")) return false;
        const style = safeGetComputedStyle(element.ownerDocument.defaultView, node);
        if (style?.display === "none" || style?.visibility === "hidden" || style?.visibility === "collapse") return false;
      }
      return true;
    };
    for (const selector2 of STANDFIRST_SELECTORS) {
      try {
        const candidates = [...mainContent.matches(selector2) ? [mainContent] : [], ...Array.from(mainContent.querySelectorAll(selector2))];
        for (const element of candidates) {
          if (!isInlineCandidate(element) || isNewsletterCandidate(element) || selector2.includes("excerpt") && isOutsideArticleBody(element, mainContent)) continue;
          const text = (cloneReadingContent(element).textContent || "").trim();
          if (text.length >= 50 && text.length <= 500) {
            return { text, element };
          }
        }
      } catch (e) {
      }
    }
    if (titleElement && isDocumentHeadline(titleElement)) {
      const next = titleElement.parentElement?.nextElementSibling;
      const deck = titleElement.nextElementSibling;
      const nextOwnsBody = next && (next.contains(mainContent) || mainContent.contains(next) && next.querySelector('article p,[itemprop~="articleBody"] p,p + p'));
      if (nextOwnsBody && deck?.matches("p") && isInlineCandidate(deck)) {
        const normalize = (value) => (value || "").trim().replace(/\s+/g, " ");
        const text = normalize(cloneReadingContent(deck).textContent);
        const descriptions = deck.ownerDocument.querySelectorAll('meta[name="description"],meta[property="og:description"]');
        if (text.length >= 50 && text.length <= 500 && Array.from(descriptions).some((node) => normalize(node.getAttribute("content")) === text)) return { text, element: deck };
      }
    }
    return { text: null, element: null };
  }

  // scripts/extraction/extractor/translate.js
  function getOriginalTextIfTranslated(element) {
    if (!element) return null;
    const originalText = element.getAttribute("data-original-text");
    if (originalText && originalText.trim()) {
      const currentText = element.textContent || /** @type {HTMLElement} */
      element.innerText || "";
      if (originalText.trim() !== currentText.trim()) {
        return originalText.trim();
      }
    }
    return null;
  }

  // scripts/extraction/extractor/constants.js
  var CANDIDATE_SELECTOR = "article,section,main,aside,body,h1,h2,h3,h4,h5,h6,p,img,svg,canvas,iframe,video,audio,figure,figcaption,blockquote,pre,code,ul,ol,dl,dt,dd,table,td,th,div,hr";
  function flattenPatterns(patterns) {
    return Object.values(patterns).flat();
  }
  var CONSTANTS = {
    // Content thresholds
    ...CONTENT_THRESHOLDS,
    // Image thresholds
    ...IMAGE_THRESHOLDS,
    // Scoring thresholds
    ...SCORING_THRESHOLDS,
    // Navigation patterns (flattened for direct access)
    NAVIGATION_PATTERNS_CONTAINS: NAVIGATION_PATTERNS.contains,
    NAVIGATION_PATTERNS_STARTS_WITH: NAVIGATION_PATTERNS.startsWith,
    // Paywall patterns (flattened)
    PAYWALL_PATTERNS: flattenPatterns(PAYWALL_PATTERNS),
    // Related articles patterns (flattened)
    RELATED_ARTICLES_PATTERNS: flattenPatterns(RELATED_ARTICLES_PATTERNS),
    // Course ad patterns
    COURSE_AD_PATTERNS,
    // Excluded classes
    EXCLUDED_CLASSES,
    // Paywall classes
    PAYWALL_CLASSES,
    // Logo patterns
    LOGO_PATTERNS,
    // Tracking patterns
    TRACKING_PATTERNS,
    // Placeholder patterns
    PLACEHOLDER_PATTERNS,
    // Selectors
    CONTENT_SELECTORS,
    STANDFIRST_SELECTORS,
    AUTHOR_SELECTORS,
    DATE_SELECTORS,
    FEATURED_IMAGE_SELECTORS
  };

  // scripts/extraction/extractor/atomic-media.js
  function sourceOrder(first, second) {
    if (first === second) return 0;
    return first.compareDocumentPosition(second) & 4 ? -1 : 1;
  }
  function hasReadingContent(fragment) {
    return !!fragment.textContent?.trim() || !!fragment.querySelector("img,svg,canvas");
  }
  function reservedMediaIds(document2) {
    const reserved = new Set(Array.from(document2.querySelectorAll("[id],[name]")).flatMap((element) => [element.id, element.getAttribute("name")]).filter(Boolean));
    const source = new URL(document2.URL);
    source.hash = "";
    for (const link of document2.querySelectorAll("a[href]")) {
      const href = link.getAttribute("href").trim();
      if (!href.includes("#")) continue;
      try {
        const target = new URL(href, document2.baseURI);
        const id = decodeURIComponent(target.hash.slice(1));
        if (!id.startsWith("reading-media-")) continue;
        target.hash = "";
        if (href.startsWith("#") || target.href === source.href) reserved.add(id);
      } catch (_) {
      }
    }
    return reserved;
  }
  function replaceLinkedMedia(copy, reference) {
    const link = copy.closest("a[href]");
    if (!link) {
      copy.replaceWith(reference);
      return null;
    }
    const doc = copy.ownerDocument;
    const afterRange = doc.createRange();
    afterRange.selectNodeContents(link);
    afterRange.setStartAfter(copy);
    const after = afterRange.extractContents();
    const beforeRange = doc.createRange();
    beforeRange.selectNodeContents(link);
    beforeRange.setEndBefore(copy);
    const before = beforeRange.extractContents();
    const linkedContent = hasReadingContent(before) || hasReadingContent(after);
    const parts = [];
    const part = (fragment) => {
      if (!fragment.childNodes.length) return;
      const anchor = link.cloneNode(false);
      anchor.append(fragment);
      parts.push(anchor);
    };
    part(before);
    parts.push(reference);
    part(after);
    if (!linkedContent) {
      const source = link.cloneNode(false);
      source.textContent = "Source";
      parts.push(doc.createTextNode(" "), source);
    }
    const seen = /* @__PURE__ */ new Set();
    for (const element of parts.filter((node) => node.nodeType === 1)) {
      for (const node of [element, ...Array.from(element.querySelectorAll("[id]"))]) {
        if (!node.id) continue;
        if (seen.has(node.id)) node.removeAttribute("id");
        else seen.add(node.id);
      }
    }
    link.replaceWith(...parts);
    return { removed: link, links: parts.filter((node) => node.nodeType === 1 && node !== reference && node.tagName === "A") };
  }
  function projectAtomicMedia(originalElement, admittedElements, state, createImageItem2) {
    const copies = /* @__PURE__ */ new Map();
    const clone = (
      /** @type {Element} */
      cloneReadingContent(originalElement, state.selectionExclusions || [], copies)
    );
    preserveClonedMathInputs(originalElement, copies);
    const admitted = new Set(admittedElements);
    const graphics = [...state.readingGraphics?.keys() || []].filter((owner) => originalElement.contains(owner) && (admitted.has(owner) || [...admitted].some((element) => owner.contains(element))));
    const candidates = [.../* @__PURE__ */ new Set([...graphics, ...Array.from(originalElement.querySelectorAll("img")).filter((image) => admitted.has(image))])].sort(sourceOrder);
    const owners = candidates.filter((owner) => !candidates.some((other) => other !== owner && other.contains(owner)));
    if (!owners.length) return { clone, copies, media: [] };
    state.readingMediaIds ||= /* @__PURE__ */ new Map();
    const reserved = state.readingMediaReservations ||= /* @__PURE__ */ new Set([
      ...reservedMediaIds(originalElement.ownerDocument),
      ...state.readingMediaIds.values()
    ]);
    const media = [];
    const sourceLinks = /* @__PURE__ */ new Map();
    for (const owner of owners) {
      let copy = copies.get(owner), insertion = null;
      if (readInlineEmoji(owner) || imageFormula(owner)) continue;
      const icon = (
        /** @type {HTMLImageElement} */
        owner
      );
      if (copy && icon.matches("img[alt]") && icon.closest("li") && !icon.closest("figure,a") && icon.width > 0 && icon.width <= 36 && icon.height > 0 && icon.height <= 36) {
        const label = owner.getAttribute("alt").trim();
        const sibling = owner.nextElementSibling;
        const value = sibling?.textContent.trim();
        if (sibling?.matches('[aria-hidden="true"]') && (value && label.endsWith(value + ".") || imageSupportLabel(owner, label) && (/^[x×✗✘✓✔–-]$/i.test(value) || !value && sibling.querySelector('img[alt=""]')))) {
          copy.replaceWith(originalElement.ownerDocument.createTextNode(label));
          copies.get(sibling)?.remove();
          continue;
        }
      }
      if (!copy || !clone.contains(copy)) {
        if (isSourceExcluded(owner, state.selectionExclusions || [])) continue;
        const win = owner.ownerDocument.defaultView;
        if (["hidden", "collapse"].includes(win?.getComputedStyle(owner).visibility)) continue;
        let hidden2 = false;
        for (let node = owner; node; node = node.parentElement) if (win?.getComputedStyle(node).display === "none") {
          hidden2 = true;
          break;
        }
        if (hidden2) continue;
        let originalTextOwner = false;
        for (let ancestor = owner.parentElement; ancestor && originalElement.contains(ancestor); ancestor = ancestor.parentElement) {
          const target = copies.get(ancestor);
          if (ancestor.getAttribute("data-original-text")?.trim() && target && clone.contains(target)) {
            originalTextOwner = true;
            break;
          }
        }
        if (originalTextOwner) for (let ancestor = owner.parentElement; ancestor && originalElement.contains(ancestor); ancestor = ancestor.parentElement) {
          const target = copies.get(ancestor);
          if (ancestor.matches("td,th,li,blockquote") && target && clone.contains(target)) {
            insertion = target;
            break;
          }
        }
        if (!insertion) continue;
      }
      const item = state.readingGraphics?.get(owner) || (owner.tagName === "IMG" ? createImageItem2(owner) : null);
      if (!item) continue;
      let id = state.readingMediaIds.get(owner);
      if (!id) {
        do {
          state.readingMediaCounter = (state.readingMediaCounter || 0) + 1;
          id = `reading-media-${state.readingMediaCounter}`;
        } while (reserved.has(id));
        state.readingMediaIds.set(owner, id);
        reserved.add(id);
      }
      const reference = originalElement.ownerDocument.createElement("a");
      reference.href = "#" + encodeURIComponent(id);
      reference.textContent = item.alt?.trim() || "Image";
      if (owner.id) reference.id = owner.id;
      const sourceLink = owner.closest("a[href]");
      if (insertion) {
        insertion.append(" ", reference);
        if (sourceLink) {
          const link = originalElement.ownerDocument.createElement("a");
          link.setAttribute("href", sourceLink.getAttribute("href"));
          link.textContent = "Source";
          if (sourceLink.id && !Array.from(clone.querySelectorAll("[id]")).some((node) => node.id === sourceLink.id)) link.id = sourceLink.id;
          insertion.append(" ", link);
        }
      } else {
        const control = copy.closest('button,[role="button"]');
        let split = null;
        if (control && clone.contains(control) && control !== clone) control.replaceWith(reference);
        else split = replaceLinkedMedia(copy, reference);
        if (sourceLink && split) {
          if (!sourceLinks.has(sourceLink)) sourceLinks.set(sourceLink, /* @__PURE__ */ new Set());
          const links = sourceLinks.get(sourceLink);
          links.delete(split.removed);
          for (const link of split.links) links.add(link);
        }
      }
      const cell = owner.closest("td,th");
      const tableMedia = originalElement.tagName === "TABLE" && cell && originalElement.contains(cell);
      const image = { ...item, id, ...tableMedia ? { tableMedia: true } : {} };
      const figure = owner.closest("figure");
      const caption = figure && Array.from(figure.querySelectorAll("figcaption")).find((node) => node.closest("figure") === figure);
      const captionCopy = caption && copies.get(caption);
      if (captionCopy && clone.contains(captionCopy)) image.caption = "";
      media.push({ source: owner, item: image });
    }
    for (const links of sourceLinks.values()) {
      const connected = [...links].filter((link) => clone.contains(link));
      if (!connected.length || connected.some((link) => {
        const text = link.cloneNode(true);
        for (const media2 of Array.from(text.querySelectorAll("img,svg,canvas,script,style"))) media2.remove();
        return !!text.textContent?.trim();
      })) continue;
      connected[0].append("Source");
    }
    return { clone, copies, media };
  }
  function attachGalleryCredits(unit, media) {
    if (!unit.matches("ul") || !media || media.length < 2 || media.length !== unit.children.length || unit.querySelector("[id],ol,ul,li li,figure,blockquote,pre,button,video,svg")) return false;
    const captions = [];
    for (const [index, child] of Array.from(unit.children).entries()) {
      const item = media[index].item;
      if (item.type !== "image" || item.caption || !child.matches("li")) return false;
      const links = child.querySelectorAll("a[href]");
      if (links.length !== 1 || links[0].getAttribute("href") !== "#" + item.id) return false;
      const credit = child.querySelector('[class*="credit" i],[itemprop~="creditText"]');
      if (!credit || credit.contains(links[0]) || credit.querySelector("a,button,img") || !credit.textContent.trim() || child.textContent.replace(/\s/g, "") !== (links[0].textContent + credit.textContent).replace(/\s/g, "")) return false;
      captions.push(credit.textContent.trim());
    }
    for (const [index, { item }] of media.entries()) {
      item.caption = captions[index];
      item.captionFormat = "text";
    }
    return true;
  }
  function imageSupportLabel(image, label) {
    return image.closest("li[data-support]") && /^[^:]{1,45}:\s*\S/.test(label);
  }

  // scripts/extraction/extractor/parse.js
  var CODE_NON_TEXT_NODES = "svg,canvas,script,style,template,noscript,input,textarea,select," + ACTIVE_EDITOR_SELECTOR;
  function collectCandidateElements(mainContent) {
    return [mainContent, ...Array.from(mainContent.querySelectorAll("*"))].filter((element) => (element === mainContent || !readInlineEmoji(element)) && (element.matches(CANDIDATE_SELECTOR) || visibleShadowCode(element).length));
  }
  function isComposedLightElement(element) {
    for (let node = element; node.parentElement; node = node.parentElement) {
      if (node.parentElement.shadowRoot && !node.assignedSlot) return false;
    }
    return true;
  }
  function visibleShadowCode(host) {
    if (!host.shadowRoot || host.closest("table,pre,code,[hidden],[inert]")) return [];
    const win = host.ownerDocument.defaultView;
    return Array.from(host.shadowRoot.querySelectorAll("pre:has(> code)")).filter((pre) => !pre.closest('pre pre,[hidden],[inert],form,[role="dialog"],' + ACTIVE_EDITOR_SELECTOR) && isElementVisible(win, pre));
  }
  function readShadowCode(pre, exclusions) {
    const win = pre.ownerDocument.defaultView;
    const slotted = [];
    const read = (node) => {
      if (node.nodeType === 3) return node.textContent || "";
      if (node.nodeType !== 1 || node.matches(CODE_NON_TEXT_NODES + ',button,[role~="button"],[aria-hidden="true"],[hidden],[inert]') || isSourceExcluded(node, exclusions)) return "";
      const style = safeGetComputedStyle(win, node);
      if (style?.display === "none" || ["hidden", "collapse"].includes(style?.visibility)) return "";
      if (node.tagName === "BR") return "\n";
      if (node.tagName === "SLOT") {
        const assigned = node.assignedNodes({ flatten: true });
        slotted.push(...assigned.filter((child) => child.nodeType === 1 && child.assignedSlot));
        return assigned.map(read).join("");
      }
      return Array.from((node.shadowRoot || node).childNodes, read).join("");
    };
    const text = Array.from(pre.children).filter((child) => child.tagName === "CODE").map(read).join("\n");
    return { item: text.trim() ? handleCode(pre, text) : null, slotted };
  }
  function collectExplicitFlowRoots(roots) {
    const selected = new Set(roots);
    return new Set(roots.filter((root) => {
      if (root.matches(CANDIDATE_SELECTOR) || root.namespaceURI !== "http://www.w3.org/1999/xhtml" || !root.ownerDocument.body?.contains(root) || root.closest(`${INTERFACE_REGIONS},[inert],script,style,template,noscript,input,textarea,select,option,button,[role~="button"],[role~="menu"],[role~="menubar"]`)) return false;
      for (let parent = root.parentElement; parent; parent = parent.parentElement) {
        if (selected.has(parent)) return false;
      }
      return true;
    }));
  }
  function filterCandidateElements(win, allElements, constants, debugInfo, readingRoots = [], tocRoots = [], selectedIllustrations = /* @__PURE__ */ new Map()) {
    if (!allElements.length) return [];
    const batch = {
      controlLabelIds: readControlLabelIds(win.document),
      exclusionRules: compileClassExclusions(constants.EXCLUDED_CLASSES),
      adRoles: /* @__PURE__ */ new WeakMap()
    };
    let excludedImageCount = 0;
    let excludedByType = {};
    const filteredElements = allElements.filter((el) => {
      const tagName = el.tagName.toLowerCase();
      const isImageOrFigure = tagName === "img" || tagName === "figure";
      if (!isComposedLightElement(el) || isDecorativeInlineGraphic(el) || isExcluded(win, el, constants, readingRoots, tocRoots, selectedIllustrations.has(el), batch)) {
        if (isImageOrFigure) {
          excludedImageCount++;
        } else excludedByType[tagName] = (excludedByType[tagName] || 0) + 1;
        return false;
      }
      return true;
    });
    if (debugInfo) {
      debugInfo.excludedImageCount = excludedImageCount;
    }
    return filteredElements;
  }
  function sortElementsInDomOrder(elements) {
    return [...elements].sort(compareDomOrder);
  }
  function originalFigureContent(element, baseUrl, layers, caption) {
    const document2 = element.ownerDocument;
    const paragraph = document2.createElement("p");
    const original = new URL(baseUrl);
    if (element.id && !hasReadingRoute(original)) original.hash = element.id;
    const link = document2.createElement("a");
    link.href = original.href;
    link.rel = "external";
    link.textContent = "View the original layered figure";
    paragraph.append("This figure could not be reproduced in the export. ", link, " · ");
    layers.forEach((source, index) => {
      const layer = document2.createElement("a");
      layer.href = source;
      layer.textContent = `Layer ${index + 1}`;
      if (index > 0) paragraph.append(", ");
      paragraph.append(layer);
    });
    return paragraph.innerHTML + (caption ? "<br>" + caption : "");
  }
  function graphicReferences(owner, state, constants, win, baseUrl) {
    const references = [];
    for (const source of Array.from(owner.querySelectorAll("a"))) {
      if (source.closest("figcaption,button,nav,footer") || isSourceExcluded(source, state.selectionExclusions) || isExcluded(win, source, constants, state.referenceRoots, state.tocRoots)) continue;
      const href = source.getAttribute("href") || source.getAttributeNS("http://www.w3.org/1999/xlink", "href");
      if (!href) continue;
      let url;
      try {
        url = new URL(href, baseUrl);
      } catch (_) {
        continue;
      }
      if (!["http:", "https:", "mailto:"].includes(url.protocol)) continue;
      const label = readArticleMetadataText(source) || Array.from(source.querySelectorAll("img")).filter((image) => !isSourceExcluded(image, state.selectionExclusions)).map((image) => image.alt).filter(Boolean).join(" ") || "Source";
      const link = owner.ownerDocument.createElement("a");
      link.setAttribute("href", href.startsWith("#") ? href : url.href);
      link.textContent = label;
      const html = link.outerHTML;
      references.push({
        type: "paragraph",
        text: html,
        html,
        ...source.id && source.id !== owner.id ? { id: source.id } : {}
      });
    }
    return references;
  }
  function cloneFigureText(element) {
    const copies = /* @__PURE__ */ new Map();
    const clone = (
      /** @type {Element} */
      cloneReadingContent(element, [], copies)
    );
    preserveClonedMathInputs(element, copies);
    for (const media of Array.from(clone.querySelectorAll("img,iframe,svg,canvas,video,audio,nav,footer"))) {
      if (!media.closest("math,mjx-container,.MathJax,.katex")) media.remove();
    }
    return clone;
  }
  function hasFigureBodyText(element) {
    const clone = cloneFigureText(element);
    for (const auxiliary of Array.from(clone.querySelectorAll('figcaption,button,[role="button"]'))) auxiliary.remove();
    return !!clone.textContent?.trim();
  }
  function partitionCandidateElements(elements, graphics = /* @__PURE__ */ new Map(), readingBoundaries = [], explicitFlowRoots = /* @__PURE__ */ new Set()) {
    const selected = new Set(elements);
    const visited = /* @__PURE__ */ new Set();
    const shadowHosts = elements.filter((element) => element.shadowRoot && visibleShadowCode(element).length);
    const entries = [];
    const blockSelector = CANDIDATE_SELECTOR.split(",").filter((tag) => tag !== "code").concat(INTERFACE_REGIONS).join(",");
    function append(element) {
      if (visited.has(element)) return;
      visited.add(element);
      if (graphics.has(element)) {
        entries.push({ element });
        for (const child of Array.from(element.querySelectorAll("*"))) visited.add(child);
        return;
      }
      const blockDescendants = Array.from(element.querySelectorAll(blockSelector)).filter((child) => !readInlineEmoji(child) && !(child.closest("p,h1,h2,h3,h4,h5,h6,li,td,th,blockquote") && imageFormula(child)) && (!child.matches("svg,canvas") || graphics.has(child)) && !(child.matches('img[role~="math"]') && readDeferredEquation(child)?.display === false));
      const descendants = [.../* @__PURE__ */ new Set([
        ...blockDescendants,
        ...shadowHosts.filter((host) => host !== element && element.contains(host)),
        ...readingBoundaries.filter((child) => child !== element && element.contains(child))
      ])].sort(compareDomOrder);
      const originalText = element.getAttribute("data-original-text");
      const inlineMedia = element.tagName === "P" && descendants.some((child) => child.matches("img,iframe,video,audio,svg,canvas"));
      const inlineShadowCode = element.tagName === "P" && shadowHosts.some((host) => element.contains(host) && host !== element);
      const inlineBoundary = !element.matches("h1,h2,h3,h4,h5,h6,figure,blockquote,ul,ol,table") && descendants.some((child) => readingBoundaries.includes(child) && !child.matches("span,em,i,b,strong,small,sup,sub,abbr,mark,a,svg"));
      const richFigure = element.tagName === "FIGURE" && hasFigureBodyText(element);
      const flowContainer = isFlowContainer(element) || explicitFlowRoots.has(element);
      if (!flowContainer && !inlineMedia && !inlineShadowCode && !inlineBoundary && !richFigure || descendants.length === 0 || originalText?.trim()) {
        entries.push({ element });
        for (const child of Array.from(element.querySelectorAll("*"))) {
          if (selected.has(child)) append(child);
        }
        return;
      }
      const boundaries = new Set(descendants);
      const children = descendants.filter((child) => {
        for (let parent = child.parentElement; parent && parent !== element; parent = parent.parentElement) {
          if (boundaries.has(parent)) return false;
        }
        return true;
      });
      const range = element.ownerDocument.createRange();
      range.setStart(element, 0);
      function appendFragment() {
        const fragment = range.cloneContents();
        if (!(fragment.textContent || "").trim() && !fragment.querySelector("img,math,mjx-container")) return;
        preserveRangeMathInputs(element, range, fragment);
        const wrapper = element.cloneNode(false);
        wrapper.appendChild(fragment);
        const owned = Array.from(element.querySelectorAll("code")).filter((child) => range.intersectsNode(child));
        entries.push({ element: (
          /** @type {Element} */
          wrapper
        ), container: element, owned });
      }
      for (const child of children) {
        range.setEndBefore(child);
        appendFragment();
        if (selected.has(child)) append(child);
        else for (const nested of Array.from(child.querySelectorAll("*"))) {
          if (selected.has(nested)) append(nested);
        }
        range.setStartAfter(child);
      }
      range.setEnd(element, element.childNodes.length);
      appendFragment();
    }
    for (const element of elements) append(element);
    return entries;
  }
  function isStandaloneLinkedLabel(html, document2) {
    if (!html?.includes("<a ") || html.length > 1200) return false;
    const fragment = document2.createElement("template");
    fragment.innerHTML = html;
    const elements = Array.from(fragment.content.querySelectorAll("*"));
    if (elements.some((node) => !node.matches("a[href],span,b,strong,i,em,small"))) return false;
    const links = elements.filter((node) => node.matches("a"));
    if (links.length !== 1) return false;
    const label = links[0].textContent.trim();
    return label.length > 0 && label.length <= 80 && label === fragment.content.textContent.trim();
  }
  function isReadingProse(item) {
    if (["quote", "code", "table"].includes(item.type)) return true;
    const texts = item.type === "list" ? item.items.map((entry) => entry.html) : item.type === "paragraph" ? [item.html] : [];
    return texts.some((html) => {
      const own = (html || "").replace(/<a\b[^>]*>[\s\S]*?<\/a>/gi, "").replace(/<[^>]+>/g, "").trim();
      return own.length >= 100 || own.length >= 30 && /[.!?…。！？]["»”’)]?$/.test(own);
    });
  }
  function parseElements(win, elements, state, constants, baseUrl, annotationPass = false) {
    const content = [];
    let processedCount = 0;
    let skippedCount = 0;
    const consumed = /* @__PURE__ */ new Set();
    state.captionOwners ||= /* @__PURE__ */ new WeakSet();
    for (const [owner, graphic] of state.readingGraphics || []) {
      if (graphic.type !== "image") continue;
      const caption = Array.from(owner.querySelectorAll("figcaption")).find((node) => node.closest("figure") === owner);
      if (caption) {
        graphic.caption = serializeReadingHtml(caption, state.selectionExclusions, state.referenceRoots);
        graphic.captionFormat = "html";
      }
    }
    for (const element of elements) {
      if (element.tagName !== "IMG") continue;
      const image = (
        /** @type {HTMLImageElement} */
        element
      );
      if (!image.closest("figure") && extractBestImageUrl(image) && !isTrackingPixel(win, image) && !isDecorativeImage(win, image, constants.LOGO_PATTERNS || [])) {
        getImageCaption(image, state.captionOwners, state.selectionExclusions, state.selectedIllustrations?.get(image));
      }
    }
    const readingBoundaries = (state.selectionExclusions || []).filter((rule) => typeof rule !== "string");
    for (const element of elements) {
      if (!element.matches("p") || !element.querySelector("img")) continue;
      for (const label of element.querySelectorAll('[class*="caption" i],[role="caption"]')) {
        if (state.captionOwners.has(label)) readingBoundaries.push(label);
      }
    }
    if (state.standfirstElement) readingBoundaries.push(state.standfirstElement);
    const graphicOwners = state.originalImageLayers?.size ? /* @__PURE__ */ new Set([...state.readingGraphics?.keys() || [], ...state.originalImageLayers.keys()]) : state.readingGraphics;
    const sourceTitle = state.originalImageLayers?.size && state.mainTitleText ? elements.find((element) => element.tagName === "H1" && normalizeHeadingForDedup(readArticleMetadataText(element)) === state.mainTitleText) : null;
    for (const { element, container, owned } of partitionCandidateElements(elements, graphicOwners, readingBoundaries, state.explicitFlowRoots)) {
      if (consumed.has(element) || container && consumed.has(container)) continue;
      const source = container || element;
      if (state.captionOwners.has(source) || state.captionOwners.has(source.closest("figcaption"))) continue;
      const tagName = element.tagName.toLowerCase();
      const selectedTitle = element === state.selectedTitleElement && (/^h[1-6]$/.test(tagName) || isFlowContainer(element) && !element.querySelector(CANDIDATE_SELECTOR));
      const isTitleCandidate = element === state.titleElement && /^h[1-6]$/.test(tagName);
      const atStart = isTitleCandidate && content.every((item) => item.type === "subtitle" || item.type === "separator" || item.isStandfirst || item.isFeatured || item.type === "paragraph" && isStandaloneLinkedLabel(item.html, win.document));
      const articleHeader = isTitleCandidate && tagName === "h1" && element.closest('article > header,[role~="article"] > header');
      const identifiesHeadline = isTitleCandidate && isDocumentHeadline(element);
      const declaredArticleTitle = identifiesHeadline && tagName === "h1" && win.document.querySelector('meta[property="og:type"][content="article" i]') && normalizeHeadingForDedup(win.document.querySelector('meta[property="og:title"]')?.getAttribute("content") || "") === state.mainTitleText;
      const hasHeadlineRole = identifiesHeadline && (element.matches('[itemprop~="headline"],[data-type="document-title"]') || Array.from(element.classList).some((name) => /(?:^|[_-])(?:title|headline|hed)(?:$|[_-])/i.test(name.replace(/([a-z])([A-Z])/g, "$1-$2"))) || element.closest('header,[class$="__header"]'));
      const beforeProse = isTitleCandidate && tagName === "h1" && !content.some(isReadingProse);
      if (selectedTitle || declaredArticleTitle || articleHeader || hasHeadlineRole || beforeProse || atStart && (tagName === "h1" || identifiesHeadline)) {
        if (beforeProse && !state.selectedTitleElement) {
          const kept = content.filter((item) => item.id || item.type !== "list");
          content.splice(0, content.length, ...kept);
        }
        for (const child of Array.from(element.querySelectorAll("*"))) {
          if (child !== state.standfirstElement) consumed.add(child);
        }
        continue;
      }
      if (shouldSkipStronglyExcluded(container || element, state.referenceRoots)) {
        skippedCount++;
        continue;
      }
      let emittedShadowCode = false;
      for (const source2 of visibleShadowCode(element)) {
        const { item, slotted } = readShadowCode(source2, state.selectionExclusions);
        if (!item) continue;
        content.push({ ...item, ...!emittedShadowCode && element.id ? { id: element.id } : {} });
        emittedShadowCode = true;
        for (const slot of slotted) {
          consumed.add(slot);
          for (const child of slot.querySelectorAll("*")) consumed.add(child);
        }
        processedCount++;
      }
      if (emittedShadowCode) continue;
      if (element === state.standfirstElement) {
        const html = serializeReadingHtml(element, state.selectionExclusions, state.referenceRoots);
        if (html) content.push({
          type: "subtitle",
          text: html,
          html,
          isStandfirst: true,
          ...element.id ? { id: element.id } : {}
        });
        for (const child of Array.from(element.querySelectorAll("*"))) consumed.add(child);
        continue;
      }
      const graphic = state.readingGraphics?.get(element);
      const originalLayers = state.originalImageLayers?.get(element);
      if (graphic || originalLayers) {
        const caption = Array.from(element.querySelectorAll("figcaption")).find((node) => node.closest("figure") === element);
        const captionHtml = caption ? serializeReadingHtml(caption, state.selectionExclusions, state.referenceRoots) : "";
        const isFeatured = state.featuredMediaRoots?.some((root) => root === element || root.contains(element));
        if (graphic && graphic.type !== "image") {
          content.push({ ...graphic, ...element.id ? { id: element.id } : {}, ...isFeatured ? { isFeatured: true } : {} });
        } else if (graphic) {
          content.push({
            ...graphic,
            ...element.id ? { id: element.id } : {},
            ...caption ? { caption: captionHtml, captionFormat: "html" } : {},
            ...isFeatured ? { isFeatured: true } : {}
          });
        } else {
          const html = originalFigureContent(element, baseUrl, originalLayers, captionHtml);
          const leadsTitle = sourceTitle && !element.contains(sourceTitle) && compareDomOrder(element, sourceTitle) < 0;
          content.push({
            type: "paragraph",
            text: html,
            html,
            ...element.id ? { id: element.id } : {},
            ...leadsTitle ? { isFeatured: true } : {}
          });
        }
        content.push(...graphicReferences(element, state, constants, win, baseUrl));
        for (const child of Array.from(element.querySelectorAll("*"))) consumed.add(child);
        processedCount++;
        continue;
      }
      if (container) {
        for (const translated of Array.from(element.querySelectorAll("[data-original-text]"))) {
          const original = translated.getAttribute("data-original-text");
          if (original?.trim()) translated.textContent = original.trim();
        }
        const figure = container.closest("figure");
        const fragment = figure && !container.closest("figcaption") ? cloneFigureText(element) : element;
        const html = serializeReadingHtml(
          fragment,
          state.selectionExclusions,
          state.referenceRoots,
          state.explicitFlowRoots?.has(container) === true
        );
        if (!html) continue;
        content.push({
          type: "paragraph",
          text: container.tagName === "DT" ? `<strong>${html}</strong>` : html,
          html: container.tagName === "DT" ? `<strong>${html}</strong>` : html,
          ...container.id && !content.some((item) => item.id === container.id) ? { id: container.id } : {}
        });
        for (const child of owned || []) consumed.add(child);
        processedCount++;
        continue;
      }
      const previousCount = content.length;
      const atomic = ["blockquote", "ul", "ol"].includes(tagName) || tagName === "table" && !isLayoutTable(element) ? projectAtomicMedia(element, elements, state, (source2) => {
        const item = createImageItem(win, source2, state, constants, baseUrl);
        if (item) item.caption = getImageCaption(
          /** @type {HTMLImageElement} */
          source2,
          state.captionOwners,
          state.selectionExclusions
        );
        return item;
      }) : null;
      const unit = atomic?.clone || element;
      if (atomic) {
        for (const [host, copy] of atomic.copies) {
          if (!host.shadowRoot || !unit.contains(copy)) continue;
          const examples = visibleShadowCode(host).flatMap((pre) => {
            const { item } = readShadowCode(pre, state.selectionExclusions);
            if (!item) return [];
            const block = element.ownerDocument.createElement("pre");
            const code = element.ownerDocument.createElement("code");
            code.textContent = item.text;
            block.appendChild(code);
            return [block];
          });
          if (examples.length) copy.replaceWith(...examples);
        }
      }
      if (tagName === "hr") {
        content.push({ type: "separator" });
        processedCount++;
      } else if (["iframe", "video", "audio"].includes(tagName)) {
        for (const item of getEmbeddedMediaItems(element)) {
          if (item.type === "image") {
            const key = normalizeImageUrl(item.src);
            const figure = element.closest("figure");
            if (figure && Array.from(figure.querySelectorAll("img")).some((image) => normalizeImageUrl(toAbsoluteUrl(extractBestImageUrl(image), baseUrl)) === key)) continue;
            if (state.processedImages.size < 1e3) state.processedImages.add(key);
          }
          content.push(element.id && item.type !== "image" ? { ...item, id: element.id } : item);
          processedCount++;
        }
      } else if (tagName.match(/^h[1-6]$/)) {
        const isReal = isReadingOwned(element, state.referenceRoots) || isRealHeading(element, win);
        if (!isReal) {
          skippedCount++;
          continue;
        }
        const item = handleHeading(element, state, constants);
        if (item) {
          content.push(item);
          processedCount++;
        } else {
          skippedCount++;
        }
      } else if (tagName === "p" || tagName === "figcaption") {
        const item = handleParagraph(win, element, state, constants);
        if (item) {
          const isLeadingCaption = tagName === "figcaption" && element.closest("figure") && state.titleElement && compareDomOrder(element, state.titleElement) < 0;
          content.push(isLeadingCaption ? { ...item, isFeatured: true } : item);
          if (tagName === "figcaption") {
            for (const child of element.querySelectorAll("*")) consumed.add(child);
          }
          processedCount++;
        } else {
          skippedCount++;
        }
      } else if (tagName === "figure") {
        if (hasFigureBodyText(element)) {
          const originalText = element.getAttribute("data-original-text")?.trim();
          const html = originalText ? encodeOriginalText(element, originalText) : serializeReadingHtml(cloneFigureText(element), state.selectionExclusions, state.referenceRoots);
          if (html) {
            content.push({ type: "paragraph", text: html, html });
            processedCount++;
          }
          if (originalText) {
            for (const child of Array.from(element.querySelectorAll("*"))) {
              if (!child.matches("img,iframe,video,audio")) consumed.add(child);
            }
          }
          continue;
        }
        const mixedContent = Array.from(element.querySelectorAll("h1,h2,h3,h4,h5,h6,p,table,pre,code,blockquote,ul,ol,hr,iframe,video,audio")).some((child) => !child.closest('figcaption,button,[role="button"]'));
        if (mixedContent) continue;
        const captions = Array.from(element.querySelectorAll("figcaption")).filter((caption) => caption.closest("figure") === element && elements.includes(caption));
        if (captions.length > 1) continue;
        const images = [];
        for (const image of Array.from(element.querySelectorAll("img")).filter((image2) => image2.closest("figure") === element && elements.includes(image2))) {
          const item = createImageItem(win, image, state, constants, baseUrl);
          if (item) {
            images.push(item);
            consumed.add(image);
          }
        }
        if (images.length) {
          const source2 = Array.from(element.querySelectorAll("img")).find((image) => image.closest("figure") === element && elements.includes(image));
          images[images.length - 1].caption = getImageCaption(source2, state.captionOwners, state.selectionExclusions);
          for (const caption of captions.filter((caption2) => state.captionOwners.has(caption2))) {
            consumed.add(caption);
            for (const child of Array.from(caption.querySelectorAll("*"))) consumed.add(child);
          }
          content.push(...images);
          processedCount += images.length;
        } else skippedCount++;
        continue;
      } else if (tagName === "img") {
        const item = handleImg(win, element, state, constants, baseUrl);
        if (item) {
          linkVideoTitle(element, item, content[content.length - 1]);
          content.push(item);
          processedCount++;
        } else {
          skippedCount++;
        }
      } else if (tagName === "blockquote") {
        const item = handleBlockquote(unit, state.selectionExclusions, state.referenceRoots);
        if (item) {
          content.push(item);
          processedCount++;
        }
      } else if (tagName === "pre" || tagName === "code") {
        if (tagName === "code" && element.closest("pre")) {
          skippedCount++;
          continue;
        }
        const item = handleCode(element);
        if (item) {
          content.push(item);
          processedCount++;
        }
      } else if (tagName === "ul" || tagName === "ol") {
        const item = attachGalleryCredits(unit, atomic?.media) ? null : handleList(unit, state.selectionExclusions, state.referenceRoots, state.tocRoots);
        if (item) {
          content.push(item);
          processedCount++;
        }
      } else if (tagName === "table") {
        const listing = readCodeTable(unit);
        if (listing) {
          content.push(listing);
          for (const child of element.querySelectorAll("*")) consumed.add(child);
          processedCount++;
          continue;
        }
        if (isLayoutTable(element)) continue;
        const caption = Array.from(element.children).find((child) => child.tagName === "CAPTION");
        const captionHtml = caption && serializeReadingHtml(caption, state.selectionExclusions, state.referenceRoots);
        if (captionHtml) content.push({
          type: "paragraph",
          text: captionHtml,
          html: captionHtml,
          ...caption.id ? { id: caption.id } : {}
        });
        const sourceCells = new Map(Array.from(atomic?.copies || [], ([source2, copy]) => [copy, source2]));
        const item = handleTable(unit, state.selectionExclusions, state.referenceRoots, sourceCells);
        if (item) {
          content.push(item);
          processedCount++;
        }
      } else if (isFlowContainer(element) || state.explicitFlowRoots?.has(element)) {
        const item = handleDiv(element, state, constants);
        if (item) {
          content.push(item);
          processedCount++;
        } else {
          skippedCount++;
        }
      }
      for (const { source: source2, item } of atomic?.media || []) {
        content.push(item);
        if (item.isGraphic) content.push(...graphicReferences(source2, state, constants, win, baseUrl));
      }
      if (content.length > previousCount && !["iframe", "video", "audio"].includes(tagName)) {
        const originalMedia = ["p", "div"].includes(tagName) && element.getAttribute("data-original-text")?.trim();
        for (const child of Array.from(element.querySelectorAll("*"))) {
          if (!originalMedia || !child.matches("img,iframe,video,audio")) consumed.add(child);
        }
      }
    }
    if (state.debugInfo) {
      state.debugInfo.processedCount = processedCount;
      state.debugInfo.skippedCount = skippedCount;
    }
    if (!annotationPass && elements.length) {
      const document2 = elements[0].ownerDocument;
      const dependencies = collectAnnotationTargets(
        elements,
        emittedReadingIds(content, document2),
        state.selectionExclusions,
        (reference) => !isExcluded(win, reference, constants, state.referenceRoots, state.tocRoots)
      );
      const projected = dependencies.map(({ target, clone, label, citation }) => {
        const roots = [...state.referenceRoots || [], clone];
        const candidates = [clone, ...Array.from(clone.querySelectorAll(CANDIDATE_SELECTOR))];
        const selected = filterCandidateElements(win, candidates, constants, null, roots);
        const items = parseElements(win, selected, {
          ...state,
          referenceRoots: roots,
          standfirstElement: null,
          standfirstText: null,
          mainTitleText: ""
        }, constants, baseUrl, true);
        return { target, label, items, citation };
      });
      if (projected.length) reuseAnnotationCitations(content, projected, document2);
    }
    for (const item of content) {
      if (item.type === "image" && item.caption && !item.captionFormat) item.captionFormat = "html";
    }
    return omitInitialArticleTitle(content, state);
  }
  function omitInitialArticleTitle(content, state) {
    const firstBodyIndex = content.findIndex((item) => item.type !== "subtitle" && item.type !== "separator" && !item.isStandfirst && !item.isFeatured);
    const firstBody = content[firstBodyIndex];
    if (firstBody?.type === "heading" && firstBody.level === 1 && state.mainTitleText && normalizeHeadingForDedup(firstBody.text) === state.mainTitleText) {
      return content.filter((_item, index) => index !== firstBodyIndex);
    }
    return content;
  }
  function handleHeading(element, state, constants) {
    if (state.standfirstElement && element === state.standfirstElement) return null;
    const rawText = readArticleMetadataText(element, state.selectionExclusions);
    const cleanedText = cleanHeadingText(rawText);
    const readingOwned = isReadingOwned(element, state.referenceRoots);
    if (!cleanedText || !readingOwned && cleanedText.length < 3) return null;
    const lowerText = cleanedText.toLowerCase();
    if (!readingOwned && (lowerText.includes("subscribe") || lowerText.includes("sign up") || lowerText.includes("newsletter") || lowerText.includes("promotional") || lowerText.includes("create an account") || lowerText.includes("member-only") || lowerText.includes("sign in") || lowerText.includes("already have an account"))) {
      return null;
    }
    if (!readingOwned && (lowerText.includes("similar post") || lowerText.includes("highlights from our") || lowerText.includes("atavist magazine collection"))) {
      return null;
    }
    const parent = element.parentElement;
    if (parent && !readingOwned) {
      const parentClass = String(parent.className || "").toLowerCase();
      const parentId = (parent.id || "").toLowerCase();
      if (parentClass.includes("related") || parentId.includes("related")) {
        return null;
      }
    }
    const level = parseInt(element.tagName.charAt(1));
    const aside = element.closest('aside[id],[role~="complementary"][id]');
    const sectionId = aside?.querySelector("h2,h3,h4,h5,h6") === element && isReferencedReadingAside(aside, state.referenceRoots, state.tocRoots) ? aside.id : void 0;
    const sourceIds = readSourceFragmentIds(element, state.selectionExclusions);
    if (sectionId && !sourceIds.includes(sectionId)) sourceIds.push(sectionId);
    return {
      type: "heading",
      level,
      text: cleanedText,
      format: "text",
      id: sourceIds[0],
      ...sourceIds.length > 1 ? { sourceFragmentIds: sourceIds } : {}
    };
  }
  function handleParagraph(win, element, state, constants) {
    if (element.closest("blockquote")) return null;
    const table = element.closest("table");
    if (table && !isLayoutTable(table) && isReadingOwned(table, state.referenceRoots)) return null;
    if (state.standfirstElement && element === state.standfirstElement) return null;
    const text = (element.textContent || "").trim();
    const readingOwned = isReadingOwned(element, state.referenceRoots) || !!element.closest("figure");
    if (!text || !readingOwned && text.length < 5) return null;
    const lowerText = text.toLowerCase();
    if (!readingOwned && /^\d+\s+words?$/i.test(text)) return null;
    if (!readingOwned && /^\d+\s+min(utes?)?\s+read$/i.test(text)) return null;
    if (!readingOwned && isNavigationParagraph(text, constants.NAV_PATTERNS_STARTS_WITH || [], constants.PAYWALL_PATTERNS || [])) {
      return null;
    }
    if (!readingOwned && lowerText.includes("newsletter") && lowerText.includes("subscribe")) {
      return null;
    }
    if (!readingOwned && (lowerText.includes("create an account to read") || lowerText.includes("member-only story") || lowerText.includes("sign up to read") || lowerText.includes("subscribe to read") || lowerText.includes("to read the full story") || lowerText.includes("sign up") && lowerText.includes("read") || lowerText.includes("subscribe") && lowerText.includes("read"))) {
      return null;
    }
    if (!readingOwned && lowerText.includes("donate") && (lowerText.includes("support") || lowerText.includes("mission"))) {
      return null;
    }
    if (!readingOwned && lowerText.includes("like what you're reading") && lowerText.includes("subscribe to the atavist magazine")) {
      return null;
    }
    if (!readingOwned && lowerText.includes("the atavist magazine") && lowerText.includes("credits")) {
      return null;
    }
    const originalText = getOriginalTextIfTranslated(element);
    const finalText = originalText ? encodeOriginalText(element, originalText) : serializeReadingHtml(element, state.selectionExclusions, state.referenceRoots);
    return {
      type: "paragraph",
      text: finalText,
      html: finalText,
      ...element.id ? { id: element.id } : {}
    };
  }
  function handleImg(win, element, state, constants, baseUrl) {
    const notation = imageFormula(element);
    if (notation) return { type: "paragraph", text: notation.outerHTML, html: notation.outerHTML };
    const emoji = readInlineEmoji(element);
    if (emoji) return { type: "paragraph", text: emoji, format: "text", ...element.id ? { id: element.id } : {} };
    const item = createImageItem(win, element, state, constants, baseUrl);
    if (item && !element.closest("figure")) item.caption = getImageCaption(
      /** @type {HTMLImageElement} */
      element,
      state.captionOwners,
      state.selectionExclusions,
      state.selectedIllustrations?.get(element)
    );
    return item;
  }
  function createImageItem(win, element, state, constants, baseUrl) {
    const img = (
      /** @type {HTMLImageElement} */
      element
    );
    const src = extractBestImageUrl(img);
    if (!src || isCollapsedImageLayer(img)) return null;
    if (isTrackingPixel(win, img)) return null;
    if (isDecorativeImage(win, img, constants.LOGO_PATTERNS || [])) return null;
    const { height } = getSelectedImageNaturalSize(img);
    if (state.mainTitleText && height > 0 && height <= 60 && !img.closest("figure") && normalizeHeadingForDedup(img.alt) === state.mainTitleText) return null;
    const absoluteSrc = toAbsoluteUrl(src, baseUrl);
    const normalizedSrc = normalizeImageUrl(absoluteSrc);
    if (state.processedImages.size < 1e3) {
      state.processedImages.add(normalizedSrc);
    }
    const imageAlternatives = imageSourceAlternatives(img, absoluteSrc, baseUrl);
    return {
      type: "image",
      src: absoluteSrc,
      ...imageAlternatives.length ? { imageAlternatives } : {},
      alt: img.getAttribute("aria-label") || img.alt || img.title || "",
      caption: "",
      ...img.matches('[role~="math"]') ? { isGraphic: true } : {},
      ...element.id ? { id: element.id } : {},
      ...state.featuredMediaRoots?.some((root) => root === element || root.contains(element)) ? { isFeatured: true } : {}
    };
  }
  function handleBlockquote(element, excludedSelectors = [], referenceRoots = null) {
    const text = serializeReadingHtml(element, excludedSelectors, referenceRoots);
    if (!text) return null;
    return {
      type: "quote",
      text,
      html: text
    };
  }
  function handleCode(element, composedText = null) {
    let text = composedText;
    if (text === null) {
      const clone = (
        /** @type {Element} */
        element.cloneNode(true)
      );
      const win = element.isConnected ? element.ownerDocument.defaultView : null;
      if (win) {
        const copies = clone.querySelectorAll("*");
        const unseen = Array.from(element.querySelectorAll("*"), (node, index) => safeGetComputedStyle(win, node)?.display === "none" ? copies[index] : null);
        for (const copy of unseen) copy?.remove();
      }
      for (const auxiliary of Array.from(clone.querySelectorAll(CODE_NON_TEXT_NODES))) auxiliary.remove();
      for (const lineBreak of Array.from(clone.querySelectorAll("br"))) lineBreak.replaceWith("\n");
      text = clone.textContent || "";
      if (element.tagName !== "PRE") text = text.trim();
    }
    if (!text.trim()) return null;
    const className = [element, ...element.querySelectorAll("code")].map((node) => node.getAttribute("class") || "").join(" ");
    const languageMatch = className.match(/(?:^|\s)(?:language-|brush:\s*)([\w+-]+)/);
    const language = languageMatch ? languageMatch[1] : "";
    return {
      type: "code",
      language,
      text,
      format: "text"
    };
  }
  function linkVideoTitle(image, item, previous) {
    if (!item.alt || previous?.type !== "paragraph" || !previous.html || !/^<span\b[^<>]*>[^<>]+<\/span>$/i.test(previous.html.trim())) return;
    const container = image.closest("[title]");
    if (!container || container.title.trim() !== item.alt.trim() || !container.parentElement) return;
    const title = container.querySelector("span");
    if (!title || title.textContent.trim() !== item.alt.trim() || title.outerHTML !== previous.html.trim()) return;
    let player = container.parentElement;
    if (!player.querySelector("a[href]") && player.parentElement && player.childElementCount === 1) {
      player = player.parentElement;
    }
    if (player.querySelectorAll("img").length !== 1 || player.closest("aside,nav,form,footer")) return;
    const links = player.querySelectorAll("a[href]");
    if (links.length !== 1 || !/^https?:$/.test(links[0].protocol) || links[0].username || links[0].password || links[0].matches('[rel~="sponsored"]')) return;
    const id = links[0].pathname.split("/").pop();
    if (!/^[\w-]{8,}$/.test(id) || !item.src.includes("/" + id + "/")) return;
    const anchor = image.ownerDocument.createElement("a");
    anchor.href = links[0].href;
    anchor.textContent = item.alt;
    previous.html = previous.text = anchor.outerHTML;
  }
  function readCodeTable(table) {
    if (table.rows.length !== 1 || table.querySelector("th,caption,img,table,form,a[href]")) return null;
    const cells = Array.from(table.rows[0].cells);
    const code = cells.filter((cell) => cell.classList.contains("code"));
    if (code.length !== 1 || cells.some((cell) => cell !== code[0] && !cell.matches(".gutter,.line-numbers"))) return null;
    const lines = Array.from(code[0].querySelectorAll(".line"));
    if (!lines.length || !code[0].querySelector(".line > code") || lines.some((line) => line.parentElement !== lines[0].parentElement) || lines.map((line) => line.textContent).join("").replace(/\s/g, "") !== code[0].textContent.replace(/\s/g, "")) return null;
    const text = lines.map((line) => line.textContent.replace(/\u00a0/g, " ")).join("\n");
    return handleCode(code[0], text);
  }
  function handleList(element, excludedSelectors = [], referenceRoots = null, tocRoots = []) {
    if (element.closest("blockquote")) return null;
    if (element.closest("table")) return null;
    const sidebar = element.closest(".sidebar");
    if (element.closest(".navbox, .authority-control, .side-box, .sister-box, .sistersitebox, .infobox, .hatnote, .mw-panel-toc, .vector-toc, #toc") || sidebar && !isReferencedReadingAside(sidebar, referenceRoots || [], tocRoots)) {
      return null;
    }
    const children = Array.from(element.querySelectorAll("li")).filter((li) => li.closest("ul, ol") === element);
    const generatedCounterMatches = element.tagName === "OL" && !element.hasAttribute("reversed") && (!element.hasAttribute("start") || element.getAttribute("start")?.trim() === "1") && children.every((li) => !li.hasAttribute("value"));
    const items = children.map((li, index) => {
      let exclusions = excludedSelectors;
      const leading = Array.from(li.childNodes).find((node) => node.nodeType !== 8 && (node.nodeType !== 3 || node.textContent?.trim()));
      if (generatedCounterMatches && leading?.nodeType === 1 && /** @type {Element} */
      leading.tagName === "SUP" && leading.textContent?.trim() === String(index + 1) && li.id) {
        const label = leading.textContent.trim();
        const reciprocal = Array.from(li.querySelectorAll('a[role="doc-backlink"][href]')).some((backlink) => {
          const target = getDocumentFragmentTarget(backlink);
          if (!target || li.contains(target)) return false;
          const references = target.matches("a[href]") ? [target] : Array.from(target.querySelectorAll("a[href]"));
          return references.some((reference) => reference.textContent?.trim() === label && getDocumentFragmentTarget(reference) === li);
        });
        if (reciprocal) exclusions = [...excludedSelectors, leading];
      }
      return { html: serializeReadingHtml(li, exclusions, referenceRoots), ...li.id ? { id: li.id } : {} };
    }).filter((item) => item.html.length > 0);
    if (items.length === 0) return null;
    const start = element.tagName === "OL" && !element.hasAttribute("reversed") ? Number.parseInt(element.getAttribute("start") || "", 10) : 1;
    return {
      type: "list",
      ordered: element.tagName === "OL",
      ...Number.isSafeInteger(start) && start !== 1 ? { start } : {},
      items
    };
  }
  function handleTable(element, excludedSelectors = [], referenceRoots = null, sourceCells = /* @__PURE__ */ new Map()) {
    if (element.closest("blockquote")) return null;
    const className = String(element.className || "").toLowerCase();
    if (className.includes("navbox") || className.includes("authority-control")) {
      return null;
    }
    const table = (
      /** @type {HTMLTableElement} */
      element
    );
    const win = element.ownerDocument.defaultView;
    const styles = /* @__PURE__ */ new Map();
    const style = (node) => {
      if (!styles.has(node)) styles.set(node, win ? safeGetComputedStyle(win, sourceCells.get(node) || node) : null);
      return styles.get(node);
    };
    const noLayout = (node, includeCollapsed = true) => {
      for (let current = node; current; current = current.parentElement) {
        const value = style(current);
        if (value?.display === "none" || includeCollapsed && ["TR", "THEAD", "TBODY", "TFOOT"].includes(current.tagName) && value?.visibility === "collapse") return true;
      }
      return false;
    };
    const hiddenContent = (node) => ["hidden", "collapse"].includes(style(node)?.visibility);
    if (noLayout(element)) return null;
    const ownedRows = Array.from(table.rows).filter((row) => !noLayout(row, false));
    const cells = ownedRows.map((row) => noLayout(row) ? [] : Array.from(row.cells).filter((cell) => !noLayout(cell)));
    const color = (node) => (style(node)?.color || "").match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/)?.slice(1).map(Number);
    const defaultColor = color(table);
    const muted = (cell) => {
      const rgb = color(cell);
      return cell.tagName === "TD" && defaultColor && rgb && Math.max(...rgb) - Math.min(...rgb) <= 30 && Math.abs(rgb[0] - defaultColor[0]) >= 30 && rgb[0] > 45 && rgb[0] < 210;
    };
    const grid = ownedRows.map(() => []);
    const physicalRows = ownedRows.map(() => []);
    const remainingRows = [];
    let groupEnd = ownedRows.length;
    for (let index = ownedRows.length - 1; index >= 0; index--) {
      if (ownedRows[index + 1]?.parentElement !== ownedRows[index].parentElement) groupEnd = index + 1;
      remainingRows[index] = groupEnd - index;
    }
    for (const [rowIndex, row] of ownedRows.entries()) {
      let column = 0;
      for (const cell of cells[rowIndex]) {
        const width = cell.colSpan;
        const remaining = remainingRows[rowIndex];
        const height = Math.min(cell.rowSpan || remaining, remaining);
        let free = 0;
        while (free < width) {
          if (grid[rowIndex][column + free]) {
            column += free + 1;
            free = 0;
          } else free++;
        }
        const visible = !hiddenContent(cell);
        const html = visible ? serializeReadingHtml(cell, excludedSelectors, referenceRoots) : "";
        const sourceCell = sourceCells.get(cell) || cell;
        const id2 = visible && sourceCell.id && sourceCell.ownerDocument.getElementById(sourceCell.id) === sourceCell ? sourceCell.id : "";
        const headers = sourceCell.getAttribute("headers");
        const direction2 = sourceCell.closest("td[dir],th[dir],tr[dir],thead[dir],tbody[dir],tfoot[dir]")?.getAttribute("dir")?.toLowerCase();
        const scope = cell.tagName === "TH" ? cell.scope : "";
        physicalRows[rowIndex].push({
          column,
          rowSpan: height,
          colSpan: width,
          header: cell.tagName === "TH",
          ...muted(cell) ? { muted: true } : {},
          ...["ltr", "rtl", "auto"].includes(direction2) ? { direction: direction2 } : {},
          ...["row", "col", "rowgroup", "colgroup"].includes(scope) ? { scope } : {},
          ...id2 ? { id: id2 } : {},
          ...headers !== null ? { headerIds: headers.split(/[\t\n\f\r ]+/).filter(Boolean) } : {}
        });
        let repeated = html;
        if (width * height > 1 && html) {
          const template = element.ownerDocument.createElement("template");
          template.innerHTML = html;
          for (const target of Array.from(template.content.querySelectorAll("[id], [name]"))) {
            target.removeAttribute("id");
            target.removeAttribute("name");
          }
          repeated = template.innerHTML;
        }
        for (let down = 0; down < height; down++) {
          for (let across = 0; across < width; across++) {
            grid[rowIndex + down][column + across] = { html: down || across ? repeated : html, visible };
          }
        }
        column += width;
      }
    }
    const columns = grid.reduce((width, row) => Math.max(width, row.length), 0);
    if (!columns) return null;
    const visibleRows = ownedRows.map((row, index) => ({ row, index })).filter(({ row, index }) => !noLayout(row) && (grid[index].some((cell) => cell.visible) || !row.cells.length && !hiddenContent(row)));
    if (!visibleRows.length) return null;
    const firstCells = cells[visibleRows[0].index];
    const hasHeaders = firstCells.length > 0 && firstCells.every((cell) => cell.tagName === "TH");
    const rows = visibleRows.map(({ index }) => Array.from({ length: columns }, (_, column) => grid[index][column]?.html || ""));
    if (columns === 1 && rows.every((row) => !row[0])) return null;
    const layoutRows = visibleRows.map(({ row, index }, visibleIndex) => ({
      group: row.parentElement?.tagName === "THEAD" ? "head" : row.parentElement?.tagName === "TFOOT" ? "foot" : "body",
      ...visibleIndex === 0 || visibleRows[visibleIndex - 1].row.parentElement !== row.parentElement ? { groupStart: true } : {},
      cells: physicalRows[index].map((cell) => ({
        ...cell,
        rowSpan: visibleRows.filter((entry) => entry.index >= index && entry.index < index + cell.rowSpan).length
      }))
    }));
    const headingIds = new Set(layoutRows.flatMap((row) => row.cells.filter((cell) => cell.header && cell.id).map((cell) => cell.id)));
    for (const row of layoutRows) for (const cell of row.cells) {
      if (cell.headerIds) cell.headerIds = [...new Set(cell.headerIds.filter((id2) => headingIds.has(id2) && id2 !== cell.id))];
    }
    const columnGroups = [];
    let unassignedColumns = columns;
    const groups = (
      /** @type {HTMLTableColElement[]} */
      Array.from(table.children).filter((child) => child.tagName === "COLGROUP")
    );
    for (const group of groups) {
      if (!unassignedColumns) break;
      const cols = (
        /** @type {HTMLTableColElement[]} */
        Array.from(group.children).filter((child) => child.tagName === "COL")
      );
      const span = cols.length ? cols.reduce((count, col) => count + col.span, 0) : group.span;
      const assigned = Math.min(span, unassignedColumns);
      columnGroups.push(assigned);
      unassignedColumns -= assigned;
    }
    const sourceTable = sourceCells.get(table) || table;
    const id = sourceTable.id && sourceTable.ownerDocument.getElementById(sourceTable.id) === sourceTable ? sourceTable.id : "";
    const directionOwner = sourceTable.closest('[dir="ltr" i],[dir="rtl" i],[dir="auto" i]');
    const direction = directionOwner && !directionOwner.matches("html,body") ? directionOwner.getAttribute("dir").toLowerCase() : null;
    return {
      type: "table",
      cellFormat: "html",
      hasHeaders,
      layoutRows,
      ...id ? { id } : {},
      ...direction ? { direction } : {},
      ...columnGroups.length ? { columnGroups } : {},
      ...hasHeaders ? { headers: rows[0] } : {},
      rows: hasHeaders ? rows.slice(1) : rows
    };
  }
  function handleDiv(element, state, constants) {
    const preserveRoot = state.explicitFlowRoots?.has(element) === true;
    if (element.closest("blockquote")) return null;
    const table = element.closest("table");
    if (table && !isLayoutTable(table) && isReadingOwned(table, state.referenceRoots)) return null;
    const figure = element.closest("figure");
    if (figure && !element.closest("figcaption") && hasFigureBodyText(figure)) {
      const clone = cloneFigureText(element);
      const text2 = clone.textContent?.trim();
      if (!text2) return null;
      const original = getOriginalTextIfTranslated(element);
      const media = !original && !clone.querySelector("a[href]") && getEmbeddedMediaItems(figure, text2)[0];
      if (media) return media;
      const html = original ? encodeOriginalText(element, original) : serializeReadingHtml(clone, state.selectionExclusions, state.referenceRoots, preserveRoot);
      return html ? { type: "paragraph", text: html, html } : null;
    }
    const text = (element.textContent || "").trim();
    if (element === state.standfirstElement) return null;
    const readingOwned = isReadingOwned(element, state.referenceRoots);
    if (!text || !readingOwned && text.length < 10) return null;
    const className = semanticClassNames(element);
    const id = (element.id || "").toLowerCase();
    if (/(?:^|[\s_-])(?:nav|button|icon|menu|sidebar|widget|modal|popup|tooltip)(?:$|[\s_-])/.test(`${className} ${id}`)) {
      return null;
    }
    if (className.includes("jw-") || className.includes("video-player") || className.includes("player") || className.includes("shortcuts") || id.includes("video") || id.includes("player")) {
      return null;
    }
    const lowerText = text.toLowerCase();
    if (/^(?:volume|shortcut|caption|fullscreen|mute|unmute|play|pause)$/i.test(text) || /^\d+\s+of\s+\d+\s+(?:minute|second|hour)s?$/i.test(text)) {
      return null;
    }
    if (element.querySelector("input, select, textarea") || !readingOwned && element.querySelector('button, a[role="button"]')) {
      return null;
    }
    if (!readingOwned && isNavigationParagraph(text, constants.NAV_PATTERNS_STARTS_WITH || [], constants.PAYWALL_PATTERNS || [])) {
      return null;
    }
    const sentences = text.split(/[.!?]+/).filter((s) => s.trim().length > 15);
    if (!readingOwned && sentences.length < 1) return null;
    if (!readingOwned && lowerText.startsWith("by ") && text.length < 150) return null;
    if (!readingOwned && lowerText.startsWith("edited by") && text.length < 150) return null;
    if (!readingOwned && /^\d+\s+words?$/i.test(text)) return null;
    if (!readingOwned && /^\d+\s+min(utes?)?\s+read$/i.test(text)) return null;
    if (!readingOwned && lowerText.includes("newsletter") && lowerText.includes("subscribe")) {
      return null;
    }
    if (!readingOwned && (lowerText.includes("create an account to read") || lowerText.includes("member-only story") || lowerText.includes("sign up to read") || lowerText.includes("subscribe to read") || lowerText.includes("to read the full story") || lowerText.includes("sign up") && lowerText.includes("read") || lowerText.includes("subscribe") && lowerText.includes("read"))) {
      return null;
    }
    if (!readingOwned && lowerText.includes("donate") && (lowerText.includes("support") || lowerText.includes("mission"))) {
      return null;
    }
    if (!readingOwned && (lowerText.includes("advertisement") || lowerText.includes("advertising") || lowerText.includes("scroll to continue") || lowerText.includes("continue reading"))) {
      return null;
    }
    if (!readingOwned && (lowerText.includes("reporting by") || lowerText.includes("reported by")) && (lowerText.includes("editing by") || lowerText.includes("edited by"))) {
      return null;
    }
    if (!readingOwned && (lowerText.includes("item ") && lowerText.includes(" of ") && /\d+ of \d+/.test(text) || lowerText.includes("reuters/") || lowerText.includes("associated press") || lowerText.includes("photo by") || lowerText.includes("caption:"))) {
      return null;
    }
    const originalText = getOriginalTextIfTranslated(element);
    let finalText = originalText ? encodeOriginalText(element, originalText) : serializeReadingHtml(element, state.selectionExclusions, state.referenceRoots, preserveRoot);
    if (preserveRoot && !finalText) return null;
    if (element.tagName === "DT") finalText = `<strong>${finalText}</strong>`;
    return {
      type: "paragraph",
      text: finalText,
      html: finalText,
      ...element.id ? { id: element.id } : {}
    };
  }

  // scripts/extraction/extractor/selectors.js
  function selectorValues(value) {
    return (Array.isArray(value) ? value : [value]).filter((item) => typeof item === "string" && item.trim());
  }
  function matchableSelector(doc, selector2) {
    let syntaxError;
    try {
      if (doc.querySelector(selector2)) return selector2;
    } catch (error) {
      if (error?.name !== "SyntaxError") throw error;
      syntaxError = error;
    }
    const corrected = selector2.replace(
      /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\\.|\.([\w-]+(?::[\w-]+)+)/g,
      (token, name) => name && doc.getElementsByClassName(name).length ? `[class~="${name}"]` : token
    );
    if (corrected !== selector2) {
      try {
        if (doc.querySelector(corrected)) return corrected;
      } catch (error) {
        if (error?.name !== "SyntaxError") throw error;
      }
    }
    if (syntaxError) throw syntaxError;
    return selector2;
  }
  function resolveContentSelection(doc, selectors) {
    const normalized = { ...selectors };
    try {
      for (const name of ["articleContainer", "content", "title", "subtitle", "heroImage", "toc", "exclude"]) {
        normalized[name] = selectorValues(selectors[name]).map((selector2) => matchableSelector(doc, selector2));
      }
    } catch (error) {
      if (error?.name === "SyntaxError") return { matched: false, containers: [], roots: [], elements: [], exclusions: [], tocRoots: [] };
      throw error;
    }
    selectors = normalized;
    const containers = selectorValues(selectors.articleContainer).flatMap((selector2) => Array.from(doc.querySelectorAll(selector2)));
    if (selectorValues(selectors.articleContainer).length && !containers.length) {
      return { matched: false, containers: [], roots: [], elements: [], exclusions: [], tocRoots: [] };
    }
    const scopes = containers.length ? containers : [doc];
    const queries = selectorValues(selectors.content);
    const roots = /* @__PURE__ */ new Set();
    for (const scope of scopes) {
      if (!queries.length && scope.nodeType === 1) roots.add(scope);
      for (const selector2 of queries) {
        if (scope.nodeType === 1 && scope.matches(selector2)) roots.add(scope);
        for (const node of Array.from(scope.querySelectorAll(selector2))) roots.add(node);
      }
    }
    const rootsList = [...roots];
    const editorialContainers = containers.filter(isEditorialOwner);
    const hasBodyWrapper = rootsList.some((root) => root.matches("div,section,article") && root.querySelector("p,blockquote,pre,table,ul,ol"));
    const exclusions = [...new Set(selectorValues(selectors.exclude).flatMap((selector2) => Array.from(doc.querySelectorAll(selector2))))].filter((node) => {
      if (containers.some((container) => node.contains(container))) return false;
      if (node.matches("blockquote") && /(?:^|[-_\s])pull[-_]?quote(?:$|[-_\s])/i.test(node.className) && rootsList.some((root) => root.contains(node)) && !node.closest(INTERFACE_REGIONS + ",aside,form,[inert],[hidden]") && !node.querySelector("iframe,button,input,form") && node.textContent.trim().length >= 36) return false;
      return !(hasBodyWrapper && !node.closest(INTERFACE_REGIONS) && editorialContainers.some((container) => container.contains(node)) && rootsList.every((root) => node !== root && node.contains(root)));
    });
    const elements = /* @__PURE__ */ new Set();
    for (const root of roots) {
      if (root.matches(CANDIDATE_SELECTOR)) elements.add(root);
      for (const node of Array.from(root.querySelectorAll(CANDIDATE_SELECTOR))) elements.add(node);
    }
    const tocRoots = selectorValues(selectors.toc).flatMap((selector2) => containers.flatMap((container) => [...container.querySelectorAll(selector2)])).filter((node) => !isSelectedContentExcluded(node, exclusions));
    return { matched: roots.size > 0, containers: [...new Set(containers)], roots: rootsList, elements: [...elements], exclusions, tocRoots, selectors };
  }
  function isSelectedContentExcluded(element, exclusions) {
    return exclusions.some((node) => {
      if (!node.contains(element)) return false;
      if (node === element && node.matches("blockquote.twitter-tweet") && node.textContent?.trim()) return false;
      return true;
    });
  }
  function findSelectedTextElement(doc, value, exclusions = []) {
    for (const selector2 of selectorValues(value)) {
      const node = doc.querySelector(selector2);
      if (node && readArticleMetadataText(node, exclusions)) return node;
    }
    return null;
  }

  // scripts/extraction/extractor/fallbacks.js
  function findSocialReadingRoot(baseUrl, doc) {
    let hostname;
    try {
      hostname = new URL(baseUrl).hostname.toLowerCase();
    } catch {
      return null;
    }
    if (!["x.com", "twitter.com"].some((domain) => hostname === domain || hostname.endsWith(`.${domain}`))) return null;
    const readView = doc.querySelector('div[data-testid="twitterArticleReadView"]');
    if (readView) return readView;
    const article = doc.querySelector('article[data-testid="tweet"]');
    return article?.querySelector('div[data-testid="tweetText"]') || article;
  }
  function findFallbackReadingRoots(win, doc, constants, attempted = []) {
    const seen = new Set(attempted);
    const roots = [];
    const excluded2 = (element) => isExcluded(win, element, constants, isSemanticReadingScope(element) ? [element] : []);
    const admit = (element) => {
      if (!element || seen.has(element) || excluded2(element) || isWidget(win, element)) return;
      seen.add(element);
      roots.push(element);
    };
    for (const element of Array.from(doc.querySelectorAll('article,main,[role~="article"],[role~="main"],[itemprop~="articleBody"]'))) admit(element);
    let best = null;
    let bestParagraphs = 0;
    let bestLength = 0;
    for (const element of Array.from(doc.querySelectorAll("div, section, article, main"))) {
      if (seen.has(element) || excluded2(element) || isWidget(win, element)) continue;
      const paragraphs = element.querySelectorAll("p").length;
      const length = element.textContent?.length || 0;
      if (paragraphs > bestParagraphs || paragraphs === bestParagraphs && length > bestLength) {
        best = element;
        bestParagraphs = paragraphs;
        bestLength = length;
      }
    }
    if (bestParagraphs >= 3) admit(best);
    admit(doc.body);
    return roots;
  }

  // scripts/extraction/extractor/index.js
  async function runExtraction(baseUrl, enableDebugInfo = false, selectors = null) {
    const extractionDeadline = Date.now() + CONFIG.EXTRACTION_AUTOMATIC_TIMEOUT;
    const win = window;
    const doc = document;
    const requestedUrl = baseUrl || win.location.href;
    const requireRequestedPage = (message = "The page changed during extraction.") => {
      if (!isSameReadingPage(requestedUrl, win.location.href)) throw new Error(message);
    };
    requireRequestedPage("The page changed before extraction started.");
    const debugInfo = enableDebugInfo ? createDebugInfo() : null;
    try {
      let ready = true;
      try {
        ready = await waitForContentLoad(doc, { layoutOnly: !!selectors });
      } catch {
        if (debugInfo) debugInfo.waitForContentFailed = true;
      }
      requireRequestedPage();
      if (ready === false) {
        return {
          title: doc.title || "",
          author: "",
          publishDate: "",
          content: [],
          ...selectors ? { selectorMatched: false } : {},
          debugInfo
        };
      }
      const constants = {
        EXCLUDED_CLASSES: CONSTANTS.EXCLUDED_CLASSES,
        PAYWALL_CLASSES: CONSTANTS.PAYWALL_CLASSES,
        NAV_PATTERNS_CONTAINS: CONSTANTS.NAVIGATION_PATTERNS_CONTAINS,
        NAV_PATTERNS_STARTS_WITH: CONSTANTS.NAVIGATION_PATTERNS_STARTS_WITH,
        COURSE_AD_PATTERNS: CONSTANTS.COURSE_AD_PATTERNS,
        PAYWALL_PATTERNS: CONSTANTS.PAYWALL_PATTERNS,
        LOGO_PATTERNS: CONSTANTS.LOGO_PATTERNS
      };
      let titleElement = findArticleTitleElement(doc);
      let selectedTitleElement = null;
      const metadata = extractMetadata(doc, baseUrl, titleElement);
      const selection = selectors ? resolveContentSelection(doc, selectors) : null;
      if (selection?.selectors) selectors = selection.selectors;
      const editorialScopes = selection?.containers.filter(isEditorialOwner) || [];
      const editorialScope = editorialScopes.length === 1 ? editorialScopes[0] : null;
      let selectorRecovered = false;
      if (selectors) {
        if (!selection.matched && !editorialScope) return { ...metadata, content: [], selectorMatched: false, debugInfo };
        const selectedTitle = findSelectedTextElement(doc, selectors.title, selection.exclusions);
        selectorRecovered = !selection.matched && !!selectedTitle && editorialScope?.contains(selectedTitle) === true;
        if (!selection.matched && !selectorRecovered) return { ...metadata, content: [], selectorMatched: false, debugInfo };
        if (selectedTitle) {
          const subtitle = findSelectedTextElement(doc, selectors.subtitle, selection.exclusions);
          const titleExclusions = subtitle && subtitle !== selectedTitle && selectedTitle.contains(subtitle) ? [...selection.exclusions, subtitle] : selection.exclusions;
          metadata.title = readArticleMetadataText(selectedTitle, titleExclusions) || readArticleMetadataText(selectedTitle, selection.exclusions);
          const heading = selectedTitle.closest("h1,h2,h3,h4,h5,h6");
          const headingTitle = heading ? readArticleMetadataText(heading, selection.exclusions) : "";
          titleElement = heading && normalizeHeadingForDedup(headingTitle) === normalizeHeadingForDedup(metadata.title) ? heading : selectedTitle;
          selectedTitleElement = titleElement;
        }
      }
      if (selectors?.author) metadata.author = resolveVisibleByline(doc, titleElement, selectors.author, metadata.author);
      const mainTitleText = normalizeHeadingForDedup(metadata.title);
      const masthead = findRepeatedMastheadMetadata(titleElement, metadata);
      const socialRoot = selectors ? null : findSocialReadingRoot(baseUrl, doc);
      const separatedBody = selection || socialRoot ? null : findSeparatedArticleBody(titleElement, win);
      const primaryRoot = (selectorRecovered ? editorialScope : selection?.roots[0]) || socialRoot || separatedBody?.article || findDiscussionRoot(doc) || findMainContent(win, doc, (el) => isExcluded(win, el, constants, isSemanticReadingScope(el) || isNewsletterEdition(el) ? [el] : []));
      const recoverDeferredFigureImages = createDeferredFigureImageRecovery(win, extractionDeadline);
      const extractReadingRoots = async (bodyRoots) => {
        const mainContent = bodyRoots[0];
        const bodyTitle = readLeadingDeclaredTitle(mainContent, titleElement, mainTitleText, selection?.exclusions);
        const selectedHeroes = selectorValues(selectors?.heroImage).flatMap((selector2) => Array.from(doc.querySelectorAll(selector2)));
        const media = discoverReadingMedia(bodyRoots, selectedHeroes);
        let selectedSubtitle = selectorValues(selectors?.subtitle).flatMap((selector2) => Array.from(doc.querySelectorAll(selector2))).find((element) => element !== selectedTitleElement && !isSelectedContentExcluded(element, selection.exclusions));
        if (!selectedSubtitle && selectorValues(selectors?.subtitle).length) {
          const header = titleElement?.closest("header");
          const leads = header?.querySelectorAll('p:is(.strapline,.subtitle,.standfirst,.dek,[itemprop~="alternativeHeadline"])');
          if (leads?.length === 1 && !leads[0].closest('aside,nav,form,[hidden],[aria-hidden="true"]') && !isSelectedContentExcluded(leads[0], selection.exclusions)) selectedSubtitle = leads[0];
        }
        const standfirst = selection ? { element: selectedSubtitle || null, text: selectedSubtitle ? readArticleMetadataText(selectedSubtitle) : null } : extractStandfirst(mainContent, titleElement);
        const readingRoots = [.../* @__PURE__ */ new Set([...bodyRoots, ...media.roots, ...standfirst.element ? [standfirst.element] : []])];
        const recommendationRegions = bodyRoots.flatMap(findRecommendationRegions);
        const sourceContents = bodyRoots.flatMap((root) => findSourceContents(root, bodyRoots));
        const publisherIgnores = bodyRoots.flatMap((root) => Array.from(root.querySelectorAll(".instapaper_body .instapaper_ignore")));
        const fragmentControls = bodyRoots.flatMap((root) => Array.from(root.querySelectorAll('a[href*="#"]')).filter(isPublisherLinkAction));
        const interfaceRegions = bodyRoots.flatMap(findPublisherFormRegions).concat(
          bodyRoots.flatMap(findPublisherAccessoryRegions),
          bodyRoots.flatMap(findReplicatedCarouselSlides),
          findEditorialRepetitions(readingRoots, selection?.exclusions, selectors?.publishDate || metadata.publishDate),
          recommendationRegions,
          sourceContents,
          publisherIgnores,
          fragmentControls,
          masthead.elements
        );
        const explicitFlowRoots = selection ? collectExplicitFlowRoots(bodyRoots) : void 0;
        const state = {
          processedImages: /* @__PURE__ */ new Set(),
          addedHeadings: /* @__PURE__ */ new Set(),
          mainTitleText,
          titleElement,
          selectedTitleElement: bodyTitle || selectedTitleElement,
          standfirstElement: standfirst.element,
          standfirstText: standfirst.text,
          content: [],
          selectionExclusions: [...selection?.exclusions || [], ...interfaceRegions],
          explicitFlowRoots,
          referenceRoots: readingRoots,
          tocRoots: [...selection?.tocRoots || [], ...sourceContents],
          featuredMediaRoots: media.featuredRoots,
          selectedIllustrations: media.selectedIllustrations,
          extractionDeadline,
          debugInfo
        };
        const allElements = [.../* @__PURE__ */ new Set([
          ...readingRoots.flatMap((root) => collectCandidateElements(root)),
          ...explicitFlowRoots || [],
          ...standfirst.element ? [standfirst.element] : []
        ])].filter((element) => (!selection || !isSelectedContentExcluded(element, selection.exclusions)) && !isSourceExcluded(element, interfaceRegions));
        const filteredElements = filterCandidateElements(win, allElements, constants, debugInfo, readingRoots, state.tocRoots, media.selectedIllustrations);
        if (selectedSubtitle && selectedSubtitle.matches("p,div,span") && !filteredElements.includes(selectedSubtitle) && !selectedSubtitle.closest('nav,footer,aside,form,dialog,button,[hidden],[aria-hidden="true"]') && (selectedSubtitle.closest("header")?.contains(titleElement) || titleElement?.nextElementSibling === selectedSubtitle) && !selectedSubtitle.querySelector("a,button,form,img,video") && readArticleMetadataText(selectedSubtitle, state.selectionExclusions)) filteredElements.push(selectedSubtitle);
        const sortedElements = sortElementsInDomOrder(filteredElements);
        if (debugInfo) {
          debugInfo.foundElements = allElements.length;
          debugInfo.filteredElements = filteredElements.length;
        }
        const { graphics, loadingOverlays } = await captureReadingGraphics(win, sortedElements, state, constants);
        state.readingGraphics = graphics;
        requireRequestedPage();
        for (const [figure, image] of await recoverDeferredFigureImages(sortedElements)) state.readingGraphics.set(figure, image);
        requireRequestedPage();
        const overlayRegions = [...loadingOverlays];
        state.selectionExclusions.push(...overlayRegions);
        const readingElements = overlayRegions.length ? sortedElements.filter((element) => !isSourceExcluded(element, overlayRegions)) : sortedElements;
        const content2 = omitRepeatedCover(parseElements(win, readingElements, state, constants, baseUrl), baseUrl);
        const background = readSelectedBackground(win, selectedHeroes, state.selectionExclusions);
        if (background && !content2.some((item) => item.type === "image" && matchesMetadataImage(item.src, background.src, baseUrl))) {
          content2.unshift(background);
        }
        const hasReadingContent2 = content2.some((item) => !["heading", "separator"].includes(item.type));
        if (hasReadingContent2 && !selection) {
          const metadataImage = extractMetadataImage(doc, baseUrl, constants.LOGO_PATTERNS);
          const images = content2.filter((item) => item.type === "image");
          if (metadataImage && !images.some((image) => matchesMetadataImage(image.src, metadataImage.src, baseUrl))) {
            const lead = findMetadataLeadImage(win, titleElement, mainContent, metadataImage, constants.LOGO_PATTERNS);
            const image = lead && !isSourceExcluded(lead, state.selectionExclusions) ? createImageItem(win, lead, state, constants, baseUrl) : null;
            if (image) {
              const caption = getImageCaption(lead, state.captionOwners, state.selectionExclusions);
              content2.unshift({ ...image, caption, isFeatured: true });
            } else if (!images.length && !hasSourceReadingMedia(readingRoots, constants.LOGO_PATTERNS)) {
              content2.unshift({ type: "image", ...metadataImage, isFeatured: true });
            }
          }
        }
        const language = getDocumentLanguageTag(mainContent.closest("[lang]")?.getAttribute("lang"));
        return { content: content2, hasReadingContent: hasReadingContent2, bodyTitle, language };
      };
      const abstractRoot = !selection && findAttachedAbstract(primaryRoot, titleElement);
      const primaryRoots = selection?.matched ? selection.roots : separatedBody ? [.../* @__PURE__ */ new Set([primaryRoot, separatedBody.proseRoot, separatedBody.headlineArticle])] : [primaryRoot];
      if (abstractRoot && !primaryRoots.some((root) => root.contains(abstractRoot))) primaryRoots.push(abstractRoot);
      let attempt = primaryRoot ? await extractReadingRoots(primaryRoots) : null;
      if (selectorRecovered && !attempt?.content.some(hasArticleBodyContent)) attempt = null;
      if (selection?.roots.length && selection.roots.every((root) => !isSelectedContentExcluded(root, selection.exclusions) && isMediaOnlySelectionRoot(root))) {
        if (editorialScope && !selection.roots.includes(editorialScope)) {
          const wider = await extractReadingRoots(editorialScopes);
          if (wider.content.some(hasArticleBodyContent)) {
            attempt = wider;
            selectorRecovered = true;
          }
        }
      }
      if (!selection && !attempt?.hasReadingContent && !isEditorialOwner(primaryRoot)) {
        for (const root of findFallbackReadingRoots(win, doc, constants, primaryRoot ? [primaryRoot] : [])) {
          const alternative = await extractReadingRoots([root]);
          if (alternative.hasReadingContent) {
            attempt = alternative;
            break;
          }
          if (!attempt?.content.length) attempt = alternative;
        }
      }
      requireRequestedPage();
      const content = attempt?.hasReadingContent ? attempt.content : [];
      if (!titleElement && content.length > 1) {
        const mastheadText = readPrintedMasthead(content[0], metadata);
        if (mastheadText && !selectors?.title && !selectors?.author) {
          Object.assign(metadata, mastheadText);
          content.shift();
        }
      }
      trimPageFurniture(content, metadata.author);
      const emittedHeadingIds = new Set(content.filter((item) => item.type === "heading").flatMap((item) => [item.id, ...item.sourceFragmentIds || []]));
      const titleFragmentIds = content.length && metadata.title ? [...new Set(
        [titleElement, attempt?.bodyTitle].flatMap((element) => readTitleFragmentIds(element, mainTitleText, selection?.exclusions))
      )].filter((id) => !emittedHeadingIds.has(id)) : [];
      if (debugInfo) {
        const contentTypes = {};
        for (const item of content) {
          contentTypes[item.type] = (contentTypes[item.type] || 0) + 1;
        }
        debugInfo.contentTypes = contentTypes;
      }
      return {
        title: metadata.title,
        ...titleFragmentIds.length ? { titleFragmentIds } : {},
        author: metadata.author,
        ...masthead.authorUrl ? { authorUrl: masthead.authorUrl } : {},
        publishDate: metadata.publishDate,
        detectedLanguage: attempt?.language === "und" ? void 0 : attempt?.language,
        ...selection ? { selectorMatched: content.length > 0 } : {},
        ...selectorRecovered && content.length ? { selectorRecovered: true } : {},
        content,
        debugInfo
      };
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error));
      return {
        title: doc.title || "",
        author: "",
        publishDate: "",
        content: [],
        debugInfo,
        error: err.message,
        errorStack: err.stack
      };
    }
  }
  function hasArticleBodyContent(item) {
    return !item.isFeatured && !item.isStandfirst && !["heading", "separator", "subtitle", "image"].includes(item.type);
  }
  function isMediaOnlySelectionRoot(root) {
    const media = "figure,figcaption,picture,img,video,audio,iframe,svg,canvas";
    if (root.matches(media)) return true;
    if (!root.querySelector(media)) return false;
    const copy = root.cloneNode(true);
    if (!(copy instanceof root.ownerDocument.defaultView.Element)) return false;
    for (const child of copy.querySelectorAll(media)) child.remove();
    return !copy.textContent?.trim();
  }
  function readLeadingDeclaredTitle(root, outerTitle, titleText, exclusions) {
    if (!root || !outerTitle || !titleText || root.contains(outerTitle)) return null;
    for (let owner = root; owner?.matches("article,main,section,div,header"); owner = owner.firstElementChild) {
      const heading = owner.firstElementChild;
      if (!heading) break;
      for (let node = owner.firstChild; node && node !== heading; node = node.nextSibling) {
        if (node.nodeType === 3 && node.textContent?.trim()) return null;
      }
      if (!heading.matches("h1,h2,h3,h4,h5,h6")) continue;
      return heading.matches('[itemprop~="headline"],[data-type="document-title"]') && normalizeHeadingForDedup(readArticleMetadataText(heading, exclusions)) === titleText ? heading : null;
    }
    return null;
  }
  function readTitleFragmentIds(element, titleText, exclusions) {
    if (!element || isSourceExcluded(element, exclusions)) return [];
    const heading = element.closest("h1");
    if (heading && heading !== element && normalizeHeadingForDedup(readArticleMetadataText(heading)) === titleText) element = heading;
    return readSourceFragmentIds(element, exclusions);
  }
  function readSelectedBackground(win, heroes, exclusions) {
    if (heroes.length !== 1) return null;
    const owner = heroes[0];
    if (!owner.matches('[role="img"][aria-label]') || owner.querySelector("img,video,canvas,svg,p,button") || owner.closest('nav,aside,form,footer,dialog,[hidden],[aria-hidden="true"]') || isSourceExcluded(owner, exclusions)) return null;
    for (const node of [owner, ...owner.children]) {
      const style = win.getComputedStyle(node);
      const rect = node.getBoundingClientRect();
      if (rect.width < 160 || rect.height < 80 || style.visibility !== "visible" || isSourceExcluded(node, exclusions)) continue;
      const url = /^url\(["']?(https?:\/\/[^"']+?)["']?\)$/.exec(style.backgroundImage)?.[1];
      if (url) return { type: "image", isFeatured: true, src: url, alt: owner.getAttribute("aria-label"), caption: "" };
    }
    return null;
  }
  function omitRepeatedCover(content, baseUrl) {
    const coverIndex = content.findIndex((item) => item.type === "image" && item.isFeatured);
    if (coverIndex < 0) return content;
    const cover = content[coverIndex];
    if (!cover.src || cover.id || cover.isGraphic || cover.sourceFragmentIds?.length) return content;
    if (content.some((item) => item !== cover && item.type === "image" && item.isFeatured)) return content;
    const original = (url) => url.replace(/-\d{2,5}x\d{2,5}(?=\.(?:png|jpe?g|webp|avif)(?:[?#]|$))/i, "");
    const crop = original(cover.src);
    const full = crop.replace(/[-_]featured(?=\.(?:png|jpe?g|webp|avif)(?:[?#]|$))/i, "");
    const label = (value) => (value || "").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
    const next = content[coverIndex + 1];
    const credit = next?.type === "paragraph" && !next.id && !next.sourceFragmentIds?.length && !/<(a|img)\b/i.test(next.html || next.text) ? label(next.html || next.text) : "";
    const repeatsCredit = (item) => credit && item.caption && item.caption.split(/<br\s*\/?>/i).some((line) => label(line) === credit);
    const body = content.find((item, index) => index > coverIndex && item.type === "image" && !item.isFeatured && !item.isGraphic && item.src && (matchesMetadataImage(item.src, cover.src, baseUrl) || cover.alt && item.alt === cover.alt && matchesMetadataImage(original(item.src), crop, baseUrl) || full !== crop && repeatsCredit(item) && matchesMetadataImage(original(item.src), full, baseUrl)));
    if (!body) return content;
    if (cover.caption && (label(cover.caption) !== label(body.caption) || /<(a|img)\b/i.test(cover.caption))) return content;
    const repeatedCaption = repeatsCredit(body);
    return content.filter((item) => item !== cover && !(repeatedCaption && item === next));
  }
  function trimPageFurniture(content, author) {
    const removable = (item) => item && !item.id && !item.sourceFragmentIds?.length;
    const first = content[0];
    if (content.length > 1 && first?.type === "table" && !first.hasHeaders && removable(first)) {
      const cells = (first.rows || []).flat().filter((value) => typeof value !== "string" || value.trim());
      if (cells.length === 1 && typeof cells[0] === "string" && (cells[0].match(/<a\b[^>]*href="#[^"]+"/gi) || []).length >= 3 && !cells[0].replace(/<a\b[^>]*>[\s\S]*?<\/a>|<[^>]*>|&nbsp;|[\s|·,]/gi, "")) content.shift();
    }
    while (content.length > 1 && removable(content[0]) && content[0].type === "separator") content.shift();
    while (content.length > 1 && removable(content.at(-1))) {
      const last = content.at(-1);
      if (last.type === "separator" || isPressContact(last, author)) {
        content.pop();
        continue;
      }
      if (last.type !== "paragraph" || content.at(-2)?.type !== "separator") break;
      const html = last.html || "";
      const backlinks = (html.match(/<a\b/gi) || []).length >= 5 && /^(?:pages (?:linking|that (?:link|refer)) to (?:this page|here)|backlinks):?$/i.test(
        html.replace(/<a\b[^>]*>[\s\S]*?<\/a>|<[^>]*>|&nbsp;|[|·,]/gi, "").trim()
      );
      const emptyCredit = html.length < 200 && /^(?:transcribed|edited|revised) by\s*<br\s*\/?>\s*(?:revised|updated)\s+/i.test(html.replace(/^<font\b[^>]*>/i, "").trim());
      if (!backlinks && !emptyCredit) break;
      content.pop();
    }
  }
  return __toCommonJS(extractor_entry_exports);
})();

return clipaibleArticleExtractor.runExtraction(baseUrl, enableDebugInfo, selectors);
}
