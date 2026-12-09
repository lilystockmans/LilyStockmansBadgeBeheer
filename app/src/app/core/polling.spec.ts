import { DestroyRef } from '@angular/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startSmartPolling } from './polling';

describe('startSmartPolling', () => {
  const originalVisibility = Object.getOwnPropertyDescriptor(document, 'visibilityState');

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    if (originalVisibility) {
      Object.defineProperty(document, 'visibilityState', originalVisibility);
    }
    vi.restoreAllMocks();
  });

  it('runs callback on interval only when document is visible and stops on destroy', () => {
    const callbacks: Array<() => void> = [];
    const fakeDestroyRef = {
      onDestroy: (cb: () => void) => {
        callbacks.push(cb);
        return () => {};
      },
      destroyed: false,
    } as DestroyRef;

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });

    const spy = vi.fn();
    startSmartPolling(spy, 4000, fakeDestroyRef);

    vi.advanceTimersByTime(4000);
    expect(spy).toHaveBeenCalledTimes(1);

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'hidden',
    });
    vi.advanceTimersByTime(8000);
    expect(spy).toHaveBeenCalledTimes(1);

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });
    vi.advanceTimersByTime(4000);
    expect(spy).toHaveBeenCalledTimes(2);

    // Simulate Angular DestroyRef teardown.
    callbacks.forEach((cb) => cb());
    vi.advanceTimersByTime(8000);
    expect(spy).toHaveBeenCalledTimes(2);
  });
});
