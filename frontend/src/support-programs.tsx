import { type FormEvent, useState } from 'react';

import { Button } from './components/ui/button';
import { Input } from './components/ui/input';
import { Label } from './components/ui/label';
import { apiKey, useApiQuery } from './lib/query';

// #433 Look up government support programs by name (Gov24 public data on data.go.kr). It lists programs; it cannot
// tell whether the owner qualifies or was paid, and the screen says so.

type Program = {
  id: string;
  name: string;
  target: string;
  content: string;
  apply: string;
  agency: string;
  url: string | null;
};

export function SupportPrograms() {
  const [text, setText] = useState('');
  const [searched, setSearched] = useState('');
  const read = useApiQuery<{ programs: Program[] }>(
    apiKey('/api/ledger', 'support', 'programs', searched),
    `/api/ledger/support/programs?q=${encodeURIComponent(searched)}`,
    { enabled: searched.length >= 2 },
  );

  const search = (event: FormEvent) => {
    event.preventDefault();
    setSearched(text.trim());
  };
  const programs = read.data?.programs ?? [];
  return (
    <div className="flex flex-col gap-3 border-t pt-4">
      <h3 className="font-medium">Find support programs</h3>
      <p className="text-body-sm text-muted-foreground">
        Lists public programs from Gov24. It does not tell whether you qualify or were paid.
      </p>
      <form className="flex flex-col gap-3 sm:flex-row sm:items-end" onSubmit={search}>
        <div className="flex flex-col gap-2 sm:max-w-xs">
          <Label htmlFor="program-search">Program to look up</Label>
          <Input
            id="program-search"
            value={text}
            maxLength={50}
            onChange={(event) => setText(event.target.value)}
          />
        </div>
        <Button type="submit" disabled={text.trim().length < 2}>
          Search programs
        </Button>
      </form>
      {read.isFetching ? (
        <p role="status" className="text-body-sm text-muted-foreground">
          Searching
        </p>
      ) : read.error ? (
        <p role="alert" className="rounded-xl border p-3">
          {read.error.message}
        </p>
      ) : searched && read.data && programs.length === 0 ? (
        <p role="status" className="text-body-sm text-muted-foreground">
          No programs found for {searched}.
        </p>
      ) : null}
      <ul className="flex flex-col gap-3" aria-label="Programs found">
        {programs.map((program) => (
          <li
            key={`${program.id}-${program.name}`}
            className="flex flex-col gap-1 rounded-xl border p-3"
          >
            <strong>{program.name}</strong>
            {program.agency ? <span className="text-body-sm">{program.agency}</span> : null}
            {program.target ? <span>Who: {program.target}</span> : null}
            {program.content ? <span>Support: {program.content}</span> : null}
            {program.apply ? <span>How to apply: {program.apply}</span> : null}
            {program.url ? (
              <a
                className="underline"
                href={program.url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Official page of ${program.name}`}
              >
                Official page
              </a>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
