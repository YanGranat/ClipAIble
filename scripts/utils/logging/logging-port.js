// @ts-check

const LOG_PORT_NAME = 'clipaible_logs';
const BATCH_SIZE = 100;
const MAX_QUEUE_SIZE = 500;
const MAX_ATTEMPTS = 3;
const FLUSH_INTERVAL = 50;
const MAX_DATA_LENGTH = 50_000;
const MAX_MESSAGE_LENGTH = 5_000;

/** @type {chrome.runtime.Port | null} */
let port = null;
/** @type {ReturnType<typeof setTimeout> | null} */
let flushTimer = null;
/** @type {{message: string, marker: string, data: any, level: string, timestamp: number, attempts: number}[]} */
const queue = [];

function getPort() {
  if (port) return port;
  try {
    const connection = chrome.runtime.connect({ name: LOG_PORT_NAME });
    connection.onDisconnect.addListener(() => {
      void chrome.runtime.lastError;
      if (port === connection) port = null;
    });
    port = connection;
  } catch {
    return null;
  }
  return port;
}

function scheduleFlush() {
  if (queue.length && flushTimer === null) flushTimer = setTimeout(flush, FLUSH_INTERVAL);
}

function flush() {
  flushTimer = null;
  const batch = queue.splice(0, BATCH_SIZE);
  const connection = getPort();
  let delivered = false;
  if (connection) {
    try {
      connection.postMessage({
        type: 'logBatch',
        logs: batch.map(({ attempts, ...entry }) => entry),
        batchSize: batch.length,
        totalQueued: queue.length
      });
      delivered = true;
    } catch {
      if (port === connection) port = null;
      try { connection.disconnect(); } catch { /* The connection may already be closed. */ }
    }
  }
  if (!delivered) {
    queue.unshift(...batch.filter(entry => ++entry.attempts < MAX_ATTEMPTS));
  }
  scheduleFlush();
}

/** @param {string} message @param {string} marker @param {any} data @param {string} level */
export function logViaPort(message, marker = '', data = null, level = 'debug') {
  if (typeof globalThis.chrome?.runtime?.connect !== 'function') return false;
  if (queue.length === 0) getPort();
  if (queue.length >= MAX_QUEUE_SIZE) queue.shift();
  let payload = data;
  try {
    const size = JSON.stringify(payload)?.length || 0;
    if (size > MAX_DATA_LENGTH) payload = { _truncated: true, _originalSize: size };
  } catch {
    payload = { _serializationError: true };
  }
  queue.push({
    message: message.slice(0, MAX_MESSAGE_LENGTH), marker: marker.slice(0, MAX_MESSAGE_LENGTH),
    data: payload, level, timestamp: Date.now(), attempts: 0
  });
  scheduleFlush();
  return true;
}
