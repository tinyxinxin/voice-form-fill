import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { h, nextTick } from 'vue'
import VoiceFormFill from './VoiceFormFill.vue'

const fetchMock = vi.fn()
const speech = {
  instances: [] as any[],
  supported: true,
}

function sse(tokens: string[]): Response {
  const encoder = new TextEncoder()
  const payload = tokens
    .map((token) => `data: ${JSON.stringify({ choices: [{ delta: { content: token } }] })}\n\n`)
    .join('') + 'data: [DONE]\n\n'
  return new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode(payload))
        controller.close()
      },
    }),
    { headers: { 'Content-Type': 'text/event-stream' } }
  )
}

class MockSpeechRecognition {
  lang = ''
  continuous = false
  interimResults = false
  onstart: (() => void) | null = null
  onend: (() => void) | null = null
  onerror: ((event: any) => void) | null = null
  onresult: ((event: any) => void) | null = null
  start = vi.fn()
  stop = vi.fn()
  abort = vi.fn()
  constructor() {
    speech.instances.push(this)
  }
}

function mountWidget(overrides: Record<string, unknown> = {}) {
  const formData = [
    {
      childrenList: [
        { title: 'Name', componentType: '0', value: '' },
        { title: 'Phone', componentType: '0', value: '' },
      ],
    },
  ]
  const wrapper = mount(VoiceFormFill, {
    props: {
      formData,
      apiKey: 'test-key',
      sttAdapter: 'none',
      ...overrides,
    },
    attachTo: document.body,
  })
  return { wrapper, formData }
}

async function openTextPanel(wrapper: ReturnType<typeof mount>) {
  await wrapper.find('.vff-trigger').trigger('click')
  if (wrapper.find('.vff-tab').exists()) {
    const tab = wrapper.findAll('.vff-tab').find((node) => node.text() === 'Text')
    expect(tab).toBeTruthy()
    await tab!.trigger('click')
  }
  expect(wrapper.find('textarea').exists()).toBe(true)
}

async function enterAndSubmit(wrapper: ReturnType<typeof mount>, text = 'Name is Alice') {
  await wrapper.find('textarea').setValue(text)
  await wrapper.find('.vff-submit-btn').trigger('click')
}

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  speech.instances = []
  speech.supported = true
  ;(window as any).SpeechRecognition = speech.supported ? MockSpeechRecognition : undefined
})

afterEach(() => {
  vi.unstubAllGlobals()
  delete (window as any).SpeechRecognition
  document.body.innerHTML = ''
})

