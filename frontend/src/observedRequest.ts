import type { TutorEvent } from "./types";

// Exam and lab endpoints return their artifact when finished. Read committed
// events for this request while that response is still in flight.
export async function observedRequest<T extends { events: TutorEvent[] }>(
  send: (traceId: string) => Promise<T>,
  publish: (events: TutorEvent[]) => void,
): Promise<T> {
  const traceId = crypto.randomUUID();
  let consumed = 0;
  let closed = false;
  let timer: ReturnType<typeof setTimeout>;
  function accept(events: TutorEvent[]) {
    const fresh = events.slice(consumed);
    if (fresh.length) {
      consumed += fresh.length;
      publish(fresh);
    }
  }
  async function poll() {
    try {
      const response = await fetch(`/api/v1/runs/${traceId}`);
      if (response.ok) {
        const run = await response.json();
        if (!closed) accept(run.events);
      }
    } catch { /* The final response also carries the full trace. */ }
    if (!closed) timer = setTimeout(poll, 600);
  }
  timer = setTimeout(poll, 200);
  try {
    const result = await send(traceId);
    accept(result.events);
    return result;
  } catch (error) {
    await poll();
    throw error;
  } finally {
    closed = true;
    clearTimeout(timer);
  }
}
