export interface NormalizedFormData {
  /** 可直接交给 extractor / filler 的表单项（保持原始对象的引用） */
  items: Record<string, any>[]
  /** 是否包含扁平对象表单 */
  isFlat: boolean
}

function isRecord(value: unknown): value is Record<string, any> {
  return typeof value === 'object' && value !== null
}

/**
 * 将组件接收的 formData 统一成表单项列表。
 *
 * - 嵌套模式：form.childrenList 中的原始项直接复用，保证回填修改的是用户的表单对象。
 * - 扁平模式：为每个顶层字段创建一个代理项，通过 value 存取器实时读写原对象，
 *   因此流式回填期间用户表单也会同步更新，不需要等整个响应结束后再拷贝。
 */
export function normalizeFormData(raw: unknown): NormalizedFormData {
  const forms = (Array.isArray(raw) ? raw : [raw]).filter(isRecord)
  const items: Record<string, any>[] = []
  let isFlat = false

  for (const form of forms) {
    if (Array.isArray(form.childrenList)) {
      for (const child of form.childrenList) {
        if (isRecord(child)) items.push(child)
      }
      continue
    }

    isFlat = true
    for (const key of Object.keys(form)) {
      if (typeof form[key] === 'function') continue

      const item: Record<string, any> = {
        title: key,
        componentType: '0',
        _flatKey: key,
        _flatParent: form,
      }
      Object.defineProperty(item, 'value', {
        enumerable: true,
        configurable: true,
        get: () => form[key],
        set: (value: unknown) => {
          form[key] = value
        },
      })
      items.push(item)
    }
  }

  return { items, isFlat }
}
