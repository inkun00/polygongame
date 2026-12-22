import React, { useState } from 'react';
import { sound } from '../../game/audio';
import type { WireBenderPuzzle as WireBenderData } from '../../game/types';
import { regularPolygonPoints } from '../ShapeSvg';
import { TileAnswerBuilder } from '../TileAnswerBuilder';

interface Props {
  puzzle: WireBenderData;
  onSuccess: (originEl?: HTMLElement | null) => void;
  onMistake: (reason: string) => void;
  onMiniProgress?: (amount: number) => void;
}

export const WireBenderPuzzle: React.FC<Props> = ({
  puzzle,
  onSuccess,
  onMistake,
  onMiniProgress,
}) => {
  const [unfoldPct, setUnfoldPct] = useState(0);
  const [cutDone, setCutDone] = useState(puzzle.targetCount === 1);
  const [solved, setSolved] = useState(false);

  const unfolded = unfoldPct >= 100;
  const totalLen = puzzle.sourceSides * puzzle.sourceSideLen;
  const pieceLen = totalLen / puzzle.targetCount;

  const handleSliderChange = (val: number) => {
    setUnfoldPct(val);
    if (val >= 100 && !unfolded) {
      sound.playSnap();
      onMiniProgress?.(5);
    }
  };

  const handleCut = () => {
    sound.playSnip();
    setCutDone(true);
    onMiniProgress?.(6);
  };

  const readyToAnswer = unfolded && cutDone;
  const t = unfoldPct / 100;
  const polyScale = 1 - t * 0.72;
  const barHalf = t * 132;

  return (
    <div className="puzzle-inner wire-puzzle">
      <div className="wire-bench">
        <svg viewBox="0 0 320 110" className="wire-svg">
          {!unfolded && (
            <g>
              <g transform={`translate(160, 48) scale(${polyScale.toFixed(3)})`} opacity={(1 - t).toFixed(2)}>
                <polygon
                  points={regularPolygonPoints(puzzle.sourceSides, 0, 0, 36, -45)}
                  fill="rgba(251,191,36,0.2)"
                  stroke="#f59e0b"
                  strokeWidth="6"
                  strokeLinejoin="round"
                />
                <text x="0" y="4" textAnchor="middle" fontSize="11.5" fontWeight="800" fill="#fef3c7">
                  {puzzle.sourceName}
                </text>
              </g>
              <text x="228" y="52" textAnchor="middle" fontSize="12.5" fontWeight="800" fill="#fde047" opacity={(1 - t * 0.9).toFixed(2)}>
                한 변 {puzzle.sourceSideLen} cm
              </text>
              <g opacity={Math.min(1, t * 1.4).toFixed(2)}>
                <line x1={160 - barHalf} y1="48" x2={160 + barHalf} y2="48" stroke="#f59e0b" strokeWidth="9" strokeLinecap="round" />
                <line x1={160 - barHalf} y1="48" x2={160 + barHalf} y2="48" stroke="#fef08a" strokeWidth="2.5" strokeLinecap="round" />
              </g>
              <text x="160" y="96" textAnchor="middle" fontSize="13.5" fontWeight="800" fill="#fde047">
                {unfoldPct === 0
                  ? `${puzzle.sourceName} (변 ${puzzle.sourceSides}개)`
                  : `펴는 중... ${Math.round((totalLen * unfoldPct) / 100)} / ${totalLen} cm`}
              </text>
            </g>
          )}

          {unfolded && !solved && (
            <g>
              {puzzle.targetCount === 1 || !cutDone ? (
                <>
                  <line x1="28" y1="48" x2="292" y2="48" stroke="#f59e0b" strokeWidth="9" strokeLinecap="round" />
                  <line x1="28" y1="48" x2="292" y2="48" stroke="#fef08a" strokeWidth="2.5" strokeLinecap="round" />
                  {[0, 1, 2, 3, 4].map((i) => (
                    <line key={i} x1={28 + i * 66} y1="37" x2={28 + i * 66} y2="59" stroke="#78350f" strokeWidth="2.5" />
                  ))}
                  {puzzle.targetCount > 1 && (
                    <g transform="translate(160, 18)">
                      <line x1="0" y1="10" x2="0" y2="50" stroke="#f43f5e" strokeWidth="2.5" strokeDasharray="5 4" />
                      <text x="0" y="4" textAnchor="middle" fontSize="13" fontWeight="800" fill="#fda4af">
                        ✂ 절단선
                      </text>
                    </g>
                  )}
                  <text x="160" y="88" textAnchor="middle" fontSize="15" fontWeight="900" fill="#fde047">
                    전체 길이 = {puzzle.sourceSideLen} × {puzzle.sourceSides} = {totalLen} cm
                  </text>
                </>
              ) : (
                <>
                  <line x1="22" y1="48" x2="146" y2="48" stroke="#f59e0b" strokeWidth="9" strokeLinecap="round" />
                  <line x1="22" y1="48" x2="146" y2="48" stroke="#fef08a" strokeWidth="2.5" strokeLinecap="round" />
                  <line x1="174" y1="48" x2="298" y2="48" stroke="#f59e0b" strokeWidth="9" strokeLinecap="round" />
                  <line x1="174" y1="48" x2="298" y2="48" stroke="#fef08a" strokeWidth="2.5" strokeLinecap="round" />
                  <text x="84" y="78" textAnchor="middle" fontSize="13" fontWeight="800" fill="#fde047">
                    철사 ①: {pieceLen} cm
                  </text>
                  <text x="236" y="78" textAnchor="middle" fontSize="13" fontWeight="800" fill="#fde047">
                    철사 ②: {pieceLen} cm
                  </text>
                  <text x="160" y="22" textAnchor="middle" fontSize="12.5" fontWeight="700" fill="#7dd3fc">
                    각 철사로 {puzzle.targetName}(변 {puzzle.targetSides}개) 제작!
                  </text>
                </>
              )}
            </g>
          )}

          {solved && (
            <g>
              {Array.from({ length: puzzle.targetCount }, (_, idx) => {
                const cx = puzzle.targetCount === 1 ? 160 : idx === 0 ? 102 : 218;
                return (
                  <g key={idx} transform={`translate(${cx}, 55)`}>
                    <polygon
                      points={regularPolygonPoints(puzzle.targetSides, 0, 0, 34)}
                      fill="rgba(74,222,128,0.25)"
                      stroke="#4ade80"
                      strokeWidth="5"
                      strokeLinejoin="round"
                    />
                    <text x="0" y="5" textAnchor="middle" fontSize="12.5" fontWeight="900" fill="#bbf7d0">
                      {puzzle.answerSideLen} cm
                    </text>
                  </g>
                );
              })}
            </g>
          )}
        </svg>
      </div>

      {!unfolded && (
        <div className="wire-slider-box">
          <label htmlFor="wire-unfold-slider" className="wire-slider-label">
            👉 슬라이더를 끝까지 밀어 철사를 쭉 펴세요! ({unfoldPct}%)
          </label>
          <input
            id="wire-unfold-slider"
            type="range"
            min={0}
            max={100}
            value={unfoldPct}
            onChange={(e) => handleSliderChange(Number(e.target.value))}
            className="wire-slider"
          />
        </div>
      )}

      {unfolded && !cutDone && (
        <button type="button" className="royal-action-btn is-scissors" onClick={handleCut}>
          ✂️ 2단계: 가위로 2등분 자르기
        </button>
      )}

      {readyToAnswer && (
        <div className="wire-answer-box">
          <div className="wire-question">
            <strong>{puzzle.targetName}</strong> 한 변의 길이
            <span className="wire-formula">
              ({pieceLen} ÷ {puzzle.targetSides})
            </span>
          </div>
          <TileAnswerBuilder
            answerChars={puzzle.answerChars}
            charBank={puzzle.charBank}
            suffix="cm"
            disabled={solved}
            onComplete={(el) => {
              setSolved(true);
              onSuccess(el);
            }}
            onMistake={onMistake}
            wrongHint={() =>
              `${pieceLen} cm를 ${puzzle.targetSides}등분해 보세요! 숫자 타일을 다시 넣어 주세요.`
            }
          />
        </div>
      )}
    </div>
  );
};
