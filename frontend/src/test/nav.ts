import { screen, within } from '@testing-library/react';

// #453: the shell renders a bottom tab bar, a rail and a sidebar, each a "Main menu" landmark, so tests use the one with
// the most links: the full sidebar.
export const fullMenu = () =>
  screen
    .getAllByRole('navigation', { name: 'Main menu' })
    .reduce((a, b) =>
      within(b).queryAllByRole('link').length > within(a).queryAllByRole('link').length ? b : a,
    );
