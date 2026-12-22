import { createClient, type SupabaseClient } from '@supabase/supabase-js';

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
  { id: 'mine', icon: '⛏️', label: '광산 드릴' },
  { id: 'acid', icon: '🧪', label: '슬라임 배수' },
  { id: 'monster', icon: '👹', label: '문지기 구출' },
  { id: 'quiz', icon: '🔥', label: '불길의 성문' },
  { id: 'ice', icon: '❄️', label: '얼음 다리' },
  { id: 'pattern', icon: '🧩', label: '모양 조각' },
  { id: 'battle', icon: '⚔️', label: '왕국 대결전' },
];

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() || '';
const SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() || '';

export const isSupabaseConfigured = Boolean(
  SUPABASE_URL &&
    SUPABASE_ANON_KEY &&
    !SUPABASE_URL.includes('YOUR_PROJECT_ID') &&
    !SUPABASE_ANON_KEY.includes('YOUR_SUPABASE_ANON_KEY')
);

let client: SupabaseClient | null = null;
if (isSupabaseConfigured) {
  client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
}

const LOCAL_STORAGE_KEY = 'royal_polygon_hall_of_fame_v1';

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
    return typeof parsed === 'object' && parsed !== null ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocalAll(data: Record<string, HallOfFameEntry[]>): void {
  try {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors
  }
}

export async function fetchTop10(mode: HallOfFameMode): Promise<{
  entries: HallOfFameEntry[];
  source: 'supabase' | 'local';
  error?: string;
}> {
  if (client) {
    try {
      const { data, error } = await client
        .from('hall_of_fame')
        .select('id, mode, nickname, score, mistakes, cleared, created_at')
        .eq('mode', mode)
        .order('score', { ascending: false })
        .order('mistakes', { ascending: true })
        .order('created_at', { ascending: true })
        .limit(10);

      if (error) throw error;
      return { entries: (data as HallOfFameEntry[]) ?? [], source: 'supabase' };
    } catch (err) {
      const local = sortEntries(readLocalAll()[mode] ?? []).slice(0, 10);
      return {
        entries: local,
        source: 'local',
        error: err instanceof Error ? err.message : 'Supabase 조회 실패',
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
  source: 'supabase' | 'local';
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
  source: 'supabase' | 'local';
  error?: string;
}> {
  const cleanNick = params.nickname.trim().slice(0, 16) || '용사';
  const safeScore = Math.max(0, Math.round(params.score));
  const safeMistakes = Math.max(0, Math.round(params.mistakes));

  if (client) {
    try {
      const { data, error } = await client
        .from('hall_of_fame')
        .insert({
          mode: params.mode,
          nickname: cleanNick,
          score: safeScore,
          mistakes: safeMistakes,
          cleared: params.cleared,
        })
        .select('id, mode, nickname, score, mistakes, cleared, created_at')
        .single();

      if (error) throw error;
      const { entries } = await fetchTop10(params.mode);
      return { saved: data as HallOfFameEntry, top10: entries, source: 'supabase' };
    } catch (err) {
      // Fall back to local storage so the player never loses their Top 10 entry
      const localEntry: HallOfFameEntry = {
        id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        mode: params.mode,
        nickname: cleanNick,
        score: safeScore,
        mistakes: safeMistakes,
        cleared: params.cleared,
        created_at: new Date().toISOString(),
      };
      const all = readLocalAll();
      const updated = sortEntries([...(all[params.mode] ?? []), localEntry]).slice(0, 10);
      all[params.mode] = updated;
      writeLocalAll(all);
      return {
        saved: localEntry,
        top10: updated,
        source: 'local',
        error: err instanceof Error ? err.message : 'Supabase 저장 실패 (로컬에 임시 저장됨)',
      };
    }
  }

  const localEntry: HallOfFameEntry = {
    id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    mode: params.mode,
    nickname: cleanNick,
    score: safeScore,
    mistakes: safeMistakes,
    cleared: params.cleared,
    created_at: new Date().toISOString(),
  };
  const all = readLocalAll();
  const updated = sortEntries([...(all[params.mode] ?? []), localEntry]).slice(0, 10);
  all[params.mode] = updated;
  writeLocalAll(all);
  return { saved: localEntry, top10: updated, source: 'local' };
}
