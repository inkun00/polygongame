import React from 'react';

interface MissionChangePopupProps {
  badge: string;
  shapeName: string;
  prompt: string;
  onConfirm: () => void;
}

/**
 * Blocking popup shown whenever the target polygon/shape changes mid-game.
 * Freezes gameplay physics & hazards until the player clicks 확인.
 */
export const MissionChangePopup: React.FC<MissionChangePopupProps> = ({
  badge,
  shapeName,
  prompt,
  onConfirm,
}) => {
  return (
    <div className="mission-change-overlay" role="dialog" aria-modal="true" aria-label="목표 도형 변경 안내">
      <div className="mission-change-card">
        <span className="mission-change-badge">{badge} · 새 목표 도형</span>
        <div className="mission-change-shape">{shapeName}</div>
        <p className="mission-change-prompt">{prompt}</p>
        <button type="button" className="mission-change-btn" onClick={onConfirm}>
          ✅ 확인 (계속하기)
        </button>
      </div>
    </div>
  );
};
