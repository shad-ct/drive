import { defineConfig, exports } from 'cf/config';

export default defineConfig({
  worker: {
    name: 'drive',
    entrypoint: './src/index.ts',
    compatibilityDate: '2026-12-17',
    exports: {
      DriveRoom: exports.durableObject({ storage: 'sqlite' }),
    },
  },
});
