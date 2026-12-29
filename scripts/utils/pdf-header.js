// @ts-check

// Readers accept bytes in front of the header (mail and server scripts add blank lines or a BOM).
const HEADER_SEARCH_BYTES = 1024;

/** @param {ArrayBuffer} data */
export function hasPdfHeader(data) {
  const start = new Uint8Array(data, 0, Math.min(HEADER_SEARCH_BYTES, data.byteLength));
  return String.fromCharCode(...start).includes('%PDF');
}
