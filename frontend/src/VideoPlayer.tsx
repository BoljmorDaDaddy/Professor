import { useState } from "react";

// IDs from the official YouTube links on Harvard's weekly lecture pages.
const lectures: Record<string, string[]> = {
  "x/2025": ["2WtPyqwTLKM", "89cbCbWrM4U", "Y8qnryVy5sQ", "iCx3zwK8Ms8", "kcRdFGbzR1I",
    "aV8LlSmd1E8", "0eNc5lJfZFM", "ZA25WHO62ZA", "xiWUL3M9D8c", "1r-dFbPQ7Z8"],
  ai: ["WbzNRTTrX0g", "HWQLez87vqM", "D8RRq3TbtHU", "qK46ET1xk2A", "-g0iJjnO2_w", "J1QD9hLDEDY", "QAZc9xsQNjQ"],
};

export function VideoPlayer({url, title}: {url:string; title:string}) {
  const [playing, setPlaying] = useState(false);
  let link: URL;
  try { link = new URL(url); } catch { return null; }
  const host = link.hostname.replace(/^(www|m)\./, "");
  const course = host === "cs50.harvard.edu" && link.pathname.match(/^\/(x\/2025|ai)\/weeks\/(\d+)\/?$/);
  const id = course ? lectures[course[1]][Number(course[2])] : host === "youtu.be" ? link.pathname.slice(1) :
    host === "youtube.com" || host === "youtube-nocookie.com" ?
      link.searchParams.get("v") ?? link.pathname.match(/^\/(?:embed|shorts|live)\/([^/]+)/)?.[1] : null;
  if (!id || !/^[\w-]{11}$/.test(id)) return null;
  return <div className="inline-player">
    <button onClick={() => setPlaying(!playing)} aria-expanded={playing}>{playing ? "Close player" : "▶ Watch here"}</button>
    {playing && <iframe title={title} src={`https://www.youtube-nocookie.com/embed/${id}?autoplay=1&playsinline=1`}
      referrerPolicy="strict-origin-when-cross-origin" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen />}
  </div>;
}
