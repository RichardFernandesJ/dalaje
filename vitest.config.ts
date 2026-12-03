import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts', 'packages/*/src/**/*.test.ts'],
    environment: 'node',
    // o Colyseus carrega o monitor PM2 (process.send), que conflita com o pool de processos
    pool: 'threads',
  },
});
