import React from 'react';
import type { ComboPopupState } from '../game/combo';

interface ComboHitOverlayProps {
  combo: ComboPopupState | null;
}

/**
 * Punchy HIT / COMBO / FEVER floating banner with escalating glow and bonus badge.
 */
export const ComboHitOverlay: React.FC<ComboHitOverlayProps> = ({ combo }) => {
  if (!combo) return null;
  return (
    <div key={combo.id} className={`combo-hit-overlay is-${combo.tier}`} role="status" aria-live="polite">
      <div className="combo-hit-title">{combo.label}</div>
      <div className="combo-hit-bonus">+{combo.bonus} 보너스!</div>
    </div>
  );
};
