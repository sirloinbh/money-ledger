import { type FormEvent, useRef, useState } from 'react';

import { categoryLabel } from '../category-label';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { ConfirmDialog } from '../components/ui/confirm-dialog';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { NativeSelect } from '../components/ui/native-select';
import { Notice } from '../components/ui/notice';
import { ledgerKeys, useLedgerList } from '../ledger-query';
import { type ApiRequest, useApiMutation } from '../lib/query';
import { useNotice } from '../lib/use-notice';
import { CategoryOptions } from './category-options';
import { asRequest, kindLabel, Rule } from './model';
import { useCategories } from './use-categories';

/**
 * Keyword rules: add and delete. The list reloads with every ledger change (`ledgerKey`, #213), so a rule saved
 * while classifying, or a renamed or hidden category, shows here.
 */
export function RuleManager() {
  const [keyword, setKeyword] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [invalid, setInvalid] = useState<'keyword' | 'category' | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const title = useRef<HTMLHeadingElement>(null);
  // Where the delete dialog returns focus: empty (back to its trigger) unless the delete went through.
  const afterDelete = useRef<HTMLElement | null>(null);
  const notice = useNotice();
  const { error: showError, status: showStatus } = notice;
  const categories = useCategories(showError);
  const list = useLedgerList<{ rules: Rule[] }>(
    ledgerKeys.rules(),
    '/api/ledger/rules',
    showError,
    'Could not load the classification rules',
  );
  const rules = list.data?.rules;
  const write = useApiMutation<unknown, ApiRequest>(asRequest);

  const reload = async (done: string) => {
    // The change is saved even when the reload fails, so this is a note, not an error (#262).
    showStatus(
      (await list.reload()).ok
        ? done
        : `${done}. The list could not be reloaded; reload the page to see it`,
    );
  };

  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (saving.current) return;
    const text = keyword.trim();
    if (!text) {
      setInvalid('keyword');
      return showError('Enter a keyword');
    }
    if (!categoryId) {
      setInvalid('category');
      return showError('Choose a category');
    }
    setInvalid(undefined);
    saving.current = true;
    setBusy(true);
    try {
      try {
        await write.mutateAsync({
          path: '/api/ledger/rules',
          body: { keyword: text, categoryId: Number(categoryId) },
        });
      } catch (cause) {
        showError(cause);
        return;
      }
      setKeyword('');
      await reload(`Rule '${text}' added`);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  const remove = async (rule: Rule) => {
    try {
      await write.mutateAsync({ path: `/api/ledger/rules/${rule.id}`, method: 'DELETE' });
    } catch (cause) {
      showError(cause);
      throw cause; // keeps the dialog open
    }
    afterDelete.current = title.current;
    await reload(`Rule '${rule.keyword}' deleted`);
  };

  const fieldProps = (field: 'keyword' | 'category') => ({
    'aria-invalid': invalid === field || undefined,
    'aria-describedby': invalid === field ? 'rules-notice' : undefined,
  });

  return (
    <section aria-labelledby="rules-title" className="flex flex-col gap-4">
      {/* Focus lands here after a delete: the deleted row held the dialog trigger. */}
      <h2 id="rules-title" ref={title} tabIndex={-1} className="outline-none">
        Classification rules
      </h2>
      <Notice id="rules-notice" notice={notice.notice} />
      <Card>
        <CardHeader>
          <CardTitle asHeading="h3">New rule</CardTitle>
          <CardDescription>
            If a merchant name contains the keyword (case-insensitive), the entry is put in that
            category. When several rules match, the longer keyword wins. A category you chose by
            hand is not changed.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            aria-label="New rule"
            onSubmit={(event) => void add(event)}
            className="grid gap-4 md:grid-cols-[1fr_1fr_auto] md:items-end"
          >
            <div className="flex flex-col gap-2">
              <Label htmlFor="rule-keyword">Keyword</Label>
              <Input
                id="rule-keyword"
                maxLength={50}
                autoComplete="off"
                value={keyword}
                {...fieldProps('keyword')}
                onChange={(event) => {
                  if (invalid === 'keyword') setInvalid(undefined);
                  setKeyword(event.target.value);
                }}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="rule-category">Category</Label>
              <NativeSelect
                id="rule-category"
                value={categoryId}
                {...fieldProps('category')}
                onChange={(event) => {
                  if (invalid === 'category') setInvalid(undefined);
                  setCategoryId(event.target.value);
                }}
              >
                <option value="">Choose</option>
                <CategoryOptions categories={categories} />
              </NativeSelect>
            </div>
            <Button type="submit" aria-busy={busy || undefined}>
              {busy ? 'Saving…' : 'Add rule'}
            </Button>
          </form>
        </CardContent>
      </Card>
      {rules === undefined ? (
        notice.notice?.kind === 'error' ? null : (
          <p className="text-body-sm text-muted-foreground">Loading classification rules</p>
        )
      ) : rules.length === 0 ? (
        <p className="text-body-sm text-muted-foreground">There are no classification rules yet.</p>
      ) : (
        <ul aria-label="Classification rules" className="flex flex-col divide-y rounded-xl border">
          {rules.map((rule) => (
            <li
              key={rule.id}
              className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
            >
              <span className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="font-medium break-words">{rule.keyword}</span>
                <span aria-hidden="true">→</span>
                <Badge variant={rule.kind === 'income' ? 'success' : 'secondary'}>
                  {kindLabel[rule.kind]}
                </Badge>
                {categoryLabel(rule.categoryName)}
                {rule.categoryHidden ? (
                  <span className="text-caption text-muted-foreground">
                    (not applied because the category is hidden)
                  </span>
                ) : null}
              </span>
              <ConfirmDialog
                title="Delete this rule?"
                description={`'${rule.keyword}' → ${categoryLabel(rule.categoryName)}. Entries already classified stay as they are.`}
                onConfirm={() => remove(rule)}
                returnFocusRef={afterDelete}
                onOpenChange={(open) => {
                  if (open) afterDelete.current = null;
                }}
                trigger={
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label={`Delete rule ${rule.keyword}`}
                  >
                    Delete
                  </Button>
                }
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
