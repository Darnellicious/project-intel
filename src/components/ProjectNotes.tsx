import { useState } from "react";
import { useBlocker } from "@tanstack/react-router";
import { useProjectNotes, useSaveProjectNotes } from "../lib/api";
import { MarkdownPreview } from "./MarkdownPreview";

export function ProjectNotes({ id }: { id: string }) {
  const notes = useProjectNotes(id);
  return (
    <section className="seg-card rounded-xl p-4">
      <h2 className="section-title mb-2">Project notes</h2>
      {notes.data ? <NotesEditor key={id} id={id} initialText={notes.data.text} /> :
        notes.isPending ? <p className="text-sm text-muted">Loading notes…</p> :
          <p role="alert" className="text-sm text-red-600">Could not load notes: {notes.error?.message}</p>}
    </section>
  );
}

function NotesEditor({ id, initialText }: { id: string; initialText: string }) {
  const [text, setText] = useState(initialText);
  const [saved, setSaved] = useState(initialText);
  const [preview, setPreview] = useState(false);
  const save = useSaveProjectNotes(id);
  const dirty = text !== saved;
  useBlocker({
    disabled: !dirty && !save.isPending,
    enableBeforeUnload: dirty || save.isPending,
    shouldBlockFn: () => !window.confirm("You have unsaved project notes. Leave without saving?"),
  });

  return (
    <div>
      <p className="mb-3 text-sm text-muted">Your Markdown notes are kept separately from generated intel.</p>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <button type="button" className="btn" aria-pressed={!preview} onClick={() => setPreview(false)}>Edit</button>
        <button type="button" className="btn" aria-pressed={preview} onClick={() => setPreview(true)}>Preview</button>
        <span className="text-xs text-muted" role="status">{save.isPending ? "Saving…" : dirty ? "Unsaved changes" : "Saved"}</span>
      </div>
      {preview ? (
        <div className="notes-preview rounded-lg border border-line p-3 text-sm">
          {text ? <MarkdownPreview text={text} /> : <p className="text-muted">No notes yet. Add some in Edit.</p>}
        </div>
      ) : (
        <label className="block text-sm">
          <span className="sr-only">Markdown notes</span>
          <textarea className="field min-h-40 font-mono" value={text} onChange={(e) => setText(e.target.value)} placeholder="No notes yet. Write Markdown here…" />
        </label>
      )}
      {save.isError && <p role="alert" className="mt-2 text-sm text-red-600">Could not save notes: {save.error.message}</p>}
      <button
        type="button"
        className="btn btn-primary mt-3"
        disabled={!dirty || save.isPending}
        onClick={() => {
          const submitted = text;
          save.mutate(submitted, { onSuccess: () => setSaved(submitted) });
        }}
      >{save.isPending ? "Saving…" : "Save notes"}</button>
    </div>
  );
}
