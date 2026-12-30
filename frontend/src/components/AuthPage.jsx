import { useState } from 'react';
import { CalendarDays } from 'lucide-react';
import ThemeToggle from './ThemeToggle.jsx';

export default function AuthPage({ message, theme, onToggleTheme, onSubmit }) {
  const [mode, setMode] = useState('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  function submit(event) {
    event.preventDefault();
    onSubmit({ mode, username, password });
  }

  return <main className="auth-page">
    <ThemeToggle theme={theme} onToggle={onToggleTheme} />
    <section className="card auth-card">
      <div className="logo"><CalendarDays /> Event Planner</div>
      <h1>{mode === 'login' ? 'Logowanie' : 'Rejestracja'}</h1>
      <form onSubmit={submit}>
        <input placeholder="Nazwa użytkownika" value={username} onChange={(event) => setUsername(event.target.value)} minLength={3} maxLength={80} autoComplete="username" required />
        <input placeholder="Hasło" type="password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={6} maxLength={128} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required />
        <button>{mode === 'login' ? 'Zaloguj' : 'Utwórz konto'}</button>
      </form>
      <button type="button" className="link" onClick={() => setMode(mode === 'login' ? 'register' : 'login')}>{mode === 'login' ? 'Nie masz konta? Zarejestruj się' : 'Masz konto? Zaloguj się'}</button>
      {message && <p className="error">{message}</p>}
    </section>
  </main>;
}
