import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import {privateArrangements} from './private-arrangements'
import {headsetPresets} from './headset-presets'
import { visualizer } from "rollup-plugin-visualizer";

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [privateArrangements(), headsetPresets(), react(), visualizer()],
  // Keep package-relative worklet/model URLs intact in development.
  optimizeDeps: {exclude: ['@markusstrasser/pitchplease']},
})
