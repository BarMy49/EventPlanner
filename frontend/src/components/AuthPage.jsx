import { useState } from 'react';
import { CalendarDays } from 'lucide-react';
import LanguageSelect from './LanguageSelect.jsx';
import Message from './Message.jsx';
import ThemeToggle from './ThemeToggle.jsx';
import { useOneAtATime } from '../hooks/useOneAtATime.js';
import { t } from '../i18n.js';

export default function AuthPage({ message, invite, theme, onToggleTheme, language, onChangeLanguage, onSubmit, onCloseMessage }) {
  // The API creates an account only for someone with an invite.
  const canSignUp = Boolean(invite) && !invite.error;
  const [chosenMode, setMode] = useState('register');
  const mode = canSignUp ? chosenMode : 'login';
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showHelp, setShowHelp] = useState(false);
  const [isSending, sendOnce] = useOneAtATime(onSubmit);

  function submit(event) {
    event.preventDefault();
    sendOnce({ mode, username, password, inviteCode: invite?.code });
  }

  return <main className="auth-page">
    <div className="page-settings">
      <LanguageSelect language={language} onChange={onChangeLanguage} />
      <ThemeToggle theme={theme} onToggle={onToggleTheme} />
    </div>
    <section className="card auth-card">
      <div className="logo"><CalendarDays /> Event Planner</div>
      <h1>{mode === 'login' ? t('auth.logInTitle') : t('auth.signUpTitle')}</h1>
      {invite && (invite.error || invite.groupName) && (
        <div className="notice" role="status">
          <p>{invite.error || <><b>{t('groups.invitation', { name: invite.groupName })}</b> {t('auth.inviteText')}</>}</p>
        </div>
      )}
      <form onSubmit={submit}>
        <label>{t('auth.username')}<input value={username} onChange={(event) => setUsername(event.target.value)} minLength={3} maxLength={80} autoComplete="username" required /></label>
        <label>{t('auth.password')}<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={6} maxLength={128} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required /></label>
        <button aria-disabled={isSending}>{mode === 'login' ? t('auth.logIn') : t('auth.signUp')}</button>
      </form>
      {canSignUp
        ? <button type="button" className="link" onClick={() => setMode(mode === 'login' ? 'register' : 'login')}>{mode === 'login' ? t('auth.switchToSignUp') : t('auth.switchToLogIn')}</button>
        : <p>{t('auth.signUpNeedsInvite')}</p>}
      {mode === 'login' && <button type="button" className="link" onClick={() => setShowHelp(!showHelp)} aria-expanded={showHelp}>{t('auth.forgotPassword')}</button>}
      {mode === 'login' && showHelp && <p>{t('auth.forgotPasswordHelp')}</p>}
      <Message message={message} onClose={onCloseMessage} />
    </section>
  </main>;
}
