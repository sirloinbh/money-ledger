import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { shrinkPhoto, shrunkSize } from './shrink-photo';

// #591 jsdom cannot decode or draw images: the bitmap and the canvas are faked, and the sizes they get are checked.
let bitmap: { width: number; height: number; close: () => void };
let drawn: { width: number; height: number; type: string | undefined } | undefined;
let output: Blob | null;

const blob = (type: string, size: number) => new Blob([new Uint8Array(size)], { type });

beforeEach(() => {
  bitmap = { width: 4000, height: 3000, close: vi.fn() };
  drawn = undefined;
  output = blob('image/jpeg', 50);
  vi.stubGlobal(
    'createImageBitmap',
    vi.fn(() => Promise.resolve(bitmap)),
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    fillRect: vi.fn(),
    drawImage: vi.fn(),
  } as unknown as null);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (
    this: HTMLCanvasElement,
    done,
    type,
  ) {
    drawn = { width: this.width, height: this.height, type };
    done(output);
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test('the long edge is at most 2000 px, but a long receipt keeps a readable width', () => {
  expect(shrunkSize(4000, 3000)).toEqual({ width: 2000, height: 1500 });
  expect(shrunkSize(3000, 4000)).toEqual({ width: 1500, height: 2000 });
  expect(shrunkSize(1080, 8000)).toEqual({ width: 1000, height: 7407 });
  expect(shrunkSize(1200, 900)).toEqual({ width: 1200, height: 900 });
  expect(shrunkSize(300, 5000)).toEqual({ width: 300, height: 5000 });
});

test('a phone photo becomes a smaller JPEG', async () => {
  const small = await shrinkPhoto(blob('image/png', 5000));
  expect(small).toBe(output);
  expect(drawn).toEqual({ width: 2000, height: 1500, type: 'image/jpeg' });
  expect(bitmap.close).toHaveBeenCalled();
});

test('a small photo is sent as it is', async () => {
  bitmap = { ...bitmap, width: 1200, height: 900 };
  const photo = blob('image/jpeg', 5000);
  expect(await shrinkPhoto(photo)).toBe(photo);
  expect(drawn).toBeUndefined();
});

test('the photo itself is used when it cannot be read, drawn, or made smaller', async () => {
  const photo = blob('image/jpeg', 40);
  expect(await shrinkPhoto(photo)).toBe(photo); // the output (50 bytes) is larger
  output = null;
  expect(await shrinkPhoto(photo)).toBe(photo);
  vi.mocked(createImageBitmap).mockRejectedValue(new Error('damaged'));
  expect(await shrinkPhoto(photo)).toBe(photo);
});
