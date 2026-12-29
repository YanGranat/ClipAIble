import { tSync } from '../locales.js';

const QUOTA_CODES = new Set([
  'insufficient_quota', 'billing_hard_limit_reached', 'billing_not_active', 'credit_balance_too_low',
  'organization_spend_limit_exceeded', 'enforced_spend_limit_reached'
]);
const ELEVENLABS_QUOTA_CODES = new Set(['quota_exceeded', 'insufficient_credits', 'payment_required']);
const QWEN_QUOTA_CODES = new Set(['arrearage', 'prepaidbilloverdue', 'postpaidbilloverdue', 'budgetlimitexceeded']);
const PROVIDER_CODES = new Set([
  ...QUOTA_CODES,
  'rate_limit_exceeded', 'rate_limit_error', 'invalid_api_key', 'authentication_error',
  'permission_denied', 'model_not_found', 'context_length_exceeded', 'invalid_request_error',
  'invalid_argument', 'unsupported_parameter', 'unsupported_value', 'resource_exhausted',
  'server_error', 'internal_error', 'overloaded_error', 'service_unavailable'
]);
const REQUEST_PARAMETERS = new Set([
  'model', 'messages', 'max_tokens', 'max_completion_tokens', 'max_output_tokens', 'temperature',
  'response_format', 'reasoning_effort', 'thinking', 'budget_tokens', 'input', 'voice', 'speed',
  'size', 'quality', 'output_format', 'tools', 'n'
]);

const NETWORK_CODES = new Set(['ECONNRESET', 'ENOTFOUND', 'ECONNREFUSED', 'ETIMEDOUT', 'EAI_AGAIN']);

/** @param {any} error @param {unknown} [fallback] */
export function getErrorHttpStatus(error, fallback) {
  const value = Number(error?.status ?? error?.statusCode ?? error?.response?.status ?? fallback);
  return Number.isInteger(value) && value >= 100 && value <= 599 ? value : null;
}

/** @param {any} error */
export function isNetworkFailure(error) {
  if (error?.code === 'network_error' || error?.name === 'NetworkError' || NETWORK_CODES.has(error?.code)) return true;
  return error?.name === 'TypeError' &&
    /^(failed to fetch|networkerror when attempting to fetch resource|network request failed|load failed)[.!]?$/i.test(error.message);
}

export function isApiBoundaryError(error) {
  return Boolean(error?.translationKey || error?.retryable === false || error?.retryExhausted ||
    ['AbortError', 'TimeoutError'].includes(error?.name));
}

/** @param {unknown} code */
export function isApiQuotaCode(code) {
  return typeof code === 'string' && QUOTA_CODES.has(code.toLowerCase());
}

/** Google reports its retry delay in the error body instead of the Retry-After header. */
function bodyRetryDelay(details) {
  const delay = details.find(detail => typeof detail?.['@type'] === 'string' && detail['@type'].endsWith('/google.rpc.RetryInfo'))?.retryDelay;
  return typeof delay === 'string' ? delay.match(/^(\d+(?:\.\d+)?)s$/)?.[1] : undefined;
}

/** @param {Response} response @param {string} [bodyDelay] */
function retryMetadata(response, bodyDelay) {
  if (response.status < 200 || response.status > 599) return undefined;
  const headers = new Headers();
  const header = response.headers?.get('Retry-After')?.trim() || bodyDelay;
  if (header) {
    if (/^\d+(?:\.\d+)?$/.test(header)) headers.set('Retry-After', header);
    else {
      const date = Date.parse(header);
      if (Number.isFinite(date)) headers.set('Retry-After', new Date(date).toUTCString());
    }
  }
  return new Response(null, { status: response.status, headers });
}

/**
 * Keep actionable machine diagnostics without copying an untrusted response body.
 * @param {Response} response
 * @param {string} [provider]
 * @param {unknown} [parsedBody] - Optional body already read by the caller
 */
export async function createApiError(response, provider, parsedBody) {
  let payload = /** @type {any} */ (parsedBody);
  if (payload === undefined) {
    try { payload = await (response.clone ? response.clone() : response).json(); } catch {}
  }
  const remote = payload?.error;
  const details = Array.isArray(remote?.details) ? remote.details : [];
  const elevenLabs = provider === 'ElevenLabs';
  const qwen = provider === 'Qwen TTS';
  const detail = elevenLabs ? payload?.detail : undefined;
  const candidates = [remote?.details?.error_code, remote?.code, remote?.type, remote?.status, payload?.code, detail?.code, detail?.type, detail?.status]
    .map(value => typeof value === 'string' ? value.toLowerCase() : '');
  const quotaCode = candidates.find(value => {
    // DashScope uses insufficient_quota for a temporary token rate limit.
    if (qwen) return QWEN_QUOTA_CODES.has(value);
    return isApiQuotaCode(value) || (elevenLabs && ELEVENLABS_QUOTA_CODES.has(value));
  });
  const providerCode = quotaCode || candidates.find(value => PROVIDER_CODES.has(value));
  const parameter = REQUEST_PARAMETERS.has(remote?.param) ? remote.param : undefined;
  const status = response.status;
  const quota = status === 402 || Boolean(quotaCode);
  // Gemini and xAI answer a wrong API key with HTTP 400.
  const invalidKey = status === 401 || (status === 400 && (details.some(entry => entry?.reason === 'API_KEY_INVALID') ||
    (provider === 'grok' && typeof remote === 'string' && /\bAPI key\b/i.test(remote))));
  let translationKey = response.ok ? 'errorAudioGenerationFailed' : 'errorApiError';
  /** @type {{status?: number, reason?: string}} */
  let translationParams = { status };
  if (quota) { translationKey = 'errorApiQuotaExceeded'; translationParams = {}; }
  else if (invalidKey) { translationKey = 'errorApiKeyInvalid'; translationParams = {}; }
  else if (status === 403) { translationKey = 'errorApiAccessForbidden'; translationParams = {}; }
  else if (status === 429) { translationKey = 'errorRateLimit'; translationParams = {}; }
  else if (providerCode) {
    translationKey = 'errorApiRequestRejected';
    translationParams = { status, reason: parameter ? `${providerCode}: ${parameter}` : providerCode };
  }
  const retryWithoutResponseFormat = status === 400 && (parameter === 'response_format' ||
    (typeof remote?.message === 'string' && /response_format/i.test(remote.message) && /unsupported|not supported|unrecognized|unknown/i.test(remote.message)));
  return Object.assign(new Error(tSync(translationKey, 'en', translationParams)), {
    status, response: retryMetadata(response, bodyRetryDelay(details)), provider, providerCode, parameter,
    code: quota ? 'rate_limit' : invalidKey || status === 403 ? 'auth_error' : status === 429 ? 'rate_limit' : 'provider_error',
    retryable: !quota && [408, 429, 500, 502, 503, 504, 529].includes(status) && response.headers?.get('x-should-retry') !== 'false',
    translationKey, translationParams, retryWithoutResponseFormat
  });
}
