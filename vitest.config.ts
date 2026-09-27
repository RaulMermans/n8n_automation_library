import { defineConfig } from 'vitest/config';

// Root (pipeline) tests only; the web app has its own vitest config in web/.
export default defineConfig({ test: { include: ['tests/**/*.test.ts'] } });
