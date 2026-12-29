import type { RefObject } from 'react';
import { Link } from 'react-router';

import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { DeleteRowButton } from '../delete-row-button';
import { formatWon } from '../format';
import { Account, interestLabels } from './model';

export function SavingsRow({
  account,
  disabled,
  titleRef,
  onEdit,
  onDelete,
}: {
  account: Account;
  disabled: boolean;
  /** The section title: takes the focus when this row is removed. */
  titleRef: RefObject<HTMLElement | null>;
  onEdit: () => void;
  onDelete: () => Promise<boolean>;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="flex min-w-0 flex-col gap-1">
        <p className="flex flex-wrap items-center gap-2 text-body-sm font-medium break-words">
          {account.name}
          <Badge variant="outline">{interestLabels[account.interestType]} interest</Badge>
          {account.finished ? <Badge variant="secondary">Matured</Badge> : null}
          {account.assetId === null ? <Badge variant="secondary">No cash asset</Badge> : null}
        </p>
        <p className="text-body-sm text-muted-foreground">
          <span className="tabular-nums">{formatWon(account.monthlyAmount)}</span> a month on day{' '}
          {account.depositDay}
          {account.depositDay >= 29 ? ' (or the last day)' : ''} ·{' '}
          <span className="tabular-nums">{account.annualRate}%</span> a year
        </p>
        <p className="text-body-sm">
          Deposited <span className="tabular-nums">{formatWon(account.deposited)}</span> (
          {account.depositsMade} of {account.termMonths} months)
          {account.assetName ? (
            <span className="text-muted-foreground"> · fills {account.assetName}</span>
          ) : null}
        </p>
        <p className="text-body-sm text-muted-foreground">
          {account.nextDeposit ? `Next deposit ${account.nextDeposit} · ` : ''}
          Matures {account.maturityDate} ·{' '}
          {account.finished && account.interestPaid !== null
            ? `interest paid ${formatWon(account.interestPaid)}`
            : `expected interest ${formatWon(account.expectedInterest)}`}
        </p>
        {account.goals.length > 0 ? (
          <p className="text-body-sm text-muted-foreground">
            Used by{' '}
            {account.goals.map((goal, index) => (
              <span key={goal.id}>
                {index > 0 ? ', ' : ''}
                <Link to="/goals" className="underline">
                  {goal.name}
                </Link>
              </span>
            ))}
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          id={`savings-${account.id}-open`}
          type="button"
          size="sm"
          variant="outline"
          aria-disabled={disabled || undefined}
          aria-label={`Edit ${account.name}`}
          onClick={() => {
            if (!disabled) onEdit();
          }}
        >
          Edit
        </Button>
        <DeleteRowButton
          name={account.name}
          verb="Remove"
          description="The schedule is removed. The deposit entries, the interest income and the cash asset stay as they are."
          disabled={disabled}
          titleRef={titleRef}
          onDelete={onDelete}
        />
      </div>
    </div>
  );
}
