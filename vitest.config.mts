import { defineConfig } from 'vitest/config';
import * as path from 'node:path';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    globals: true,
    testTimeout: 30000
  },
  resolve: {
    alias: {
      vscode: path.resolve(import.meta.dirname, 'test/mocks/vscode.ts')
    }
  }
});
