import { useRef } from 'react';

/**
 * #592 Where the keyboard focus goes when an inline form closes: back to the button that opened it (by its id), or to
 * the section title (`title`, a heading with tabIndex -1) when that button is not on the page. Without this the focus
 * drops to the page with the form.
 */
export function useFormFocus() {
  const title = useRef<HTMLHeadingElement>(null);
  const focusOpener = (id: string) => {
    requestAnimationFrame(() => (document.getElementById(id) ?? title.current)?.focus());
  };
  return { title, focusOpener };
}
