// @ts-check

/** A section fragment refers to the same reading page. A hash route owns another page. */
export function isSameReadingPage(first, second) {
  const normalize = value => {
    const url = new URL(value);
    if (!/^#!?\//.test(url.hash)) url.hash = '';
    return url.href;
  };
  return normalize(first) === normalize(second);
}
