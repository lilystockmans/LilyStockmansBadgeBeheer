// Runs a visibility-aware background polling loop that automatically stops when its Angular host is destroyed.
import { DestroyRef, inject } from '@angular/core';

/**
 * Starts a visibility-aware polling interval without RxJS.
 * Must be called in an injection context (or provided a `DestroyRef`) so the
 * timer is automatically cleared when the host component or service is destroyed.
 */
export function startSmartPolling(
  callback: () => void | Promise<void>,
  intervalMs = 4000,
  destroyRef: DestroyRef = inject(DestroyRef),
): () => void {
  let isRunning = false;

  const timerId = setInterval(() => {
    // Skip polling while the browser tab is hidden to save bandwidth and API load.
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
      return;
    }

    // Prevent overlapping async refreshes if a previous request is still in flight.
    if (isRunning) {
      return;
    }

    isRunning = true;
    Promise.resolve(callback())
      .catch(() => {
        // Callers handle their own error signals; swallow here so polling stays alive.
      })
      .finally(() => {
        isRunning = false;
      });
  }, intervalMs);

  const stop = (): void => {
    clearInterval(timerId);
  };

  // Guarantee cleanup when the owning Angular component/service is torn down.
  destroyRef.onDestroy(stop);

  return stop;
}
