import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { myWork } from './vite/myWork';

export default defineConfig({
  plugins: [react(), myWork()],
  server: { port: 5173, host: 'localhost' },
  build: {
    chunkSizeWarningLimit: 2500,
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three', '@react-three/fiber', '@react-three/drei'],
          blockly: ['blockly'],
        },
      },
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.{ts,js}'],
  },
} as any);
