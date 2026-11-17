/** Public entry point for the suggestion-card subsystem. */
export {
  AI_NOT_CONNECTED,
  closeSuggestionCard,
  renderSuggestionCard,
} from './renderSuggestionCard';
export type { CardNavigation, SuggestionCardElement } from './renderSuggestionCard';
export { createContractHandlers } from './handlers';
export type { CardHandlers, ContractHandlerOptions, SendMessage } from './handlers';
export { CARD_CSS, CARD_STYLE_ID, ensureCardStyles } from './style';
export {
  applyThemePreference,
  initTheme,
  QUILL_THEME_KEY,
  readThemePreference,
  resolveCardTheme,
  resolveTheme,
} from './theme';
export type { ResolvedTheme, ThemePreference } from './theme';
