import {defineConfig} from 'vite'

export default defineConfig({
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          firestore: ['firebase/firestore'],
          accounts: ['firebase/auth']
        }
      }
    }
  },
  server: {
    host: '127.0.0.1',
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.private/**', '**/*.log'] }
  }
})
