export function waitForObservableState(observable, { isReady, isFailure, timeoutMs, timeoutMessage, failureMessage }) {
  if (isReady()) return Promise.resolve();
  return new Promise((resolve, reject) => {
    let timer;
    let subscription;
    let settled = false;
    const cleanup = () => {
      clearTimeout(timer);
      subscription?.unsubscribe?.();
    };
    const finish = (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (error) reject(error);
      else resolve();
    };
    subscription = observable.subscribe((state) => {
      if (isReady(state)) finish();
      else if (isFailure(state)) finish(new Error(failureMessage(state)));
    });
    if (settled) {
      subscription?.unsubscribe?.();
      return;
    }
    timer = setTimeout(() => finish(new Error(timeoutMessage)), timeoutMs);
  });
}
