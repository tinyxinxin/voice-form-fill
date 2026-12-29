<p align="center">
  <img src="./docs/assets/banner.png" alt="voice-form-fill – Voice &amp; text to structured forms.">
</p>

<p align="center">
  <a href="#quick-start"><strong>Quick Start</strong></a>
  &nbsp; · &nbsp;
  <a href="#component-api"><strong>Component API</strong></a>
  &nbsp; · &nbsp;
  <a href="#advanced-usage"><strong>Advanced Usage</strong></a>
  &nbsp; · &nbsp;
  <a href="#contributing"><strong>Contributing</strong></a>
</p>

<p align="center">
  <a href="https://github.com/tinyxinxin/voice-form-fill/releases/latest"><img src="https://img.shields.io/github/v/release/tinyxinxin/voice-form-fill?color=1989fa" alt="Latest release"></a>
  <a href="https://www.npmjs.com/package/voice-form-fill"><img src="https://img.shields.io/npm/v/voice-form-fill?color=1989fa" alt="npm version"></a>
  <a href="https://github.com/tinyxinxin/voice-form-fill/actions"><img src="https://img.shields.io/badge/node-%3E%3D18-339933" alt="Node.js 18+"></a>
  <a href="./LICENSE"><img src="https://img.shields.io/npm/l/voice-form-fill?color=blue" alt="MIT License"></a>
</p>

---

<p align="center">A lightweight Vue 3 component for filling forms with your voice or plain text. Speak naturally, let an LLM extract structured fields, and watch them fill in as the response streams back.</p>

<p align="center">
  <a href="./README.zh-CN.md">简体中文</a> ·
  <a href="./README.md">English</a>
</p>

## Key Features

1. 🎤 **Speech or text input** — Built-in Web Speech API (free, Chrome/Edge) and iFlytek ASR for Chinese, or use the text tab with any STT adapter.
2. 🧩 **Pluggable adapters** — DeepSeek, OpenAI, and any OpenAI-compatible API such as Ollama or vLLM. Add your own LLM or speech adapter without touching the core.
3. ⚡ **Streaming form fill** — Fields fill as model tokens arrive, with optional typewriter animation. Turn streaming off in the text tab for a regular request.
4. 🛑 **Cancellable and observable** — Stop a fill by closing the panel, clicking Cancel, or unmounting. Errors surface through the `fill-error` event and the panel instead of being swallowed.
5. 📝 **Flexible form data** — Use nested `childrenList` structures or a flat object. Flat fields update live while the model is still streaming.
6. 🔌 **Framework-agnostic core** — Extraction, matching, and filling work without Vue, and full TypeScript declarations are included.
7. 🎨 **Ready-made UI** — Floating mic button, bottom panel with voice and text tabs, speech preview before submission, and customizable slots.
8. 📦 **Zero runtime dependencies** — Vue 3 is the only peer dependency; everything else uses native browser APIs.

## Quick Start

### Install

```bash
npm install voice-form-fill
```

### Basic Usage

```vue
<template>
  <div>
    <!-- Your form fields -->
    <input v-model="formData[0].childrenList[0].value" placeholder="Name" />
    <input v-model="formData[0].childrenList[1].value" placeholder="Phone" />

    <VoiceFormFill
      :form-data="formData"
      api-key="sk-your-deepseek-api-key"
      @fill-complete="onComplete"
    />
  </div>
</template>

<script setup>
import { ref } from 'vue'
import { VoiceFormFill } from 'voice-form-fill'
import 'voice-form-fill/style.css'

const formData = ref([
  {
    childrenList: [
      { title: 'Name', componentType: '0', value: '' },
      { title: 'Phone', componentType: '0', value: '' },
    ],
  },
])

function onComplete(result) {
  console.log('Filled:', result.success)
  console.log('Not matched:', result.failed)
}
</script>
```

Try it locally with the included demo:

```bash
git clone https://github.com/tinyxinxin/voice-form-fill
cd voice-form-fill
pnpm install
pnpm dev
```

Set `VITE_DEEPSEEK_API_KEY` in a local `.env` file for the demo. Never commit your key.

## Configuration

### LLM Adapters

