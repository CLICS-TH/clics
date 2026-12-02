// A route handler for a browser context that a check, or the runner after a check, closes while a request is
// still in flight. Answering such a request fails, and a failure thrown from a route handler is an unhandled
// rejection that ends the whole run. Nothing waits for that answer, so that one failure is dropped quietly.
//
// Only that one. A failure is dropped when the error itself says its page, context or browser closed, or that
// the response it was answering with went with them. Every other failure (a file a handler cannot read, a stub
// that refuses the connection) is thrown and ends the run, whether or not the context closes afterwards: the
// runner closes every context right after each check, so "the context closed soon after" proves nothing.
//
// Playwright gives its closed-target error no name of its own on the client (TargetClosedError is not exported
// and its `name` is "Error"), so the messages are matched: playwright-core's client/errors.ts, server/network.ts
// (Route.fulfill) and server/fetch.ts.
const CLOSED_TARGET = /Target page, context or browser has been closed|\b(?:Fetch response|Response) has been disposed|Request context disposed|Browser has been closed/;

export function isClosedTargetError(e) {
  return e instanceof Error && CLOSED_TARGET.test(e.message);
}

// `_ctx` is the context the handler is routed on. It is not consulted: whether it has closed is no evidence.
export function whileOpen(_ctx, handler) {
  return async (route) => {
    try {
      await handler(route);
    } catch (e) {
      if (isClosedTargetError(e)) return;
      throw e;
    }
  };
}
