export default function UserSelect({ users, value, onChange }) {
  return <label>
    Użytkownik
    <select value={value} onChange={e => onChange(e.target.value)} required>
      {users.map((user) => (
        <option value={user.id} key={user.id}>
          {user.username}{user.is_admin ? ' (admin)' : ''}
        </option>
      ))}
    </select>
  </label>;
}
