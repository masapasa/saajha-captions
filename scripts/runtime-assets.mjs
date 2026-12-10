import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

export const runtimeFiles = ['ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm'];
export const runtimeSource = new URL('../node_modules/onnxruntime-web/dist/', import.meta.url);

export function runtimePath() {
  const hash = createHash('sha256');
  for (const file of runtimeFiles) {
    const bytes = readFileSync(new URL(file, runtimeSource));
    hash.update(createHash('sha256').update(bytes).digest());
  }
  return `/wasm/${hash.digest('hex')}`;
}
