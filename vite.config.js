import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // Function and component names survive minifying, so the stacks in the log and crash reports
  // say where an error happened (src/features/debug).
  esbuild: { keepNames: true },
  server: {
    port: 5173,
    strictPort: true,
    watch: {
      ignored: ['**/.nw-local-data/**'],
    },
  },
  base: './',
})
