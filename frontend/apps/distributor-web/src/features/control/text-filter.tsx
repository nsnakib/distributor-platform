import { Input, Label } from '@distributor/ui';
import { useEffect, useId, useState } from 'react';

/**
 * A free-text filter that writes to the URL after a short pause (so typing does not refetch on
 * every key). It follows the URL when that changes elsewhere (Clear all, the back button).
 */
export function TextFilter({
  label,
  value,
  onChange,
  dir,
  delay = 400,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  dir?: 'ltr';
  delay?: number;
}) {
  const id = useId();
  const [draft, setDraft] = useState(value);
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setDraft(value);
  }
  useEffect(() => {
    if (draft.trim() === value) return;
    const timer = setTimeout(() => onChange(draft.trim()), delay);
    return () => clearTimeout(timer);
  }, [draft, value, onChange, delay]);
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        maxLength={100}
        autoComplete="off"
        {...(dir ? { dir } : {})}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
      />
    </div>
  );
}
