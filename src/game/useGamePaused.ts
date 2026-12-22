import { createContext, useContext, useLayoutEffect, useRef } from 'react';

export const GamePauseContext = createContext(false);

// Animation loops persist across renders. Keep their clock and board intact on resume.
export function useGamePaused() {
  const paused = useContext(GamePauseContext);
  const ref = useRef(paused);
  useLayoutEffect(() => { ref.current = paused; }, [paused]);
  return ref;
}
