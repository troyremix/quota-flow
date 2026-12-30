import {defineConfig} from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: './',
  plugins: [react()],
  build: { target: ['es2020','safari15.4'], assetsInlineLimit:(name)=>name.endsWith('.webp')?false:undefined,
    rollupOptions:{output:{manualChunks:{react:['react','react-dom'],time:['luxon'],schema:['zod']}}} },
  server: { fs: { strict: true } },
})
