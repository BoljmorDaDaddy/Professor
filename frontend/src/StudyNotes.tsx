import { FormEvent, useEffect, useState } from "react";

type Note = { id: string; title: string; body: string };

export function StudyNotes({ lessonId, refreshKey = 0 }: { lessonId: string; refreshKey?: number }) {
  const [notes, setNotes] = useState<Note[]>([]);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const endpoint = `/api/v1/lessons/${lessonId}/notes`;

  useEffect(() => {
    let current = true;
    fetch(endpoint).then(async response => {
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (current) setNotes(data);
    }).catch(() => { if (current) setError("Could not load study notes."); })
      .finally(() => { if (current) setBusy(false); });
    return () => { current = false; };
  }, [endpoint, refreshKey]);

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await fetch(endpoint, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: title.trim(), body: body.trim() }),
      });
      if (!response.ok) throw new Error();
      const note = await response.json();
      setNotes(current => [...current, note]);
      setTitle("");
      setBody("");
    } catch { setError("Could not save this note."); }
    finally { setBusy(false); }
  }

  return <details className="study-notes"><summary>Study notes ({notes.length})</summary>
    {notes.map(note => <article key={note.id}><h3>{note.title}</h3><p>{note.body}</p></article>)}
    <form onSubmit={save} className="question-form">
      <label htmlFor="note-title">Note title</label>
      <input id="note-title" value={title} maxLength={200} onChange={e => setTitle(e.target.value)} required />
      <label htmlFor="note-body">Notes and materials</label>
      <textarea id="note-body" value={body} maxLength={20000} onChange={e => setBody(e.target.value)} required />
      <button className="primary" disabled={busy || !title.trim() || !body.trim()}>Save note</button>
    </form>
    {error && <p role="alert">{error}</p>}
  </details>;
}
