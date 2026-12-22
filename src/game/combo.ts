export interface ComboPopupState {
  id: number;
  streak: number;
  bonus: number;
  label: string;
  tier: 'hit' | 'combo' | 'fever';
}

/**
 * Escalating consecutive-correct bonus points!
 * Streak 1 -> +0, Streak 2 -> +25, Streak 3 -> +50, Streak 4 -> +80, Streak 5+ -> streak * 25
 */
export function computeComboBonus(streak: number): number {
  if (streak < 2) return 0;
  if (streak === 2) return 25;
  if (streak === 3) return 50;
  if (streak === 4) return 80;
  return streak * 25;
}

export function buildComboPopup(streak: number, id: number): ComboPopupState | null {
  if (streak < 2) return null;
  const bonus = computeComboBonus(streak);
  if (streak >= 5) {
    return { id, streak, bonus, label: `🔥 ${streak} HIT FEVER!`, tier: 'fever' };
  }
  if (streak >= 3) {
    return { id, streak, bonus, label: `⚡ ${streak} HIT COMBO!`, tier: 'combo' };
  }
  return { id, streak, bonus, label: `✨ ${streak} HIT!`, tier: 'hit' };
}
