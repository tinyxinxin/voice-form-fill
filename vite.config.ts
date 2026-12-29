import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'
import dts from 'vite-plugin-dts'
import { resolve } from 'path'

export default defineConfig({
  plugins: [
    vue(),
    // 仅在库构建时生成类型文件，避免测试阶段重复扫描声明。
    !process.env.VITEST &&
      dts({
        insertTypesEntry: true,
        include: ['src'],
        exclude: ['src/**/*.spec.ts', 'src/**/*.test.ts', 'demo'],
      }),
  ].filter(Boolean),
  test: {
    environment: 'happy-dom',
    include: ['src/**/*.test.ts'],
    restoreMocks: true,
  },
  build: {
    lib: {
      entry: resolve(__dirname, 'src/index.ts'),
      name: 'VoiceFormFill',
      formats: ['es', 'umd'],
      fileName: (format) => {
        if (format === 'es') return 'voice-form-fill.js'
        if (format === 'umd') return 'voice-form-fill.umd.cjs'
        return `voice-form-fill.${format}.js`
      },
    },
    rollupOptions: {
      external: ['vue'],
      output: {
        globals: {
          vue: 'Vue',
        },
        assetFileNames: (assetInfo) => {
          if (assetInfo.name === 'style.css') return 'style.css'
          return assetInfo.name ?? 'assets/[name].[hash][extname]'
        },
      },
    },
    cssCodeSplit: false,
    sourcemap: true,
    minify: 'esbuild',
  },
})
