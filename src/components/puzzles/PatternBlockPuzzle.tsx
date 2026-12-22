import React, { useState } from 'react';
import { sound } from '../../game/audio';
import { BLOCK_META } from '../../game/puzzles';
import type { BlockType, PatternBlockPuzzle as PatternBlockData } from '../../game/types';
import { patternBlockPoints } from '../ShapeSvg';

interface Props {
  puzzle: PatternBlockData;
  onSuccess: (originEl?: HTMLElement | null) => void;
  onMistake: (reason: string) => void;
  onMiniProgress?: (amount: number) => void;
}

export const PatternBlockPuzzle: React.FC<Props> = ({
  puzzle,
  onSuccess,
  onMistake,
  onMiniProgress,
}) => {
  const [selectedType, setSelectedType] = useState<BlockType>(puzzle.palette[0]);
  const [filledSlots, setFilledSlots] = useState<Record<string, BlockType>>({});
  const [wrongSlot, setWrongSlot] = useState<string | null>(null);

  const filledCountByType: Partial<Record<BlockType, number>> = {};
  Object.values(filledSlots).forEach((t) => {
    filledCountByType[t] = (filledCountByType[t] ?? 0) + 1;
  });

  const tryPlace = (slotId: string, expectedType: BlockType, candidate: BlockType, el?: Element | null) => {
    if (filledSlots[slotId]) return;
    if (candidate === expectedType) {
      sound.playSnap();
      const next = { ...filledSlots, [slotId]: candidate };
      setFilledSlots(next);
      onMiniProgress?.(3);
      // Auto-advance selection to next incomplete block type for smooth flow
      const usedNext = Object.values(next).filter((t) => t === candidate).length;
      if (usedNext >= (puzzle.targetCounts[candidate] ?? 0)) {
        const nextType = puzzle.palette.find((pt) => {
          const cnt = Object.values(next).filter((t) => t === pt).length;
          return cnt < (puzzle.targetCounts[pt] ?? 0);
        });
        if (nextType) setSelectedType(nextType);
      }
      if (Object.keys(next).length === puzzle.slots.length) {
        onSuccess(el as HTMLElement | null);
      }
    } else {
      sound.playError();
      setWrongSlot(slotId);
      onMistake(`이 칸에는 ${BLOCK_META[expectedType].label} 조각이 들어가요!`);
      setTimeout(() => setWrongSlot(null), 420);
    }
  };

  return (
    <div className="puzzle-inner block-puzzle">
      <div className="block-board-wrap">
        <svg viewBox={puzzle.viewBox} className="block-svg">
          {puzzle.slots.map((slot) => {
            const filled = filledSlots[slot.id];
            const meta = BLOCK_META[slot.type];
            const isWrong = wrongSlot === slot.id;
            const isMatchingHint = !filled && slot.type === selectedType;
            return (
              <g
                key={slot.id}
                transform={`translate(${slot.cx}, ${slot.cy}) rotate(${slot.rotation})`}
                className={`block-slot ${filled ? 'is-filled' : ''}`}
                role="button"
                tabIndex={filled ? -1 : 0}
                aria-label={`${meta.label} 칸`}
                onClick={(e) => tryPlace(slot.id, slot.type, selectedType, e.currentTarget)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    tryPlace(slot.id, slot.type, selectedType, e.currentTarget);
                  }
                }}
              >
                <polygon
                  points={patternBlockPoints(slot.type, 1)}
                  fill={
                    filled
                      ? meta.color
                      : isWrong
                        ? 'rgba(239,68,68,0.38)'
                        : isMatchingHint
                          ? 'rgba(250,204,21,0.16)'
                          : 'rgba(255,255,255,0.1)'
                  }
                  stroke={filled ? meta.stroke : isWrong ? '#ef4444' : isMatchingHint ? '#fde047' : '#cbd5e1'}
                  strokeWidth={filled ? 3 : isMatchingHint ? 2.8 : 2}
                  strokeDasharray={filled ? undefined : '5 4'}
                  strokeLinejoin="round"
                />
              </g>
            );
          })}
        </svg>
      </div>

      <div className="block-palette">
        {puzzle.palette.map((type) => {
          const meta = BLOCK_META[type];
          const used = filledCountByType[type] ?? 0;
          const total = puzzle.targetCounts[type] ?? 0;
          const isComplete = used >= total;
          return (
            <button
              key={type}
              type="button"
              className={`palette-btn ${selectedType === type ? 'is-active' : ''} ${isComplete ? 'is-done' : ''}`}
              onClick={() => {
                sound.playClick();
                setSelectedType(type);
              }}
              disabled={isComplete}
            >
              <svg width="36" height="28" viewBox="-52 -28 104 56">
                <polygon
                  points={patternBlockPoints(type, 0.72)}
                  fill={meta.color}
                  stroke={meta.stroke}
                  strokeWidth="3"
                  strokeLinejoin="round"
                />
              </svg>
              <span className="palette-label">{meta.label}</span>
              <span className="palette-count">
                {used} / {total}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
