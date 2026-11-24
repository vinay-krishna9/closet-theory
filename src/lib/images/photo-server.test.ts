import { it, expect } from 'vitest';
import sharp from 'sharp';
import { preparePhotoAssets, sanitizeServerPhoto } from './photo-server';
it('honors EXIF orientation and independently strips metadata from the original and derivatives', async () => {
  const bytes = await sharp({
    create: { width: 30, height: 20, channels: 3, background: '#52728a' },
  })
    .withMetadata({ orientation: 6 })
    .jpeg()
    .toBuffer();
  expect((await sharp(bytes).metadata()).exif).toBeDefined();
  const assets = await preparePhotoAssets(bytes, bytes, 'original');
  const normalized = await sharp(assets.files.original).metadata();
  expect([normalized.width, normalized.height]).toEqual([20, 30]);
  expect(normalized.exif).toBeUndefined();
  expect(normalized.orientation).toBeUndefined();
  expect(normalized.icc).toBeUndefined();
  expect(assets.files.selected).toEqual(assets.files.original);
  const thumbnail = await sharp(assets.files.thumbnail).metadata();
  expect(Math.max(thumbnail.width!, thumbnail.height!)).toBeLessThanOrEqual(
    400,
  );
});
it('retains selected transparency, bounds images, and rejects mismatched or malformed cutouts', async () => {
  const original = await sharp({
    create: { width: 2000, height: 1000, channels: 4, background: '#39495988' },
  })
    .png()
    .toBuffer();
  const result = await preparePhotoAssets(original, original, 'cutout');
  const normalized = await sharp(result.files.selected).metadata();
  expect([normalized.width, normalized.height]).toEqual([1600, 800]);
  expect(normalized.hasAlpha).toBe(true);
  const different = await sharp({
    create: { width: 20, height: 20, channels: 3, background: '#526272' },
  })
    .png()
    .toBuffer();
  await expect(
    preparePhotoAssets(original, different, 'cutout'),
  ).rejects.toThrow('dimensions');
  await expect(
    sanitizeServerPhoto(new TextEncoder().encode('<script>bad</script>')),
  ).rejects.toThrow();
});
