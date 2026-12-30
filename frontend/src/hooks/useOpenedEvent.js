import { useState } from 'react';

const PARAMETER = 'wydarzenie';

// The event to show first, as { id }. A notification that starts the app puts it in the address:
// "/?wydarzenie=5". It is removed from there, so that a later reload shows the app as usual.
export function useOpenedEvent() {
  return useState(() => {
    const url = new URL(window.location.href);
    const id = Number(url.searchParams.get(PARAMETER));
    if (!id) return null;
    url.searchParams.delete(PARAMETER);
    window.history.replaceState({}, '', url);
    return { id };
  });
}
