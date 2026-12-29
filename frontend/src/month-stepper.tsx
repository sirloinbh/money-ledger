import { Button } from './components/ui/button';
import { shiftMonth } from './entry-filters-state';
import { monthLabel } from './trend-series';

/** The month a ledger section shows, with buttons to the month before and after (#40, #588). */
export function MonthStepper({
  label,
  month,
  disabled = false,
  onChange,
}: {
  /** Starts the button names, so two steppers can be told apart: "Summary previous month". */
  label: string;
  month: string;
  disabled?: boolean;
  onChange: (month: string) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled}
        aria-label={`${label} previous month`}
        onClick={() => onChange(shiftMonth(month, -1))}
      >
        Previous month
      </Button>
      <p aria-live="polite" className="min-w-24 text-center text-body-sm font-medium">
        {monthLabel(month)}
      </p>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled}
        aria-label={`${label} next month`}
        onClick={() => onChange(shiftMonth(month, 1))}
      >
        Next month
      </Button>
    </div>
  );
}
