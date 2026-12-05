import { type FormEvent, useMemo, useRef, useState } from 'react';

import { categoryLabel } from '../category-label';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Label } from '../components/ui/label';
import { NativeSelect } from '../components/ui/native-select';
import { Notice } from '../components/ui/notice';
import { formatWon } from '../format';
import { ledgerKeys, useLedgerList } from '../ledger-query';
import { type ApiRequest, useApiMutation, useApiQuery } from '../lib/query';
import { useNotice } from '../lib/use-notice';
import { CategoryOptions } from './category-options';
import { asRequest, checkboxClass, ClassifyResult, Entry, kindLabel, Suggestion } from './model';
import { useCategories } from './use-categories';

/**
 * Entries without a category: pick some, pick a category, classify them at once. The list reloads with every
 * ledger change (`ledgerKey`, #213), and a classification here reloads the other sections.
 */
export function UncategorizedEntries() {
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [categoryId, setCategoryId] = useState('');
  const [remember, setRemember] = useState(true);
  const [categoryInvalid, setCategoryInvalid] = useState(false);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const title = useRef<HTMLHeadingElement>(null);
  const notice = useNotice();
  const { error: showError, status: showStatus } = notice;
  const categories = useCategories(showError);
  const list = useLedgerList<{ entries: Entry[] }>(
    ledgerKeys.uncategorized(),
    '/api/ledger/entries?uncategorized=true',
    showError,
    'Could not load the uncategorized entries',
  );
  const entries = list.data?.entries;
  // Suggestions only help: without them (or while they load) the list and the form still work.
  const suggested = useApiQuery<{ suggestions: Suggestion[] }>(
    ledgerKeys.suggestions(),
    '/api/ledger/entries/suggestions',
  ).data;
  const suggestions = useMemo(
    () => new Map((suggested?.suggestions ?? []).map((item) => [item.entryId, item])),
    [suggested],
  );
  const write = useApiMutation<unknown, ApiRequest>(asRequest);

  // Entries classified elsewhere drop out of the selection.
  const [listed, setListed] = useState(entries);
  if (listed !== entries) {
    setListed(entries);
    if (entries)
      setSelected((current) => new Set(entries.filter((e) => current.has(e.id)).map((e) => e.id)));
  }

  const toggle = (id: number) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // After a reload that empties the list the controls go away; focus moves to the section heading.
  const reloadAfter = async (done: string) => {
    const reloaded = await list.reload();
    if (!reloaded.ok) {
      // The change is saved even when the reload fails, so this is a note, not an error (#262).
      showStatus(`${done}. The list could not be reloaded; reload the page to see it`);
      return;
    }
    showStatus(done);
    if (reloaded.data?.entries.length === 0) title.current?.focus();
  };

  const classify = async (event: FormEvent) => {
    event.preventDefault();
    if (saving.current || !entries) return;
    const picked = entries.filter((entry) => selected.has(entry.id));
    const category = categories.find((item) => String(item.id) === categoryId);
    if (picked.length === 0) return showError('Select the entries to classify');
    // Entries of the other kind are skipped by the server and counted (#199); only a choice that fits none of
    // them is refused here.
    if (!category || picked.every((entry) => entry.kind !== category.kind)) {
      setCategoryInvalid(true);
      return showError(
        category
          ? 'None of the selected entries is the kind of this category'
          : 'Choose a category',
      );
    }
    setCategoryInvalid(false);
    saving.current = true;
    setBusy(true);
    try {
      let result: ClassifyResult;
      try {
        result = (await write.mutateAsync({
          path: '/api/ledger/entries/classify',
          body: { entryIds: picked.map((entry) => entry.id), categoryId: category.id, remember },
        })) as ClassifyResult;
      } catch (cause) {
        showError(cause);
        return;
      }
      const parts = [
        `${result.classified} ${result.classified === 1 ? 'entry' : 'entries'} classified as ${categoryLabel(category.name)}`,
      ];
      if (result.skipped > 0) {
        parts.push(
          `${result.skipped} skipped (a different kind, or already classified or changed)`,
        );
      }
      if (result.rulesAdded > 0)
        parts.push(
          `Saved ${result.rulesAdded} merchant ${result.rulesAdded === 1 ? 'rule' : 'rules'}`,
        );
      if (result.rulesUpdated > 0) {
        parts.push(
          `${result.rulesUpdated} existing ${result.rulesUpdated === 1 ? 'rule' : 'rules'} changed to ${categoryLabel(category.name)}`,
        );
      }
      setSelected(new Set());
      await reloadAfter(parts.join('. '));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  const applyRules = async () => {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    try {
      let result: { classified: number };
      try {
        result = (await write.mutateAsync({ path: '/api/ledger/entries/apply-rules' })) as {
          classified: number;
        };
      } catch (cause) {
        showError(cause);
        return;
      }
      await reloadAfter(
        result.classified > 0
          ? `${result.classified} ${result.classified === 1 ? 'entry' : 'entries'} classified by rules`
          : 'No uncategorized entries match the rules',
      );
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  // #154 Classifies entries by their suggestion (worked out again by the server); no rule is saved.
  const applySuggestions = async (entryIds: number[]) => {
    if (saving.current || entryIds.length === 0) return;
    saving.current = true;
    setBusy(true);
    try {
      let result: { classified: number; skipped: number };
      try {
        result = (await write.mutateAsync({
          path: '/api/ledger/entries/apply-suggestions',
          body: { entryIds },
        })) as { classified: number; skipped: number };
      } catch (cause) {
        showError(cause);
        return;
      }
      const parts = [
        `${result.classified} ${result.classified === 1 ? 'entry' : 'entries'} classified by suggestion`,
      ];
      if (result.skipped > 0) parts.push(`${result.skipped} skipped (changed meanwhile)`);
      await reloadAfter(parts.join('. '));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  const withSuggestion = entries?.filter((entry) => suggestions.has(entry.id)) ?? [];
  const allSelected = !!entries && entries.length > 0 && selected.size === entries.length;

  return (
    <section aria-labelledby="uncategorized-title" className="flex flex-col gap-4">
      <h2 id="uncategorized-title" ref={title} tabIndex={-1} className="outline-none">
        Uncategorized entries{entries && entries.length > 0 ? ` (${entries.length})` : ''}
      </h2>
      <Notice id="uncategorized-notice" notice={notice.notice} />
      {entries === undefined ? (
        notice.notice?.kind === 'error' ? null : (
          <p className="text-body-sm text-muted-foreground">Loading uncategorized entries</p>
        )
      ) : entries.length === 0 ? (
        <p className="text-body-sm text-muted-foreground">There are no uncategorized entries.</p>
      ) : (
        <form
          aria-label="Classify uncategorized entries"
          onSubmit={(event) => void classify(event)}
          className="flex flex-col gap-4"
        >
          <label className="flex items-center gap-2 text-body-sm">
            <input
              type="checkbox"
              className={checkboxClass}
              checked={allSelected}
              onChange={() =>
                setSelected(allSelected ? new Set() : new Set(entries.map((entry) => entry.id)))
              }
            />
            Select all
          </label>
          <ul
            aria-label="Uncategorized entries"
            className="flex flex-col divide-y rounded-xl border"
          >
            {entries.map((entry) => {
              const suggestion = suggestions.get(entry.id);
              return (
                <li key={entry.id} className="flex flex-col gap-2 px-4 py-3">
                  <label className="flex flex-wrap items-center gap-3">
                    <input
                      type="checkbox"
                      className={checkboxClass}
                      checked={selected.has(entry.id)}
                      onChange={() => toggle(entry.id)}
                    />
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="flex items-center gap-2 text-body-sm text-muted-foreground">
                        {entry.date}
                        <Badge variant={entry.kind === 'income' ? 'success' : 'secondary'}>
                          {kindLabel[entry.kind]}
                        </Badge>
                      </span>
                      <span className="break-words">
                        {[entry.merchant || 'No merchant', entry.memo].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    <span className="font-medium tabular-nums">{formatWon(entry.amount)}</span>
                  </label>
                  {suggestion && (
                    <div className="flex flex-wrap items-center gap-2 pl-7 text-body-sm">
                      <span className="min-w-0 break-words text-muted-foreground">
                        Suggested:{' '}
                        <span className="font-medium text-foreground">
                          {categoryLabel(suggestion.categoryName)}
                        </span>{' '}
                        (from {suggestion.from})
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        aria-label={`Use ${categoryLabel(suggestion.categoryName)} for ${entry.merchant}, ${formatWon(entry.amount)} on ${entry.date}`}
                        onClick={() => void applySuggestions([entry.id])}
                      >
                        Use
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <div className="grid gap-4 md:grid-cols-2 md:items-end">
            <div className="flex flex-col gap-2">
              <Label htmlFor="classify-category">Category to apply</Label>
              <NativeSelect
                id="classify-category"
                value={categoryId}
                aria-invalid={categoryInvalid || undefined}
                aria-describedby={categoryInvalid ? 'uncategorized-notice' : undefined}
                onChange={(event) => {
                  setCategoryInvalid(false);
                  setCategoryId(event.target.value);
                }}
              >
                <option value="">Choose</option>
                <CategoryOptions categories={categories} />
              </NativeSelect>
            </div>
            <label className="flex items-center gap-2 text-body-sm">
              <input
                type="checkbox"
                className={checkboxClass}
                checked={remember}
                onChange={(event) => setRemember(event.target.checked)}
              />
              Classify the same merchant into this category next time (save as a rule)
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            {/* Stays enabled while saving so focus is kept; the ref ignores a second press. */}
            <Button type="submit" aria-busy={busy || undefined}>
              {busy ? 'Working…' : `Classify ${selected.size} selected`}
            </Button>
            <Button type="button" variant="outline" onClick={() => void applyRules()}>
              Reclassify with rules
            </Button>
            {withSuggestion.length > 0 && (
              <Button
                type="button"
                variant="outline"
                onClick={() => void applySuggestions(withSuggestion.map((entry) => entry.id))}
              >
                {`Apply ${withSuggestion.length} ${withSuggestion.length === 1 ? 'suggestion' : 'suggestions'}`}
              </Button>
            )}
          </div>
        </form>
      )}
    </section>
  );
}
