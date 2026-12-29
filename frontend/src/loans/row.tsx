import { type FormEvent, type RefObject, useEffect, useState } from 'react';

import { MAX_WON_TEXT } from '../../../shared/contract';
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/table/table';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { DeleteRowButton } from '../delete-row-button';
import { formatWon } from '../format';
import { monthLabel } from '../trend-series';
import { Loan, parseWon, previewRows, repaymentLabels } from './model';

export function LoanRow({
  loan,
  disabled,
  titleRef,
  correcting,
  onEdit,
  onCorrectOpen,
  onCorrectCancel,
  onCorrect,
  onDelete,
  onInvalid,
}: {
  loan: Loan;
  disabled: boolean;
  /** The section title: takes the focus when this row is removed. */
  titleRef: RefObject<HTMLElement | null>;
  correcting: boolean;
  onEdit: () => void;
  onCorrectOpen: () => void;
  onCorrectCancel: () => void;
  onCorrect: (month: string, interest: number, principal: number) => Promise<void>;
  onDelete: () => Promise<boolean>;
  onInvalid: (message: string) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const [interest, setInterest] = useState('');
  const [principal, setPrincipal] = useState('');
  const latest = loan.paid.at(-1);
  const rows = showAll ? loan.schedule : loan.schedule.slice(0, previewRows);
  const next = loan.schedule[0];

  useEffect(() => {
    if (correcting) document.getElementById(`loan-${loan.id}-interest`)?.focus();
  }, [correcting, loan.id]);

  const correct = async (event: FormEvent) => {
    event.preventDefault();
    if (!latest || disabled) return;
    const interestWon = parseWon(interest);
    const principalWon = parseWon(principal);
    if (interestWon === undefined || principalWon === undefined) {
      onInvalid(
        `Enter the interest and the principal as whole numbers of won, up to ${MAX_WON_TEXT}`,
      );
      return;
    }
    await onCorrect(latest.month, interestWon, principalWon);
  };

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="flex flex-wrap items-center gap-2 text-body-sm font-medium break-words">
            {loan.name}
            <Badge variant="outline">{repaymentLabels[loan.repayment]}</Badge>
            {loan.debtAssetId === null ? <Badge variant="secondary">No debt asset</Badge> : null}
            {loan.categoryHidden ? <Badge variant="secondary">Category hidden</Badge> : null}
            {loan.schedule.length === 0 ? <Badge variant="secondary">Paid off</Badge> : null}
          </p>
          <p className="text-body-sm text-muted-foreground">
            <span className="tabular-nums">{loan.annualRate}%</span> a year · day {loan.paymentDay}
            {loan.paymentDay >= 29 ? ' (or the last day)' : ''} · {loan.paidMonths} of{' '}
            {loan.termMonths} months paid
          </p>
          <p className="text-body-sm">
            Owed <span className="tabular-nums">{formatWon(loan.balance)}</span>
            {loan.debtAssetName ? (
              <span className="text-muted-foreground"> · lowers {loan.debtAssetName}</span>
            ) : null}
          </p>
          {next ? (
            <p className="text-body-sm text-muted-foreground">
              Next {next.date}: interest{' '}
              <span className="tabular-nums">{formatWon(next.interest)}</span>, principal{' '}
              <span className="tabular-nums">{formatWon(next.principal)}</span>
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">
          {latest ? (
            <Button
              id={`loan-${loan.id}-correct`}
              type="button"
              size="sm"
              variant="outline"
              aria-disabled={disabled || undefined}
              aria-label={`Correct ${monthLabel(latest.month)} of ${loan.name}`}
              onClick={() => {
                if (!disabled) onCorrectOpen();
              }}
            >
              Correct {monthLabel(latest.month)}
            </Button>
          ) : null}
          <Button
            id={`loan-${loan.id}-open`}
            type="button"
            size="sm"
            variant="outline"
            aria-disabled={disabled || undefined}
            aria-label={`Edit ${loan.name}`}
            onClick={() => {
              if (!disabled) onEdit();
            }}
          >
            Edit
          </Button>
          <DeleteRowButton
            name={loan.name}
            verb="Remove"
            description="The schedule is removed. The entries it added and the debt asset stay as they are."
            disabled={disabled}
            titleRef={titleRef}
            onDelete={onDelete}
          />
        </div>
      </div>
      {correcting && latest ? (
        <form
          aria-label={`Correct ${loan.name}`}
          className="flex flex-col gap-3"
          onSubmit={(event) => void correct(event)}
        >
          <p className="text-body-sm text-muted-foreground">
            What the bank charged for {monthLabel(latest.month)}. Later months continue from the new
            balance.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor={`loan-${loan.id}-interest`}>Interest (KRW)</Label>
              <Input
                id={`loan-${loan.id}-interest`}
                inputMode="numeric"
                autoComplete="off"
                value={interest}
                placeholder={String(latest.interest)}
                onChange={(event) => setInterest(event.target.value)}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor={`loan-${loan.id}-principal`}>Principal paid (KRW)</Label>
              <Input
                id={`loan-${loan.id}-principal`}
                inputMode="numeric"
                autoComplete="off"
                value={principal}
                placeholder={String(latest.principalPaid)}
                onChange={(event) => setPrincipal(event.target.value)}
              />
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" aria-disabled={disabled || undefined}>
              Save
            </Button>
            <Button
              type="button"
              variant="ghost"
              aria-disabled={disabled || undefined}
              onClick={() => {
                if (!disabled) onCorrectCancel();
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      ) : null}
      {rows.length > 0 ? (
        <div>
          <Table label={`Remaining payments of ${loan.name}`}>
            <TableCaption className="sr-only">Remaining payments of {loan.name}</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Month</TableHead>
                <TableHead scope="col" numeric>
                  Interest
                </TableHead>
                <TableHead scope="col" numeric>
                  Principal
                </TableHead>
                <TableHead scope="col" numeric>
                  Owed after
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.month}>
                  <TableHead scope="row">{monthLabel(row.month)}</TableHead>
                  <TableCell numeric>{formatWon(row.interest)}</TableCell>
                  <TableCell numeric>{formatWon(row.principal)}</TableCell>
                  <TableCell numeric>{formatWon(row.balanceAfter)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {loan.schedule.length > previewRows ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-expanded={showAll}
              onClick={() => setShowAll(!showAll)}
            >
              {showAll ? 'Show fewer months' : `Show all ${loan.schedule.length} months`}
            </Button>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
