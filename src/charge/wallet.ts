import { byId, sample, grade } from './bank';

export const walletKey = 'royal-polygon-wallet-v1';
const event = 'polygon-coins';
export type Wallet = { balance: number; claimed: string[]; batch: string[]; attempted: string[] };
const empty = (): Wallet => ({ balance: 0, claimed: [], batch: [], attempted: [] });
export function readWallet(): Wallet {
  const raw = localStorage.getItem(walletKey);
  if (!raw) return empty();
  const w: Wallet = JSON.parse(raw);
  if (!Number.isSafeInteger(w.balance) || w.balance < 0 || ![w.claimed, w.batch, w.attempted].every(Array.isArray))
    throw Error('코인 기록을 읽지 못했어요.');
  return w;
}
export function subscribe(listener: () => void) {
  const onStorage = (e: StorageEvent) => {
    if (!e.key || e.key === walletKey) listener();
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener(event, listener);
  window.addEventListener('pageshow', listener);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(event, listener);
    window.removeEventListener('pageshow', listener);
  };
}

// Keep the read, decision and single record write under one origin-wide lock.
// Do not silently fall back to an unlocked operation on unsupported browsers.
async function mutate<T>(fn: (w: Wallet) => T | Promise<T>) {
  if (!navigator.locks) throw Error('안전한 연결과 최신 브라우저가 필요해요.');
  return navigator.locks.request(walletKey, async () => {
    const w = readWallet();
    const before = JSON.stringify(w);
    const result = await fn(w);
    const raw = JSON.stringify(w);
    if (before !== raw) {
      localStorage.setItem(walletKey, raw);
      window.dispatchEvent(new Event(event));
    }
    return result;
  });
}
export function loadSet(replace = false) {
  return mutate((w) => {
    if (
      replace ||
      w.batch.length !== 10 ||
      new Set(w.batch).size !== 10 ||
      w.batch.some((id) => !byId.has(id)) ||
      w.batch.every((id) => w.claimed.includes(id))
    ) {
      w.batch = sample(w.claimed).map((q) => q.id);
      w.attempted = [];
    }
    return w;
  });
}
export function submit(id: string, answer: unknown) {
  return mutate((w) => {
    const q = byId.get(id);
    if (!q || !w.batch.includes(id)) return 'changed';
    if (w.claimed.includes(id)) return 'paid';
    if (!w.attempted.includes(id)) w.attempted.push(id);
    if (!grade(q, answer)) return 'wrong';
    w.claimed.push(id);
    w.balance++;
    return 'earned';
  });
}
export function spend(cost: 1 | 2, active: () => boolean, confirm?: () => Promise<boolean>) {
  return mutate(async (w) => {
    if (!active() || w.balance < cost) return false;
    if (confirm && !(await confirm())) return false;
    if (!active()) return false;
    w.balance -= cost;
    return true;
  });
}
