import { describe, expect, it, vi } from 'vitest'
import { normalizeFormData } from './form-data'
import { matchLabel, typewriteFieldValue } from './filler'
import { processVoiceFill, processVoiceFillStream } from './orchestrator'
import type { FormField } from './types'
import type { LLMAdapter, LLMCallOptions, StreamCallbacks } from '../llm/types'

function makeForm() {
  const form = [
    {
      childrenList: [
        { title: 'Name', componentType: '0', value: '' },
        {
          title: 'Gender',
          componentType: '1',
          value: '',
          childrenList: [{ title: 'Male' }, { title: 'Female' }],
        },
        { title: 'Skills', componentType: '2', value: [], childrenList: [{ title: 'Vue' }, { title: 'TS' }] },
      ],
    },
  ]
  return form
}

function adapterWith(call: LLMAdapter['call'], callStream: LLMAdapter['callStream']): LLMAdapter {
  return {
    name: 'test',
    defaultBaseUrl: 'https://example.test/v1/',
    defaultModel: 'test-model',
    call,
    callStream,
  }
}

describe('normalizeFormData', () => {
  it('uses live proxies for flat objects and preserves reactive object identity', () => {
    const form = { name: '', phone: '' }
    const { items, isFlat } = normalizeFormData([form])
    expect(isFlat).toBe(true)
    expect(items).toHaveLength(2)

    items[0].value = 'Alice'
    expect(form.name).toBe('Alice')

    const nested = makeForm()
    const normalized = normalizeFormData(nested)
    expect(normalized.isFlat).toBe(false)
    expect(normalized.items[0]).toBe(nested[0].childrenList[0])
  })

  it('accepts a single object, ignores non-objects/functions and skips forms with empty childrenList', () => {
    const single = normalizeFormData({ name: 'A', fn: () => 1 })
    expect(single.items.map((i) => i.title)).toEqual(['name'])
    expect(normalizeFormData([null, 'x', 3]).items).toEqual([])

    const empty = normalizeFormData([{ childrenList: [], name: '' }])
    expect(empty.isFlat).toBe(false)
    expect(empty.items).toEqual([])
  })
})

describe('matchLabel', () => {
  it('prefers prefix matches over an ambiguous substring', () => {
    expect(matchLabel('手机号', ['联系人手机号', '手机号码'])).toBe('手机号码')
    expect(matchLabel('  ', ['Name'])).toBeNull()
  })
})

describe('processVoiceFill', () => {
  it('passes form options, normalizes base URL and reports per-field fills', async () => {
    const fields = makeForm()[0].childrenList
    const call = vi.fn().mockResolvedValue({ Name: '李四', Gender: 'Female', Skills: ['Vue', 'TS'] })
    const onFieldFilled = vi.fn()
    const result = await processVoiceFill('...', fields, {
      llmAdapter: adapterWith(call, vi.fn()),
      apiKey: 'key',
      baseUrl: 'https://custom.test/v1///',
      model: 'custom',
      temperature: 0.3,
      maxTokens: 400,
      onFieldFilled,
    })

    expect(call.mock.calls[0][0]).toMatchObject({
      apiKey: 'key',
      baseUrl: 'https://custom.test/v1',
      model: 'custom',
      temperature: 0.3,
      maxTokens: 400,
      userText: '...',
    })
    expect(fields[1].value).toBe('Female')
    expect((fields[2] as any).isChecked.map((c: any) => c.title)).toEqual(['Vue', 'TS'])
    expect(result.success).toEqual(['Name', 'Gender', 'Skills'])
    expect(onFieldFilled).toHaveBeenCalledTimes(3)
  })

  it('does not fill after cancellation', async () => {
    const fields = makeForm()[0].childrenList
    const controller = new AbortController()
    const adapter = adapterWith(async () => {
      controller.abort()
      return { Name: 'Hidden' }
    }, vi.fn())
    await expect(processVoiceFill('x', fields, { llmAdapter: adapter, apiKey: '', signal: controller.signal }))
      .rejects.toMatchObject({ name: 'AbortError' })
    expect(fields[0].value).toBe('')
  })
})

