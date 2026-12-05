import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';

import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Notice } from '../components/ui/notice';
import { formatDecimal } from '../format';
import { RequestError, requestJson } from '../lib/api';
import { useCreateKey } from '../lib/create-key';
import { serviceToday } from '../lib/format';
import { useApiQuery } from '../lib/query';
import { useNotice } from '../lib/use-notice';
import { portfolioKeys, usePortfolioReload } from '../portfolio-query';
import { useLoadError } from '../query-reads';
import { formatMonthDay } from '../quote-format';
import {
  Currency,
  Draft,
  emptyDraft,
  Field,
  sideLabels,
  toBody,
  Trade,
  TradesAnswer,
} from './model';
import { PositionSummary } from './position-summary';
import { TradeList } from './trade-list';

export function AssetTrades({
  assetId,
  assetName,
  currency,
  handQuantity,
  latestFx = null,
}: {
  assetId: number;
  assetName: string;
  currency: Currency;
  /** The quantity entered by hand while the asset has no trades yet (the first trade replaces it). */
  handQuantity: string | null;
  /** The newest stored USD rate, filled into a new USD trade (it can be changed). */
  latestFx?: { fxRate: string; rateDate: string } | null;
}) {
  const prefillFx =
    currency === 'USD' && latestFx ? formatDecimal(latestFx.fxRate).replaceAll(',', '') : '';
  // A blank trade: the rate starts from the newest stored rate.
  const blank = useCallback(() => ({ ...emptyDraft(), fxRate: prefillFx }), [prefillFx]);
  const [draft, setDraft] = useState<Draft>(blank);
  const [editing, setEditing] = useState<Trade | undefined>(undefined);
  const [invalid, setInvalid] = useState<Field | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const key = useCreateKey();
  const title = useRef<HTMLHeadingElement>(null);
  const firstField = useRef<HTMLInputElement>(null);
  const afterDelete = useRef<HTMLElement | null>(null);
  const notice = useNotice();
  const { error: showError, status: showStatus } = notice;
  const path = `/api/portfolio/assets/${assetId}/trades`;
  const prefix = `trade-${assetId}`;
  const noticeId = `${prefix}-notice`;

  // #278 A change reloads every portfolio read, so the quantity in the asset list follows the trades.
  const query = useApiQuery<TradesAnswer>(portfolioKeys.trades(assetId), path);
  const trades = query.data?.trades;
  const position = query.data?.position;
  const explained = useLoadError(query.error, showError, 'Could not load the trades');
  const reloadPortfolio = usePortfolioReload();

  // The trade is saved even when the reload fails, so this is a note, not an error (#203).
  const refresh = async (done: string) => {
    const reloaded = await reloadPortfolio<TradesAnswer>(
      () => portfolioKeys.trades(assetId),
      explained,
    );
    showStatus(
      reloaded.ok ? done : `${done}. The list could not be reloaded; reload the page to see it`,
    );
  };

  // The note says the rate was filled in; once changed it is the user's own rate.
  const showFxHint = !editing && latestFx !== null && draft.fxRate === prefillFx;
  const filledFx = useRef(prefillFx);
  useEffect(() => {
    const previous = filledFx.current;
    filledFx.current = prefillFx;
    if (editing) return;
    setDraft((current) =>
      current.fxRate === previous ? { ...current, fxRate: prefillFx } : current,
    );
  }, [prefillFx, editing]);

  // #191 An edited trade keeps its own currency, so its rate is never dropped; it equals the asset's (the
  // database refuses a trade in another currency, and an asset currency change while it has trades).
  const formCurrency = editing?.currency ?? currency;

  const change = (patch: Partial<Draft>) => setDraft((current) => ({ ...current, ...patch }));
  const fieldProps = (field: Field) => ({
    'aria-invalid': invalid === field || undefined,
    'aria-describedby': invalid === field ? noticeId : undefined,
    onInput: () => {
      if (invalid === field) setInvalid(undefined);
    },
  });

  const startEdit = (trade: Trade) => {
    if (saving.current) return;
    setInvalid(undefined);
    setEditing(trade);
    setDraft({
      side: trade.side,
      tradedOn: trade.tradedOn,
      quantity: formatDecimal(trade.quantity).replaceAll(',', ''),
      price: formatDecimal(trade.price).replaceAll(',', ''),
      fxRate: trade.fxRate === null ? '' : formatDecimal(trade.fxRate).replaceAll(',', ''),
      fee: String(trade.feeKrw),
      tax: String(trade.taxKrw),
      memo: trade.memo,
    });
    notice.clear();
    // The form is above the list.
    requestAnimationFrame(() => firstField.current?.focus());
  };

  const stopEdit = () => {
    setInvalid(undefined);
    setEditing(undefined);
    setDraft(blank());
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving.current) {
      showError('Saving in progress. Try again in a moment');
      return;
    }
    const result = toBody(draft, formCurrency);
    if ('field' in result) {
      setInvalid(result.field);
      showError(result.message);
      return;
    }
    setInvalid(undefined);
    saving.current = true;
    setBusy(true);
    try {
      try {
        await (editing
          ? requestJson(`${path}/${editing.id}`, { method: 'PUT', body: result.body })
          : requestJson(path, {
              method: 'POST',
              body: result.body,
              headers: key.headersFor(path, result.body),
            }));
        key.done();
      } catch (cause) {
        // The server refuses a sell above what is held at that date; its message names the date.
        showError(cause);
        return;
      }
      const done = `${draft.tradedOn} ${sideLabels[draft.side]} ${editing ? 'updated' : 'recorded'}`;
      if (editing) stopEdit();
      else setDraft((current) => ({ ...blank(), side: current.side }));
      await refresh(done);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  // Called by the confirm dialog: rejecting keeps it open with the error shown.
  const remove = async (trade: Trade) => {
    if (saving.current) {
      showError('Saving in progress. Try again in a moment');
      throw new Error('saving');
    }
    saving.current = true;
    setBusy(true);
    try {
      await requestJson(`${path}/${trade.id}`, { method: 'DELETE' });
    } catch (cause) {
      showError(cause);
      if (cause instanceof RequestError && cause.status === 404) await query.refetch();
      throw cause;
    } finally {
      saving.current = false;
      setBusy(false);
    }
    afterDelete.current = title.current;
    if (editing?.id === trade.id) stopEdit();
    await refresh(`${trade.tradedOn} ${sideLabels[trade.side]} record deleted`);
  };

  const unit = formCurrency === 'USD' ? 'USD' : 'KRW';
  return (
    <section
      aria-labelledby={`${prefix}-title`}
      className="flex w-full flex-col gap-3 rounded-lg bg-muted/40 p-3"
    >
      <h4
        id={`${prefix}-title`}
        ref={title}
        tabIndex={-1}
        className="text-body-sm font-semibold outline-none"
      >
        {assetName} trades
      </h4>
      {position ? <PositionSummary position={position} currency={currency} /> : null}
      {handQuantity !== null && trades?.length === 0 ? (
        <p id={`${prefix}-hand`} className="text-body-sm text-muted-foreground">
          The current quantity {formatDecimal(handQuantity)} was entered by hand. Recording the
          first trade replaces it with the trade total, so enter any quantity you already hold as a
          buy first.
        </p>
      ) : null}
      <Notice id={noticeId} notice={notice.notice} />
      <form
        aria-label={`${editing ? 'Edit a trade of' : 'Add a trade to'} ${assetName}`}
        onSubmit={(event) => void submit(event)}
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
      >
        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1 text-body-sm font-medium">Side</legend>
          <div className="flex gap-4">
            {(['buy', 'sell'] as const).map((side) => (
              <label key={side} className="flex items-center gap-2 text-body-sm">
                <input
                  type="radio"
                  name={`${prefix}-side`}
                  value={side}
                  checked={draft.side === side}
                  onChange={() => change({ side })}
                  className="size-4 accent-primary"
                />
                {sideLabels[side]}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="flex flex-col gap-1">
          <Label htmlFor={`${prefix}-date`}>Trade date</Label>
          <Input
            id={`${prefix}-date`}
            ref={firstField}
            type="date"
            min="1900-01-01"
            max={serviceToday()}
            value={draft.tradedOn}
            {...fieldProps('tradedOn')}
            onChange={(event) => change({ tradedOn: event.target.value })}
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor={`${prefix}-quantity`}>Quantity</Label>
          <Input
            id={`${prefix}-quantity`}
            inputMode="decimal"
            autoComplete="off"
            value={draft.quantity}
            {...fieldProps('quantity')}
            onChange={(event) => change({ quantity: event.target.value })}
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor={`${prefix}-price`}>Unit price ({unit})</Label>
          <Input
            id={`${prefix}-price`}
            inputMode={formCurrency === 'USD' ? 'decimal' : 'numeric'}
            autoComplete="off"
            value={draft.price}
            {...fieldProps('price')}
            onChange={(event) => change({ price: event.target.value })}
          />
        </div>
        {formCurrency === 'USD' ? (
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${prefix}-fx`}>Exchange rate (KRW per USD)</Label>
            <Input
              id={`${prefix}-fx`}
              inputMode="decimal"
              autoComplete="off"
              value={draft.fxRate}
              {...fieldProps('fxRate')}
              aria-describedby={
                [fieldProps('fxRate')['aria-describedby'], showFxHint ? `${prefix}-fx-hint` : '']
                  .filter(Boolean)
                  .join(' ') || undefined
              }
              onChange={(event) => change({ fxRate: event.target.value })}
            />
            {showFxHint && latestFx ? (
              <p id={`${prefix}-fx-hint`} className="text-caption text-muted-foreground">
                {formatMonthDay(latestFx.rateDate)} base rate was prefilled. You can change it to
                the rate on the trade date.
              </p>
            ) : null}
          </div>
        ) : null}
        <div className="flex flex-col gap-1">
          <Label htmlFor={`${prefix}-fee`}>Fee (KRW)</Label>
          <Input
            id={`${prefix}-fee`}
            inputMode="numeric"
            autoComplete="off"
            value={draft.fee}
            {...fieldProps('fee')}
            onChange={(event) => change({ fee: event.target.value })}
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor={`${prefix}-tax`}>Tax (KRW)</Label>
          <Input
            id={`${prefix}-tax`}
            inputMode="numeric"
            autoComplete="off"
            value={draft.tax}
            {...fieldProps('tax')}
            onChange={(event) => change({ tax: event.target.value })}
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor={`${prefix}-memo`}>Note</Label>
          <Input
            id={`${prefix}-memo`}
            maxLength={100}
            value={draft.memo}
            onChange={(event) => change({ memo: event.target.value })}
          />
        </div>
        <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-4">
          {/* Stays enabled while saving so focus is kept; the ref ignores a second press. */}
          <Button type="submit" size="sm" aria-busy={busy || undefined}>
            {busy ? 'Saving…' : editing ? 'Save changes' : 'Add trade'}
          </Button>
          {editing ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                if (saving.current) return;
                stopEdit();
                firstField.current?.focus();
              }}
            >
              Cancel edit
            </Button>
          ) : null}
        </div>
      </form>
      <TradeList
        assetName={assetName}
        trades={trades}
        onEdit={startEdit}
        onDelete={remove}
        afterDelete={afterDelete}
      />
    </section>
  );
}
