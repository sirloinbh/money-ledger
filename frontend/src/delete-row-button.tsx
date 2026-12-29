import { type RefObject, useRef } from 'react';

import { Button } from './components/ui/button';
import { ConfirmDialog } from './components/ui/confirm-dialog';

/**
 * #592 The delete button of a list row, which asks first. Cancel gives the focus back to the button; after a delete the
 * row is gone with its button, so the focus goes to the section title.
 */
export function DeleteRowButton({
  name,
  verb,
  description,
  disabled,
  titleRef,
  onDelete,
}: {
  name: string;
  verb: 'Delete' | 'Remove';
  description: string;
  disabled: boolean;
  titleRef: RefObject<HTMLElement | null>;
  /** false when it failed: the dialog stays open. */
  onDelete: () => Promise<boolean>;
}) {
  // Empty means the dialog returns the focus to its trigger.
  const returnFocus = useRef<HTMLElement | null>(null);
  return (
    <ConfirmDialog
      title={`${verb} ${name}?`}
      description={description}
      confirmLabel={verb}
      returnFocusRef={returnFocus}
      onConfirm={async () => {
        // Set before the request: the row can leave the list before the answer gets here.
        returnFocus.current = titleRef.current;
        if (await onDelete()) return;
        returnFocus.current = null;
        throw new Error(`Could not ${verb.toLowerCase()} ${name}`);
      }}
      trigger={
        <Button
          type="button"
          size="sm"
          variant="ghost"
          aria-disabled={disabled || undefined}
          aria-label={`${verb} ${name}`}
          onClick={(event) => {
            if (disabled) event.preventDefault(); // the dialog does not open
          }}
        >
          {verb}
        </Button>
      }
    />
  );
}
