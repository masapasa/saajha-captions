import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('mobile language switch, private file selection and invalid audio handling', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('#transcribe')).toBeDisabled();
  await page.getByRole('button', { name: 'नेपाली', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ne');
  await expect(page.locator('h1')).toContainText('हरेक शब्द');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/mobile-nepali.png', fullPage: true });
  await page.getByRole('button', { name: 'English', exact: true }).click();
  await page.locator('#audio-file').setInputFiles({ name: 'recording.mp4', mimeType: 'video/mp4', buffer: Buffer.from('no') });
  await expect(page.locator('#status')).toContainText('Choose a WAV');
  await page.locator('#audio-file').setInputFiles({ name: 'big.wav', mimeType: 'audio/wav', buffer: Buffer.alloc(20 * 1024 * 1024 + 1) });
  await expect(page.locator('#status')).toContainText('too large');
  await page.locator('#audio-file').setInputFiles({ name: 'broken.wav', mimeType: 'audio/wav', buffer: Buffer.from('not audio') });
  await page.locator('#transcribe').click();
  await expect(page.locator('#status')).toContainText('could not read', { timeout: 20000 });
  await page.locator('#audio-file').setInputFiles('tests/fixtures/long.wav');
  await page.locator('#transcribe').click();
  await expect(page.locator('#status')).toContainText('no longer than 3 minutes');
});

