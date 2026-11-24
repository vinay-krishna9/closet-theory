import sharp from 'sharp';
import { createHash } from 'node:crypto';
import { photoHeader, photoLimits } from './photo-validation';

export const photoHash = (bytes: Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex');
export async function sanitizeServerPhoto(bytes: Uint8Array) {
  photoHeader(bytes);
  const pipeline = sharp(bytes, {
    limitInputPixels: photoLimits.pixels,
    failOn: 'warning',
    animated: false,
  });
  const metadata = await pipeline.metadata();
  if (
    !metadata.format ||
    !['jpeg', 'png', 'webp'].includes(metadata.format) ||
    (metadata.pages ?? 1) > 1
  )
    throw new Error('Choose a supported still photo.');
  const { data, info } = await pipeline
    .rotate()
    .resize({
      width: photoLimits.longestEdge,
      height: photoLimits.longestEdge,
      fit: 'inside',
      withoutEnlargement: true,
    })
    .toColorspace('srgb')
    .png()
    .toBuffer({ resolveWithObject: true });
  if (data.length > photoLimits.bytes)
    throw new Error('The prepared image exceeds the image limit.');
  return { data, width: info.width, height: info.height };
}
export async function preparePhotoAssets(
  original: Uint8Array,
  selected: Uint8Array,
  variant: 'original' | 'cutout',
) {
  const source = await sanitizeServerPhoto(original);
  const displayed =
    variant === 'original' ? source : await sanitizeServerPhoto(selected);
  if (source.width !== displayed.width || source.height !== displayed.height)
    throw new Error(
      'The cutout dimensions do not match the original. Retry removal or use the original.',
    );
  const thumbnail = await sharp(displayed.data)
    .resize({
      width: 400,
      height: 400,
      fit: 'inside',
      withoutEnlargement: true,
    })
    .png()
    .toBuffer();
  const files = { original: source.data, selected: displayed.data, thumbnail };
  return {
    files,
    hashes: {
      original: photoHash(files.original),
      selected: photoHash(files.selected),
      thumbnail: photoHash(files.thumbnail),
    },
  };
}
