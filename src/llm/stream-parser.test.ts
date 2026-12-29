import { describe, expect, it, vi } from 'vitest'
import { parseSSEStream, StreamJsonParser } from './stream-parser'

function responseFrom(chunks: Array<string | Uint8Array>): Response {
  const encoder = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(typeof chunk === 'string' ? encoder.encode(chunk) : chunk)
      }
      controller.close()
    },
  })
  return new Response(stream)
}

function sseResponse(tokens: string[], splitAt?: number): Response {
  const text = tokens.map((t) => `data: ${JSON.stringify({ choices: [{ delta: { content: t } }] })}\n\n`).join('') + 'data: [DONE]\n\n'
  const bytes = new TextEncoder().encode(text)
  if (splitAt) {
    const chunks: Uint8Array[] = []
    for (let i = 0; i < bytes.length; i += splitAt) chunks.push(bytes.slice(i, i + splitAt))
    return responseFrom(chunks)
  }
  return responseFrom([bytes])
}

describe('StreamJsonParser', () => {
  it('emits complete fields across arbitrary character-level splits including escapes', () => {
    const onField = vi.fn()
    const onComplete = vi.fn()
    const parser = new StreamJsonParser({ onField, onComplete })
    const json = '{"Name":"张\\"三","Address":"Room 5,\\nBuilding {A}","Age":30,"Active":true}'
    parser.feed('prefix ')
    parser.feed('```json\n')
    for (const char of json) parser.feed(char)
    parser.feed('\n```')
    const result = parser.finalize()

    expect(onField.mock.calls).toEqual([
      ['Name', '张"三'],
      ['Address', 'Room 5,\nBuilding {A}'],
      ['Age', 30],
      ['Active', true],
    ])
    expect(result.Active).toBe(true)
    expect(onComplete).toHaveBeenCalledWith(result)
  })

  it('waits for nested arrays and objects instead of filling partial values', () => {
    const onField = vi.fn()
    const parser = new StreamJsonParser({ onField })
    parser.feed('{"Skills":["vue",')
    expect(onField).not.toHaveBeenCalled()
    parser.feed('"ts"],')
    expect(onField).toHaveBeenCalledWith('Skills', ['vue', 'ts'])
    parser.feed('"Address":{"City":"Wuhan"}}')
    expect(onField.mock.calls[1]).toEqual(['Address', { City: 'Wuhan' }])
    expect(parser.finalize()).toEqual({
      Skills: ['vue', 'ts'],
      Address: { City: 'Wuhan' },
    })
  })

  it('does not emit a numeric prefix before the number is complete', () => {
    const onField = vi.fn()
    const parser = new StreamJsonParser({ onField })
    parser.feed('{"Age":3')
    expect(onField).not.toHaveBeenCalled()
    parser.feed('0}')
    expect(onField).toHaveBeenCalledWith('Age', 30)
    parser.finalize()
  })

  it('emits at most once per key and rejects malformed final output', () => {
    const onField = vi.fn()
    const onError = vi.fn()
    const parser = new StreamJsonParser({ onField, onError })
    parser.feed('{"Name":"A"')
    expect(onField).toHaveBeenCalledTimes(1)
    expect(() => parser.finalize()).toThrow('Could not parse a JSON object')
    expect(onError).toHaveBeenCalledTimes(1)
  })
})

describe('parseSSEStream', () => {
  it('handles CRLF, multiline chunks, UTF-8 and role-only deltas', async () => {
    const encoder = new TextEncoder()
    const line = (obj: unknown) => `data: ${JSON.stringify(obj)}\r\n\r\n`
    const text =
      line({ choices: [{ delta: { role: 'assistant', content: '' } }] }) +
      line({ choices: [{ delta: { content: '{"Name":"张' } }] }) +
      line({ choices: [{ delta: { content: '三"}' } }] }) +
      'data: [DONE]\r\n\r\n'
    const bytes = encoder.encode(text)
    const chunks: Uint8Array[] = []
    for (let i = 0; i < bytes.length; i += 7) chunks.push(bytes.slice(i, i + 7))

    const onToken = vi.fn()
    const onField = vi.fn()
    const result = await parseSSEStream(responseFrom(chunks), { onToken, onField })
    expect(result).toEqual({ Name: '张三' })
    expect(onToken.mock.calls.map((c) => c[0])).toEqual(['{"Name":"张', '三"}'])
    expect(onField).toHaveBeenCalledWith('Name', '张三')
  })

  it('propagates network/read aborts as AbortError without reporting them as API errors', async () => {
    const controller = new AbortController()
    const abortError = new DOMException('Aborted', 'AbortError')
    const stream = new ReadableStream<Uint8Array>({
      start(streamController) {
        streamController.error(abortError)
      },
    })
    const onError = vi.fn()
    await expect(parseSSEStream(new Response(stream), { onError })).rejects.toMatchObject({
      name: 'AbortError',
    })
    expect(onError).not.toHaveBeenCalled()
    expect(controller.signal.aborted).toBe(false)
  })

  it('notifies onError and throws when SSE is malformed or body is missing', async () => {
    const onError = vi.fn()
    await expect(parseSSEStream(responseFrom(['data: {not-json}\n\n']), { onError }))
      .rejects.toThrow('Invalid JSON in LLM SSE event')
    expect(onError).toHaveBeenCalledTimes(1)

    const onError2 = vi.fn()
    const response = new Response(null)
    Object.defineProperty(response, 'body', { value: null })
    await expect(parseSSEStream(response, { onError: onError2 }))
      .rejects.toThrow('Response body is not readable')
    expect(onError2).toHaveBeenCalledTimes(1)
  })

  it('supports SSE without spaces and splits a CRLF event across reads', async () => {
    const result = await parseSSEStream(
      responseFrom(['data:{"choices":[{"delta":{"content":"{\\"Name\\":\\"Li\\"}"}}]}\r', '\n\r', '\ndata:[DONE]\r\n\r\n']),
      {}
    )
    expect(result).toEqual({ Name: 'Li' })
  })
})
