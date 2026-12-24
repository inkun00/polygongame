import React from 'react';
import { HAZARD_META, type GamePhase, type HazardType } from '../game/types';

interface KingSceneProps {
  danger: number;
  combo: number;
  phase: GamePhase;
  hazard: HazardType;
  solvedCount: number;
  totalCount: number;
  rescueFlash: boolean;
  drainingActive: boolean;
  frozenSec: number;
  isPractice: boolean;
}

export const KingScene: React.FC<KingSceneProps> = ({
  danger,
  combo,
  phase,
  hazard,
  solvedCount,
  totalCount,
  rescueFlash,
  drainingActive,
  frozenSec,
  isPractice,
}) => {
  const clamped = Math.max(0, Math.min(100, danger));
  const mood: 'calm' | 'worried' | 'panic' | 'victory' | 'defeat' =
    phase === 'victory'
      ? 'victory'
      : phase === 'defeat'
        ? 'defeat'
        : clamped < 22
          ? 'calm'
          : clamped < 52
            ? 'worried'
            : 'panic';

  const hazardMeta = HAZARD_META[hazard];
  const hazardTopY = phase === 'victory' ? 204 : 186 - clamped * 1.32;
  const streamColor =
    hazard === 'water' ? '#38bdf8' : hazard === 'lava' ? '#fb923c' : '#84cc16';

  const kingSprite =
    mood === 'victory'
      ? '/assets/king-victory.webp'
      : mood === 'calm'
        ? '/assets/king-calm.webp'
        : '/assets/king-panic.webp';

  const tintColor =
    hazard === 'lava'
      ? 'rgba(185, 28, 28, 0.28)'
      : hazard === 'bugs'
        ? 'rgba(20, 83, 45, 0.3)'
        : 'rgba(14, 116, 144, 0.08)';

  return (
    <div
      className={`king-stage king-stage--${hazard} ${rescueFlash ? 'king-stage--flash' : ''} ${
        mood === 'panic' ? 'king-stage--panic' : ''
      }`}
    >
      {/* Royal HUD */}
      <div className="king-hud">
        <div className="hud-pill hud-progress">
          <span className="hud-icon">{hazardMeta.icon}</span>
          <span>
            {solvedCount} / {totalCount}
          </span>
        </div>

        <div className="hud-danger-wrap" aria-label={`위기 게이지 ${Math.round(clamped)}%`}>
          <div className="hud-danger-track">
            <div
              className={`hud-danger-fill is-${hazard} ${clamped >= 70 ? 'is-critical' : ''}`}
              style={{ width: `${isPractice ? 10 : clamped}%` }}
            />
          </div>
          <span className="hud-danger-label">
            {isPractice
              ? '연습 모드'
              : drainingActive
                ? hazardMeta.drainText
                : frozenSec > 0
                  ? `보호막 ${frozenSec.toFixed(1)}s`
                  : `${hazardMeta.label} ${Math.round(clamped)}%`}
          </span>
        </div>

        {combo >= 2 && (
          <div className="hud-pill hud-combo">
            <span>🔥 x{combo}</span>
          </div>
        )}
      </div>

      {/* Illustrated 2.5D Castle Chamber + Transparent King Sprite + Animated Hazards */}
      <svg viewBox="0 0 400 198" className="king-svg" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id="waterFront" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.88" />
            <stop offset="30%" stopColor="#0284c7" stopOpacity="0.93" />
            <stop offset="100%" stopColor="#075985" stopOpacity="0.98" />
          </linearGradient>
          <linearGradient id="waterBack" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#7dd3fc" stopOpacity="0.58" />
            <stop offset="100%" stopColor="#0369a1" stopOpacity="0.65" />
          </linearGradient>
          <linearGradient id="lavaFront" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#fef08a" stopOpacity="0.94" />
            <stop offset="24%" stopColor="#f97316" stopOpacity="0.96" />
            <stop offset="100%" stopColor="#991b1b" stopOpacity="0.99" />
          </linearGradient>
          <linearGradient id="bugsFront" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#4d7c0f" stopOpacity="0.92" />
            <stop offset="40%" stopColor="#1a2e05" stopOpacity="0.97" />
            <stop offset="100%" stopColor="#090e04" stopOpacity="0.99" />
          </linearGradient>
        </defs>

        {/* Generated Royal Kingdom Castle Background */}
        <image
          href="/assets/castle-bg.webp"
          x="0"
          y="-14"
          width="400"
          height="226"
          preserveAspectRatio="xMidYMid slice"
        />

        {/* Subtle Hazard Ambient Lighting Tint */}
        <rect x="0" y="0" width="400" height="198" fill={tintColor} />

        {/* Ice Shield Aura on Combo Streak */}
        {frozenSec > 0 && (
          <circle
            cx="200"
            cy="126"
            r="64"
            fill="rgba(125,211,252,0.18)"
            stroke="#bae6fd"
            strokeWidth="3.5"
            strokeDasharray="10 6"
          />
        )}

        {/* Illustrated King Character Sprite (transparent PNG) */}
        <g
          className={
            mood === 'victory'
              ? 'king-sprite-cheer'
              : mood === 'panic'
                ? 'king-sprite-panic'
                : 'king-breathe'
          }
          style={{ transformOrigin: '200px 175px' }}
        >
          <image
            href={kingSprite}
            x={mood === 'calm' ? 148 : 132}
            y={mood === 'victory' ? 56 : mood === 'calm' ? 62 : 58}
            width={mood === 'calm' ? 104 : 136}
            height={mood === 'calm' ? 128 : 132}
            preserveAspectRatio="xMidYMax meet"
          />
        </g>

        {/* Parallax Back Wave Layer */}
        {hazard === 'water' && (
          <g style={{ transform: `translateY(${hazardTopY - 7}px)`, transition: 'transform 0.35s ease-out' }}>
            <path
              d="M-80 12 Q-40 0 0 12 T80 12 T160 12 T240 12 T320 12 T400 12 T480 12 V220 H-80 Z"
              fill="url(#waterBack)"
              className="water-wave-slow"
            />
          </g>
        )}

        {/* Front Hazard Layer (Water / Lava / Bugs) */}
        <g style={{ transform: `translateY(${hazardTopY}px)`, transition: 'transform 0.35s ease-out' }}>
          <path
            d="M-80 12 Q-40 -2 0 12 T80 12 T160 12 T240 12 T320 12 T400 12 T480 12 V220 H-80 Z"
            fill={hazard === 'water' ? 'url(#waterFront)' : hazard === 'lava' ? 'url(#lavaFront)' : 'url(#bugsFront)'}
            className="water-wave"
          />
          <path
            d="M-80 12 Q-40 -2 0 12 T80 12 T160 12 T240 12 T320 12 T400 12 T480 12"
            fill="none"
            stroke={hazard === 'water' ? '#e0f2fe' : hazard === 'lava' ? '#fef9c3' : '#bef264'}
            strokeWidth="4"
            className="water-wave"
          />

          {hazard === 'water' && (
            <g className="hazard-bubbles">
              <circle cx="88" cy="30" r="5" fill="#e0f2fe" opacity="0.65" />
              <circle cx="156" cy="48" r="6" fill="#e0f2fe" opacity="0.55" />
              <circle cx="295" cy="36" r="4.5" fill="#e0f2fe" opacity="0.65" />
              <circle cx="342" cy="52" r="5" fill="#e0f2fe" opacity="0.5" />
            </g>
          )}
          {hazard === 'lava' && (
            <g className="hazard-embers">
              <circle cx="92" cy="20" r="6" fill="#fef08a" opacity="0.85" />
              <circle cx="248" cy="32" r="5.5" fill="#fed7aa" opacity="0.8" />
              <circle cx="328" cy="20" r="4.5" fill="#fef08a" opacity="0.9" />
            </g>
          )}
          {hazard === 'bugs' && (
            <g className="bugs-swarm">
              {[24, 62, 102, 142, 182, 222, 262, 302, 342, 378, 42, 124, 202, 282, 360].map((bx, idx) => (
                <g key={`${bx}-${idx}`} transform={`translate(${bx}, ${8 + (idx % 3) * 14})`}>
                  <ellipse cx="0" cy="0" rx="10" ry="6.5" fill="#18181b" stroke="#bef264" strokeWidth="1.6" />
                  <circle cx="7.5" cy="-1.5" r="2.2" fill="#ef4444" />
                  <line x1="-2" y1="-5.5" x2="-7" y2="-10" stroke="#bef264" strokeWidth="1.5" />
                  <line x1="2" y1="-5.5" x2="6" y2="-10" stroke="#bef264" strokeWidth="1.5" />
                </g>
              ))}
            </g>
          )}
        </g>

        {/* Active Drain Streams rushing downward out of the chamber */}
        {drainingActive && phase === 'playing' && (() => {
          const streamY = Math.max(40, hazardTopY);
          const streamH = Math.max(0, 198 - streamY);
          if (streamH <= 0) return null;
          const drainIcon = hazard === 'bugs' ? '🪲' : hazard === 'lava' ? '🔥' : '💧';
          return (
            <g className="drain-streams">
              {Array.from({ length: Math.max(1, totalCount) }, (_, i) => {
                const x = 40 + ((i + 0.5) * 320) / Math.max(1, totalCount);
                return (
                  <g key={i}>
                    <rect x={x - 12} y={streamY} width="24" height={streamH} fill={streamColor} opacity="0.82" className="drain-beam" />
                    <rect x={x - 5} y={streamY} width="10" height={streamH} fill="#ffffff" opacity="0.4" />
                    <text x={x} y="176" textAnchor="middle" fontSize="15" className="drain-arrow">
                      {drainIcon}
                    </text>
                  </g>
                );
              })}
            </g>
          );
        })()}

        {/* Speech Bubble (compact & positioned below HUD bar, clear of right pillar) */}
        {phase === 'playing' && (mood === 'worried' || mood === 'panic') && (
          <g transform="translate(262, 86)">
            <rect x="0" y="0" width="84" height="28" rx="10" fill="#ffffff" stroke="#0f172a" strokeWidth="2" />
            <path d="M8 27 L-4 34 L16 27 Z" fill="#ffffff" stroke="#0f172a" strokeWidth="2" />
            <text x="42" y="18.5" textAnchor="middle" fontSize="11.5" fontWeight="800" fill="#dc2626">
              {mood === 'panic' ? '살려줘~!!' : '서둘러 줘!'}
            </text>
          </g>
        )}
      </svg>

      {/* Drain Chute Bar */}
      {phase !== 'title' && (
        <div className="drain-bar" aria-label="퍼즐 배수구">
          {Array.from({ length: Math.max(1, totalCount) }, (_, i) => {
            const isOpen = i < solvedCount;
            const isCurrent = i === solvedCount && phase === 'playing';
            return (
              <div
                key={i}
                className={`drain-slot ${isOpen ? `is-open is-${hazard}` : isCurrent ? 'is-current' : ''}`}
              >
                {isOpen ? (
                  <span className="drain-slot-fx">
                    {hazard === 'water' ? '💧' : hazard === 'lava' ? '🔥' : '🪲'}
                  </span>
                ) : isCurrent ? (
                  <span>🔒</span>
                ) : (
                  <span>◆</span>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
