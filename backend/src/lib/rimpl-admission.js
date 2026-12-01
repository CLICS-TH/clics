// Does the rimpl this process talks to announce when a streamed chat turn is admitted?
//
// An rimpl from #547 on sends `status {phase:'accepted'}` on a streamed turn once the turn's model call is
// admitted to its queue (rimpl/src/routes/chat.js `onStart`), on every streamed turn that gets that far. The
// message route (routes/ples.js) opens its own stream to the physician, with `status thinking`, on that
// event, so every refusal rimpl decides before it keeps its HTTP status whatever its latency.
//
// An older rimpl sends nothing until the reply's first piece. The route cannot tell the two apart before it
// asks, so it learns from the turns themselves: a streamed turn rimpl finished without that event says the
// rimpl is older, and from then on the route also shows "thinking" after a short fallback wait
// (THINKING_FALLBACK_MS in routes/ples.js). Seeing the event again turns the fallback back off, so a rimpl
// rolled back or forward is followed within one turn. Until any streamed turn has finished, no fallback: the
// backend and rimpl deploy together, and a refusal must never lose its HTTP status to a timer.
let announces = null;   // null: no streamed turn finished yet; true / false: what the latest one showed

module.exports = {
  sawAdmission() { announces = true; },
  finishedWithoutAdmission() { announces = false; },
  needsFallback: () => announces === false,
  _reset() { announces = null; },   // for tests: back to a freshly started process
};
