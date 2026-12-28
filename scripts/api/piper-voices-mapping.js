// @ts-check
/** @type {Record<string, string>} Voice aliases accepted by the Piper runtime. */
export const PIPER_VOICES_MAPPING = {
  'kareem': 'ar_JO-kareem-medium',
  'upc_ona': 'ca_ES-upc_ona-medium',
  'jirka': 'cs_CZ-jirka-medium',
  'gwryw_gogleddol': 'cy_GB-gwryw_gogleddol-medium',
  'talesyntese': 'da_DK-talesyntese-medium',
  'mls': 'de_DE-mls-medium',
  'thorsten': 'de_DE-thorsten-medium',
  'thorsten_high': 'de_DE-thorsten-high',
  'thorsten_emotional': 'de_DE-thorsten_emotional-medium',
  'alan': 'en_GB-alan-medium',
  'alba': 'en_GB-alba-medium',
  'aru': 'en_GB-aru-medium',
  'cori': 'en_GB-cori-medium',
  'cori_high': 'en_GB-cori-high',
  'jenny_dioco': 'en_GB-jenny_dioco-medium',
  'northern_english_male': 'en_GB-northern_english_male-medium',
  'semaine': 'en_GB-semaine-medium',
  'vctk': 'en_GB-vctk-medium',
  'amy': 'en_US-amy-medium',
  'arctic': 'en_US-arctic-medium',
  'bryce': 'en_US-bryce-medium',
  'hfc_female': 'en_US-hfc_female-medium',
  'hfc_male': 'en_US-hfc_male-medium',
  'joe': 'en_US-joe-medium',
  'john': 'en_US-john-medium',
  'kristin': 'en_US-kristin-medium',
  'kusal': 'en_US-kusal-medium',
  'l2arctic': 'en_US-l2arctic-medium',
  'lessac': 'en_US-lessac-medium',
  'lessac_high': 'en_US-lessac-high',
  'libritts': 'en_US-libritts-high',
  'libritts_r': 'en_US-libritts_r-medium',
  'ljspeech': 'en_US-ljspeech-medium',
  'ljspeech_high': 'en_US-ljspeech-high',
  'norman': 'en_US-norman-medium',
  'ryan': 'en_US-ryan-medium',
  'ryan_high': 'en_US-ryan-high',
  'davefx': 'es_ES-davefx-medium',
  'sharvard': 'es_ES-sharvard-medium',
  'ald': 'es_MX-ald-medium',
  'claude': 'es_MX-claude-high',
  'amir': 'fa_IR-amir-medium',
  'gyro': 'fa_IR-gyro-medium',
  'harri': 'fi_FI-harri-medium',
  'mls_fr': 'fr_FR-mls-medium',
  'siwis': 'fr_FR-siwis-medium',
  'tom': 'fr_FR-tom-medium',
  'upmc': 'fr_FR-upmc-medium',
  'anna': 'hu_HU-anna-medium',
  'berta': 'hu_HU-berta-medium',
  'imre': 'hu_HU-imre-medium',
  'bui': 'is_IS-bui-medium',
  'salka': 'is_IS-salka-medium',
  'steinn': 'is_IS-steinn-medium',
  'ugla': 'is_IS-ugla-medium',
  'paola': 'it_IT-paola-medium',
  'riccardo': 'it_IT-riccardo-x_low',
  'natia': 'ka_GE-natia-medium',
  'issai': 'kk_KZ-issai-high',
  'marylux': 'lb_LU-marylux-medium',
  'google': 'ne_NP-google-medium',
  'nathalie': 'nl_BE-nathalie-medium',
  'rdh': 'nl_BE-rdh-medium',
  'mls_nl': 'nl_NL-mls-medium',
  'talesyntese_no': 'no_NO-talesyntese-medium',
  'darkman': 'pl_PL-darkman-medium',
  'gosia': 'pl_PL-gosia-medium',
  'mc_speech': 'pl_PL-mc_speech-medium',
  'faber': 'pt_BR-faber-medium',
  'edresson': 'pt_BR-edresson-low',
  'tugão': 'pt_PT-tugão-medium',
  'mihai': 'ro_RO-mihai-medium',
  'denis': 'ru_RU-denis-medium',
  'dmitri': 'ru_RU-dmitri-medium',
  'irina': 'ru_RU-irina-medium',
  'ruslan': 'ru_RU-ruslan-medium',
  'lili': 'sk_SK-lili-medium',
  'artur': 'sl_SI-artur-medium',
  'serbski_institut': 'sr_RS-serbski_institut-medium',
  'nst': 'sv_SE-nst-medium',
  'lanfrica': 'sw_CD-lanfrica-medium',
  'dfki': 'tr_TR-dfki-medium',
  'fahrettin': 'tr_TR-fahrettin-medium',
  'fettah': 'tr_TR-fettah-medium',
  'ukrainian_tts': 'uk_UA-ukrainian_tts-medium',
  'vais1000': 'vi_VN-vais1000-medium',
  'huayan': 'zh_CN-huayan-medium'
};

