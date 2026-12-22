import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  addDoc,
  collection,
  getDocs,
  getFirestore,
  query,
  where,
  type Firestore,
} from 'firebase/firestore';

export type HallOfFameMode = 'mine' | 'acid' | 'monster' | 'quiz' | 'ice' | 'pattern' | 'battle';

export interface HallOfFameEntry {
  id: string;
  mode: HallOfFameMode;
  nickname: string;
  score: number;
  mistakes: number;
  cleared: boolean;
  created_at: string;
}

export const HALL_OF_FAME_MODES: { id: HallOfFameMode; icon: string; label: string }[] = [
  { id: 'acid', icon: '🧪', label: '슬라임 배수' },
  { id: 'monster', icon: '👹', label: '문지기 구출' },
  { id: 'quiz', icon: '🔥', label: '불길의 성문' },
  { id: 'ice', icon: '❄️', label: '얼음 다리' },
  { id: 'pattern', icon: '🧩', label: '모양 조각' },
  { id: 'battle', icon: '⚔️', label: '왕국 대결전' },
];

const firebaseConfig = {
  apiKey: (import.meta.env.VITE_FIREBASE_API_KEY as string | undefined)?.trim() || '',
  authDomain: (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined)?.trim() || '',
  projectId: (import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined)?.trim() || '',
  storageBucket: (import.meta.env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined)?.trim() || '',
  messagingSenderId: (import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined)?.trim() || '',
  appId: (import.meta.env.VITE_FIREBASE_APP_ID as string | undefined)?.trim() || '',
};

export const isFirebaseConfigured = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId);
// Backwards-compatible alias
export const isSupabaseConfigured = isFirebaseConfigured;

let app: FirebaseApp | null = null;
let db: Firestore | null = null;

if (isFirebaseConfigured) {
  app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
  db = getFirestore(app);
}

const COLLECTION_NAME = 'polygon_hall_of_fame';
const LOCAL_STORAGE_KEY = 'royal_polygon_hall_of_fame_v1';

export const NICKNAME_MAX_LENGTH = 6;
export const NICKNAME_HINT = `닉네임은 한글로만 1~${NICKNAME_MAX_LENGTH}자 입력해 주세요.`;

export function isValidNickname(name: string): boolean {
  return name.length <= NICKNAME_MAX_LENGTH && /^[가-힣]+$/.test(name);
}

function sortEntries(entries: HallOfFameEntry[]): HallOfFameEntry[] {
  return [...entries].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.mistakes !== b.mistakes) return a.mistakes - b.mistakes;
    return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
  });
}

function readLocalAll(): Record<string, HallOfFameEntry[]> {
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    for (const { id } of HALL_OF_FAME_MODES) {
      if (!Array.isArray(parsed[id])) delete parsed[id];
      else parsed[id] = parsed[id].filter((row: HallOfFameEntry) =>
        row?.mode === id && typeof row.nickname === 'string' &&
        Number.isFinite(row.score) && Number.isFinite(row.mistakes));
    }
    return parsed;
  } catch {
    return {};
  }
}

function writeLocalAll(data: Record<string, HallOfFameEntry[]>): void {
  window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(data));
}

export async function fetchTop10(mode: HallOfFameMode): Promise<{
  entries: HallOfFameEntry[];
  source: 'firebase' | 'local';
  error?: string;
}> {
  if (db) {
    try {
      const q = query(collection(db, COLLECTION_NAME), where('mode', '==', mode));
      const snap = await getDocs(q);
      const rows: HallOfFameEntry[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          mode: (data.mode as HallOfFameMode) ?? mode,
          nickname: String(data.nickname ?? '용사'),
          score: Number(data.score ?? 0),
          mistakes: Number(data.mistakes ?? 0),
          cleared: Boolean(data.cleared),
          created_at: String(data.created_at ?? new Date().toISOString()),
        };
      });
      return { entries: sortEntries(rows).slice(0, 10), source: 'firebase' };
    } catch {
      const local = sortEntries(readLocalAll()[mode] ?? []).slice(0, 10);
      return {
        entries: local,
        source: 'local',
        error: '순위를 불러오는 중 일시적인 오류가 발생했습니다.',
      };
    }
  }

  const local = sortEntries(readLocalAll()[mode] ?? []).slice(0, 10);
  return { entries: local, source: 'local' };
}

export async function checkTop10Qualification(
  mode: HallOfFameMode,
  score: number,
  mistakes: number
): Promise<{
  qualifies: boolean;
  predictedRank: number;
  entries: HallOfFameEntry[];
  source: 'firebase' | 'local';
}> {
  const { entries, source } = await fetchTop10(mode);
  if (score <= 0) {
    return { qualifies: false, predictedRank: 0, entries, source };
  }

  let rank = 1;
  for (const row of entries) {
    if (score > row.score || (score === row.score && mistakes < row.mistakes)) {
      break;
    }
    rank += 1;
  }

  const qualifies = entries.length < 10 || rank <= 10;
  return { qualifies, predictedRank: qualifies ? Math.min(rank, 10) : 0, entries, source };
}

export async function submitHallOfFameEntry(params: {
  mode: HallOfFameMode;
  nickname: string;
  score: number;
  mistakes: number;
  cleared: boolean;
}): Promise<{
  saved: HallOfFameEntry;
  top10: HallOfFameEntry[];
  source: 'firebase' | 'local';
  error?: string;
}> {
  const cleanNick = params.nickname.normalize('NFC');
  if (!isValidNickname(cleanNick)) throw new Error(NICKNAME_HINT);
  const safeScore = Math.max(0, Math.round(params.score));
  const safeMistakes = Math.max(0, Math.round(params.mistakes));
  const createdAt = new Date().toISOString();

  if (db) {
    try {
      const docRef = await addDoc(collection(db, COLLECTION_NAME), {
        mode: params.mode,
        nickname: cleanNick,
        score: safeScore,
        mistakes: safeMistakes,
        cleared: Boolean(params.cleared),
        created_at: createdAt,
      });
      const saved: HallOfFameEntry = {
        id: docRef.id,
        mode: params.mode,
        nickname: cleanNick,
        score: safeScore,
        mistakes: safeMistakes,
        cleared: Boolean(params.cleared),
        created_at: createdAt,
      };
      const { entries } = await fetchTop10(params.mode);
      return { saved, top10: entries, source: 'firebase' };
    } catch {
      const localEntry: HallOfFameEntry = {
        id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        mode: params.mode,
        nickname: cleanNick,
        score: safeScore,
        mistakes: safeMistakes,
        cleared: Boolean(params.cleared),
        created_at: createdAt,
      };
      const all = readLocalAll();
      const updated = sortEntries([...(all[params.mode] ?? []), localEntry]).slice(0, 10);
      all[params.mode] = updated;
      writeLocalAll(all);
      return {
        saved: localEntry,
        top10: updated,
        source: 'local',
        error: '네트워크 오류로 임시 저장되었습니다.',
      };
    }
  }

  const localEntry: HallOfFameEntry = {
    id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    mode: params.mode,
    nickname: cleanNick,
    score: safeScore,
    mistakes: safeMistakes,
    cleared: Boolean(params.cleared),
    created_at: createdAt,
  };
  const all = readLocalAll();
  const updated = sortEntries([...(all[params.mode] ?? []), localEntry]).slice(0, 10);
  all[params.mode] = updated;
  writeLocalAll(all);
  return { saved: localEntry, top10: updated, source: 'local' };
}
