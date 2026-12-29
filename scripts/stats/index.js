// @ts-check
// Statistics module for ClipAIble extension

/**
 * @typedef {import('../types.js').StatsData} StatsData
 * @typedef {import('../types.js').HistoryItem} HistoryItem
 * @typedef {import('../types.js').ExportFormat} ExportFormat
 */

import { log, logError } from '../utils/logging.js';
import { getUILanguage, tSync } from '../locales.js';
import { stripHtml } from '../utils/html.js';
import { decryptLocalData, encryptLocalData } from '../utils/encryption.js';

const STORAGE_KEY = 'extension_stats';
const HISTORY_LIMIT = 50;
let mutations = Promise.resolve();
function mutateStats(operation) {
  const result = mutations.then(operation);
  mutations = result.catch(() => {});
  return result;
}

/**
 * Get default stats structure
 */
function getDefaultStats() {
  return {
    totalSaved: 0,
    byFormat: {
      pdf: 0,
      epub: 0,
      fb2: 0,
      markdown: 0,
      // Note: docx, html, txt formats removed from UI but kept in structure for backward compatibility with existing stats data
      docx: 0,
      html: 0,
      txt: 0,
      audio: 0
    },
    byMonth: {},  // { "2025-12": 5, "2025-11": 3 }
    topSites: {}, // Counts by hostname
    totalProcessingTime: 0, // in milliseconds
    lastSaved: null, // timestamp
    history: [],
    historyCountedThrough: null
  };
}

/** Restore valid stored fields and default malformed optional statistics. */
function normalizeStats(value) {
  const defaults = getDefaultStats();
  if (!value || typeof value !== 'object' || Array.isArray(value)) return defaults;
  const nonnegative = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;
  const count = value => nonnegative(value) ? value : 0;
  const counts = value => value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).filter(([, number]) => nonnegative(number))) : {};
  const history = Array.isArray(value.history) ? value.history.filter(item =>
    item && typeof item === 'object' && typeof item.title === 'string' &&
    typeof item.url === 'string' && typeof item.format === 'string' && nonnegative(item.date)
  ).slice(0, HISTORY_LIMIT).map(({ id, title, url, domain, format, date, processingTime }) => ({
    ...(typeof id === 'string' && id ? { id } : {}),
    title, url, ...(typeof domain === 'string' ? { domain } : {}), format, date, processingTime: count(processingTime)
  })) : [];
  const lastSaved = nonnegative(value.lastSaved) ? value.lastSaved : null;
  // Legacy totals can represent entries the backup no longer identifies.
  const historyCountedThrough = nonnegative(value.historyCountedThrough) ? value.historyCountedThrough
    : value.historyCountedThrough === null || count(value.totalSaved) <= history.length ? null
      : Math.max(lastSaved ?? 0, ...history.map(item => item.date));
  return {
    ...defaults,
    totalSaved: count(value.totalSaved),
    byFormat: { ...defaults.byFormat, ...counts(value.byFormat) },
    byMonth: counts(value.byMonth),
    topSites: counts(value.topSites),
    totalProcessingTime: count(value.totalProcessingTime),
    lastSaved,
    history,
    historyCountedThrough
  };
}

/**
 * Load stats from storage
 * @returns {Promise<StatsData>} Stats object
 */
export async function loadStats() {
  try {
    return await readStats();
  } catch (error) {
    logError('Failed to load stats', error);
    return getDefaultStats();
  }
}

/**
 * Save stats to storage
 * @param {import('../types.js').StatsData} stats - Stats object to save
 */
async function saveStats(stats) {
  try {
    const encrypted = await encryptLocalData(JSON.stringify(stats));
    await chrome.storage.local.set({ [STORAGE_KEY]: encrypted });
  } catch (error) {
    logError('Failed to save stats', error);
    throw error; // Re-throw to let caller handle it
  }
}

