import React, { forwardRef } from 'react';

export type KingMood = 'idle' | 'panic' | 'victory' | 'push' | 'command';

interface KingSpriteProps {
  mood: KingMood;
  className?: string;
  style?: React.CSSProperties;
  height?: number;
  label?: string;
}

/**
 * Full-body animated King sprite backed by 4-frame transparent horizontal sheets
 * (each cell 256x280, sheet 1024x280). Uses CSS steps(4) frame playback so the
 * king breathes, flails/shuffles in panic, and leaps in victory smoothly at 60fps.
 */
export const KingSprite = forwardRef<HTMLDivElement, KingSpriteProps>(
  ({ mood, className = '', style, height = 128, label = '왕' }, ref) => {
    const width = Math.round((height * 256) / 280);
    return (
      <div
        ref={ref}
        role="img"
        aria-label={label}
        className={`king-full-sprite king-full-sprite--${mood} ${className}`.trim()}
        style={{
          width: `${width}px`,
          height: `${height}px`,
          ...style,
        }}
      />
    );
  }
);

KingSprite.displayName = 'KingSprite';
