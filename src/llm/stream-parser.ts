import type { StreamCallbacks } from './types'

interface JsonStringToken {
  value: string
  end: number
}

function isWhitespace(char: string | undefined): boolean {
  return char === ' ' || char === '\n' || char === '\r' || char === '\t'
}

/** 跳过 JSON 中的空白字符 */
function skipWhitespace(text: string, index: number): number {
  let i = index
  while (i < text.length && isWhitespace(text[i])) i++
  return i
}

/**
 * 读取一个完整的 JSON 字符串 token。
 * 返回 null 表示字符串尚未接收完整或不是合法 JSON 字符串。
 */
function readStringToken(text: string, start: number): JsonStringToken | null {
  if (text[start] !== '"') return null

  let i = start + 1
  while (i < text.length) {
    const char = text[i]
    if (char === '\\') {
      i += 2
      continue
    }
    if (char === '"') {
      try {
        return {
          value: JSON.parse(text.slice(start, i + 1)) as string,
          end: i + 1,
        }
      } catch {
        return null
      }
    }
    i++
  }

  return null
}

/**
 * 查找从 start 开始的完整对象或数组的结束位置。
 * 同时跟踪嵌套的 [] / {}，并忽略字符串内部的括号。
 */
function findCompositeEnd(text: string, start: number): number {
  const stack: string[] = []
  let inString = false
  let i = start

  while (i < text.length) {
    const char = text[i]

    if (inString) {
      if (char === '\\') {
        i += 2
        continue
      }
      if (char === '"') inString = false
      i++
      continue
    }

    if (char === '"') {
      inString = true
    } else if (char === '{' || char === '[') {
      stack.push(char)
    } else if (char === '}' || char === ']') {
      const open = stack.pop()
      if (
        !open ||
        (open === '{' && char !== '}') ||
        (open === '[' && char !== ']')
      ) {
        return -1
      }
      if (stack.length === 0) return i
    }
    i++
  }

  return -1
}

/**
 * 从流式累积的 JSON 文本中提取已经完整的顶层键值对。
 * 此函数只解析完整的值，不会把半截字符串或未闭合的嵌套对象交给回填层。
 */
function findCompletePairs(
  buffer: string
): Array<{ key: string; value: unknown }> {
  const pairs: Array<{ key: string; value: unknown }> = []
  const rootStart = buffer.indexOf('{')
  if (rootStart === -1) return pairs

  let i = rootStart + 1
  while (i < buffer.length) {
    i = skipWhitespace(buffer, i)
    if (i >= buffer.length) break

    const separator = buffer[i]
    if (separator === '}') break
    if (separator === ',') {
      i++
      continue
    }

    const keyToken = readStringToken(buffer, i)
    if (!keyToken) break
    i = skipWhitespace(buffer, keyToken.end)
    if (buffer[i] !== ':') break
    i = skipWhitespace(buffer, i + 1)
    if (i >= buffer.length) break

    let value: unknown
    let valueEnd: number
    const valueStart = buffer[i]

    if (valueStart === '"') {
      const valueToken = readStringToken(buffer, i)
      if (!valueToken) break
      value = valueToken.value
      valueEnd = valueToken.end
    } else if (valueStart === '{' || valueStart === '[') {
      const closeIndex = findCompositeEnd(buffer, i)
      if (closeIndex === -1) break
      try {
        value = JSON.parse(buffer.slice(i, closeIndex + 1))
      } catch {
        break
      }
      valueEnd = closeIndex + 1
    } else {
      // 数字、布尔值、null 必须等到分隔符才能确定值已经完整。
      let end = i
      while (
        end < buffer.length &&
        !isWhitespace(buffer[end]) &&
        buffer[end] !== ',' &&
        buffer[end] !== '}'
      ) {
        end++
      }
      if (end >= buffer.length) break
      const raw = buffer.slice(i, end)
      if (!raw) break
      try {
        value = JSON.parse(raw)
      } catch {
        break
      }
      valueEnd = end
    }

    pairs.push({ key: keyToken.value, value })

    i = skipWhitespace(buffer, valueEnd)
    if (i >= buffer.length) break
    if (buffer[i] === ',') {
      i++
      continue
    }
    if (buffer[i] === '}') break
    // 值后面出现非法字符，等待更多数据也无法修复当前 JSON，停止本轮解析。
    break
  }

  return pairs
}

function isMapping(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function getStreamError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error))
}

/**
 * 流式 JSON 增量解析器
 *
 * 随着 LLM 流式输出 token，逐步解析已经完整的键值对并触发 onField。
 * 嵌套对象/数组、转义字符以及被任意网络分片拆开的 token 都会等到完整后再回填。
 */
export class StreamJsonParser {
  private callbacks: StreamCallbacks
  private buffer = ''
  private parsed: Set<string> = new Set()
  private finished = false

  constructor(callbacks: StreamCallbacks) {
    this.callbacks = callbacks
  }

