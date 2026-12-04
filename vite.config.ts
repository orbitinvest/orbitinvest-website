import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  return {
    plugins: [react()],
    define: {
      'process.env': JSON.stringify({
        API_KEY: env.GEMINI_API_KEY || '',
        GEMINI_API_KEY: env.GEMINI_API_KEY || '',
        NODE_ENV: mode,
      }),
      'process': JSON.stringify({
        env: {
          API_KEY: env.GEMINI_API_KEY || '',
          GEMINI_API_KEY: env.GEMINI_API_KEY || '',
          NODE_ENV: mode,
        },
      }),
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
  };
});