test('real local speech recognition, reviewed UTF-8 export and offline inference under CSP', async ({ page, context, baseURL }) => {
  const requests = [], errors = [];
  context.on('request', request => requests.push({ url: request.url(), method: request.method() }));
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', msg => { if (msg.type() === 'error') console.log('browser:', msg.text()); });
  await page.goto('/');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.screenshot({ path: 'test-results/desktop.png', fullPage: true });
  // Loading the page must not trigger large model or runtime downloads.
  await page.waitForTimeout(1000);
  expect(requests.filter(r => /\/models\/.*\.onnx|\/wasm\//.test(r.url))).toEqual([]);
  await page.locator('#audio-file').setInputFiles('tests/fixtures/lesson.wav');
  await page.locator('#recording-language').selectOption('english');
  await page.locator('#transcribe').click();
  await expect(page.locator('#status')).toHaveText(/Draft ready|could not|ran out/, { timeout: 180000 });
  await expect(page.locator('#status')).toContainText('Draft ready');
  const runtimePaths = [...new Set(requests.map(r => new URL(r.url).pathname).filter(path => path.startsWith('/wasm/')))];
  expect(runtimePaths).toHaveLength(2);
  expect(runtimePaths.every(path => /^\/wasm\/[a-f0-9]{64}\/ort-wasm-simd-threaded\.(mjs|wasm)$/.test(path))).toBe(true);
  expect(new Set(runtimePaths.map(path => path.split('/')[2])).size).toBe(1);
  const draft = (await page.locator('#caption-list textarea').evaluateAll(nodes => nodes.map(node => node.value))).join(' ');
  expect(draft.toLowerCase()).toContain('community');
  expect(draft.toLowerCase()).toContain('learning');
  await expect(page.locator('[data-format="srt"]')).toBeDisabled();
  await page.locator('#caption-list textarea').first().fill('नमस्ते। Welcome to community learning.');
  await page.locator('#reviewed').check();
  const downloaded = page.waitForEvent('download');
  await page.locator('[data-format="srt"]').click();
  const file = await downloaded;
  const content = await readFile(await file.path(), 'utf8');
  expect(content).toContain('नमस्ते'); expect(content).toMatch(/00:00:/);
  // Subsequent edits invalidate the acknowledgement, and zero-length exports are blocked.
  await page.locator('.start').first().fill('0');
  await page.locator('.end').first().fill('0.0004');
  await expect(page.locator('#reviewed')).not.toBeChecked();
  await expect(page.locator('#validation')).toBeVisible();
  await expect(page.locator('[data-format="srt"]')).toBeDisabled();
  await page.screenshot({ path: 'test-results/editor.png', fullPage: true });
  await page.locator('.technical summary').click();
  await page.locator('#check-cache').click();
  await expect(page.locator('#cache-status')).toContainText('Offline files are cached', { timeout: 10000 });
  expect(requests.every(r => r.method === 'GET')).toBe(true);
  expect(requests.every(r => new URL(r.url).origin === new URL(baseURL).origin)).toBe(true);
  expect(errors).toEqual([]);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('#tool-title')).toBeVisible();
  await page.locator('#audio-file').setInputFiles('tests/fixtures/lesson.wav');
  await page.locator('#recording-language').selectOption('english');
  await page.locator('#transcribe').click();
  await expect(page.locator('#status')).toHaveText(/Draft ready|could not|ran out/, { timeout: 180000 });
  await expect(page.locator('#status')).toContainText('Draft ready');
  expect((await page.locator('#caption-list textarea').evaluateAll(nodes => nodes.map(node => node.value))).join(' ').toLowerCase()).toContain('community');
  await context.setOffline(false);
  // Removing caches must be reversible: a later online visit restores the shell.
  await page.locator('.technical summary').click();
  await page.locator('#clear-cache').click();
  await expect(page.locator('#cache-status')).toContainText('caches removed');
  expect(await page.evaluate(async () => (await caches.keys()).filter(n => n.startsWith('saajha-')))).toEqual([]);
  await page.reload();
  await expect(page.locator('#tool-title')).toBeVisible();
  await page.locator('#audio-file').setInputFiles('tests/fixtures/lesson.wav');
  await page.locator('#recording-language').selectOption('english');
  await page.locator('#transcribe').click();
  await expect(page.locator('#status')).toHaveText(/Draft ready|could not|ran out/, { timeout: 180000 });
  await expect(page.locator('#status')).toContainText('Draft ready');
  await page.locator('.technical summary').click();
  await page.locator('#check-cache').click();
  await expect(page.locator('#cache-status')).toContainText('Offline files are cached');
});

test('activating a release replaces stale caches and retains the current model and runtime', async ({ page, request }) => {
  const { revision, id } = JSON.parse(await readFile(new URL('../model.json', import.meta.url), 'utf8'));
  const modelCache = `saajha-model-${revision}`;
  const modelPath = `/models/${revision}/${id}/config.json`;
  const legacyRuntime = '/wasm/ort-wasm-simd-threaded.wasm';
  const manifest = await request.get('/offline-files.json');
  const runtimePath = (await manifest.json()).find(path => path.startsWith('/wasm/') && path.endsWith('.mjs'));
  const runtimeCache = `saajha-runtime-${runtimePath.split('/')[2]}`;
  const paths = { modelCache, modelPath, legacyRuntime, runtimeCache, runtimePath };
  await page.goto('/privacy.html');
  await page.evaluate(async ({ modelCache, modelPath, legacyRuntime, runtimeCache, runtimePath }) => {
    await caches.open('saajha-app-old');
    await caches.open('saajha-model-old');
    await caches.open('saajha-runtime-old');
    const model = await caches.open(modelCache);
    await model.put(modelPath, new Response('model metadata'));
    await model.put(legacyRuntime, new Response('old runtime'));
    const runtime = await caches.open(runtimeCache);
    await runtime.put(runtimePath, new Response('current runtime'));
  }, paths);
  await page.goto('/');
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  const cacheState = await page.evaluate(async ({ modelCache, modelPath, legacyRuntime, runtimeCache, runtimePath }) => {
    const names = await caches.keys();
    const model = await caches.open(modelCache);
    const runtime = await caches.open(runtimeCache);
    return {
      staleCache: names.some(name => name.endsWith('-old')),
      legacyRuntime: Boolean(await model.match(legacyRuntime)),
      currentModel: await (await model.match(modelPath))?.text(),
      currentRuntime: await (await runtime.match(runtimePath))?.text(),
    };
  }, paths);
  expect(cacheState).toEqual({ staleCache: false, legacyRuntime: false, currentModel: 'model metadata', currentRuntime: 'current runtime' });
});

test('Caddy applies immutable caching only to successful assets and secures error responses', async ({ request }) => {
  test.skip(process.env.CAPTIONS_TEST_CADDY !== '1', 'Requires the release Caddy server');
  const manifest = await request.get('/offline-files.json');
  expect(manifest.status()).toBe(200);
  expect(manifest.headers()['cache-control']).toBe('no-cache');
  const runtime = (await manifest.json()).find(path => path.startsWith('/wasm/') && path.endsWith('.wasm'));
  const asset = await request.get(runtime, { headers: { Range: 'bytes=0-7' } });
  expect(asset.status()).toBe(206);
  expect(asset.headers()['content-type']).toBe('application/wasm');
  expect(asset.headers()['cache-control']).toContain('immutable');

  const missing = await request.head('/wasm/missing.wasm');
  const denied = await request.post('/');
  expect(missing.status()).toBe(404);
  expect(denied.status()).toBe(405);
  expect(denied.headers().allow).toBe('GET, HEAD');
  for (const response of [missing, denied]) {
    expect(response.headers()['cache-control']).toBe('no-store');
    expect(response.headers()['content-security-policy']).toContain("default-src 'none'");
    expect(response.headers()['x-content-type-options']).toBe('nosniff');
  }
});

test('cancel releases worker and leaves a usable file picker', async ({ page }) => {
  await page.goto('/');
  await page.locator('#audio-file').setInputFiles('tests/fixtures/lesson.wav');
  await page.locator('#recording-language').selectOption('english');
  await page.locator('#transcribe').click();
  await page.locator('#cancel').click();
  await expect(page.locator('#status')).toContainText('Cancelled');
  await expect(page.locator('#audio-file')).toBeEnabled();
  await expect(page.locator('#transcribe')).toBeEnabled();
  await page.locator('#clear').click();
  await expect(page.locator('#transcribe')).toBeDisabled();
  await expect(page.locator('#file-name')).toBeEmpty();
});
