import { useEffect, useRef, useState } from 'react';

import { toast } from './components/ui/sonner';
import type { Entry } from './entry-model';

// #455 Delete with an undo: the row is hidden and the DELETE is sent only when the toast time has passed.
// Undo inside that time sends nothing. Leaving the page, the page being hidden, or the toast ending sends it.

/** How long Undo is offered, in milliseconds. */
export const undoMs = 5000;

type Pending = { entry: Entry; timer: ReturnType<typeof setTimeout> };

/**
 * `commit(entry, flushing)` sends the DELETE. `flushing` is true when the page is going away: nothing may be
 * waited for then. The returned `hidden` ids are the rows to leave out of the list; `start` begins one delete.
 */
export function useUndoDelete(
  commit: (entry: Entry, flushing: boolean) => Promise<void>,
  label: (entry: Entry) => string,
) {
  const pending = useRef(new Map<number, Pending>());
  const [hidden, setHidden] = useState<ReadonlySet<number>>(new Set());
  // Deletes are sent one after another, so a second delete never overlaps the first.
  const queue = useRef<Promise<void>>(Promise.resolve());
  const latest = useRef({ commit, label });
  useEffect(() => {
    latest.current = { commit, label };
  });

  const show = (id: number, visible: boolean) =>
    setHidden((current) => {
      if (visible === !current.has(id)) return current;
      const next = new Set(current);
      if (visible) next.delete(id);
      else next.add(id);
      return next;
    });

  const send = (id: number, flushing: boolean) => {
    const item = pending.current.get(id);
    if (!item) return;
    clearTimeout(item.timer);
    pending.current.delete(id);
    toast.dismiss(id);
    const run = () => latest.current.commit(item.entry, flushing).finally(() => show(id, true));
    if (flushing) void run().catch(() => undefined);
    else queue.current = queue.current.then(run).catch(() => undefined);
  };

  const start = (entry: Entry) => {
    if (pending.current.has(entry.id)) return;
    const timer = setTimeout(() => send(entry.id, false), undoMs);
    pending.current.set(entry.id, { entry, timer });
    show(entry.id, false);
    toast('Entry deleted', {
      id: entry.id,
      description: latest.current.label(entry),
      duration: undoMs,
      action: {
        label: 'Undo',
        onClick: () => {
          const item = pending.current.get(entry.id);
          if (!item) return;
          clearTimeout(item.timer);
          pending.current.delete(entry.id);
          show(entry.id, true);
        },
      },
    });
  };

  useEffect(() => {
    const flush = () => {
      for (const id of [...pending.current.keys()]) send(id, true);
    };
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
    // send only reads refs; the listener must stay the same for the whole life of the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { hidden, start };
}
