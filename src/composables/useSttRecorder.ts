import {
  ref,
  onUnmounted,
  watch,
  toValue,
  type MaybeRefOrGetter,
} from 'vue'
import type { STTAdapter, STTState, STTError } from '../stt/types'
import { WebSpeechSTTAdapter } from '../stt/web-speech'
import { XunfeiSTTAdapter, type XunfeiSTTConfig } from '../stt/xunfei'
import { debug, warn } from '../core/logger'

export type STTAdapterType = 'web-speech' | 'xunfei' | 'none'

export interface UseSttRecorderOptions {
  adapter: MaybeRefOrGetter<STTAdapterType>
  sttConfig?: MaybeRefOrGetter<{
    lang?: string
    continuous?: boolean
    interimResults?: boolean
    xunfei?: XunfeiSTTConfig
  } | undefined>
  onText?: (text: string, isFinal: boolean) => void
  onError?: (error: STTError) => void
}

export function useSttRecorder(options: UseSttRecorderOptions) {
  const sttState = ref<STTState>('idle')
  const isRecording = ref(false)
  const interimText = ref('')

  let sttAdapter: STTAdapter | null = null

  function disposeAdapter(): void {
    sttAdapter?.destroy()
    sttAdapter = null
    isRecording.value = false
    interimText.value = ''
    sttState.value = 'idle'
  }

  function createAdapter(): STTAdapter | null {
    switch (toValue(options.adapter)) {
      case 'web-speech':
        return new WebSpeechSTTAdapter()
      case 'xunfei': {
        const cfg = toValue(options.sttConfig)?.xunfei
        if (!cfg?.appId || !cfg?.wsUrl) {
          warn('Xunfei adapter requires appId and wsUrl')
          return null
        }
        return new XunfeiSTTAdapter(cfg)
      }
      case 'none':
        return null
      default:
        return new WebSpeechSTTAdapter()
    }
  }

  function start(): void {
    const adapterType = toValue(options.adapter)
    debug('STT start, adapter:', adapterType)
    disposeAdapter()
    sttAdapter = createAdapter()
    if (!sttAdapter) {
      options.onError?.({
        code: 'NO_ADAPTER',
        message: 'No STT adapter available. Check your configuration.',
      })
      return
    }

    if (!sttAdapter.isSupported()) {
      options.onError?.({
        code: 'NOT_SUPPORTED',
        message: `${sttAdapter.name} is not supported in this browser`,
      })
      return
    }

    isRecording.value = true
    interimText.value = ''

    const currentAdapter = sttAdapter
    currentAdapter.onStateChange((state) => {
      if (sttAdapter !== currentAdapter) return
      debug('STT state changed:', state)
      sttState.value = state
      if (state === 'done' || state === 'error' || state === 'idle') {
        isRecording.value = false
      }
    })

    currentAdapter.onResult((text, isFinal) => {
      if (sttAdapter !== currentAdapter) return
      debug('STT result:', isFinal ? 'FINAL' : 'interim', text)
      interimText.value = isFinal ? '' : text
      if (isFinal) {
        isRecording.value = false
        // 单次听写结束后释放识别器和麦克风，避免 continuous 模式在后台继续收音
        disposeAdapter()
      }
      options.onText?.(text, isFinal)
    })

    currentAdapter.onError((err) => {
      if (sttAdapter !== currentAdapter) return
      isRecording.value = false
      sttState.value = 'error'
      options.onError?.(err)
    })

    try {
      const config = toValue(options.sttConfig)
      currentAdapter.start({
        lang: config?.lang ?? 'zh-CN',
        continuous: config?.continuous ?? true,
        interimResults: config?.interimResults ?? true,
      })
    } catch (err) {
      disposeAdapter()
      const message = err instanceof Error ? err.message : String(err)
      options.onError?.({ code: 'START_FAILED', message, original: err })
    }
  }

  function stop(): void {
    debug('STT stop')
    sttAdapter?.stop()
    isRecording.value = false
  }

  function cancel(): void {
    debug('STT cancel')
    disposeAdapter()
  }

  watch(
    () => toValue(options.adapter),
    () => {
      debug('STT adapter changed:', toValue(options.adapter))
      disposeAdapter()
    }
  )

  onUnmounted(() => {
    disposeAdapter()
  })

  return {
    sttState,
    isRecording,
    interimText,
    start,
    stop,
    cancel,
    isSupported: () => createAdapter()?.isSupported() ?? false,
  }
}
