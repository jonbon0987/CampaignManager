import { useState } from 'react';

/**
 * Takes in a value that changed outside an editor, such as a picture the
 * assistant set on the record that's open, so the editor's own copy shows it
 * and its autosave doesn't write the old value back over it. Runs during
 * render, as React suggests for state that follows a prop.
 */
export function useOutsideValue<T>(value: T, onChange: (value: T) => void): void {
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    onChange(value);
  }
}
