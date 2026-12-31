import { useRef, useState } from 'react';

// Covers the second click of a double click, even if the server answers the first one at once.
const SHORTEST_RUN_MS = 500;

// Returns [isRunning, run]. `run` calls the given action, and does nothing while an earlier call is
// still running.
export function useOneAtATime(action) {
  const isLocked = useRef(false);
  const [isRunning, setIsRunning] = useState(false);

  async function run(...args) {
    if (isLocked.current) return;
    isLocked.current = true;
    setIsRunning(true);
    try {
      await Promise.all([action(...args), new Promise((resolve) => { window.setTimeout(resolve, SHORTEST_RUN_MS); })]);
    } finally {
      isLocked.current = false;
      setIsRunning(false);
    }
  }

  return [isRunning, run];
}
