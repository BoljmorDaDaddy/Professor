import assert from "node:assert/strict";
import test from "node:test";
import { takeSseEvents } from "../src/stream.ts";

test("parses complete events and retains a partial event", () => {
  const input = "data: {\"type\":\"agent.started\",\"payload\":{}}\n\ndata: {\"type\":\"agent.completed\"";
  const result = takeSseEvents(input);

  assert.equal(result.events[0].type, "agent.started");
  assert.equal(result.remainder, "data: {\"type\":\"agent.completed\"");
});

test("accepts CRLF and multiline data", () => {
  const result = takeSseEvents("data: {\"type\":\"run.completed\",\r\ndata: \"payload\":{}}\r\n\r\n");

  assert.equal(result.events[0].type, "run.completed");
  assert.deepEqual(result.events[0].payload, {});
  assert.equal(result.remainder, "");
});
