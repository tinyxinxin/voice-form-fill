// Vue 组件
export { default as VoiceFormFill } from './components/VoiceFormFill.vue'

// Composables
export { useVoiceFormFill } from './composables/useVoiceFormFill'
export { useSttRecorder } from './composables/useSttRecorder'
export type {
  UseVoiceFormFillOptions,
} from './composables/useVoiceFormFill'
export type {
  STTAdapterType,
  UseSttRecorderOptions,
} from './composables/useSttRecorder'

// Core
export { extractFormStructure } from './core/extractor'
export { normalizeFormData } from './core/form-data'
export type { NormalizedFormData } from './core/form-data'
export {
  fillFieldValue,
  fillFormByMapping,
  matchLabel,
  typewriteFieldValue,
} from './core/filler'
export type { TypewriterHandle } from './core/filler'
export { processVoiceFill, processVoiceFillStream } from './core/orchestrator'
export type { FieldMeta, FormField, FillResult } from './core/types'
export type { OrchestratorOptions } from './core/orchestrator'
export { setDebug, isDebugEnabled } from './core/logger'

// LLM Adapters
export { DeepSeekAdapter } from './llm/deepseek'
export { OpenAIAdapter } from './llm/openai'
export { GenericLLMAdapter } from './llm/generic'
export {
  buildPrompt,
  parseJsonFromLLMResponse,
  normalizeBaseUrl,
  resolveLLMCallOptions,
} from './llm/types'
export type { LLMAdapter, LLMCallOptions, StreamCallbacks } from './llm/types'

// Stream Parser
export { StreamJsonParser, parseSSEStream } from './llm/stream-parser'

// STT Adapters
export { WebSpeechSTTAdapter } from './stt/web-speech'
export { XunfeiSTTAdapter } from './stt/xunfei'
export type { XunfeiSTTConfig } from './stt/xunfei'
export type { STTAdapter, STTState, STTError, STTStartOptions } from './stt/types'
