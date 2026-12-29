import type { FormField } from './types'
import { debug, warn, error } from './logger'

function normalize(text: string): string {
  return text.replace(/[\s\n\r*:：#：、，,。.]/g, '').toLowerCase()
}

/**
 * 模糊匹配 label
 */
export function matchLabel(target: string, labels: string[]): string | null {
  const n = normalize(target)
  if (!n) return null

  // 精确匹配
  for (const label of labels) {
    if (normalize(label) === n) {
      debug('Exact label match:', target, '->', label)
      return label
    }
  }

  // 包含匹配：优先匹配以输入开头/输入以字段名开头的字段，避免短关键词误命中
  for (const label of labels) {
    const nl = normalize(label)
    if (nl && (nl.startsWith(n) || n.startsWith(nl))) {
      debug('Fuzzy label match:', target, '->', label)
      return label
    }
  }

  for (const label of labels) {
    const nl = normalize(label)
    if (nl && (nl.includes(n) || n.includes(nl))) {
      debug('Fuzzy label match:', target, '->', label)
      return label
    }
  }

  debug('No label match for:', target, 'available labels:', labels)
  return null
}

/**
 * 回填单个字段值（直接修改 reactive 数据）
 */
export function fillFieldValue(
  field: FormField,
  value: unknown,
  onFilled?: (value: unknown) => void
): boolean {
  const item = field._item
  if (!item) return false

  const ct = String(item.componentType || '')

  try {
    switch (ct) {
      case '0': {
        item.value = value
        onFilled?.(value)
        debug('Filled input field', field.label, ':', value)
        return true
      }

      case '1': {
        const strValue = String(value ?? '')
        const matched = (item.childrenList || []).find(
          (c: any) => (c.title || c.name || '') === strValue
        )
        if (matched) {
          item.value = matched.title || matched.name || strValue
          onFilled?.(item.value)
          debug('Filled select field', field.label, ':', item.value)
        } else {
          const fuzzy = (item.childrenList || []).find((c: any) => {
            const t = c.title || c.name || ''
            return normalize(t) === normalize(strValue)
          })
          item.value = fuzzy
            ? fuzzy.title || fuzzy.name || strValue
            : strValue
          onFilled?.(item.value)
          debug('Filled select field (fuzzy)', field.label, ':', item.value)
        }
        return true
      }

      case '2':
      case '4':
      case '7': {
        const values = Array.isArray(value) ? value : [String(value ?? '')]
        const children = item.childrenList || []
        const isChecked: any[] = []
        const checkedTitles: string[] = []

        for (const v of values) {
          const strV = String(v ?? '')
          const matched = children.find((c: any) => (c.title || '') === strV)
          if (matched) {
            matched.isChecked = true
            isChecked.push(matched)
            checkedTitles.push(matched.title || strV)
          }
        }

        item.isChecked = isChecked
        item.value = checkedTitles
        onFilled?.(item.value)
        debug('Filled checkbox field', field.label, ':', checkedTitles)
        return true
      }

      case '5': {
        item.value = value
        onFilled?.(value)
        debug('Filled date field', field.label, ':', value)
        return true
      }

      case '8':
      case '10': {
        if (item.childrenList && item.childrenList.length > 0) {
          if (typeof value === 'object' && value !== null) {
            let filledAny = false
            for (const child of item.childrenList) {
              const childLabel = child.title
              const childValue = (value as Record<string, any>)[childLabel]
              if (childValue !== undefined) {
                child.value = childValue
                filledAny = true
              }
            }
            debug('Filled complex field', field.label, ':', value)
            if (filledAny) onFilled?.(value)
            return filledAny
          }
          return false
        }
        item.value = value
        onFilled?.(value)
        debug('Filled complex/fallback field', field.label, ':', value)
        return true
      }

      default: {
        warn(
          `Filling unknown componentType: "${ct}", attempting direct value assignment`
        )
        item.value = value
        onFilled?.(value)
        return true
      }
    }
  } catch (e) {
    error(`Fill field "${field.label}" failed:`, e)
    return false
  }
}

/**
 * 根据大模型返回的映射关系，批量回填表单字段
 */
export function fillFormByMapping(
  mapping: Record<string, unknown>,
  fields: FormField[],
  onFieldFilled?: (label: string, value: unknown) => void
): { success: string[]; failed: string[] } {
  const labels = Array.from(new Set(fields.map((f) => f.label)))
  const success: string[] = []
  const failed: string[] = []

  for (const [key, value] of Object.entries(mapping)) {
    if (value === null || value === undefined || value === '') {
      debug('Skipping empty value for key:', key)
      continue
    }

    const matchedLabel = matchLabel(key, labels)
    if (!matchedLabel) {
      failed.push(key)
      debug('No matching field for LLM key:', key)
      continue
    }

    const matchedFields = fields.filter((f) => f.label === matchedLabel)
    let anySuccess = false
    for (const field of matchedFields) {
      if (fillFieldValue(field, value)) {
        anySuccess = true
      }
    }

    if (anySuccess) {
      if (!success.includes(matchedLabel)) success.push(matchedLabel)
      onFieldFilled?.(matchedLabel, value)
    } else {
      failed.push(key)
    }
  }

  return { success, failed }
}

export interface TypewriterHandle {
  /** 是否已经成功回填（含非文本/短文本的即时回填） */
  success: boolean
  /** 是否启动了逐字动画 */
  animated: boolean
  /** 立即写入完整值并停止动画 */
  finish(): void
  /** 停止动画，不再继续写入（用于取消/中止） */
  cancel(): void
}

/**
 * 带逐字动画的回填：仅对文本类字段（input/date）做 typewriter 效果，
 * 在指定时长内完成，不受内容长度影响；下拉/复选等非文本字段即时回填。
 *
 * 返回的 handle 用于在处理完成时写入完整值，或取消时停止定时器。
 * 非动画字段会即时写入并返回 animated 为 false 的 handle。
 *
 * @param field - 目标字段
 * @param value - 填充值
 * @param duration - 动画总时长（毫秒），默认 120
 */
export function typewriteFieldValue(
  field: FormField,
  value: unknown,
  duration = 120
): TypewriterHandle {
  const immediate = (success: boolean): TypewriterHandle => ({
    success,
    animated: false,
    finish: () => {},
    cancel: () => {},
  })
  const ct = String(field._item?.componentType ?? '')

  // 非文本字段（下拉、复选等）以及数组/对象值直接回填，无需动画
  if (
    ct === '1' ||
    ct === '2' ||
    ct === '4' ||
    ct === '7' ||
    Array.isArray(value) ||
    (typeof value === 'object' && value !== null)
  ) {
    return immediate(fillFieldValue(field, value))
  }

  const strValue = String(value ?? '')

  // 太短的值直接赋值
  if (strValue.length <= 2) {
    return immediate(fillFieldValue(field, value))
  }

  const totalDuration = Math.max(duration, 0)
  if (totalDuration === 0) {
    return immediate(fillFieldValue(field, strValue))
  }

  const startedAt = Date.now()
  let stopped = false
  const timer = setInterval(() => {
    if (stopped) return
    const progress = Math.min((Date.now() - startedAt) / totalDuration, 1)
    const pos = Math.max(1, Math.ceil(strValue.length * progress))
    fillFieldValue(field, strValue.slice(0, pos))
    if (progress >= 1) {
      stopped = true
      clearInterval(timer)
    }
  }, Math.min(16, Math.max(10, totalDuration)))

  const stop = () => {
    if (stopped) return
    stopped = true
    clearInterval(timer)
  }

  return {
    success: true,
    animated: true,
    finish: () => {
      stop()
      fillFieldValue(field, value)
    },
    cancel: stop,
  }
}
