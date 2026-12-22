export {
  createSecretLikeTextRedactor,
  redactSecretLikeText,
  REDACTED_PLACEHOLDER,
} from './redaction.js';
export {
  elapsedMonotonicMs,
  formatDebugSummary,
  getStringDisplayWidth,
  sanitizeTerminalText,
  shouldUseColor,
  TerminalOutput,
  wrapTerminalText,
  type CommandExecutionCategory,
  type DebugSummary,
  type TerminalOutputOptions,
  type TerminalOutputStreams,
  type TextOutputStream,
  type WrapOptions,
} from './terminal.js';
