import type { STTAdapter, STTState, STTError, STTStartOptions } from './types'
import { debug } from '../core/logger'

/**
 * 浏览器 Web Speech API 适配器（免费，Chrome/Edge 内置）
 */
export class WebSpeechSTTAdapter implements STTAdapter {
  readonly name = 'web-speech'

  private recognition: any = null
  private resultCb: ((text: string, isFinal: boolean) => void) | null = null
  private errorCb: ((error: STTError) => void) | null = null
  private stateCb: ((state: STTState) => void) | null = null
  private sttState: STTState = 'idle'

  isSupported(): boolean {
    const supported = 'SpeechRecognition' in window || 'webkitSpeechRecognition' in window
    debug('WebSpeech supported:', supported)
    return supported
  }

  start(options?: STTStartOptions): void {
    if (!this.isSupported()) {
      this.emitError({
        code: 'NOT_SUPPORTED',
        message: 'Web Speech API is not supported in this browser',
      })
      return
    }

    const SpeechAPI =
      (window as any).SpeechRecognition ||
      (window as any).webkitSpeechRecognition
    this.recognition = new SpeechAPI()

    this.recognition.lang =
      options?.lang ?? navigator.language ?? 'zh-CN'
    this.recognition.continuous = options?.continuous ?? true
    this.recognition.interimResults = options?.interimResults ?? true

    debug('WebSpeech starting, lang:', this.recognition.lang, 'continuous:', this.recognition.continuous)

    this.recognition.onstart = () => this.setState('recording')
    this.recognition.onerror = (event: any) => {
      // no-speech / aborted 属于正常交互状态，不作为错误抛给用户
      if (event.error === 'no-speech' || event.error === 'aborted') {
        debug('WebSpeech ended without result:', event.error)
        this.setState(event.error === 'aborted' ? 'idle' : 'done')
        return
      }
      this.emitError({
        code: event.error,
        message: `Speech recognition error: ${event.error}`,
      })
    }
    this.recognition.onend = () => {
      debug('WebSpeech onend, state:', this.sttState)
      if (this.sttState === 'recording' || this.sttState === 'requesting-mic') {
        this.setState('done')
      }
    }
    this.recognition.onresult = (event: any) => {
      let finalText = ''
      let interimText = ''
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i]
        if (result.isFinal) {
          finalText += result[0].transcript
        } else {
          interimText += result[0].transcript
        }
      }
      if (finalText || interimText) {
        this.resultCb?.((finalText || interimText).trim(), Boolean(finalText))
      }
    }

    this.setState('requesting-mic')
    this.recognition.start()
  }

  stop(): void {
    debug('WebSpeech stop')
    this.recognition?.stop()
  }

  cancel(): void {
    debug('WebSpeech cancel')
    // 先丢弃回调，再 abort，避免 onend 在取消后把状态改回 done/触发结果
    this.resultCb = null
    this.errorCb = null
    this.stateCb = null
    this.recognition?.abort()
    this.sttState = 'idle'
  }

  destroy(): void {
    this.cancel()
    if (this.recognition) {
      this.recognition.onstart = null
      this.recognition.onend = null
      this.recognition.onerror = null
      this.recognition.onresult = null
    }
    this.recognition = null
  }

  onResult(callback: (text: string, isFinal: boolean) => void): void {
    this.resultCb = callback
  }

  onError(callback: (error: STTError) => void): void {
    this.errorCb = callback
  }

  onStateChange(callback: (state: STTState) => void): void {
    this.stateCb = callback
  }

  private setState(state: STTState): void {
    this.sttState = state
    this.stateCb?.(state)
  }

  private emitError(error: STTError): void {
    this.setState('error')
    this.errorCb?.(error)
  }
}
