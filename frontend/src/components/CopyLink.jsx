import { useState } from 'react';
import { Check, Copy } from 'lucide-react';

export default function CopyLink({ label, link }) {
  const [copiedLink, setCopiedLink] = useState('');

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopiedLink(link);
    } catch {
      // The browser refused, for example without HTTPS. The link can still be copied by hand.
    }
  }

  return <div className="copy-link">
    <label>
      {label}
      <input value={link} readOnly onFocus={(event) => event.target.select()} />
    </label>
    <button type="button" onClick={copy}>
      {copiedLink === link ? <><Check size={16}/> Skopiowano</> : <><Copy size={16}/> Kopiuj</>}
    </button>
  </div>;
}
