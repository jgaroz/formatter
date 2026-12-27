import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/core/**', 'src/storage/**', 'src/ai/**'],
      reporter: ['text-summary', 'html'],
      thresholds: { lines: 85, statements: 82, functions: 85, branches: 72 },
    },
  },
});
