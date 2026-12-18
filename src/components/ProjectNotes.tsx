import { useEffect, useState } from "react";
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
          <p role="alert" className="text-sm text-red-700 dark:text-red-400">Could not load notes: {notes.error?.message}</p>}
    </section>
  );
}

function NotesEditor({ id, initialText }: { id: string; initialText: string }) {
  const [text, setText] = useState(initialText);
  const [saved, setSaved] = useState(initialText);
  const [conflict, setConflict] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);
  const save = useSaveProjectNotes(id);
  const dirty = text !== saved;
  useEffect(() => {
    if (initialText === saved) {
      setConflict(null);
      return;
    }
    if (!dirty && !save.isPending) {
      setText(initialText);
      setSaved(initialText);
      setConflict(null);
    } else if (save.isPending && initialText === save.variables) {
      return;
    } else if (initialText === text) {
      setSaved(initialText);
      setConflict(null);
    } else {
      setConflict(initialText);
    }
  }, [dirty, initialText, save.isPending, save.variables, saved, text]);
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
      {conflict !== null && (
        <div role="alert" className="mb-3 rounded-lg border border-line p-3 text-sm">
          <p>These notes changed elsewhere. Your draft is preserved; choose how to resolve the conflict.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className="btn" onClick={() => {
              setText(conflict);
              setSaved(conflict);
              setConflict(null);
            }}>Use latest notes</button>
            <button type="button" className="btn" onClick={() => {
              setSaved(conflict);
              setConflict(null);
            }}>Keep my draft</button>
          </div>
        </div>
      )}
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
      {save.isError && <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-400">Could not save notes: {save.error.message}</p>}
      <button
        type="button"
        className="btn btn-primary mt-3"
        disabled={!dirty || save.isPending || conflict !== null}
        onClick={() => {
          const submitted = text;
          save.mutate(submitted, { onSuccess: () => setSaved(submitted) });
        }}
      >{save.isPending ? "Saving…" : "Save notes"}</button>
    </div>
  );
}
