import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';

import { MAX_WON_TEXT } from '../../shared/contract';
import { Button } from './components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from './components/ui/card';
import { Notice } from './components/ui/notice';
import { type EntryField, EntryForm } from './entry-form';
import { useEntryCategories } from './entry-hooks';
import {
  categoryChoice,
  type Draft,
  emptyDraft,
  entriesPath,
  type Entry,
  parseAmount,
} from './entry-model';
import { formatWon } from './format';
import type { Health } from './health';
import { ledgerKey } from './ledger-query';
import { useCreateKey } from './lib/create-key';
import { type ApiRequest, useApiMutation } from './lib/query';
import { readShare, type Share } from './lib/share-target';
import { useNotice } from './lib/use-notice';
import { Page } from './page';
import { maxPhotoBytes, photoTypes, requestBytes } from './receipt-photo-api';

// #1318 The phone share sheet: sharing a text, link or photo from another app opens /share. The text prefills the
// payment's memo and a JPEG or PNG photo becomes its receipt. Nothing is written until the person saves the form.

type Loaded = { state: 'loading' } | { state: 'empty' } | { state: 'ready'; share: Share };

/** The first shared image that can be a receipt, and how many images could not be used. */
function pickReceipt(share: Share) {
  const usable = share.files.filter(
    (file) => photoTypes.includes(file.type) && file.blob.size <= maxPhotoBytes,
  );
  return { photo: usable[0], unused: share.files.length - (usable[0] ? 1 : 0) };
}

export function SharePage({ health }: { health: Health }) {
  const [loaded, setLoaded] = useState<Loaded>({ state: 'loading' });
  // A share is taken out of the browser's storage once, so a render that runs the effect twice must not take it twice.
  const taking = useRef<Promise<Share | null> | undefined>(undefined);
  useEffect(() => {
    taking.current ??= readShare(window.location.search);
    let live = true;
    taking.current
      .then((share) => live && setLoaded(share ? { state: 'ready', share } : { state: 'empty' }))
      .catch(() => live && setLoaded({ state: 'empty' }));
    return () => {
      live = false;
    };
  }, []);

  return (
    <Page title="Add a shared payment" health={health}>
      {loaded.state === 'loading' ? (
        <p role="status" className="text-body-sm text-muted-foreground">
          Reading what you shared
        </p>
      ) : loaded.state === 'empty' ? (
        <Card>
          <CardContent className="flex flex-col gap-3 pt-6">
            <p>Nothing was shared, or this share was already used.</p>
            <Button asChild variant="outline" className="self-start">
              <Link to="/">Open the day log</Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <SharedEntry share={loaded.share} />
      )}
    </Page>
  );
}

function SharedEntry({ share }: { share: Share }) {
  const { photo, unused } = useMemo(() => pickReceipt(share), [share]);
  const [draft, setDraft] = useState<Draft>(() => ({ ...emptyDraft(), memo: share.combined }));
  const [keepPhoto, setKeepPhoto] = useState(true);
  const [invalid, setInvalid] = useState<EntryField | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | undefined>(undefined);
  const saving = useRef(false);
  const dateRef = useRef<HTMLInputElement>(null);
  const notice = useNotice();
  const { error: showError } = notice;
  const key = useCreateKey();
  const write = useApiMutation<{ entry: Entry }, ApiRequest>(key.keyed, {
    invalidate: [ledgerKey],
    onSuccess: key.done,
  });
  const { categories, loaded } = useEntryCategories(showError);
  const { choices, stale, categoryId } = categoryChoice(categories, loaded, draft, undefined);

  // The preview address lives as long as the photo shows.
  const [preview, setPreview] = useState<string | undefined>(undefined);
  useEffect(() => {
    if (!photo) return;
    const url = URL.createObjectURL(photo.blob);
    setPreview(url);
    return () => {
      URL.revokeObjectURL(url);
      setPreview(undefined);
    };
  }, [photo]);

  const change = (patch: Partial<Draft>) => setDraft((current) => ({ ...current, ...patch }));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving.current) return;
    const amount = parseAmount(draft.amount);
    if (amount === undefined) {
      setInvalid('amount');
      showError(`Enter the amount as a whole number of won, from 0 to ${MAX_WON_TEXT}`);
      return;
    }
    if (stale) {
      setInvalid('category');
      showError('The chosen category cannot be used. Choose a category again');
      return;
    }
    setInvalid(undefined);
    saving.current = true;
    setBusy(true);
    try {
      let entry: Entry;
      try {
        ({ entry } = await write.mutateAsync({
          path: entriesPath,
          body: {
            date: draft.date,
            kind: draft.kind,
            amount,
            categoryId: categoryId ? Number(categoryId) : null,
            merchant: draft.merchant,
            memo: draft.memo,
            paymentMethod:
              draft.kind === 'expense' && draft.paymentMethod ? draft.paymentMethod : null,
            splits: null,
          },
        }));
      } catch (cause) {
        showError(cause);
        return;
      }
      const saved = `${draft.kind === 'income' ? 'Income' : 'Expense'} ${formatWon(amount)} recorded`;
      if (photo && keepPhoto) {
        try {
          await requestBytes(`${entriesPath}/${entry.id}/photos`, photo.blob);
          setDone(`${saved} with the receipt photo`);
        } catch (cause) {
          // The entry is saved; only the photo is missing, and it can be attached from the entry's Receipts button.
          setDone(
            `${saved}, but the photo could not be attached: ${cause instanceof Error ? cause.message : 'try again from the entry'}`,
          );
        }
      } else {
        setDone(saved);
      }
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  if (done) {
    return (
      <Card>
        <CardContent className="flex flex-col gap-3 pt-6">
          <p role="status">{done}</p>
          <Button asChild variant="outline" className="self-start">
            <Link to="/">Open the day log</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {share.failed ? (
        <Notice
          notice={{
            kind: 'error',
            text: 'The share could not be read. It may be too large. You can still enter the payment by hand.',
          }}
        />
      ) : null}
      <Notice
        notice={
          share.skipped > 0 || unused > 0
            ? {
                kind: 'status',
                text: `${share.skipped + unused} shared ${share.skipped + unused === 1 ? 'image was' : 'images were'} left out: only one JPEG or PNG photo up to 8 MB can be attached.`,
              }
            : undefined
        }
      />
      <Notice notice={notice.notice} />
      {photo ? (
        <Card>
          <CardHeader>
            <CardTitle asHeading="h3">Receipt photo</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {preview && keepPhoto ? (
              <img
                src={preview}
                alt="Shared receipt"
                className="max-h-64 self-start rounded-md border"
              />
            ) : null}
            <label className="flex items-center gap-2 text-body-sm">
              <input
                type="checkbox"
                checked={keepPhoto}
                onChange={(event) => setKeepPhoto(event.target.checked)}
              />
              Attach this photo to the payment
            </label>
          </CardContent>
        </Card>
      ) : null}
      <EntryForm
        draft={draft}
        editing={undefined}
        invalid={invalid}
        busy={busy}
        choices={choices}
        stale={stale}
        categoryId={categoryId}
        merchants={[]}
        dateRef={dateRef}
        onChange={change}
        onClearInvalid={(field) => {
          if (invalid === field) setInvalid(undefined);
        }}
        onSubmit={(event) => void submit(event)}
        onCancel={() => window.history.back()}
      />
    </div>
  );
}
