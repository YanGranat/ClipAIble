// @ts-check

// Keep the live document and the HTML supplied for analysis on the same rules.
const editors = [
  ['contenteditable', ''], ['contenteditable', 'true'], ['contenteditable', 'plaintext-only'],
  ['role', 'textbox'], ['role', 'searchbox']
];
const staticFields = [
  ['readonly'], ['disabled'], ['contenteditable', 'false'],
  ['aria-readonly', 'true'], ['aria-disabled', 'true']
];

function selector([key, value]) {
  if (value === undefined) return '[' + key + ']';
  return '[' + key + (key === 'role' ? '~=' : '=') + '"' + value + '" i]';
}

export const ACTIVE_EDITOR_SELECTOR = ':is(' + editors.map(selector).join(',') +
  '):not(' + staticFields.map(selector).join(',') + ')';

/** @param {Map<string, string>} attributes */
export function isActiveEditor(attributes) {
  const matches = ([key, value]) => {
    if (value === undefined) return attributes.has(key);
    const actual = attributes.get(key)?.toLowerCase();
    return key === 'role' ? actual?.split(/\s+/).includes(value) : actual === value;
  };
  return editors.some(matches) && !staticFields.some(matches);
}
