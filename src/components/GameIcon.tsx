import React from 'react';

export type GameIconName =
  | 'mine'
  | 'acid'
  | 'monster'
  | 'quiz'
  | 'ice'
  | 'pattern'
  | 'battle'
  | 'scroll'
  | 'castle'
  | 'trophy'
  | 'spearman'
  | 'archer'
  | 'longbow'
  | 'swordsman'
  | 'cavalry'
  | 'artillery'
  | 'star'
  | 'crown';

interface GameIconProps {
  name: GameIconName;
  size?: number;
  className?: string;
  alt?: string;
}

export const GameIcon: React.FC<GameIconProps> = ({ name, size = 20, className = '', alt = '' }) => (
  <img
    src={`/assets/icons/${name}.webp`}
    alt={alt}
    width={size}
    height={size}
    className={`game-icon-2d ${className}`}
    draggable={false}
    aria-hidden={alt === ''}
  />
);
