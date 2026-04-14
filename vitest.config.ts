import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    testTimeout: 15000,
    sequence: { concurrent: false },
    include: ['tests/**/*.test.ts'],
  },
});
