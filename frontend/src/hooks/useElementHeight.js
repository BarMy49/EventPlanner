import { useEffect, useRef, useState } from 'react';

// Returns [ref, height] of an element, and follows its size. The height is null until it is measured.
export function useElementHeight() {
  const element = useRef(null);
  const [height, setHeight] = useState(null);

  useEffect(() => {
    if (!window.ResizeObserver) return undefined;
    const observer = new ResizeObserver(([entry]) => setHeight(entry.contentRect.height));
    observer.observe(element.current);
    return () => observer.disconnect();
  }, []);

  return [element, height];
}
