import { drawing } from './drawing.ts';
import { choices } from './choice.ts';
import { shorts } from './short.ts';
import type { Question } from './questions.ts';
export { grade } from './questions.ts';

export const bank: Question[] = [...choices, ...shorts, ...drawing];
export const byId = new Map(bank.map((q) => [q.id, q]));
function shuffle<T>(list: T[]): T[] {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

// Give unsolved questions priority. Each draw always includes every core interaction.
export function sample(claimed: string[]) {
  const used = new Set(claimed);
  const pool = shuffle([...bank]).sort((a, b) => Number(used.has(a.id)) - Number(used.has(b.id)));
  const take = (kind: Question['kind'], n: number) => pool.filter((q) => q.kind === kind).slice(0, n);
  const picked = [
    ...take('choice', 3),
    ...take('short', 3),
    ...take('loop', 1),
    ...take('lines', 1),
    ...take('tiles', 1),
  ];
  const other = pool.find((q) => ['match', 'points', 'lines', 'tiles'].includes(q.kind) && !picked.includes(q))!;
  return shuffle([...picked, other]);
}
