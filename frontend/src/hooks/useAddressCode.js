import { useEffect, useState } from 'react';

function readCode(name) {
  return new URLSearchParams(window.location.hash.slice(1)).get(name) || '';
}

// Invite and password links carry their code after "#", for example "/#invite=abc". Browsers never
// send that part to the server, so the codes do not end up in its logs.
export function useAddressCode(name) {
  const [code, setCode] = useState(() => readCode(name));

  useEffect(() => {
    const update = () => setCode(readCode(name));
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, [name]);

  function clearCode() {
    window.history.replaceState({}, '', window.location.pathname);
    setCode('');
  }

  return [code, clearCode];
}

export function linkWithCode(name, code) {
  return `${window.location.origin}${window.location.pathname}#${name}=${code}`;
}
