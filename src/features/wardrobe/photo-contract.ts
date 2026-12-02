export const photoBucket = 'wardrobe-photos';
export const photoFileNames = [
  'original.png',
  'selected.png',
  'thumbnail.png',
  'source-upload.png',
  'selected-upload.png',
] as const;
export function photoPaths(ownerId: string, id: string, stagingOnly = false) {
  return (stagingOnly ? photoFileNames.slice(3) : photoFileNames).map(
    (name) => `${ownerId}/${id}/${name}`,
  );
}
export type PrivatePhoto = { id: string; variant: 'original' | 'cutout' };
