// @ts-check
export const SAVE_TO_DOWNLOADS = 'save_to_downloads';

/** Only an explicit opt-in may bypass the file picker. */
export async function shouldPromptForDownload() {
  try {
    const settings = await chrome.storage.local.get([SAVE_TO_DOWNLOADS]);
    return settings[SAVE_TO_DOWNLOADS] !== true;
  } catch {
    return true;
  }
}
