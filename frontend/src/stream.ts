import type { TutorEvent } from "./types";

export function takeSseEvents(buffer: string): {
  events: TutorEvent[];
  remainder: string;
} {
  const blocks = buffer.split(/\r?\n\r?\n/);
  const remainder = blocks.pop() ?? "";
  const events = blocks.flatMap((block) => {
    const data = block
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trimStart())
      .join("\n");
    return data ? [JSON.parse(data) as TutorEvent] : [];
  });
  return { events, remainder };
}
