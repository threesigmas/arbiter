import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { glassOverride, motionOverride, setGlassOverride, setMotionOverride, useAppearanceOverrides } from './appearance';

afterEach(() => {
  setMotionOverride('system');
  setGlassOverride('system');
});

describe('appearance overrides', () => {
  it('reads and writes the kit attributes on <html>', () => {
    const root = document.documentElement;
    expect(motionOverride()).toBe('system');
    expect(glassOverride()).toBe('system');

    setMotionOverride('reduced');
    setGlassOverride('solid');
    expect(root.getAttribute('data-sg-motion')).toBe('reduced');
    expect(root.getAttribute('data-sg-glass')).toBe('solid');
    expect(motionOverride()).toBe('reduced');
    expect(glassOverride()).toBe('solid');

    setMotionOverride('system');
    setGlassOverride('system');
    expect(root.hasAttribute('data-sg-motion')).toBe(false);
    expect(root.hasAttribute('data-sg-glass')).toBe(false);
  });

  it('ignores values the kit does not know', () => {
    document.documentElement.setAttribute('data-sg-glass', 'frosted');
    expect(glassOverride()).toBe('system');
  });

  it('re-renders when the attributes change', async () => {
    const { result } = renderHook(() => useAppearanceOverrides());
    expect(result.current).toEqual({ motion: 'system', glass: 'system' });
    await act(async () => {
      setGlassOverride('solid');
      setMotionOverride('reduced');
      await Promise.resolve();
    });
    expect(result.current).toEqual({ motion: 'reduced', glass: 'solid' });
  });
});
