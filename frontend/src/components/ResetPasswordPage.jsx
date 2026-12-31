import { useEffect, useState } from 'react';
import { CalendarDays } from 'lucide-react';
import { useOneAtATime } from '../hooks/useOneAtATime.js';
import { t } from '../i18n.js';
import { request } from '../utils/api.js';
import LanguageSelect from './LanguageSelect.jsx';
import NewPasswordFields from './NewPasswordFields.jsx';
import ThemeToggle from './ThemeToggle.jsx';

export default function ResetPasswordPage({ code, theme, onToggleTheme, language, onChangeLanguage, onLogin, onClose }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [repeated, setRepeated] = useState('');
  const [error, setError] = useState('');
  const [isSaving, saveOnce] = useOneAtATime(savePassword);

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

  function submit(event) {
    event.preventDefault();
    saveOnce();
  }

  async function savePassword() {
    setError('');
    if (password !== repeated) {
      setError(t('passwords.differ'));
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
    <div className="page-settings">
      <LanguageSelect language={language} onChange={onChangeLanguage} />
      <ThemeToggle theme={theme} onToggle={onToggleTheme} />
    </div>
    <section className="card auth-card">
      <div className="logo"><CalendarDays /> Event Planner</div>
      <h1>{t('passwords.new')}</h1>
      {username && (
        <form onSubmit={submit}>
          <label>{t('passwords.account')}<input type="text" value={username} autoComplete="username" readOnly /></label>
          <NewPasswordFields password={password} repeated={repeated} onPasswordChange={setPassword} onRepeatedChange={setRepeated} />
          <button aria-disabled={isSaving}>{t('passwords.saveAndLogIn')}</button>
        </form>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <button type="button" className="link" onClick={onClose}>{t('passwords.goToLogIn')}</button>
    </section>
  </main>;
}
