import { useEffect, useState } from 'react';

// Asks the API again whenever the question or the loaded data changes. Returns { data } or { error },
// and neither while waiting or while `question` is null.
export function useAnswer(api, path, question, loadedData) {
  const key = question && JSON.stringify(question);
  const [answer, setAnswer] = useState({ key: null });

  useEffect(() => {
    if (!key) return undefined;
    let isCurrent = true;
    api(path, { method: 'POST', json: JSON.parse(key) }).then(
      (data) => isCurrent && setAnswer({ key, data }),
      (error) => isCurrent && setAnswer({ key, error }),
    );
    return () => { isCurrent = false; };
  }, [path, key, loadedData]);

  return answer.key === key ? answer : {};
}
