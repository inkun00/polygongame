import React, { useEffect, useRef, useState } from 'react';
import { sound } from '../game/audio';

interface TileAnswerBuilderProps {
  answerChars: string[];
  charBank: string[];
  suffix?: string;
  onComplete: (originEl?: HTMLElement | null) => void;
  onMistake: (reason: string) => void;
  disabled?: boolean;
  wrongHint?: (attempt: string) => string;
}

export const TileAnswerBuilder: React.FC<TileAnswerBuilderProps> = ({
  answerChars,
  charBank,
  suffix,
  onComplete,
  onMistake,
  disabled = false,
  wrongHint,
}) => {
  const [placed, setPlaced] = useState<(number | null)[]>(
    () => Array(answerChars.length).fill(null)
  );
  const [isWrong, setIsWrong] = useState(false);
  const resetTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current) window.clearTimeout(resetTimerRef.current);
    };
  }, []);

  const handleBankClick = (bankIdx: number, e: React.MouseEvent<HTMLButtonElement>) => {
    if (disabled || isWrong || placed.includes(bankIdx)) return;
    const emptySlot = placed.indexOf(null);
    if (emptySlot === -1) return;

    sound.playClick();
    const next = [...placed];
    next[emptySlot] = bankIdx;
    setPlaced(next);

    if (!next.includes(null)) {
      const attempt = next.map((i) => charBank[i!]).join('');
      const target = answerChars.join('');
      if (attempt === target) {
        sound.playSnap();
        onComplete(e.currentTarget);
      } else {
        sound.playError();
        setIsWrong(true);
        onMistake(
          wrongHint ? wrongHint(attempt) : `"${attempt}"이(가) 아니에요! 타일을 다시 조합해 보세요.`
        );
        resetTimerRef.current = window.setTimeout(() => {
          setIsWrong(false);
          setPlaced(Array(answerChars.length).fill(null));
        }, 520);
      }
    }
  };

  const handleSlotClick = (slotIdx: number) => {
    if (disabled || isWrong || placed[slotIdx] === null) return;
    sound.playClick();
    const next = [...placed];
    next[slotIdx] = null;
    setPlaced(next);
  };

  const cols = charBank.length === 8 ? 4 : 3;

  return (
    <div className="tile-builder">
      <div className={`tile-slots ${isWrong ? 'is-wrong' : ''}`}>
        {placed.map((bankIdx, slotIdx) => (
          <button
            key={slotIdx}
            type="button"
            className={`tile-slot ${bankIdx !== null ? 'is-filled' : ''}`}
            onClick={() => handleSlotClick(slotIdx)}
            aria-label={`답 칸 ${slotIdx + 1}`}
          >
            {bankIdx !== null ? charBank[bankIdx] : ''}
          </button>
        ))}
        {suffix && <span className="tile-suffix">{suffix}</span>}
      </div>

      <div className="tile-bank" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}>
        {charBank.map((ch, idx) => {
          const used = placed.includes(idx);
          return (
            <button
              key={`${ch}-${idx}`}
              type="button"
              className={`tile-chip ${used ? 'is-used' : ''}`}
              onClick={(e) => handleBankClick(idx, e)}
              disabled={disabled || isWrong || used}
            >
              {ch}
            </button>
          );
        })}
      </div>
    </div>
  );
};
