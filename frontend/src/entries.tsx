import { useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';

import { CardImport } from './card-import';
import { Button } from './components/ui/button';
import { Notice } from './components/ui/notice';
import { UnsavedChangesDialog } from './components/unsaved-changes/unsaved-changes-dialog';
import { useUnsavedChanges } from './components/unsaved-changes/use-unsaved-changes';
import { EntryCsv } from './entry-csv';
import { EntryFilters } from './entry-filters';
import { apiQuery, kindLabel, writeFilters } from './entry-filters-state';
import { type EntryField, EntryForm } from './entry-form';
import {
  useAddressFilters,
  useEntryCategories,
  useEntryListing,
  useFilterCleanup,
  useRecentEntries,
} from './entry-hooks';
import { EntryList } from './entry-list';
import {
  categoryChoice,
  type Draft,
  draftFromEntry,
  emptyDraft,
  entriesPath,
  type Entry,
  entryLabel,
  entryRequest,
  merchantsOf,
  pageSize,
  recentCategories,
  sameDraft,
} from './entry-model';
import { formatWon } from './format';
import { ledgerKeys, refreshLedger, useLedgerReload } from './ledger-query';
import { useCreateKey } from './lib/create-key';
import { serviceToday } from './lib/format';
import { type ApiRequest, useApiMutation } from './lib/query';
import { useNotice } from './lib/use-notice';
import { useLoadError } from './query-reads';
import { useUndoDelete } from './use-undo-delete';

// #38 Income and expense entries: add, edit, delete.
// #39 The list is filtered by period, kind, category and search (kept in the address) and split into pages.
// #60 A merchant and an optional category: saved without one, the server applies the keyword rules.
// #190 Types and pure helpers are in entry-model.ts, the list and category loading in entry-hooks.ts, the form
// in entry-form.tsx, and the list in entry-list.tsx.

/**
 * The list and the category choices reload with every ledger change (`ledgerKey`, #213): an entry classified or a
 * category renamed elsewhere on the page shows here, and a save here reloads the other sections.
 */
export function EntryManager({ day }: { day?: string } = {}) {
  const today = serviceToday();
  const { filters: addressFilters, setSearchParams } = useAddressFilters(today);
  // #359 On the day log the list is that one day (`day`); the period filters, import and export are not shown.
  const filters = useMemo(
    () => (day ? { ...addressFilters, from: day, to: day } : addressFilters),
    [addressFilters, day],
  );
  const [adding, setAdding] = useState(false);
  const query = apiQuery(filters, pageSize);
  const { listing, loadFailed, error: loadError, retry } = useEntryListing(query);
  // While the list for new filters loads, the previous one stays (marked busy) so the page and focus hold.
  const loading = listing !== undefined && listing.query !== query;
  const entries = listing?.entries;
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [editing, setEditing] = useState<Entry | undefined>(undefined);
  // #583 What the open sheet started with. Escape, an outside press and the close button ask before a draft that
  // differs from it is dropped; Cancel says so itself and does not ask.
  const [started, setStarted] = useState<Draft | undefined>(undefined);
  const { guard, dialogProps } = useUnsavedChanges({
    dirty: started !== undefined && !sameDraft(draft, started),
  });
  // A save in flight: the ref blocks a second submit and edit/cancel, `busy` tells the user.
  const saving = useRef(false);
  const [busy, setBusy] = useState(false);
  const [invalid, setInvalid] = useState<EntryField | undefined>(undefined);
  const dateInput = useRef<HTMLInputElement>(null);
  const sectionTitle = useRef<HTMLHeadingElement>(null);
  const notice = useNotice();
  const { error: showError, status: showStatus } = notice;
  const explained = useLoadError(loadError, showError, 'Could not load the entries');
  const client = useQueryClient();
  const reloadLedger = useLedgerReload();
  const key = useCreateKey();
  const write = useApiMutation<unknown, ApiRequest>(key.keyed, { onSuccess: key.done });
  // The list shown now: a save that ends after the filters changed checks the new list, not the one it started on.
  const shownQuery = useRef(query);
  useEffect(() => {
    shownQuery.current = query;
  }, [query]);
  const reloadEntries = () => reloadLedger(() => ledgerKeys.entries(shownQuery.current), explained);

  const { categories, loaded: categoriesLoaded } = useEntryCategories(showError);

  // The entry being edited was classified elsewhere on the page (bulk classification): take over its new
  // category unless the user already picked another one, so saving does not undo the classification.
  useEffect(() => {
    if (!editing || !entries) return;
    const latest = entries.find((entry) => entry.id === editing.id);
    if (!latest || latest.categoryId === editing.categoryId) return;
    const before = editing.categoryId === null ? '' : String(editing.categoryId);
    const after = latest.categoryId === null ? '' : String(latest.categoryId);
    setEditing({ ...editing, categoryId: latest.categoryId, categoryName: latest.categoryName });
    setDraft((current) =>
      current.categoryId === before ? { ...current, categoryId: after } : current,
    );
    setStarted((current) => current && { ...current, categoryId: after });
    showStatus('The category of the entry being edited was changed elsewhere and has been applied');
  }, [entries, editing, showStatus]);

  useFilterCleanup({ listing, query, filters, categories, categoriesLoaded, setSearchParams });

  const { choices, stale, categoryId } = categoryChoice(
    categories,
    categoriesLoaded,
    draft,
    editing?.categoryId,
  );
  // #587: the newest entries of any date come first, then the listed ones: the day log lists one day, which is empty
  // before its first entry.
  const newest = useRecentEntries(adding || editing !== undefined);
  const known = [...newest, ...(entries ?? [])];
  // #361: their merchants are offered while typing a merchant.
  const merchants = merchantsOf(known);
  // #454: their categories come first in the category picker.
  const recent = recentCategories(known, choices);
  const change = (patch: Partial<Draft>) => setDraft((current) => ({ ...current, ...patch }));

  const startEdit = (entry: Entry) => {
    if (saving.current) return;
    setInvalid(undefined);
    setEditing(entry);
    setDraft(draftFromEntry(entry));
    setStarted(draftFromEntry(entry));
    notice.clear();
  };

  // On the day log a new entry starts on the shown day.
  useEffect(() => {
    if (day && !editing)
      setDraft((current) => (current.date === day ? current : { ...current, date: day }));
  }, [day, editing]);

  const stopEdit = () => {
    setAdding(false);
    setStarted(undefined);
    setInvalid(undefined);
    setEditing(undefined);
    // The effect above does not run after a cancelled add: neither the day nor `editing` changed (#584).
    setDraft({ ...emptyDraft(), ...(day ? { date: day } : {}) });
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving.current) return;
    const { body, error, field } = entryRequest(draft, { stale, categoryId });
    if (!body) {
      if (field) setInvalid(field);
      showError(error);
      return;
    }
    setInvalid(undefined);
    saving.current = true;
    setBusy(true);
    try {
      try {
        await write.mutateAsync(
          editing
            ? { path: `${entriesPath}/${editing.id}`, method: 'PUT', body }
            : { path: entriesPath, body },
        );
      } catch (cause) {
        showError(cause);
        return;
      }
      const done = editing
        ? 'Entry updated'
        : `${kindLabel[draft.kind]} ${formatWon(body.amount)} recorded`;
      if (editing) {
        stopEdit();
      } else {
        // The sheet closes after a save; "Add entry" opens it again.
        setAdding(false);
        setStarted(undefined);
        // Keep the date and kind for the next entry of the same day.
        // Clear only what was sent: anything typed while saving stays.
        setDraft((current) =>
          current.amount === draft.amount &&
          current.memo === draft.memo &&
          current.merchant === draft.merchant
            ? { ...current, amount: '', merchant: '', memo: '', splits: [] }
            : current,
        );
      }
      // The change is saved even when the reload fails, so this is a note, not an error (#262).
      showStatus(
        (await reloadEntries()).ok
          ? done
          : `${done}. The list could not be reloaded; reload the page to see it`,
      );
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  // #455 The DELETE is sent after the undo time. It waits for a save in flight, except when the page is going away.
  const commitDelete = async (entry: Entry, flushing: boolean) => {
    if (!flushing) {
      while (saving.current) await new Promise((resolve) => setTimeout(resolve, 200));
    }
    // Blocks a save, an edit and a second delete until this one is done.
    saving.current = true;
    try {
      try {
        await write.mutateAsync({ path: `${entriesPath}/${entry.id}`, method: 'DELETE' });
      } catch (cause) {
        showError(cause); // the row comes back
        return;
      }
      if (flushing) {
        void refreshLedger(client);
        return;
      }
      showStatus(
        (await reloadEntries()).ok
          ? 'Entry deleted'
          : 'Entry deleted. The list could not be reloaded; reload the page to see it',
      );
    } finally {
      saving.current = false;
    }
  };
  const undoDelete = useUndoDelete(commitDelete, entryLabel);
  const hiddenInList = (entries ?? []).filter((entry) => undoDelete.hidden.has(entry.id));
  const shownEntries = entries?.filter((entry) => !undoDelete.hidden.has(entry.id));
  const filtered =
    filters.from !== '' ||
    filters.to !== '' ||
    filters.kind !== '' ||
    filters.category !== '' ||
    filters.q !== '';

  return (
    <section aria-labelledby="entries-title" className="flex flex-col gap-4">
      {/* Focus lands here after a delete: the deleted row held the delete button. */}
      <h2 id="entries-title" ref={sectionTitle} tabIndex={-1} className="outline-none">
        {day ? 'Entries' : 'Income and expense entries'}
      </h2>
      <Notice id="entries-notice" notice={notice.notice} />
      <div>
        <Button
          type="button"
          onClick={() => {
            setAdding(true);
            // A saved entry leaves its date, kind, category and payment method for the next one: those are not typed.
            setStarted({ ...draft, amount: '', merchant: '', memo: '', splits: [] });
            notice.clear();
          }}
        >
          Add entry
        </Button>
      </div>
      {adding || editing ? (
        <EntryForm
          presentation="sheet"
          notice={
            <Notice id="entry-sheet-notice" notice={notice.notice} className="data-[kind]:mb-2" />
          }
          recent={recent}
          draft={draft}
          editing={editing}
          invalid={invalid}
          busy={busy}
          choices={choices}
          stale={stale}
          categoryId={categoryId}
          merchants={merchants}
          dateRef={dateInput}
          onChange={change}
          onClearInvalid={(field) => {
            if (invalid === field) setInvalid(undefined);
          }}
          onSubmit={(event) => void submit(event)}
          onCancel={() => {
            if (!saving.current) stopEdit();
          }}
          onClose={() => {
            if (saving.current) return;
            guard(() => {
              // The field that had focus goes away with the sheet, so focus lands on the title, as after a delete.
              dialogProps.returnFocusRef.current = sectionTitle.current;
              stopEdit();
            });
          }}
        />
      ) : null}
      <UnsavedChangesDialog {...dialogProps} />
      {day ? null : (
        <>
          <EntryFilters
            filters={filters}
            categories={categories}
            today={today}
            onApply={(next) => setSearchParams((prev) => writeFilters(next, prev))}
          />
          {/* An import reloads every ledger read; a list that then fails to load says so like any load. */}
          <EntryCsv filters={filters} onImported={() => void refreshLedger(client)} />
          <CardImport onImported={() => void refreshLedger(client)} />
        </>
      )}
      <EntryList
        entries={shownEntries}
        loading={loading}
        total={Math.max(0, (listing?.total ?? 0) - hiddenInList.length)}
        failed={loadFailed}
        onRetry={retry}
        page={filters.page}
        onPage={(page) => setSearchParams((prev) => writeFilters({ ...filters, page }, prev))}
        onEdit={startEdit}
        onDelete={(entry) => {
          if (editing?.id === entry.id) stopEdit();
          // #586 The title is above the filters and imports: the list stays where the reader is.
          sectionTitle.current?.focus({ preventScroll: true });
          undoDelete.start(entry);
        }}
        onClearFilters={
          day || !filtered
            ? undefined
            : () =>
                setSearchParams((prev) =>
                  writeFilters({ from: '', to: '', kind: '', category: '', q: '', page: 1 }, prev),
                )
        }
      />
    </section>
  );
}
