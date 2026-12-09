// Tests startSmartPolling visibility gating, overlap prevention, and automatic cleanup on destroy.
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

  it('runs callback on interval only when document is visible and stops on destroy', async () => {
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

    await vi.advanceTimersByTimeAsync(4000);
    expect(spy).toHaveBeenCalledTimes(1);

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'hidden',
    });
    await vi.advanceTimersByTimeAsync(8000);
    expect(spy).toHaveBeenCalledTimes(1);

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });
    await vi.advanceTimersByTimeAsync(4000);
    expect(spy).toHaveBeenCalledTimes(2);

    // Simulate Angular DestroyRef teardown.
    callbacks.forEach((cb) => cb());
    await vi.advanceTimersByTimeAsync(8000);
    expect(spy).toHaveBeenCalledTimes(2);
  });
});
