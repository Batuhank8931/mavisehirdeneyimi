import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: false,
    open: false,
    watch: {
      // Editörlerin/araçların atomik yazma ve önbellek için oluşturduğu
      // geçici klasörler dosya izleyicisini kilitliyor (EBUSY) — izleme dışı.
      ignored: [
        '**/node_modules/**',
        '**/dist/**',
        '**/.tmp/**',
        '**/.tmptest/**',
        '**/.*/**',
        '**/*.tmpdir/**',
        '**/*chrome_profile*/**'
      ]
    }
  },
  preview: {
    allowedHosts: ['mavisehirdeneyimi.com', 'www.mavisehirdeneyimi.com']
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: false,
    chunkSizeWarningLimit: 1200
  }
})