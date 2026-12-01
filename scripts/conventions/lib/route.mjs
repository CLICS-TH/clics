// A route handler for a browser context that a check, or the runner after a check, closes while a request is
// still in flight. Answering such a request fails ("Fetch response has been disposed", "Target page, context or
// browser has been closed"), and a failure thrown from a route handler is an unhandled rejection that ends the
// whole run. Nothing waits for that answer, so the request is dropped quietly. A handler that fails while its
// context stays open still throws.
const CLOSE_GRACE_MS = 5000;

export function whileOpen(ctx, handler) {
  let gone = false;
  const closed = new Promise((resolve) => ctx.once('close', () => { gone = true; resolve(true); }));
  return async (route) => {
    try {
      await handler(route);
    } catch (e) {
      // The failure can arrive a moment before the context's close event does.
      if (gone || (await Promise.race([closed, new Promise((r) => setTimeout(r, CLOSE_GRACE_MS, false))]))) return;
      throw e;
    }
  };
}
