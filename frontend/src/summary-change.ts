import { formatWon } from './format';

// #457 How a total changed from the month before, for the cards: the amount, the percent of the earlier month when it
// had one, and a direction. Whether the move is good depends on the total: more income is good, more spending is not.

export type Change = {
  text: string;
  direction: 'up' | 'down' | 'flat';
  tone: 'good' | 'bad' | 'neutral';
};

export function changeOf(current: number, previous: number, moreIsGood: boolean): Change {
  const diff = current - previous;
  if (diff === 0) return { text: 'Same as last month', direction: 'flat', tone: 'neutral' };
  const direction = diff > 0 ? 'up' : 'down';
  const percent =
    previous === 0 ? '' : ` (${Math.round((Math.abs(diff) * 100) / Math.abs(previous))}%)`;
  return {
    text: `${formatWon(Math.abs(diff))}${percent} vs last month`,
    direction,
    tone: diff > 0 === moreIsGood ? 'good' : 'bad',
  };
}
