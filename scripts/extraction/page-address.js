// @ts-check

/** A slash-prefixed hash can select a route rather than a scroll location. */
export function hasReadingRoute(url) {
  return /^#!?\//.test(url.hash);
}

/** A section fragment refers to the same reading page. A hash route owns another page. */
export function isSameReadingPage(first, second) {
  const normalize = value => {
    const url = new URL(value);
    if (!hasReadingRoute(url)) url.hash = '';
    return url.href;
  };
  return normalize(first) === normalize(second);
}
