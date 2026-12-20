import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

const root = fileURLToPath(new URL('.', import.meta.url))

export default defineConfig({
  root,
  server: {
    host: '127.0.0.1',
    port: 5180,
    strictPort: true,
    fs: {
      allow: [
        root,
        fileURLToPath(new URL('../shared/', import.meta.url)),
        fileURLToPath(new URL('../node_modules/', import.meta.url)),
      ],
    },
    proxy: { '^/api/': { target: 'http://127.0.0.1:4010', changeOrigin: false } },
  },
})
