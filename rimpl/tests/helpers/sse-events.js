// Reading a streamed POST /chat response (src/lib/sse.js) in tests.

// The events in order: [{ event, data }].
function parseSse(text) {
  return text.split('\n\n').filter(Boolean).map((block) => {
    const event = /^event: (.+)$/m.exec(block)?.[1];
    const data = /^data: (.+)$/m.exec(block)?.[1];
    return { event, data: data ? JSON.parse(data) : null };
  });
}

// What the caller has on screen when the stream ends: every `delta` since the last `replace`. A turn that
// succeeds must end with this equal to the `done` body's `content` (#562).
function screenOf(events) {
  let screen = '';
  for (const e of events) {
    if (e.event === 'delta') screen += e.data.text;
    else if (e.event === 'replace') screen = '';
  }
  return screen;
}

module.exports = { parseSse, screenOf };
