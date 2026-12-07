import { describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useOutsideValue } from './useOutsideValue';

describe('useOutsideValue', () => {
  it('passes on a value that changed outside, once', () => {
    const onChange = vi.fn();
    const { rerender } = renderHook(({ value }) => useOutsideValue(value, onChange), {
      initialProps: { value: 'old.png' as string | null },
    });
    expect(onChange).not.toHaveBeenCalled();

    rerender({ value: 'new.png' });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('new.png');

    rerender({ value: 'new.png' });
    expect(onChange).toHaveBeenCalledTimes(1);

    rerender({ value: null });
    expect(onChange).toHaveBeenLastCalledWith(null);
  });
});