async function readStats(forBackup = false) {
  const result = await chrome.storage.local.get([STORAGE_KEY]);
  const stored = result[STORAGE_KEY];
  const value = typeof stored === 'string' ? JSON.parse(await decryptLocalData(stored)) : stored;
  if (forBackup && value != null && (typeof value !== 'object' || Array.isArray(value))) {
    throw new TypeError('Invalid stored statistics');
  }
  return normalizeStats(value);
}

/** Protect a retained legacy snapshot without overwriting an unreadable record. */
export function protectStoredStats() {
  return mutateStats(async () => {
    const { [STORAGE_KEY]: stored } = await chrome.storage.local.get([STORAGE_KEY]);
    if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
      await saveStats(normalizeStats(stored));
    }
  });
}

export function replaceStats(value) {
  return mutateStats(() => saveStats(normalizeStats(value)));
}

function historyIdentity(item) {
  return typeof item.id === 'string' && item.id ? `id:${item.id}`
    : JSON.stringify([item.title, item.url, item.format, item.date, item.processingTime]);
}

export function addToStats(value) {
  return mutateStats(async () => {
    const current = await readStats();
    const incoming = normalizeStats(value);
    if (!current.totalSaved && !current.history.length && current.historyCountedThrough === null) {
      await saveStats(incoming);
      return;
    }

    const rows = current.history.map(item => ({ item, added: false }));
    const seen = new Set(current.history.map(historyIdentity));
    for (const item of incoming.history) {
      const identity = historyIdentity(item);
      if (seen.has(identity)) continue;
      seen.add(identity);
      rows.push({ item, added: true });
    }
    rows.sort((a, b) => b.item.date - a.item.date);
    const latest = rows.slice(0, HISTORY_LIMIT);
    if (!latest.some(row => row.added)) return;

    for (const { item, added } of latest) {
      if (added && (current.historyCountedThrough === null || item.date > current.historyCountedThrough)) {
        countSave(current, item);
      }
    }
    for (const { item, added } of rows.slice(HISTORY_LIMIT)) {
      if (!added) markHistoryCountedThrough(current, item.date);
    }
    current.history = latest.map(row => row.item);
    await saveStats(current);
  });
}

/**
 * Extract domain from URL
 * @param {string} url - Full URL
 * @returns {string} Domain name
 */
function extractDomain(url) {
  try {
    const hostname = new URL(url).hostname;
    // Remove www. prefix
    return hostname.replace(/^www\./, '');
  } catch {
    return 'unknown';
  }
}

/**
 * Get the local month key of a save (YYYY-MM).
 * @returns {string} Month key
 */
