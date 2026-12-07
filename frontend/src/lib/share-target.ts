// Managed file. Edit it in sirloinbh/project-standards templates/share-target/frontend/src/lib/
// Phone share sheet (#1318): reads what another phone app shared to this app. The managed manifest declares a POST share_target;
// the managed sw.js keeps the text, link and images and redirects to `/share?id=<id>`. The app's /share route calls
// `readShare(window.location.search)` and hands the result to quick capture or a prefilled form. `readSharedContent` is the plain
// text part, browser-free so it can be tested in Node. Docs: docs/share-target.md.
//
//   const shared = await readShare(window.location.search);   // null when nothing usable was shared
//   if (shared) openPrefilledEntry(shared.combined, shared.files);

export type SharedContent = {
  title: string;
  text: string;
  url: string;
  /** Title, text and link joined into one line of plain text, ready for the quick-capture box. */
  combined: string;
};

/** Longest text kept, so a huge share cannot fill the form or the capture request. */
export const MAX_SHARED_LENGTH = 2000;

function clean(value: string | null): string {
  return (value ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_SHARED_LENGTH);
}

/** Only an http or https link is kept; Android sometimes puts the link inside `text` and leaves `url` empty. */
function safeUrl(value: string): string {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : '';
  } catch {
    return '';
  }
}

/** Parses the share_target query. Returns null when title, text and url are all empty. */
export function readSharedContent(search: string): SharedContent | null {
  const params = new URLSearchParams(search);
  const title = clean(params.get('title'));
  const text = clean(params.get('text'));
  const url = safeUrl(clean(params.get('url')));
  if (!title && !text && !url) return null;
  // Android often repeats the link in both text and url; keep each distinct non-empty part once.
  const parts = [title, text, url].filter((part, i, all) => part !== '' && all.indexOf(part) === i);
  return { title, text, url, combined: parts.join(' ').slice(0, MAX_SHARED_LENGTH) };
}

// ---- Shares sent as a POST (text, link and images) -------------------------------------------------------------------------
// sw.js keeps the shared POST in IndexedDB and redirects to /share?id=<id> (see the service worker part of features.shareTarget).
// `readShare` takes the entry out once, so a reload does not repeat it.

export type SharedFile = { name: string; type: string; blob: Blob };

export type Share = SharedContent & {
  files: SharedFile[];
  /** Files the worker dropped: wrong type, over 5 MB, or more than 3. Tell the user. */
  skipped: number;
  /** True when the worker could not read the share (for example too large). */
  failed: boolean;
};

const SHARE_DB = 'share-target';
const SHARE_STORE = 'shares';

function wait<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function asFiles(value: unknown): SharedFile[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (f): f is SharedFile =>
        !!f && typeof f.name === 'string' && typeof f.type === 'string' && f.blob instanceof Blob,
    )
    .map((f) => ({ name: f.name, type: f.type, blob: f.blob }));
}

/** Reads the share behind `?id=` and deletes it. Returns null when the entry is gone (a reload, or older than an hour). */
export async function takeShare(id: string, idb: IDBFactory = indexedDB): Promise<Share | null> {
  const opening = idb.open(SHARE_DB, 1);
  opening.onupgradeneeded = () => opening.result.createObjectStore(SHARE_STORE, { keyPath: 'id' });
  const db = await wait(opening);
  try {
    const tx = db.transaction(SHARE_STORE, 'readwrite');
    const store = tx.objectStore(SHARE_STORE);
    const record = (await wait(store.get(id))) as Record<string, unknown> | undefined;
    if (!record) return null;
    await wait(store.delete(id));
    const base = readSharedContent(
      `?${new URLSearchParams({ title: String(record['title'] ?? ''), text: String(record['text'] ?? ''), url: String(record['url'] ?? '') })}`,
    );
    const files = asFiles(record['files']);
    if (!base && files.length === 0) return null;
    const skipped = typeof record['skipped'] === 'number' ? record['skipped'] : 0;
    return {
      title: base?.title ?? '',
      text: base?.text ?? '',
      url: base?.url ?? '',
      combined: base?.combined ?? '',
      files,
      skipped,
      failed: false,
    };
  } finally {
    db.close();
  }
}

/**
 * Everything the /share route needs from `window.location.search`: a POST share (`?id=`), a failed one (`?failed=1`), or a plain
 * GET with `title`, `text` and `url` (a link typed by hand). Returns null when nothing usable was shared.
 */
export async function readShare(search: string, idb?: IDBFactory): Promise<Share | null> {
  const params = new URLSearchParams(search);
  const id = params.get('id');
  if (id) return takeShare(id, idb);
  if (params.get('failed') === '1')
    return { title: '', text: '', url: '', combined: '', files: [], skipped: 0, failed: true };
  const content = readSharedContent(search);
  return content ? { ...content, files: [], skipped: 0, failed: false } : null;
}
