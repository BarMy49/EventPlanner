export const PASSWORDS_DIFFER = 'Hasła nie są takie same.';

export default function NewPasswordFields({ password, repeated, onPasswordChange, onRepeatedChange }) {
  const rules = { type: 'password', minLength: 6, maxLength: 128, autoComplete: 'new-password', required: true };
  return <>
    <label>Nowe hasło<input {...rules} value={password} onChange={(event) => onPasswordChange(event.target.value)} /></label>
    <label>Powtórz nowe hasło<input {...rules} value={repeated} onChange={(event) => onRepeatedChange(event.target.value)} /></label>
  </>;
}