describe('processVoiceFillStream', () => {
  it('fills incremental fields immediately, then finalizes typewriter values and deduplicates success', async () => {
    const fields = makeForm()[0].childrenList
    const adapter = adapterWith(vi.fn(), async (options: LLMCallOptions, callbacks: StreamCallbacks) => {
      expect(options.signal).toBeUndefined()
      callbacks.onToken?.('{"Name":"Alice"}')
      callbacks.onField?.('Name', 'Alice')
      callbacks.onField?.('Unknown', 'x')
      callbacks.onComplete?.({ Name: 'Alice', Gender: 'Female', Unknown: 'x' })
      return { Name: 'Alice', Gender: 'Female', Unknown: 'x' }
    })
    const chunks: string[] = []
    const onFieldFilled = vi.fn()
    const result = await processVoiceFillStream('text', fields, {
      llmAdapter: adapter, apiKey: 'k', onFieldFilled,
    }, (c) => chunks.push(c))

    expect(fields[0].value).toBe('Alice')
    expect(fields[1].value).toBe('Female')
    expect(chunks).toEqual(['{"Name":"Alice"}'])
    expect(result).toEqual({ success: ['Name', 'Gender'], failed: ['Unknown'] })
    expect(onFieldFilled).toHaveBeenCalledTimes(2)
  })

  it('cancels typewriter siblings on abort, rejects, and does not modify fields afterward', async () => {
    const fields = makeForm()[0].childrenList
    const controller = new AbortController()
    const adapter = adapterWith(vi.fn(), async (_o, callbacks) => {
      callbacks.onField?.('Name', 'A long name')
      // typewriter started; value is partial now
      controller.abort()
      await Promise.resolve()
      return {}
    })
    await expect(processVoiceFillStream('text', fields, {
      llmAdapter: adapter, apiKey: '', signal: controller.signal,
    })).rejects.toMatchObject({ name: 'AbortError' })
    const partial = fields[0].value
    expect(partial.length).toBeLessThan('A long name'.length)
    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(fields[0].value).toBe(partial)
  })

  it('returns complete animated value on normal stream completion', async () => {
    const fields = makeForm()[0].childrenList
    const adapter = adapterWith(vi.fn(), async (_o, callbacks) => {
      callbacks.onField?.('Name', 'A long final name')
      return {}
    })
    const result = await processVoiceFillStream('x', fields, {
      llmAdapter: adapter, apiKey: '', signal: undefined,
    })
    expect(fields[0].value).toBe('A long final name')
    expect(result.success).toEqual(['Name'])
  })

  it('parses onToken output even if a custom adapter does not return or emit onComplete', async () => {
    const fields = makeForm()[0].childrenList
    const adapter = adapterWith(vi.fn(), async (_o, callbacks) => {
      callbacks.onToken?.('{"Name":"Bob"}')
    })
    const result = await processVoiceFillStream('x', fields, { llmAdapter: adapter, apiKey: '' }, undefined, false)
    expect(fields[0].value).toBe('Bob')
    expect(result.success).toEqual(['Name'])
  })

  it('keeps the first value for duplicate aliases and never reports a label twice', async () => {
    const fields = makeForm()[0].childrenList
    const callbacksToUse: StreamCallbacks[] = []
    const adapter = adapterWith(vi.fn(), async (_o, callbacks) => {
      callbacksToUse.push(callbacks)
      callbacks.onField?.('name', 'First')
      callbacks.onField?.('Name', 'Second')
    })
    const result = await processVoiceFillStream('x', fields, { llmAdapter: adapter, apiKey: '' }, undefined, false)
    expect(fields[0].value).toBe('First')
    expect(result.success).toEqual(['Name'])
    expect(callbacksToUse).toHaveLength(1)
  })

  it('reports failed adapter streams without leaving typewriter timers behind', async () => {
    const fields = makeForm()[0].childrenList
    const adapter = adapterWith(vi.fn(), async (_o, callbacks) => {
      callbacks.onField?.('Name', 'Partial value')
      throw new Error('network down')
    })
    await expect(processVoiceFillStream('x', fields, { llmAdapter: adapter, apiKey: '' }))
      .rejects.toThrow('network down')
    const partial = fields[0].value
    await new Promise((resolve) => setTimeout(resolve, 160))
    expect(fields[0].value).toBe(partial)
  })
})

describe('typewriteFieldValue', () => {
  it('returns immediate handles for non-text and short values', () => {
    const fields: FormField[] = makeForm()[0].childrenList.map((item) => ({
      label: item.title,
      type: item.componentType === '1' ? 'select' : item.componentType === '2' ? 'checkbox' : 'input',
      _item: item,
    }))
    const handle = typewriteFieldValue(fields[0], 'Ab')
    expect(handle).toMatchObject({ success: true, animated: false })
    expect(fields[0]._item.value).toBe('Ab')
    expect(typewriteFieldValue(fields[1], 'Male')).toMatchObject({ animated: false })
    // componentType 来自提取后的 FormField：选择字段（1）即时回填
    const select = fields[1] as FormField
    const target = makeForm()[0].childrenList[1]
    expect(typewriteFieldValue({ ...select, _item: target }, 'Male')).toMatchObject({ animated: false })
    expect(target.value).toBe('Male')
    expect(fields[1]._item.value).toBe('Male')
  })
})
