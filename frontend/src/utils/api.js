import { getLanguage, t } from '../i18n.js';

export const API = import.meta.env.VITE_API_URL || 'http://localhost:8000';

export function authHeaders(token) {
  return { Authorization: `Bearer ${token}` };
}

export function formatApiError(err) {
  if (Array.isArray(err.detail)) {
    return err.detail
      .map((detail) => detail.msg)
      .join(' ');
  }

  return err.detail || err.message || t('common.apiError');
}

// Sends `json` as a JSON body. Any other body, such as a form, goes in `body`.
export async function request(path, { token, json, headers, ...options } = {}) {
  const init = {
    ...options,
    headers: {
      // The API answers with messages in this language.
      'Accept-Language': getLanguage(),
      ...(json === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? authHeaders(token) : {}),
      ...headers,
    },
  };
  if (json !== undefined) init.body = JSON.stringify(json);

  const res = await fetch(`${API}${path}`, init);
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const error = new Error(formatApiError(err));
    error.status = res.status;
    throw error;
  }
  return res.json();
}
