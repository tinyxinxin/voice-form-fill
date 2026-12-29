<p align="center">
  <img src="./docs/assets/banner.zh-CN.png" alt="voice-form-fill – 语音与文本，自然填写表单。">
</p>

<p align="center">
  <a href="#快速开始"><strong>快速开始</strong></a>
  &nbsp; · &nbsp;
  <a href="#组件-api"><strong>组件 API</strong></a>
  &nbsp; · &nbsp;
  <a href="#进阶用法"><strong>进阶用法</strong></a>
  &nbsp; · &nbsp;
  <a href="#贡献"><strong>贡献</strong></a>
</p>

<p align="center">
  <a href="https://github.com/tinyxinxin/voice-form-fill/releases/latest"><img src="https://img.shields.io/github/v/release/tinyxinxin/voice-form-fill?color=1989fa" alt="最新版本"></a>
  <a href="https://www.npmjs.com/package/voice-form-fill"><img src="https://img.shields.io/npm/v/voice-form-fill?color=1989fa" alt="npm 版本"></a>
  <a href="./LICENSE"><img src="https://img.shields.io/npm/l/voice-form-fill?color=blue" alt="MIT 许可证"></a>
</p>

---

<p align="center">一个轻量的 Vue 3 智能填表组件。用语音或文字自然描述信息，大模型会自动提取结构化字段，并在流式响应过程中将它们填入表单。</p>

<p align="center">
  <a href="./README.md">English</a> ·
  <a href="./README.zh-CN.md">简体中文</a>
</p>

## 主要功能

1. 🎤 **语音或文本输入** — 内置浏览器 Web Speech API（免费，支持 Chrome/Edge）和面向中文优化的讯飞语音识别，也可以切换到文本标签页。
2. 🧩 **可插拔的适配器** — 支持 DeepSeek、OpenAI 以及任何 OpenAI 兼容接口，如 Ollama、vLLM。无需改动核心即可接入自定义 LLM 或语音适配器。
3. ⚡ **流式实时填表** — 大模型每输出一段内容，对应字段就会即时回填，并支持打字机动画。在文本标签页关闭 **Streaming** 可切换为非流式请求。
4. 🛑 **可取消、可观测** — 关闭面板、点击 **Cancel** 或卸载组件即可中止请求。网络、HTTP、SSE 和 JSON 解析错误会通过 `fill-error` 事件和面板反馈，不会被静默吞掉。
5. 📝 **灵活的表单数据结构** — 支持带 `childrenList` 的嵌套结构或扁平对象。流式输出期间，扁平对象的字段会实时写回原对象。
6. 🔌 **框架无关的核心** — 字段提取、匹配和回填逻辑不依赖 Vue，并附带完整的 TypeScript 类型声明。
7. 🎨 **开箱即用的界面** — 悬浮麦克风按钮、带语音和文本标签页的底部面板、提交前可编辑的语音识别结果，以及可自定义的插槽。
8. 📦 **零运行时依赖** — 仅 Vue 3 作为 peer 依赖，其余功能均使用浏览器原生 API。

## 快速开始

### 安装

```bash
npm install voice-form-fill
```

### 基础用法

```vue
<template>
  <div>
    <!-- 你的表单字段 -->
    <input v-model="formData[0].childrenList[0].value" placeholder="姓名" />
    <input v-model="formData[0].childrenList[1].value" placeholder="手机号" />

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
      { title: '姓名', componentType: '0', value: '' },
      { title: '手机号', componentType: '0', value: '' },
    ],
  },
])

function onComplete(result) {
  console.log('已填充:', result.success)
  console.log('未匹配:', result.failed)
}
</script>
```

在本地运行内置演示：

```bash
git clone https://github.com/tinyxinxin/voice-form-fill
cd voice-form-fill
pnpm install
pnpm dev
```

在本地 `.env` 文件中配置 `VITE_DEEPSEEK_API_KEY` 即可试用演示，请勿提交你的密钥。

## 配置说明

### LLM 适配器

```vue
<!-- DeepSeek（默认，推荐中文场景） -->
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

<!-- Ollama / 本地模型（API Key 可留空） -->
<VoiceFormFill
  llm-adapter="generic"
  api-key=""
  :llm-config="{
    baseUrl: 'http://localhost:11434/v1',
    model: 'llama3'
  }"
/>
```

### 语音识别适配器

