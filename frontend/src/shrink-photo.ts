// #591 A phone photo is several megabytes and thousands of pixels wide, far more than reading a receipt needs. It is made
// smaller in the browser before the upload, so every later view downloads the small file. The server still removes the
// metadata of whatever arrives.

const longEdge = 2000;
/** A tall screenshot of a long receipt keeps this width: at 2000 px of height its text could not be read. */
const shortEdge = 1000;
const quality = 0.85;

/** The size to store: the long edge at most 2000 px, unless that takes the short edge below 1000 px. Never larger. */
export function shrunkSize(width: number, height: number) {
  const scale = Math.min(
    1,
    Math.max(longEdge / Math.max(width, height), shortEdge / Math.min(width, height)),
  );
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

/**
 * The photo as a smaller JPEG. The photo itself comes back when it is small already, or when this browser cannot read
 * or draw it: the upload then works as before, and the server judges the file.
 */
export async function shrinkPhoto(photo: Blob): Promise<Blob> {
  let bitmap: ImageBitmap | undefined;
  try {
    // Turned upright here: the new file has no EXIF orientation to do it later.
    bitmap = await createImageBitmap(photo, { imageOrientation: 'from-image' });
    const { width, height } = shrunkSize(bitmap.width, bitmap.height);
    if (width === bitmap.width && height === bitmap.height) return photo;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return photo;
    // A JPEG has no transparency: a see-through PNG would turn black.
    context.fillStyle = '#fff';
    context.fillRect(0, 0, width, height);
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, width, height);
    const small = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', quality),
    );
    return small && small.size < photo.size ? small : photo;
  } catch {
    return photo;
  } finally {
    bitmap?.close();
  }
}
