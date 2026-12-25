import { createRequire } from 'node:module';
import { resolve } from 'node:path';

// `npm start` is the production entry point described in README.md. Set this
// before loading the bundled server so a shell without NODE_ENV cannot
// accidentally boot Vite's development middleware and expose source files.
process.env.NODE_ENV = 'production';

const require = createRequire(import.meta.url);
require(resolve(process.cwd(), 'dist/server.cjs'));
