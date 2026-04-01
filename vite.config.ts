import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      // Anthropic: /api/anthropic/* → https://api.anthropic.com/*
      '/api/anthropic': {
        target: 'https://api.anthropic.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/anthropic/, ''),
      },
      // OpenRouter: /api/openrouter/* → https://openrouter.ai/api/*
      // e.g. /api/openrouter/v1/chat/completions → https://openrouter.ai/api/v1/chat/completions
      '/api/openrouter': {
        target: 'https://openrouter.ai',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/openrouter/, '/api'),
      },
    },
  },
});
