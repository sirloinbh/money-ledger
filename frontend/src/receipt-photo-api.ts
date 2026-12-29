import { requestForm, type RequestOptions } from './lib/api';
import { shrinkPhoto } from './shrink-photo';

// #300 What both the receipts button and the shared-photo form (#1318) need to send a receipt photo.

export const maxPhotoBytes = 8 * 1024 * 1024;
export const photoTypes = ['image/jpeg', 'image/png'];

/** Sends the file's bytes as they are; the shared helper only has a multipart variant, which passes a Blob through. */
const requestBytes = <T>(path: string, file: Blob, init: RequestOptions = {}) =>
  requestForm<T>(path, file as unknown as FormData, {
    ...init,
    headers: { 'content-type': file.type, ...init.headers },
  });

/** #591 Makes the photo smaller and attaches it to the entry. The size limit is for the file that is sent. */
export async function attachReceipt(entryId: number, photo: Blob) {
  const file = await shrinkPhoto(photo);
  if (file.size > maxPhotoBytes) throw new Error('The photo is larger than 8 MB');
  await requestBytes(`/api/ledger/entries/${entryId}/photos`, file);
}
