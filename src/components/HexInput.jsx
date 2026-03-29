import { useState } from 'react';
import { parse } from 'culori';

export default function HexInput({ onAddPin }) {
  const [value, setValue] = useState('');
  const [error, setError] = useState(false);

  function handleSubmit(e) {
    e.preventDefault();
    const hex = value.startsWith('#') ? value : `#${value}`;
    if (!parse(hex)) {
      setError(true);
      return;
    }
    onAddPin(hex);
    setValue('');
    setError(false);
  }

  return (
    <form className={`hex-input${error ? ' hex-input--error' : ''}`} onSubmit={handleSubmit}>
      <input
        type="text"
        value={value}
        onChange={(e) => { setValue(e.target.value); setError(false); }}
        placeholder="#3b82f6"
        className="hex-input-field"
      />
      <button type="submit" className="hex-input-btn">Add</button>
      {error && <span className="hex-input-error">Invalid hex</span>}
    </form>
  );
}
