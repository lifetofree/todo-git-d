/**
 * TaskRow — one task row with checkbox, inline edit, and delete (§4.2–4.4).
 * - Click text → focused input (Enter/blur commits, Escape cancels).
 * - Empty trimmed value cancels; unchanged value is a no-op (§4.3).
 * - MAX_TEXT cap on the edit input (same as add input).
 * - Delete gated by window.confirm("Delete this task?") (ADR-009).
 */
import { useEffect, useRef, useState } from 'react';
import { MAX_TEXT, type Task } from '../lib/taskShape';

interface TaskRowProps {
  task: Task;
  onToggle: (id: string) => void;
  onEdit: (id: string, text: string) => void;
  onDelete: (id: string) => void;
}

export function TaskRow({ task, onToggle, onEdit, onDelete }: TaskRowProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(task.text);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing) inputRef.current?.focus();
  }, [editing]);

  const commit = () => {
    const trimmed = draft.trim();
    if (trimmed.length === 0) {
      // Cancel + revert (§4.3).
      setDraft(task.text);
    } else if (trimmed !== task.text) {
      onEdit(task.id, trimmed);
      setDraft(trimmed);
    } else {
      // Unchanged → no-op, no state mutation (§4.3).
      setDraft(task.text);
    }
    setEditing(false);
  };

  const cancel = () => {
    setDraft(task.text);
    setEditing(false);
  };

  const handleDelete = () => {
    if (!window.confirm('Delete this task?')) return;
    onDelete(task.id);
  };

  return (
    <li className="flex items-center gap-3 px-4 py-2">
      <input
        type="checkbox"
        checked={task.completed}
        onChange={() => onToggle(task.id)}
        aria-label={task.completed ? `Mark “${task.text}” incomplete` : `Mark “${task.text}” complete`}
        className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 dark:border-slate-600 dark:bg-slate-900"
      />

      {editing ? (
        <input
          ref={inputRef}
          type="text"
          value={draft}
          maxLength={MAX_TEXT}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit();
            else if (e.key === 'Escape') cancel();
          }}
          className="flex-1 rounded-md border border-indigo-400 bg-white px-2 py-1 text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 dark:border-indigo-600 dark:bg-slate-900 dark:text-slate-100"
          aria-label="Edit task text"
        />
      ) : (
        <button
          type="button"
          onClick={() => {
            setDraft(task.text);
            setEditing(true);
          }}
          className={
            'flex-1 cursor-text text-left ' +
            (task.completed
              ? 'text-slate-400 line-through dark:text-slate-500'
              : 'text-slate-800 dark:text-slate-100')
          }
          title="Click to edit"
        >
          {task.text}
        </button>
      )}

      <button
        type="button"
        onClick={handleDelete}
        aria-label={`Delete “${task.text}”`}
        title="Delete"
        className="rounded-md px-2 py-1 text-slate-400 hover:bg-slate-100 hover:text-rose-600 focus:outline-none focus:ring-2 focus:ring-rose-500/40 dark:hover:bg-slate-800 dark:hover:text-rose-400"
      >
        ✕
      </button>
    </li>
  );
}
