import { UserPlus, X } from 'lucide-react';

export default function InviteBanner({ invite, onJoin, onClose }) {
  if (invite.error) {
    return <div className="notice" role="status">
      <p>{invite.error}</p>
      <button type="button" className="secondary" onClick={onClose}><X size={16}/> Zamknij</button>
    </div>;
  }
  if (!invite.groupName) return null;

  return <div className="notice" role="status">
    <p><b>Zaproszenie do grupy „{invite.groupName}”.</b> Osoby z tej grupy zobaczą Twoją nazwę i zajęte terminy, a Ty zobaczysz ich.</p>
    <div className="notice-actions">
      <button type="button" className="secondary" onClick={onClose}>Nie teraz</button>
      <button type="button" onClick={onJoin}><UserPlus size={16}/> Dołącz</button>
    </div>
  </div>;
}