describe('VoiceFormFill component', () => {
  it('shows only the text tab when STT is disabled and submits streaming by default', async () => {
    fetchMock.mockResolvedValueOnce(sse(['{"Name":"Alice"}']))
    const { wrapper, formData } = mountWidget()
    await openTextPanel(wrapper)
    expect(wrapper.find('textarea').exists()).toBe(true)

    await enterAndSubmit(wrapper)
    await flushPromises()

    const call = fetchMock.mock.calls[0]
    expect(call[0]).toBe('https://api.deepseek.com/v1/chat/completions')
    expect(JSON.parse(call[1].body).stream).toBe(true)
    expect(formData[0].childrenList[0].value).toBe('Alice')
    expect(wrapper.emitted('field-filled')).toEqual([[{ label: 'Name', value: 'Alice' }]])
    expect(wrapper.emitted('fill-complete')).toEqual([[{ success: ['Name'], failed: [] }]])
    expect(wrapper.text()).toContain('Stream Output')
  })

  it('uses updated provider, API key and config for the next request and supports non-streaming mode', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ choices: [{ message: { content: '{"Name":"Bob"}' } }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    )
    const { wrapper, formData } = mountWidget()
    await openTextPanel(wrapper)
    await wrapper.find('.vff-stream-toggle input').setValue(false)
    await wrapper.setProps({
      llmAdapter: 'openai',
      apiKey: 'new-key',
      llmConfig: { baseUrl: 'https://proxy.example/v1/', model: 'gpt-test', temperature: 0.4, maxTokens: 123 },
    })
    await enterAndSubmit(wrapper, 'Name Bob')
    await flushPromises()

    const call = fetchMock.mock.calls[0]
    expect(call[0]).toBe('https://proxy.example/v1/chat/completions')
    expect(call[1].headers.Authorization).toBe('Bearer new-key')
    expect(JSON.parse(call[1].body)).toMatchObject({
      model: 'gpt-test',
      temperature: 0.4,
      max_tokens: 123,
    })
    expect(JSON.parse(call[1].body).stream).toBeUndefined()
    expect(formData[0].childrenList[0].value).toBe('Bob')
  })

  it('updates flat form fields during stream and emits fill-error on a malformed stream', async () => {
    let controller!: ReadableStreamDefaultController<Uint8Array>
    fetchMock.mockResolvedValueOnce(
      new Response(new ReadableStream({
        start(c) {
          controller = c
        },
      }))
    )
    const form = { name: '', phone: '' }
    const { wrapper } = mountWidget({ formData: form })
    await openTextPanel(wrapper)
    await enterAndSubmit(wrapper, 'Name Alice, phone 123')

    const encoder = new TextEncoder()
    controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"{\\"name\\":\\"Alice\\"}"}}]}\n\n'))
    await flushPromises()
    expect(form.name).toBe('Alice')

    controller.enqueue(encoder.encode('data: broken-json\n\n'))
    controller.close()
    await flushPromises()
    expect(wrapper.emitted('fill-error')?.[0]?.[0]).toContain('Invalid JSON in LLM SSE event')
    expect(wrapper.find('.vff-error').exists()).toBe(true)
    expect(form.name).toBe('Alice')
  })

  it('closing the panel aborts an in-flight request and ignores its late response', async () => {
    let signal!: AbortSignal
    let rejectRequest!: (reason?: unknown) => void
    fetchMock.mockImplementationOnce((_url: string, init: RequestInit) => {
      signal = init.signal!
      return new Promise((_resolve, reject) => {
        rejectRequest = reject
      })
    })
    const { wrapper, formData } = mountWidget()
    await openTextPanel(wrapper)
    await enterAndSubmit(wrapper)
    expect(signal.aborted).toBe(false)

    await wrapper.find('.vff-panel-close').trigger('click')
    expect(signal.aborted).toBe(true)
    rejectRequest(new DOMException('Aborted', 'AbortError'))
    await flushPromises()

    expect(wrapper.emitted('fill-error')).toBeUndefined()
    expect(wrapper.emitted('fill-complete')).toBeUndefined()
    expect(formData[0].childrenList[0].value).toBe('')
    expect(wrapper.find('.vff-panel').exists()).toBe(false)
  })

  it('records voice into editable text without auto-submitting, then fills after confirmation', async () => {
    fetchMock.mockResolvedValueOnce(sse(['{"Name":"Voice User"}']))
    const { wrapper, formData } = mountWidget({ sttAdapter: 'web-speech' })
    await wrapper.find('.vff-trigger').trigger('click')
    await wrapper.find('.vff-mic-btn').trigger('click')
    expect(fetchMock).not.toHaveBeenCalled()
    const recognition = speech.instances[0]
    expect(recognition.start).toHaveBeenCalledTimes(1)

    recognition.onstart?.()
    recognition.onresult?.({
      resultIndex: 0,
      results: [{ isFinal: true, 0: { transcript: 'Name is Voice User' } }],
    })
    await nextTick()
    expect(fetchMock).not.toHaveBeenCalled()
    expect((wrapper.find('.vff-voice-confirm textarea').element as HTMLTextAreaElement).value).toBe('Name is Voice User')

    await wrapper.find('.vff-voice-confirm .vff-submit-btn').trigger('click')
    await flushPromises()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(formData[0].childrenList[0].value).toBe('Voice User')
  })

  it('unmount aborts active request and releases the speech recognizer', async () => {
    let signal!: AbortSignal
    fetchMock.mockImplementationOnce((_url: string, init: RequestInit) => {
      signal = init.signal!
      return new Promise(() => {})
    })
    const { wrapper } = mountWidget()
    await openTextPanel(wrapper)
    await enterAndSubmit(wrapper)
    wrapper.unmount()
    expect(signal.aborted).toBe(true)
  })

  it('allows submitting without an API key only for the local generic adapter', async () => {
    fetchMock.mockResolvedValueOnce(sse(['{"Name":"Local"}']))
    const { wrapper, formData } = mountWidget({ llmAdapter: 'generic', apiKey: '' })
    await openTextPanel(wrapper)
    expect(wrapper.find('.vff-hint').exists()).toBe(false)
    await wrapper.find('textarea').setValue('Name Local')
    expect(wrapper.find('.vff-submit-btn').attributes('disabled')).toBeUndefined()
    await wrapper.find('.vff-submit-btn').trigger('click')
    await flushPromises()
    expect(formData[0].childrenList[0].value).toBe('Local')
    expect(fetchMock.mock.calls[0][0]).toBe('http://localhost:11434/v1/chat/completions')
  })

  it('supports custom trigger/header/result slots and emits visibility updates', async () => {
    const custom = mount(VoiceFormFill, {
      props: { formData: [{ childrenList: [{ title: 'Name', componentType: '0', value: '' }] }], apiKey: 'k', sttAdapter: 'none' },
      slots: {
        trigger: (slotProps: any) => h('button', { class: 'custom-trigger', onClick: slotProps.toggle }, 'Speak'),
        header: (slotProps: any) => h('b', { class: 'custom-header', onClick: slotProps.close }, slotProps.title),
        result: (slotProps: any) => h('i', { class: 'custom-result' }, String(slotProps.loading)),
      },
      attachTo: document.body,
    })
    await custom.find('.custom-trigger').trigger('click')
    expect(custom.emitted('update:visible')).toEqual([[true]])
    expect(custom.find('.custom-header').text()).toBe('Voice Form Fill')
    await custom.find('.custom-header').trigger('click')
    expect(custom.emitted('update:visible')).toEqual([[true], [false]])
    custom.unmount()
  })

  it('initializes STT-disabled forms on text tab and respects textInput=false', async () => {
    fetchMock.mockResolvedValueOnce(sse(['{"Name":"Local"}']))
    const withText = mountWidget({ llmAdapter: 'generic', apiKey: '' })
    await withText.wrapper.find('.vff-trigger').trigger('click')
    expect(withText.wrapper.find('.vff-tabs').exists()).toBe(false)
    expect(withText.wrapper.find('textarea').exists()).toBe(true)
    withText.wrapper.unmount()

    const textDisabled = mountWidget({ textInput: false })
    await textDisabled.wrapper.find('.vff-trigger').trigger('click')
    expect(textDisabled.wrapper.find('textarea').exists()).toBe(false)
    expect(textDisabled.wrapper.find('.vff-tab').exists()).toBe(false)
    textDisabled.wrapper.unmount()
  })
})
