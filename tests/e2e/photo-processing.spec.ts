import { expect, test } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

// Exercise the actual Next production worker, not a second processor or a
// production-only test route. Bootstrap values come from the installed build.
function photoWorkerUrl() {
  const root = path.resolve('.next/static/chunks');
  const files = readdirSync(root).filter((name) => name.endsWith('.js'));
  const contents = files.map((name) => ({
    name,
    text: readFileSync(path.join(root, name), 'utf8'),
  }));
  const worker = contents.find(
    (file) =>
      file.text.includes('u2netp.onnx') &&
      /self\.onmessage\s*=/.test(file.text),
  );
  if (!worker)
    throw new Error('Build the app before checking its photo worker.');
  for (const file of contents) {
    const matches = file.text.matchAll(
      /"(static\/chunks\/turbopack-worker-[^"]+\.js)",(\[[^\]]+\])/g,
    );
    for (const match of matches) {
      const chunks = JSON.parse(match[2]) as string[];
      if (!chunks.includes(`static/chunks/${worker.name}`)) continue;
      const params = [
        chunks.map((chunk) => `/_next/${chunk}`).reverse(),
        '',
        '/_next/',
        '',
        '',
      ];
      return `/_next/${match[1]}#params=${encodeURIComponent(JSON.stringify(params))}`;
    }
  }
  throw new Error('The production photo-worker bootstrap format changed.');
}
test('production WASM worker returns a real transparent cutout without sending photos away', async ({
  page,
}) => {
  await page.goto('/');
  const remote: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).origin !== new URL(page.url()).origin)
      remote.push(new URL(request.url()).origin);
  });
  const result = await page.evaluate(async (workerUrl) => {
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 400;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#e3ded6';
    context.fillRect(0, 0, 320, 400);
    context.fillStyle = '#235a98';
    context.beginPath();
    context.moveTo(105, 55);
    context.lineTo(55, 85);
    context.lineTo(25, 160);
    context.lineTo(80, 180);
    context.lineTo(95, 145);
    context.lineTo(95, 350);
    context.lineTo(225, 350);
    context.lineTo(225, 145);
    context.lineTo(240, 180);
    context.lineTo(295, 160);
    context.lineTo(265, 85);
    context.lineTo(215, 55);
    context.closePath();
    context.fill();
    const pixels = context.getImageData(0, 0, 320, 400).data;
    const worker = new Worker(workerUrl);
    const start = performance.now();
    try {
      const response = await new Promise<{ blob?: Blob; error?: boolean }>(
        (resolve, reject) => {
          const timeout = setTimeout(
            () => reject(new Error('Real photo inference timed out')),
            30000,
          );
          worker.onmessage = (event) => {
            clearTimeout(timeout);
            resolve(event.data);
          };
          worker.onerror = () => {
            clearTimeout(timeout);
            reject(new Error('Real photo worker failed'));
          };
          worker.postMessage(
            { width: 320, height: 400, pixels: pixels.buffer },
            [pixels.buffer],
          );
        },
      );
      if (!response.blob || response.error)
        throw new Error('Real photo inference failed');
      const bitmap = await createImageBitmap(response.blob);
      context.clearRect(0, 0, 320, 400);
      context.drawImage(bitmap, 0, 0);
      const rgba = context.getImageData(0, 0, 320, 400).data;
      let opaque = 0,
        transparent = 0;
      for (let i = 3; i < rgba.length; i += 4) {
        if (rgba[i] > 240) opaque++;
        if (rgba[i] < 10) transparent++;
      }
      const dimensions = [bitmap.width, bitmap.height];
      bitmap.close();
      return {
        opaque,
        transparent,
        dimensions,
        type: response.blob.type,
        milliseconds: Math.round(performance.now() - start),
      };
    } finally {
      worker.terminate();
    }
  }, photoWorkerUrl());
  expect(result.type).toBe('image/png');
  expect(result.dimensions).toEqual([320, 400]);
  expect(result.opaque).toBeGreaterThan(0);
  expect(result.transparent).toBeGreaterThan(0);
  expect(remote).toEqual([]);
});
test('production worker reports model failure instead of a false cutout success', async ({
  page,
}) => {
  await page.route('**/processing/u2netp.onnx', (route) => route.abort());
  await page.goto('/');
  const response = await page.evaluate(async (workerUrl) => {
    const worker = new Worker(workerUrl);
    try {
      return await new Promise<{ error?: boolean; blob?: Blob }>(
        (resolve, reject) => {
          const timer = setTimeout(
            () => reject(new Error('Failure recovery timed out')),
            30000,
          );
          worker.onmessage = (event) => {
            clearTimeout(timer);
            resolve({ error: event.data.error, blob: event.data.blob });
          };
          worker.onerror = () => {
            clearTimeout(timer);
            reject(new Error('Worker bootstrap failed'));
          };
          worker.postMessage({
            width: 1,
            height: 1,
            pixels: new Uint8ClampedArray([1, 2, 3, 255]).buffer,
          });
        },
      );
    } finally {
      worker.terminate();
    }
  }, photoWorkerUrl());
  expect(response.error).toBe(true);
  expect(response.blob).toBeUndefined();
});
