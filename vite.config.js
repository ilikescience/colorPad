import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { debugApi } from './src/color/debug-api.js'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), debugApi()],
})
