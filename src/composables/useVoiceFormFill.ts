import {
  ref,
  computed,
  getCurrentScope,
  onScopeDispose,
  toValue,
  type MaybeRefOrGetter,
} from 'vue'
import type { LLMAdapter } from '../llm/types'
import { processVoiceFill, processVoiceFillStream } from '../core/orchestrator'
import type { FillResult } from '../core/types'
import { debug, error } from '../core/logger'
import { normalizeFormData } from '../core/form-data'

export interface UseVoiceFormFillOptions {
  llmAdapter: MaybeRefOrGetter<LLMAdapter>
  apiKey: MaybeRefOrGetter<string>
  baseUrl?: MaybeRefOrGetter<string | undefined>
  model?: MaybeRefOrGetter<string | undefined>
  temperature?: MaybeRefOrGetter<number | undefined>
  maxTokens?: MaybeRefOrGetter<number | undefined>
  formData: () => Record<string, any>[] | Record<string, any>
  onSuccess?: (result: FillResult) => void
  onError?: (error: string) => void
  /** 单个字段回填时触发 */
  onFieldFilled?: (label: string, value: unknown) => void
}

export function useVoiceFormFill(options: UseVoiceFormFillOptions) {
  const loading = ref(false)
  const result = ref<FillResult | null>(null)
  const err = ref<string | null>(null)
  const controller = ref<AbortController | null>(null)
  let activeRun = 0
  /** 流式输出的原始文本 */
  const streamText = ref('')
  /** 是否启用流式返回，默认 true */
  const streamEnabled = ref(true)

  const hasResult = computed(() => result.value !== null)
  const hasError = computed(() => err.value !== null)

  function isAbortError(e: unknown): boolean {
    return (
      (e instanceof Error && e.name === 'AbortError') ||
      (typeof DOMException !== 'undefined' &&
        e instanceof DOMException &&
        e.name === 'AbortError')
    )
  }

  function commonOptions(signal: AbortSignal) {
    const llmAdapter = toValue(options.llmAdapter)
    return {
      llmAdapter,
      apiKey: toValue(options.apiKey),
      baseUrl: toValue(options.baseUrl) ?? llmAdapter.defaultBaseUrl,
      model: toValue(options.model) ?? llmAdapter.defaultModel,
      temperature: toValue(options.temperature),
      maxTokens: toValue(options.maxTokens),
      signal,
      onFieldFilled: options.onFieldFilled,
    }
  }

  function handleError(e: unknown, action: string): null {
    if (isAbortError(e)) {
      debug(`useVoiceFormFill.${action} aborted`)
      return null
    }
    const msg = e instanceof Error ? e.message : 'Unknown error'
    err.value = msg
    error(`useVoiceFormFill.${action} error:`, msg)
    options.onError?.(msg)
    return null
  }

  async function execute(userText: string): Promise<FillResult | null> {
    if (loading.value || !userText.trim()) return null

    debug('useVoiceFormFill.execute starting, userText length:', userText.length)

    loading.value = true
    result.value = null
    err.value = null
    streamText.value = ''

    const abortController = new AbortController()
    controller.value = abortController
    const runId = ++activeRun

    try {
      const { items: allItems, isFlat } = normalizeFormData(options.formData())

      debug(
        'Normalized form data:',
        allItems.length,
        'items',
        isFlat ? '(flat mode)' : ''
      )

      const res = await processVoiceFill(
        userText,
        allItems,
        commonOptions(abortController.signal)
      )

      if (runId !== activeRun) return null
      result.value = res
      options.onSuccess?.(res)

      if (res.failed.length && res.success.length === 0) {
        err.value = 'No fields matched. Please check your input.'
      }

      debug('useVoiceFormFill.execute complete, success:', res.success, 'failed:', res.failed)
      return res
    } catch (e: unknown) {
      if (runId !== activeRun) return null
      return handleError(e, 'execute')
    } finally {
      if (runId === activeRun) {
        loading.value = false
        controller.value = null
      }
    }
  }

  /**
   * 流式执行：逐 token 返回并增量回填表单
   * 与 execute 互斥，流式模式下停用 typewriter（由 stream 自身逐帧到达形成动画）
   */
  async function executeStream(userText: string): Promise<FillResult | null> {
    if (loading.value || !userText.trim()) return null

    debug('useVoiceFormFill.executeStream starting, userText length:', userText.length)

    loading.value = true
    result.value = null
    err.value = null
    streamText.value = ''

    const abortController = new AbortController()
    controller.value = abortController
    const runId = ++activeRun

    try {
      const { items: allItems, isFlat } = normalizeFormData(options.formData())

      debug(
        'Normalized form data:',
        allItems.length,
        'items',
        isFlat ? '(flat mode)' : ''
      )

      const res = await processVoiceFillStream(
        userText,
        allItems,
        commonOptions(abortController.signal),
        (chunk) => {
          streamText.value += chunk
        },
        false // streaming already provides visual progress, no extra typewriter needed
      )

      if (runId !== activeRun) return null
      result.value = res
      options.onSuccess?.(res)

      if (res.failed.length && res.success.length === 0) {
        err.value = 'No fields matched. Please check your input.'
      }

      debug(
        'useVoiceFormFill.executeStream complete, success:',
        res.success,
        'failed:',
        res.failed
      )
      return res
    } catch (e: unknown) {
      if (runId !== activeRun) return null
      return handleError(e, 'executeStream')
    } finally {
      if (runId === activeRun) {
        loading.value = false
        controller.value = null
      }
    }
  }

  function cancel(): void {
    debug('useVoiceFormFill.cancel')
    controller.value?.abort()
    controller.value = null
    activeRun++
    loading.value = false
    streamText.value = ''
  }

  function reset(): void {
    debug('useVoiceFormFill.reset')
    result.value = null
    err.value = null
    streamText.value = ''
  }

  // 组件卸载时中止在途请求，避免回调继续修改已销毁的表单
  if (getCurrentScope()) {
    onScopeDispose(() => {
      cancel()
    })
  }

  return {
    loading,
    result,
    error: err,
    hasResult,
    hasError,
    streamText,
    streamEnabled,
    execute,
    executeStream,
    cancel,
    reset,
  }
}
