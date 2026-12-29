import type { FieldMeta, FillResult } from './types'
import type { LLMAdapter, StreamCallbacks } from '../llm/types'
import { normalizeBaseUrl, parseJsonFromLLMResponse } from '../llm/types'
import { extractFormStructure } from './extractor'
import {
  fillFormByMapping,
  fillFieldValue,
  matchLabel,
  typewriteFieldValue,
  type TypewriterHandle,
} from './filler'
import { debug } from './logger'

export interface OrchestratorOptions {
  llmAdapter: LLMAdapter
  apiKey: string
  baseUrl?: string
  model?: string
  temperature?: number
  maxTokens?: number
  signal?: AbortSignal
  /** 每成功回填一个字段时触发（包括流式增量回填） */
  onFieldFilled?: (label: string, value: unknown) => void
}

function createAbortError(): Error {
  const error = new Error('The operation was aborted')
  error.name = 'AbortError'
  return error
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw createAbortError()
}

function prepareFields(
  childrenList: Record<string, any>[]
): { fields: ReturnType<typeof extractFormStructure>; meta: FieldMeta[] } {
  const fields = extractFormStructure(childrenList)
  debug('Extracted', fields.length, 'form fields from', childrenList.length, 'children')
  if (fields.length === 0) {
    throw new Error('No fillable fields found in form data')
  }

  const meta: FieldMeta[] = fields.map(({ label, type, options }) => ({
    label,
    type,
    options: options?.length ? options : undefined,
  }))
  return { fields, meta }
}

function buildCallOptions(
  userText: string,
  meta: FieldMeta[],
  options: OrchestratorOptions
) {
  const {
    llmAdapter,
    apiKey,
    baseUrl,
    model,
    temperature,
    maxTokens,
    signal,
  } = options
  return {
    apiKey,
    baseUrl: normalizeBaseUrl(baseUrl || llmAdapter.defaultBaseUrl),
    model: model || llmAdapter.defaultModel,
    formStructure: meta,
    userText,
    temperature,
    maxTokens,
    signal,
  }
}

/**
 * 完整流程：提取表单 → 调 LLM → 回填
 */
export async function processVoiceFill(
  userText: string,
  childrenList: Record<string, any>[],
  options: OrchestratorOptions
): Promise<FillResult> {
  const t0 = performance.now()
  throwIfAborted(options.signal)

  const { fields, meta } = prepareFields(childrenList)
  const request = buildCallOptions(userText, meta, options)

  debug(
    'Calling LLM adapter:',
    options.llmAdapter.name,
    'model:',
    request.model
  )
  const t1 = performance.now()

  const mapping = await options.llmAdapter.call(request)
  throwIfAborted(options.signal)

  debug('LLM response mapping:', mapping, `(${((performance.now() - t1) / 1000).toFixed(2)}s)`)

  const result = fillFormByMapping(mapping, fields, options.onFieldFilled)
  debug('Fill result:', result, `(total: ${((performance.now() - t0) / 1000).toFixed(2)}s)`)
  return result
}

/**
 * 流式版完整流程：提取表单 → 流式调 LLM → 增量回填。
 *
 * - onField 到达即可回填，不等完整响应；重复/失败字段会自动去重。
 * - onComplete 或 callStream 返回值中的最终 mapping 作为兜底，只补填缺失字段。
 * - 取消信号会中止请求、停止打字机动画并抛出 AbortError。
 * - 网络、SSE 或 JSON 解析错误会向上抛出，不会伪装成空结果。
 *
 * @param userText - 用户输入文本
 * @param childrenList - 表单子项列表
 * @param options - 编排选项
 * @param onChunk - 原始 token 回调（用于外部展示流式输出）
 * @param useTypewriter - 是否启用逐字动画，默认 true
 */
export async function processVoiceFillStream(
  userText: string,
  childrenList: Record<string, any>[],
  options: OrchestratorOptions,
  onChunk?: (chunk: string) => void,
  useTypewriter = true
): Promise<FillResult> {
  const t0 = performance.now()
  throwIfAborted(options.signal)

  const { fields, meta } = prepareFields(childrenList)
  const request = buildCallOptions(userText, meta, options)

  const labels = Array.from(new Set(fields.map((f) => f.label)))
  const filledKeys = new Set<string>()
  const success: string[] = []
  const failed: string[] = []
  const typewriters = new Set<TypewriterHandle>()
  let finalMapping: Record<string, unknown> | undefined
  let streamText = ''

  const stopTypewriters = (finish: boolean) => {
    for (const handle of typewriters) {
      if (finish) handle.finish()
      else handle.cancel()
    }
    typewriters.clear()
  }

  const applyMapping = (key: string, value: unknown): void => {
    if (value === null || value === undefined || value === '') return
    if (filledKeys.has(key)) return
    filledKeys.add(key)

    const matchedLabel = matchLabel(key, labels)
    if (!matchedLabel) {
      if (!failed.includes(key)) failed.push(key)
      return
    }
    // 不同别名（例如 Name/name）可能匹配到同一字段，只采用首次回填的值。
    if (success.includes(matchedLabel)) return

    const matchedFields = fields.filter((f) => f.label === matchedLabel)
    let anySuccess = false
    for (const field of matchedFields) {
      if (useTypewriter) {
        const handle = typewriteFieldValue(field, value)
        if (handle.animated) typewriters.add(handle)
        if (handle.success) anySuccess = true
      } else if (fillFieldValue(field, value)) {
        anySuccess = true
      }
    }

    if (anySuccess) {
      if (!success.includes(matchedLabel)) success.push(matchedLabel)
      options.onFieldFilled?.(matchedLabel, value)
    } else if (!failed.includes(key)) {
      failed.push(key)
    }
  }

  const streamCallbacks: StreamCallbacks = {
    onToken: (token) => {
      throwIfAborted(options.signal)
      streamText += token
      onChunk?.(token)
    },
    onField: (key, value) => {
      throwIfAborted(options.signal)
      applyMapping(key, value)
    },
    onComplete: (mapping) => {
      finalMapping = mapping
    },
    onError: (err) => {
      debug('Stream error:', err.message)
    },
  }

  debug(
    'Calling LLM adapter (stream):',
    options.llmAdapter.name,
    'model:',
    request.model
  )
  const t1 = performance.now()

  try {
    const returnedMapping = await options.llmAdapter.callStream(
      request,
      streamCallbacks
    )
    throwIfAborted(options.signal)
    if (returnedMapping) finalMapping = returnedMapping

    // 自定义适配器可能只调用 onToken，不实现 onComplete/finalize；此处兜底解析。
    if (!finalMapping && streamText.trim()) {
      finalMapping = parseJsonFromLLMResponse(streamText)
    }

    debug(
      'Stream LLM response complete',
      `(${((performance.now() - t1) / 1000).toFixed(2)}s)`
    )

    // 最终 mapping 兜底：只补填流式阶段尚未处理的字段
    if (finalMapping) {
      for (const [key, value] of Object.entries(finalMapping)) {
        applyMapping(key, value)
      }
    }

    // 正常完成时，把动画尚未播完的字段直接落到最终值
    stopTypewriters(true)
  } catch (error) {
    stopTypewriters(false)
    if (options.signal?.aborted) throw createAbortError()
    throw error
  }

  const result: FillResult = { success, failed }
  debug(
    'Fill result:',
    result,
    `(total: ${((performance.now() - t0) / 1000).toFixed(2)}s)`
  )
  return result
}
