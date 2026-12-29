import type { FieldMeta } from '../core/types'

export interface LLMCallOptions {
  apiKey: string
  baseUrl: string
  model: string
  formStructure: FieldMeta[]
  userText: string
  signal?: AbortSignal
  temperature?: number
  maxTokens?: number
}

/** 流式回调 */
export interface StreamCallbacks {
  /** 每次收到新 token 时调用 */
  onToken?: (token: string) => void
  /** 增量解析出新字段时调用 */
  onField?: (label: string, value: unknown) => void
  /** 流结束时调用，返回完整 mapping */
  onComplete?: (mapping: Record<string, unknown>) => void
  /** 出错时调用 */
  onError?: (error: Error) => void
}

export interface LLMAdapter {
  readonly name: string
  readonly defaultBaseUrl: string
  readonly defaultModel: string
  /** 非流式调用 */
  call(options: LLMCallOptions): Promise<Record<string, unknown>>
  /**
   * 流式调用，通过 callbacks 实时返回结果。
   * 实现可以在完成时返回完整 mapping；不返回时由 onComplete 或编排层兜底解析。
   */
  callStream(
    options: LLMCallOptions,
    callbacks: StreamCallbacks
  ): Promise<Record<string, unknown> | void>
}

/**
 * 构建发给大模型的 prompt
 */
export function buildPrompt(
  formStructure: FieldMeta[],
  userText: string
): string {
  return [
    '## Form Fields',
    JSON.stringify(formStructure, null, 2),
    '',
    '## User Input',
    userText,
    '',
    'Extract information from the user input that matches the above form fields.',
    'Return ONLY a JSON object where keys are the "label" values from form fields and values are the extracted information.',
    'For select/checkbox fields, use the exact option text.',
    'Return empty JSON object if nothing matches.',
  ].join('\n')
}

/**
 * 从 LLM 返回内容中解析 JSON
 */
export function parseJsonFromLLMResponse(
  content: string
): Record<string, unknown> {
  const ensureMapping = (value: unknown): Record<string, unknown> => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      throw new Error('LLM response must be a JSON object')
    }
    return value as Record<string, unknown>
  }

  // 尝试直接解析
  try {
    return ensureMapping(JSON.parse(content))
  } catch {
    // 尝试从 markdown code block 中提取
    const codeMatch = content.match(/```(?:json)?\s*([\s\S]*?)\s*```/)
    if (codeMatch) {
      try {
        return ensureMapping(JSON.parse(codeMatch[1]))
      } catch {
        // 继续尝试提取根 JSON 对象
      }
    }
    // 尝试提取 JSON 对象
    const jsonMatch = content.match(/\{[\s\S]*\}/)
    if (jsonMatch) {
      try {
        return ensureMapping(JSON.parse(jsonMatch[0]))
      } catch {
        // 抛出下方带原始响应的错误
      }
    }
    throw new Error(`Could not parse JSON from response:\n${content}`)
  }
}

/** 去除地址末尾的斜杠，避免拼接出双斜杠路径 */
export function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, '')
}

/** 每次请求使用的 LLM 配置快照，避免组件 props 修改后仍沿用旧值 */
export function resolveLLMCallOptions(
  options: LLMCallOptions,
  defaultModel: string,
  defaultBaseUrl: string
): LLMCallOptions {
  return {
    ...options,
    baseUrl: normalizeBaseUrl(options.baseUrl || defaultBaseUrl),
    model: options.model || defaultModel,
    temperature: options.temperature ?? 0.1,
    maxTokens: options.maxTokens ?? 2000,
  }
}
