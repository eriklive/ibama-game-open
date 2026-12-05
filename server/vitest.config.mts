import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/** Specs do servidor (fora do `ng test`, que só roda `src/`): `npm run test:server`. */
export default defineConfig({
  test: {
    root: fileURLToPath(new URL('..', import.meta.url)),
    include: ['server/**/*.spec.ts'],
    environment: 'node',
  },
});