function getCurrentMonthKey(timestamp = Date.now()) {
  const now = new Date(timestamp);
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

function markHistoryCountedThrough(stats, timestamp) {
  stats.historyCountedThrough = Math.max(stats.historyCountedThrough ?? 0, timestamp);
}

function countSave(stats, item) {
  stats.totalSaved++;
  const month = getCurrentMonthKey(item.date);
  const domain = extractDomain(item.url);
  stats.byFormat[item.format] = (Object.hasOwn(stats.byFormat, item.format) ? stats.byFormat[item.format] : 0) + 1;
  stats.byMonth[month] = (stats.byMonth[month] || 0) + 1;
  stats.topSites[domain] = (Object.hasOwn(stats.topSites, domain) ? stats.topSites[domain] : 0) + 1;
  stats.totalProcessingTime += item.processingTime;
  stats.lastSaved = Math.max(stats.lastSaved ?? 0, item.date);
}

/**
 * Record a successful save
 * @param {{title: string, url: string, format: ExportFormat, processingTime: number}} data - Save data
 */
export function recordSave(data) {
  return mutateStats(() => recordSaveUnlocked(data));
}

async function recordSaveUnlocked(data) {
  try {
    const { title, url, format, processingTime } = data;
    
    const { enable_statistics: enabled } = await chrome.storage.local.get(['enable_statistics']);
    if (enabled === false) {
      log('Statistics collection disabled, skipping recordSave');
      return null;
    }
    
    log(`Recording statistics: ${format.toUpperCase()} saved`, { processingTime: `${(processingTime / 1000).toFixed(1)}s` });
    
    const stats = await readStats();
    
    // SECURITY: Sanitize title to remove any HTML before saving to storage
    const sanitizedTitle = title ? stripHtml(title).substring(0, 100).trim() : '';
    const item = {
      id: crypto.randomUUID(),
      title: sanitizedTitle,
      url,
      domain: extractDomain(url),
      format,
      date: Date.now(),
      processingTime: Number.isFinite(processingTime) && processingTime > 0 ? processingTime : 0
    };
    countSave(stats, item);
    stats.history.unshift(item);
    for (const removed of stats.history.splice(HISTORY_LIMIT)) {
      markHistoryCountedThrough(stats, removed.date);
    }
    
    await saveStats(stats);
    
    log('Stats updated successfully', { totalSaved: stats.totalSaved, format });
    
    return stats;
  } catch (error) {
    logError('Failed to record save statistics', error);
    // Don't throw - statistics failure shouldn't break the main flow
    return null;
  }
}

/**
 * Get formatted stats for display
 * @returns {Promise<Object>} Formatted stats
 */
export async function getFormattedStats() {
  try {
    // Zeros would hide a record that can no longer be read or extended.
    const stats = await readStats();
    
    // Get top 5 sites
    const topSitesArray = Object.entries(stats.topSites)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);
    
    // Calculate this month's saves
    const monthKey = getCurrentMonthKey();
    const thisMonth = stats.byMonth[monthKey] || 0;
    
    // Calculate average processing time
    const avgProcessingTime = stats.totalSaved > 0 
      ? Math.round(stats.totalProcessingTime / stats.totalSaved / 1000) 
      : 0;
    
    // Format last saved date
    const uiLang = await getUILanguage();
    let lastSavedText = tSync('lastSavedNever', uiLang);
    if (stats.lastSaved) {
      const diff = Date.now() - stats.lastSaved;
      if (diff < 60000) {
        lastSavedText = tSync('lastSavedJustNow', uiLang);
      } else if (diff < 3600000) {
        const minutes = Math.floor(diff / 60000);
        lastSavedText = tSync('lastSavedMinutesAgo', uiLang).replace('{count}', String(minutes));
      } else if (diff < 86400000) {
        const hours = Math.floor(diff / 3600000);
        lastSavedText = tSync('lastSavedHoursAgo', uiLang).replace('{count}', String(hours));
      } else {
        const days = Math.floor(diff / 86400000);
        lastSavedText = tSync('lastSavedDaysAgo', uiLang).replace('{count}', String(days));
      }
    }
    
    return {
      totalSaved: stats.totalSaved,
      thisMonth,
      byFormat: stats.byFormat,
      topSites: topSitesArray,
      avgProcessingTime,
      lastSavedText,
      history: stats.history.slice(0, 10) // Last 10 for display
    };
  } catch (error) {
    logError('Failed to get formatted stats', error);
    throw error;
  }
}

/**
 * Clear all stats
 */
export async function clearStats() {
  log('Clearing all stats');
  await mutateStats(() => saveStats(getDefaultStats()));
}

/**
 * Delete the captured entry even if newer saves have reordered the list.
 * @param {HistoryItem} item - Captured entry, including its ID when available
 */
export function deleteHistoryItem(item) {
  return mutateStats(async () => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return;
    const stats = await readStats();
    const fields = ['title', 'url', 'format', 'date', 'domain', 'processingTime'];
    const index = stats.history.findIndex(current => typeof item.id === 'string' && item.id
      ? current.id === item.id
      : !current.id && fields.every(field => (current[field] ?? null) === (item[field] ?? null)));
    if (index < 0) return;
    // Keep cumulative counters; only remove the selected history entry.
    markHistoryCountedThrough(stats, stats.history[index].date);
    stats.history.splice(index, 1);
    await saveStats(stats);
  });
}

/**
 * Read statistics for backup without substituting empty data on read errors.
 * @returns {Promise<StatsData>}
 */
export function exportStats() {
  return readStats(true);
}

