// @ts-check

import { tSync } from '../locales.js';
import { getUILanguageCached } from '../utils/ui-language.js';

/** @param {import('../types.js').AIRequestOptions} options */
export async function checkResponseOwner({ signal, checkCancelled }) {
  await checkCancelled?.();
  signal?.throwIfAborted();
}

export async function createProviderResponseError(code, translationKey) {
  const message = tSync(translationKey, await getUILanguageCached());
  return Object.assign(new Error(message), { code, translationKey, translationParams: {}, retryable: false });
}

/** Decode an HTTP JSON envelope and preserve cancellation across the asynchronous browser read. */
export async function readProviderJson(response, options) {
  let envelope;
  try { envelope = await response.json(); }
  catch {
    await checkResponseOwner(options);
    throw await createProviderResponseError('parse_error', 'errorFailedToParseResponse');
  }
  await checkResponseOwner(options);
  return envelope;
}

/** @param {string} text @param {(value: string) => string} [prepare] */
export async function parseStructuredProviderText(text, prepare = value => value) {
  try { return JSON.parse(text); }
  catch { /* Some providers return a complete Markdown code block around the JSON. */ }
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  try { return JSON.parse(prepare(fenced?.[1].trim() ?? text)); }
  catch { throw await createProviderResponseError('parse_error', 'errorInvalidJsonResponse'); }
}
