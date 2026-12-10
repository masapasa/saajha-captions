import { mkdir, copyFile, readFile, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { runtimeFiles, runtimePath, runtimeSource } from './runtime-assets.mjs';

const model = JSON.parse(await readFile('model-lock.json', 'utf8'));
for (const file of model.files) {
  const path = join('public/models', model.revision, model.id, file.path);
  const bytes = await readFile(path);
  if (bytes.length !== file.bytes || createHash('sha256').update(bytes).digest('hex') !== file.sha256) {
    throw new Error(`Model integrity check failed: ${file.path}`);
  }
}
await rm('public/wasm', { recursive: true, force: true });
const runtime = `public${runtimePath()}`;
await mkdir(runtime, { recursive: true });
for (const file of runtimeFiles) {
  await copyFile(new URL(file, runtimeSource), join(runtime, file));
}
