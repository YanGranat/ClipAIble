// @ts-check
import { OPENROUTER_KEY_SLOTS } from '../scripts/utils/storage/openrouter-key-slots.js';
import { SAVE_TO_DOWNLOADS } from '../scripts/utils/storage/download-preferences.js';

export const ELEMENT_IDS = {
  STATUS_TEXT: 'statusText',
  STATS_PANEL: 'statsPanel',
  STAT_TOTAL: 'statTotal',
  STAT_MONTH: 'statMonth',
  FORMAT_PDF: 'formatPdf',
  FORMAT_EPUB: 'formatEpub',
  FORMAT_FB2: 'formatFb2',
  FORMAT_MARKDOWN: 'formatMarkdown',
  FORMAT_AUDIO: 'formatAudio',
  STATS_HISTORY: 'statsHistory',
  CACHE_DOMAINS: 'cacheDomains',
  CACHE_DOMAINS_LIST: 'cacheDomainsList',
  PDF_OCR_LANGUAGE: 'pdfOcrLanguage',
  GEMINI_IMAGE_MODEL: 'geminiImageModel',
  STYLE_PRESET_CONTAINER: 'stylePresetContainer',
  FONT_FAMILY: 'fontFamily',
  VERSION_TEXT: 'versionText',
  PDF_FILE_SELECTION_MODAL: 'pdfFileSelectionModal',
  PDF_FILE_SELECTION_MODAL_TITLE: 'pdfFileSelectionModalTitle',
  PDF_FILE_SELECTION_MODAL_CLOSE: 'pdfFileSelectionModalClose',
  PDF_FILE_SELECTION_MODAL_MESSAGE: 'pdfFileSelectionModalMessage',
  PDF_FILE_SELECTION_MODAL_OK: 'pdfFileSelectionModalOk',
  TIMER_DISPLAY: 'timerDisplay',
  PDF_SETTINGS_DIVIDER: 'pdfSettingsDivider',
  PDF_RESET_STYLES_DIVIDER: 'pdfResetStylesDivider'
};

// Storage keys for chrome.storage.local
export const STORAGE_KEYS = {
  // API Keys
  API_PROVIDER: 'api_provider',
  API_KEY: 'openai_api_key',
  CLAUDE_API_KEY: 'claude_api_key',
  GEMINI_API_KEY: 'gemini_api_key',
  GROK_API_KEY: 'grok_api_key',
  OPENROUTER_API_KEY: OPENROUTER_KEY_SLOTS.text,
  OPENROUTER_IMAGE_API_KEY: OPENROUTER_KEY_SLOTS.image,
  OPENROUTER_TTS_API_KEY: OPENROUTER_KEY_SLOTS.speech,
  DEEPSEEK_API_KEY: 'deepseek_api_key',
  GOOGLE_API_KEY: 'google_api_key',

  // Models
  MODEL: 'openai_model',
  MODEL_BY_PROVIDER: 'model_by_provider',
  CUSTOM_MODELS: 'custom_models',
  HIDDEN_MODELS: 'hidden_models',

  // Settings
  MODE: 'extraction_mode',
  PDF_OCR: 'pdf_ocr',
  PDF_OCR_LANGUAGE: 'pdf_ocr_language',
  USE_CACHE: 'use_selector_cache',
  SAVE_TO_DOWNLOADS,
  ENABLE_CACHE: 'enable_selector_caching',
  ENABLE_STATS: 'enable_statistics',
  OUTPUT_FORMAT: 'output_format',
  GENERATE_TOC: 'generate_toc',
  GENERATE_ABSTRACT: 'generate_abstract',
  PAGE_MODE: 'page_mode',
  LANGUAGE: 'pdf_language',
  STORAGE_TRANSLATE_IMAGES: 'translate_images',
  IMAGE_TRANSLATION_PROVIDER: 'image_translation_provider',
  GEMINI_IMAGE_MODEL: 'gemini_image_model',
  OPENROUTER_IMAGE_MODEL: 'openrouter_image_model',

  // Styles
  STYLE_PRESET: 'pdf_style_preset',
  FONT_FAMILY: 'pdf_font_family',
  FONT_SIZE: 'pdf_font_size',
  BG_COLOR: 'pdf_bg_color',
  TEXT_COLOR: 'pdf_text_color',
  HEADING_COLOR: 'pdf_heading_color',
  LINK_COLOR: 'pdf_link_color',
  CUSTOM_BG_COLOR: 'pdf_custom_bg_color',
  CUSTOM_TEXT_COLOR: 'pdf_custom_text_color',
  CUSTOM_HEADING_COLOR: 'pdf_custom_heading_color',
  CUSTOM_LINK_COLOR: 'pdf_custom_link_color',
  STORAGE_THEME: 'popup_theme',
  STORAGE_UI_LANGUAGE: 'ui_language',

  // Audio settings
  AUDIO_PROVIDER: 'audio_provider',
  STORAGE_ELEVENLABS_API_KEY: 'elevenlabs_api_key',
  ELEVENLABS_MODEL: 'elevenlabs_model',
  ELEVENLABS_STABILITY: 'elevenlabs_stability',
  ELEVENLABS_SIMILARITY: 'elevenlabs_similarity',
  ELEVENLABS_STYLE: 'elevenlabs_style',
  ELEVENLABS_SPEAKER_BOOST: 'elevenlabs_speaker_boost',
  ELEVENLABS_FORMAT: 'elevenlabs_format',
  STORAGE_QWEN_API_KEY: 'qwen_api_key',
  QWEN_MODEL: 'qwen_model',
  QWEN_WORKSPACE_ID: 'qwen_workspace_id',
  QWEN_REGION: 'qwen_region',
  STORAGE_RESPEECHER_API_KEY: 'respeecher_api_key',
  RESPEECHER_TEMPERATURE: 'respeecher_temperature',
  RESPEECHER_REPETITION_PENALTY: 'respeecher_repetition_penalty',
  RESPEECHER_TOP_P: 'respeecher_top_p',
  STORAGE_GOOGLE_TTS_API_KEY: 'google_tts_api_key',
  GOOGLE_TTS_MODEL: 'google_tts_model',
  OPENROUTER_TTS_MODEL: 'openrouter_tts_model',
  OPENROUTER_TTS_VOICE: 'openrouter_tts_voice',
  GOOGLE_TTS_VOICE: 'google_tts_voice',
  GOOGLE_TTS_PROMPT: 'google_tts_prompt',
  OPENAI_INSTRUCTIONS: 'openai_instructions',
  AUDIO_VOICE: 'audio_voice',
  STORAGE_AUDIO_VOICE_MAP: 'audio_voice_map',
  AUDIO_SPEED: 'audio_speed',

  // Summary
  SUMMARY_TEXT: 'summary_text',
  SUMMARY_GENERATING: 'summary_generating',

  // Key theses
  KEY_THESES_TEXT: 'key_theses_text',
  KEY_THESES_GENERATING: 'key_theses_generating'
};

// Default styles
export const DEFAULT_STYLES = {
  fontFamily: '',
  fontSize: '31',
  bgColor: '#303030',
  textColor: '#b9b9b9',
  headingColor: '#cfcfcf',
  linkColor: '#6cacff'
};

export { STYLE_PRESETS } from '../scripts/utils/config.js';