  /** 喂入新的文本片段 */
  feed(chunk: string): void {
    if (this.finished || !chunk) return

    this.buffer += chunk
    const pairs = findCompletePairs(this.buffer)

    for (const { key, value } of pairs) {
      if (this.parsed.has(key)) continue
      this.parsed.add(key)

      if (value == null || value === '') continue
      this.callbacks.onField?.(key, value)
    }
  }

  /** 标记流结束，解析并返回完整结果；无法解析时抛出错误 */
  finalize(): Record<string, unknown> {
    if (this.finished) {
      throw new Error('StreamJsonParser has already been finalized')
    }
    this.finished = true

    const mapping = this.parseFinalBuffer()
    if (!mapping) {
      const error = new Error('Could not parse a JSON object from stream')
      this.callbacks.onError?.(error)
      throw error
    }

    // 兜底：如果流式阶段没有识别出某些字段（例如根对象藏在代码块中），
    // 在完成阶段仍然补发 onField。
    for (const [key, value] of Object.entries(mapping)) {
      if (this.parsed.has(key)) continue
      this.parsed.add(key)
      if (value == null || value === '') continue
      this.callbacks.onField?.(key, value)
    }

    this.callbacks.onComplete?.(mapping)
    return mapping
  }

  private parseFinalBuffer(): Record<string, unknown> | null {
    try {
      const parsed = JSON.parse(this.buffer)
      return isMapping(parsed) ? parsed : null
    } catch {
      // 继续尝试从说明文字或 Markdown 代码块中提取
    }

    const codeBlock = this.buffer.match(/```(?:json)?\s*([\s\S]*?)\s*```/)
    if (codeBlock) {
      try {
        const parsed = JSON.parse(codeBlock[1])
        if (isMapping(parsed)) return parsed
      } catch {
        // 继续尝试定位根对象
      }
    }

    const rootStart = this.buffer.indexOf('{')
    if (rootStart !== -1) {
      const rootEnd = findCompositeEnd(this.buffer, rootStart)
      if (rootEnd !== -1) {
        try {
          const parsed = JSON.parse(this.buffer.slice(rootStart, rootEnd + 1))
          if (isMapping(parsed)) return parsed
        } catch {
          // 所有解析方式均失败
        }
      }
    }

    return null
  }
}

function isAbortError(error: unknown): boolean {
  return (
    (typeof DOMException !== 'undefined' &&
      error instanceof DOMException &&
      error.name === 'AbortError') ||
    (error instanceof Error && error.name === 'AbortError')
  )
}

function readErrorMessage(error: unknown): string {
  if (typeof error === 'string') return error
  if (isMapping(error) && typeof error.message === 'string') {
    return error.message
  }
  return 'Unknown LLM stream error'
}

/**
 * 解析 SSE (Server-Sent Events) 流
 *
 * 从 fetch ReadableStream 中读取 data: 事件并提取 delta.content，
 * 喂入 StreamJsonParser 进行增量解析。网络、协议或最终 JSON 解析
 * 失败时，会通知 onError 并向调用方抛出异常。
 */
export async function parseSSEStream(
  response: Response,
  callbacks: StreamCallbacks
): Promise<Record<string, unknown>> {
  const parser = new StreamJsonParser(callbacks)
  const reader = response.body?.getReader()

  if (!reader) {
    const error = new Error('Response body is not readable')
    callbacks.onError?.(error)
    throw error
  }

  const decoder = new TextDecoder()
  let sseBuffer = ''

  const consumeLine = (line: string): void => {
    const normalized = line.endsWith('\r') ? line.slice(0, -1) : line
    if (!normalized.startsWith('data:')) return

    const data = normalized.slice(5).trimStart()
    if (!data || data === '[DONE]') return

    let event: Record<string, any>
    try {
      event = JSON.parse(data)
    } catch {
      throw new Error('Invalid JSON in LLM SSE event')
    }

    if (event.error) {
      throw new Error(`LLM stream error: ${readErrorMessage(event.error)}`)
    }

    const delta = event.choices?.[0]?.delta?.content
    if (typeof delta === 'string' && delta.length > 0) {
      callbacks.onToken?.(delta)
      parser.feed(delta)
    }
  }

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break

      sseBuffer += decoder.decode(value, { stream: true })
      const lines = sseBuffer.split('\n')
      sseBuffer = lines.pop() ?? ''
      for (const line of lines) consumeLine(line)
    }

    sseBuffer += decoder.decode()
    if (sseBuffer) {
      for (const line of sseBuffer.split('\n')) consumeLine(line)
    }
  } catch (error) {
    const streamError = getStreamError(error)
    if (!isAbortError(streamError)) {
      callbacks.onError?.(streamError)
    }
    try {
      await reader.cancel(streamError)
    } catch {
      // 流已经关闭或取消失败，不影响向上抛出原始错误
    }
    throw streamError
  } finally {
    reader.releaseLock()
  }

  try {
    return parser.finalize()
  } catch (error) {
    const parseError = getStreamError(error)
    // finalize 已经通知过 onError，这里只需要向上抛出。
    throw parseError
  }
}
