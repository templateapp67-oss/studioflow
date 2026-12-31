import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { transform } from 'esbuild';

/** Minimal offline TSX loader: assets and classic-JSX fixtures need shims. */
export async function load(url, context, nextLoad) {
  if (url.startsWith('file:') && /\.jsx$/i.test(new URL(url).pathname)) {
    const source = await readFile(fileURLToPath(new URL(url)), 'utf8');
    const result = await transform(source, { loader: 'jsx', jsx: 'automatic', format: 'esm', sourcefile: fileURLToPath(new URL(url)) });
    return { format: 'module', source: result.code, shortCircuit: true };
  }
  if (/\.(?:css|jpe?g|png|gif|webp|svg)$/i.test(new URL(url).pathname)) {
    const source = url.toLowerCase().endsWith('.css')
      ? 'export default {};'
      : `export default ${JSON.stringify(fileURLToPath(new URL(url)))};`;
    return { format: 'module', source, shortCircuit: true };
  }
  return nextLoad(url, context);
}