```vue
<!-- DeepSeek (default) -->
<VoiceFormFill
  llm-adapter="deepseek"
  api-key="sk-your-deepseek-key"
/>

<!-- OpenAI -->
<VoiceFormFill
  llm-adapter="openai"
  api-key="sk-your-openai-key"
  :llm-config="{ model: 'gpt-4o' }"
/>

<!-- Ollama / local models (API key optional) -->
<VoiceFormFill
  llm-adapter="generic"
  api-key=""
  :llm-config="{
    baseUrl: 'http://localhost:11434/v1',
    model: 'llama3'
  }"
/>
```

### STT (Speech-to-Text) Adapters

```vue
<!-- Web Speech API (default, free, Chrome/Edge only) -->
<VoiceFormFill stt-adapter="web-speech" />

<!-- iFlytek ASR (Chinese optimized) -->
<VoiceFormFill
  stt-adapter="xunfei"
  :stt-config="{
    xunfei: {
      appId: 'your-xunfei-app-id',
      wsUrl: 'wss://iat-api.xfyun.cn/v2/iat'
    }
  }"
/>

<!-- Text-only mode -->
<VoiceFormFill stt-adapter="none" />
```

## Supported Providers

### LLM Services

| Provider | Adapter | Notes |
|----------|---------|-------|
| DeepSeek | `deepseek` | Default; recommended for Chinese input |
| OpenAI | `openai` | Any OpenAI chat model |
| Ollama (self-hosted) | `generic` | API key may be empty |
| vLLM, LocalAI, other OpenAI-compatible APIs | `generic` | Set `llmConfig.baseUrl` and `model` |

### Speech-to-Text Services

| Provider | Adapter | Notes |
|----------|---------|-------|
| Web Speech API | `web-speech` | Free; requires Chrome or Edge |
| iFlytek ASR (Xunfei) | `xunfei` | Requires `appId` and `wsUrl` |
| Text only | `none` | Opens directly on the text tab |

## Component API

### Props

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| `formData` | `Record<string, any>[] \| Record<string, any>` | — | Form data with `childrenList` or a flat object; flat fields update live |
| `apiKey` | `string` | — | LLM API key; optional for local `generic` models |
| `title` | `string` | `'Voice Form Fill'` | Panel title |
| `llmAdapter` | `'deepseek' \| 'openai' \| 'generic'` | `'deepseek'` | LLM provider |
| `llmConfig` | `{ baseUrl?, model?, temperature?, maxTokens? }` | — | LLM options |
| `sttAdapter` | `'web-speech' \| 'xunfei' \| 'none'` | `'web-speech'` | Speech-to-text provider |
| `sttConfig` | `object` | — | STT options (`lang`, `continuous`, `interimResults`, `xunfei`) |
| `textInput` | `boolean` | `true` | Show the text input tab |
| `visible` | `boolean` | `false` | Panel visibility (supports `v-model`) |
| `debug` | `boolean` | `false` | Enable debug logging |

### Events

| Event | Payload | Description |
|-------|---------|-------------|
| `fill-start` | — | Fill process started |
| `fill-complete` | `{ success: string[], failed: string[] }` | Fill completed |
| `fill-error` | `string` | Error message |
| `field-filled` | `{ label: string, value: unknown }` | Individual field filled (streaming and non-streaming) |
| `update:visible` | `boolean` | Panel visibility changed |

### Slots

| Slot | Props | Description |
|------|-------|-------------|
| `trigger` | `{ toggle, recording, visible }` | Replaces the default trigger button |
| `header` | `{ title, close }` | Replaces the default panel header |
| `result` | `{ data, success, failed, loading, reset }` | Replaces the default result display; `data` is `{ success, failed } \| null` |

### Interaction and Error Handling

- **Confirm before filling** — Finalized speech stays editable in the voice tab until you click **Fill Form**.
- **Cancellation** — Closing the panel, unmounting the component, or clicking **Cancel** aborts the in-flight request and stops typewriter animations.
- **Stream errors** — Network, HTTP, invalid SSE, and JSON parse failures emit `fill-error` and show the error in the panel instead of returning a fake success.
- **Live configuration** — Changes to `apiKey`, `llmAdapter`, `llmConfig`, etc. apply to the next request without remounting.
- **Non-streaming mode** — Turn off the **Streaming** switch in the text tab to use the regular request path.

### Debug Logging

Enable detailed logs for troubleshooting with the `debug` prop or the `setDebug` API:

```vue
<!-- Component prop -->
<VoiceFormFill :debug="true" ... />
```

```typescript
// Programmatic API
import { setDebug } from 'voice-form-fill'

setDebug(true)  // enable
setDebug(false) // disable (default)
```

