import { useEffect, useState } from 'react';
import { CalendarDays } from 'lucide-react';
import { request } from '../utils/api.js';
import NewPasswordFields, { PASSWORDS_DIFFER } from './NewPasswordFields.jsx';
import ThemeToggle from './ThemeToggle.jsx';

export default function ResetPasswordPage({ code, theme, onToggleTheme, onLogin, onClose }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [repeated, setRepeated] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let current = true;
    setUsername('');
    setError('');
    request('/auth/password-reset/check', { method: 'POST', json: { token: code } }).then(
      (account) => current && setUsername(account.username),
      (err) => current && setError(err.message),
    );
    return () => { current = false; };
  }, [code]);

  async function submit(event) {
    event.preventDefault();
    setError('');
    if (password !== repeated) {
      setError(PASSWORDS_DIFFER);
      return;
    }
    try {
      const login = await request('/auth/password-reset', { method: 'POST', json: { token: code, new_password: password } });
      await onLogin(login.access_token);
      onClose();
    } catch (err) {
      setError(err.message);
    }
  }

  return <main className="auth-page">
    <ThemeToggle theme={theme} onToggle={onToggleTheme} />
    <section className="card auth-card">
      <div className="logo"><CalendarDays /> Event Planner</div>
      <h1>Nowe hasło</h1>
      {username && (
        <form onSubmit={submit}>
          <label>Konto<input type="text" value={username} autoComplete="username" readOnly /></label>
          <NewPasswordFields password={password} repeated={repeated} onPasswordChange={setPassword} onRepeatedChange={setRepeated} />
          <button>Zapisz i zaloguj</button>
        </form>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <button type="button" className="link" onClick={onClose}>Przejdź do logowania</button>
    </section>
  </main>;
}