```vue
<!-- Web Speech API（默认，免费，需 Chrome/Edge） -->
<VoiceFormFill stt-adapter="web-speech" />

<!-- 讯飞语音识别（中文优化，需配置 appId） -->
<VoiceFormFill
  stt-adapter="xunfei"
  :stt-config="{
    xunfei: {
      appId: 'your-xunfei-app-id',
      wsUrl: 'wss://iat-api.xfyun.cn/v2/iat'
    }
  }"
/>

<!-- 纯文本模式 -->
<VoiceFormFill stt-adapter="none" />
```

## 支持的提供商

### LLM 服务

| 提供商 | 适配器 | 说明 |
|--------|--------|------|
| DeepSeek | `deepseek` | 默认选项，推荐中文场景 |
| OpenAI | `openai` | 支持 OpenAI 对话模型 |
| Ollama（本地部署） | `generic` | API Key 可留空 |
| vLLM、LocalAI 及其他 OpenAI 兼容接口 | `generic` | 配置 `llmConfig.baseUrl` 和 `model` |

### 语音转文本服务

| 提供商 | 适配器 | 说明 |
|--------|--------|------|
| Web Speech API | `web-speech` | 免费，需 Chrome/Edge |
| 讯飞语音识别 | `xunfei` | 需配置 `appId` 和 `wsUrl` |
| 纯文本模式 | `none` | 打开面板后直接进入文本标签页 |

## 组件 API

### Props

| 属性 | 类型 | 默认值 | 说明 |
|------|------|--------|------|
| `formData` | `Record<string, any>[] \| Record<string, any>` | — | 表单数据，支持 `childrenList` 嵌套结构或扁平对象；扁平对象会实时写回 |
| `apiKey` | `string` | — | LLM API Key；使用 `generic` 本地模型时可留空 |
| `title` | `string` | `'Voice Form Fill'` | 面板标题 |
| `llmAdapter` | `'deepseek' \| 'openai' \| 'generic'` | `'deepseek'` | LLM 提供商 |
| `llmConfig` | `{ baseUrl?, model?, temperature?, maxTokens? }` | — | LLM 配置选项 |
| `sttAdapter` | `'web-speech' \| 'xunfei' \| 'none'` | `'web-speech'` | 语音识别提供商 |
| `sttConfig` | `object` | — | STT 配置选项（`lang`、`continuous`、`interimResults`、`xunfei`） |
| `textInput` | `boolean` | `true` | 显示文本输入标签页 |
| `visible` | `boolean` | `false` | 面板可见性（支持 `v-model`） |
| `debug` | `boolean` | `false` | 启用调试日志 |

### 事件

| 事件 | 参数 | 说明 |
|------|------|------|
| `fill-start` | — | 填充开始 |
| `fill-complete` | `{ success: string[], failed: string[] }` | 填充完成 |
| `fill-error` | `string` | 错误信息 |
| `field-filled` | `{ label: string, value: unknown }` | 单个字段已填充（流式/非流式均会触发） |
| `update:visible` | `boolean` | 面板可见性变化 |

### 插槽

| 插槽 | 参数 | 说明 |
|------|------|------|
| `trigger` | `{ toggle, recording, visible }` | 替换默认触发按钮 |
| `header` | `{ title, close }` | 替换默认面板头部 |
| `result` | `{ data, success, failed, loading, reset }` | 替换默认结果展示，`data` 为 `{ success, failed } \| null` |

### 交互与错误处理

- **确认后填充** — 语音转写完成后，文本会保留在语音标签页的可编辑框中，点击 **Fill Form** 才会发起填充。
- **取消请求** — 关闭面板、卸载组件或点击 **Cancel** 会中止在途请求，并停止打字机动画。
- **流式错误** — 网络错误、HTTP 错误、无效 SSE 或无法解析的 JSON 会通过 `fill-error` 事件和界面错误提示反馈，不会伪装成成功结果。
- **动态配置** — 修改 `apiKey`、`llmAdapter`、`llmConfig` 等属性后，下一次请求立即使用新配置，无需重新挂载组件。
- **非流式模式** — 在文本标签页关闭 **Streaming** 开关即可使用非流式填充。

### 调试日志

通过 `debug` 属性或 `setDebug` API 开启详细的运行日志，方便排查问题：

```vue
<!-- 组件属性方式 -->
<VoiceFormFill :debug="true" ... />
```

```typescript
// 编程方式
import { setDebug } from 'voice-form-fill'

setDebug(true)  // 开启
setDebug(false) // 关闭（默认）
```

所有日志带有 `[VoiceFormFill]` 前缀，包含 LLM 调用耗时、语音识别状态变化、字段提取、匹配和填充等详细信息。警告和错误日志始终输出，不受 debug 开关影响。