All logs are prefixed with `[VoiceFormFill]` and include timing info for LLM calls, STT state changes, field extraction, matching, and filling details. Warnings and errors always print regardless of the debug setting.

## Advanced Usage

### Using Composables

```typescript
import { useVoiceFormFill, useSttRecorder, DeepSeekAdapter } from 'voice-form-fill'

const { loading, result, error, execute } = useVoiceFormFill({
  llmAdapter: new DeepSeekAdapter(),
  apiKey: 'sk-xxx',
  formData: () => myFormData,
  onSuccess: (r) => console.log('Filled:', r),
})

// Fill via text
await execute('Name is John, phone is 13800138000')
```

`llmAdapter`, `apiKey`, `baseUrl`, `model`, `temperature`, and `maxTokens` accept refs or getters and are read at invocation time. `onFieldFilled` reports each filled field, and the returned `cancel()` aborts the active request.

```typescript
const { loading, result, streamText, executeStream, cancel } = useVoiceFormFill({
  llmAdapter: () => adapter.value,
  apiKey: () => apiKey.value,
  formData: () => formData,
  onFieldFilled: (label, value) => console.log('Filled', label, value),
})
```

### Using Core (Framework-Agnostic)

```typescript
import { processVoiceFill, DeepSeekAdapter } from 'voice-form-fill'

const result = await processVoiceFill(
  'Name is John, phone is 13800138000',
  childrenList,
  {
    llmAdapter: new DeepSeekAdapter(),
    apiKey: 'sk-xxx',
  }
)
// result: { success: ['Name', 'Phone'], failed: [] }
```

The core functions also accept `temperature`, `maxTokens`, `signal` (AbortSignal), and an `onFieldFilled(label, value)` callback. An already-aborted `signal` rejects with `AbortError`.

### Streaming (Real-Time Filling)

```typescript
import { processVoiceFillStream, DeepSeekAdapter } from 'voice-form-fill'

const result = await processVoiceFillStream(
  'Name is John, phone is 13800138000',
  childrenList,
  {
    llmAdapter: new DeepSeekAdapter(),
    apiKey: 'sk-xxx',
  },
  (token) => console.log(token), // raw token callback
  true // enable typewriter animation (default)
)
// Fields fill incrementally as the LLM streams tokens —
// no need to wait for the full response.
```

### Custom LLM Adapter

```typescript
import type { LLMAdapter, LLMCallOptions, StreamCallbacks } from 'voice-form-fill'

class MyCustomAdapter implements LLMAdapter {
  readonly name = 'my-adapter'
  readonly defaultBaseUrl = 'https://my-api.example.com/v1'
  readonly defaultModel = 'my-model'

  async call(options: LLMCallOptions): Promise<Record<string, unknown>> {
    // Your non-streaming implementation here
    return {}
  }

  async callStream(
    options: LLMCallOptions,
    callbacks: StreamCallbacks
  ): Promise<Record<string, unknown> | void> {
    // Your streaming implementation here
    callbacks.onToken?.('partial chunk')
    callbacks.onField?.('label', 'value')
    callbacks.onComplete?.({ /* final mapping */ })
  }
}
```

`callStream` may return the final mapping or provide it through `callbacks.onComplete`. If neither is provided, the core tries to parse the accumulated `onToken` text. Only call `onField` once a field value is complete; nested objects and arrays are never filled partially mid-stream.

## Browser Support

| Feature | Chrome | Edge | Safari | Firefox |
|---------|--------|------|--------|---------|
| Web Speech API | ✅ | ✅ | ✅ | ❌ |
| iFlytek ASR | ✅ | ✅ | ✅ | ✅ |
| Text Input | ✅ | ✅ | ✅ | ✅ |

## Contributing

Issues and Pull Requests are always welcome! Feel free to submit your changes to this project :)

### How to Contribute

You can contribute by reporting issues, reviewing pull requests, or improving documentation and examples. For new features, please open an Issue to discuss the approach first.

### Development Environment

This project uses `pnpm` for dependency management and `vitest` for tests. ESLint is not configured yet.

```bash
git clone https://github.com/tinyxinxin/voice-form-fill
cd voice-form-fill
pnpm install
pnpm test
pnpm run typecheck
pnpm run build
```

For an editable live demo, run `pnpm dev` and add your key to `.env` as `VITE_DEEPSEEK_API_KEY`.

## License

MIT