/** The voice menu and automatic selection use the same bundled catalog. */
export const PIPER_VOICE_IDS = Object.freeze(Object.values(PIPER_VOICES_MAPPING)
  .filter(id => id.endsWith('-medium') || id.endsWith('-high'))
  .sort());

/** Normalize a persisted voice alias. @param {string} voiceId */
export function normalizePiperVoiceId(voiceId) {
  return voiceId === 'fr_FR-mls_fr-medium' ? 'fr_FR-mls-medium' : voiceId;
}

/**
 * Find voice ID by name (handles partial matches and aliases)
 * Also tries to construct voice ID from name if not found in mapping
 * @param {string} voiceName - Voice name to find
 * @param {string} language - Optional language code (e.g., 'ru', 'en') to help construct ID
 * @returns {string|null} Voice ID or null if not found
 */
export function findVoiceIdByName(voiceName, language = null) {
  voiceName = normalizePiperVoiceId(voiceName);
  if (!voiceName || voiceName === '0' || voiceName === '') {
    return null;
  }
  
  // If voiceName already looks like a voice ID (contains underscore and dash), return as-is
  if (voiceName.includes('_') && voiceName.includes('-')) {
    return voiceName;
  }
  
  const normalizedName = voiceName.toLowerCase().trim();
  
  // Try exact match first
  if (PIPER_VOICES_MAPPING[normalizedName]) {
    return PIPER_VOICES_MAPPING[normalizedName];
  }
  
  // Try partial match (e.g., "thorsten" matches "thorsten_high")
  // But prioritize exact matches and avoid matching numbers
  for (const [name, id] of Object.entries(PIPER_VOICES_MAPPING)) {
    const normalizedMapName = name.toLowerCase();
    // Skip if map name is a number (e.g., "107")
    if (/^\d+$/.test(name)) {
      continue;
    }
    // Check for partial match
    if (normalizedMapName.includes(normalizedName) || normalizedName.includes(normalizedMapName)) {
      // Prefer high quality versions if available and name suggests high quality
      // But for now, just return the first match
      return id;
    }
  }
  
  // If not found in mapping, try to construct voice ID from name and language
  // This handles cases where voice exists in library but not in types.d.ts
  // (e.g., "bryce", "john", "norman", "paola", "gwryw_gogleddol")
  // CRITICAL: Don't try to construct ID from numbers or indices (e.g., "107")
  // Only construct from actual voice names (letters, not pure numbers)
  if (language && !/^\d+$/.test(voiceName)) {
    const langCode = language.toLowerCase().split('-')[0];
    
    // Language to country code mapping
    const langToCountry = {
      'en': ['en_US', 'en_GB'],
      'ru': ['ru_RU'],
      'uk': ['uk_UA'],
      'de': ['de_DE'],
      'fr': ['fr_FR'],
      'es': ['es_ES', 'es_MX'],
      'it': ['it_IT'],
      'pt': ['pt_BR', 'pt_PT'],
      'zh': ['zh_CN'],
      'cy': ['cy_GB'] // Welsh
    };
    
    const countryCodes = langToCountry[langCode] || [];
    
    // Try to construct voice ID: {countryCode}-{voiceName}-medium
    // Only if voiceName contains letters (not pure numbers)
    if (/[a-zA-Z]/.test(voiceName)) {
      for (const countryCode of countryCodes) {
        const constructedId = `${countryCode}-${voiceName}-medium`;
        // Check if this looks like a valid voice ID format
        if (constructedId.match(/^[a-z]{2}_[A-Z]{2}-[a-z0-9_]+-(medium|high)$/i)) {
          return constructedId;
        }
      }
    }
  }
  
  return null;
}

