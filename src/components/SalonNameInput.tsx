import { normalizeOwnerSignupName } from '../lib/ownerSignupNames';

export function SalonNameInput({ name, onCommit }: { name: string; onCommit: (name: string) => void }) {
  return <label className="block">
    <span className="field-label">Salon name</span>
    <input key={name} className="workspace-input" defaultValue={name} maxLength={120}
      onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }}
      onBlur={event => {
        const next = normalizeOwnerSignupName(event.currentTarget.value);
        event.currentTarget.value = next || name;
        if (next && next !== name) onCommit(next);
      }}
    />
  </label>;
}