## 进阶用法

### 使用 Composables

```typescript
import { useVoiceFormFill, useSttRecorder, DeepSeekAdapter } from 'voice-form-fill'

const { loading, result, error, execute } = useVoiceFormFill({
  llmAdapter: new DeepSeekAdapter(),
  apiKey: 'sk-xxx',
  formData: () => myFormData,
  onSuccess: (r) => console.log('已填充:', r),
})

// 文本填充
await execute('姓名张三，手机号13800138000')
```

`llmAdapter`、`apiKey`、`baseUrl`、`model`、`temperature` 和 `maxTokens` 均支持 ref 或 getter，并在每次执行时读取最新值。`onFieldFilled` 会在单个字段回填后触发，返回的 `cancel()` 会中止当前请求。

```typescript
const { loading, result, streamText, executeStream, cancel } = useVoiceFormFill({
  llmAdapter: () => adapter.value,
  apiKey: () => apiKey.value,
  formData: () => formData,
  onFieldFilled: (label, value) => console.log('已回填', label, value),
})
```

### 使用核心模块（不依赖 Vue）

```typescript
import { processVoiceFill, DeepSeekAdapter } from 'voice-form-fill'

const result = await processVoiceFill(
  '姓名张三，手机号13800138000',
  childrenList,
  {
    llmAdapter: new DeepSeekAdapter(),
    apiKey: 'sk-xxx',
  }
)
// result: { success: ['姓名', '手机号'], failed: [] }
```

核心函数额外支持 `temperature`、`maxTokens`、`signal`（AbortSignal）和 `onFieldFilled(label, value)` 回调。传入已中止的 `signal` 会抛出 `AbortError`。

### 流式填充（实时回填）

```typescript
import { processVoiceFillStream, DeepSeekAdapter } from 'voice-form-fill'

const result = await processVoiceFillStream(
  '姓名张三，手机号13800138000',
  childrenList,
  {
    llmAdapter: new DeepSeekAdapter(),
    apiKey: 'sk-xxx',
  },
  (token) => console.log(token), // 原始 token 回调
  true // 启用打字机动画（默认开启）
)
// 字段在 LLM 流式输出过程中即时回填，无需等待完整响应
```

### 自定义 LLM 适配器

```typescript
import type { LLMAdapter, LLMCallOptions, StreamCallbacks } from 'voice-form-fill'

class MyCustomAdapter implements LLMAdapter {
  readonly name = 'my-adapter'
  readonly defaultBaseUrl = 'https://my-api.example.com/v1'
  readonly defaultModel = 'my-model'

  async call(options: LLMCallOptions): Promise<Record<string, unknown>> {
    // 在这里实现非流式调用逻辑
    return {}
  }

  async callStream(
    options: LLMCallOptions,
    callbacks: StreamCallbacks
  ): Promise<Record<string, unknown> | void> {
    // 在这里实现流式调用逻辑
    callbacks.onToken?.('partial chunk')
    callbacks.onField?.('label', 'value')
    callbacks.onComplete?.({ /* 最终结果 */ })
  }
}
```

`callStream` 可以返回完整 mapping，也可以通过 `callbacks.onComplete` 提供。若两者都未提供，核心层会尝试解析已收到的 `onToken` 文本。`onField` 只应在字段值完整后触发；嵌套对象和数组不会在流中途被部分回填。

## 浏览器支持

| 功能 | Chrome | Edge | Safari | Firefox |
|------|--------|------|--------|---------|
| Web Speech API | ✅ | ✅ | ✅ | ❌ |
| 讯飞语音识别 | ✅ | ✅ | ✅ | ✅ |
| 文本输入 | ✅ | ✅ | ✅ | ✅ |

## 贡献

欢迎任何 Issues/Pull Requests！只需要将你的更改提交到此项目 ：)

### 如何贡献

你可以通过反馈问题、审核 Pull Request，或改进文档和示例来贡献。对于新功能的添加，请先通过 Issue 讨论方案。

### 开发环境

本项目使用 `pnpm` 管理依赖，并使用 `vitest` 运行测试。目前尚未配置 ESLint。

```bash
git clone https://github.com/tinyxinxin/voice-form-fill
cd voice-form-fill
pnpm install
pnpm test
pnpm run typecheck
pnpm run build
```

如需运行可编辑的实时演示，请执行 `pnpm dev`，并在 `.env` 中将密钥配置为 `VITE_DEEPSEEK_API_KEY`。

## License

MIT
