import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  server: { fs: { allow: ['.', '../assets'] } },
  build: { target: 'es2022' }
})
