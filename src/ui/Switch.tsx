/** Turns something on or off right away. A checkbox is for a choice that's saved later, or one of many. */
export function Switch({ label, isLabelHidden = false, isOn, disabled, onChange }: { label: string; isLabelHidden?: boolean; isOn: boolean; disabled?: boolean; onChange: (isOn: boolean) => void }) {
  return (
    <label className="switch">
      <input type="checkbox" role="switch" aria-label={label} checked={isOn} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
      {!isLabelHidden && label}
    </label>
  );
}
