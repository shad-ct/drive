import fs from 'node:fs';
import module from 'node:module';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

module.registerHooks({
  load(url, context, nextLoad) {
    if (url.startsWith('file://') && new URL(url).pathname.endsWith('.ts') && !url.includes('/node_modules/')) {
      const filePath = fileURLToPath(url);
      const raw = fs.readFileSync(filePath, 'utf8');
      const { code } = esbuild.transformSync(raw, {
        loader: 'ts',
        format: 'esm',
        sourcefile: filePath,
      });
      return { format: 'module', source: code, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});
