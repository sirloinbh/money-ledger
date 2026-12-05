import { requestForm, type RequestOptions } from './lib/api';

// #300 What both the receipts button and the shared-photo form (#1318) need to send a receipt photo.

export const maxPhotoBytes = 8 * 1024 * 1024;
export const photoTypes = ['image/jpeg', 'image/png'];

/** Sends the file's bytes as they are; the shared helper only has a multipart variant, which passes a Blob through. */
export const requestBytes = <T>(path: string, file: Blob, init: RequestOptions = {}) =>
  requestForm<T>(path, file as unknown as FormData, {
    ...init,
    headers: { 'content-type': file.type, ...init.headers },
  });
