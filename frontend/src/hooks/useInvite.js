import { useEffect, useState } from 'react';
import { request } from '../utils/api.js';
import { useAddressCode } from './useAddressCode.js';

// The group invite from the address, or null. `groupName` or `error` arrives from the API.
export function useInvite() {
  const [code, clearInvite] = useAddressCode('invite');
  const [answer, setAnswer] = useState({});

  useEffect(() => {
    if (!code) return undefined;
    let current = true;
    setAnswer({});
    request('/groups/invite', { method: 'POST', json: { code } }).then(
      ({ name }) => current && setAnswer({ groupName: name }),
      (err) => current && setAnswer({ error: err.message }),
    );
    return () => { current = false; };
  }, [code]);

  return { invite: code ? { code, ...answer } : null, clearInvite };
}
