/**
 * TaskInput — the add affordance below the header (§4.1).
 * Hard cap of MAX_TEXT chars; further keystrokes are ignored (no error, no truncation).
 */
import { useState } from 'react';
import { MAX_TEXT } from '../lib/taskShape';

interface TaskInputProps {
  onAdd: (text: string) => void;
}

export function TaskInput({ onAdd }: TaskInputProps) {
  const [value, setValue] = useState('');

  const submit = () => {
    if (value.trim().length === 0) return;
    onAdd(value);
    setValue('');
  };

  return (
    <form
      className="flex items-center gap-2 px-4 py-3"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      role="search"
    >
      <label htmlFor="new-task" className="sr-only">
        Add a task
      </label>
      <input
        id="new-task"
        type="text"
        value={value}
        maxLength={MAX_TEXT}
        placeholder="Type here and press Enter"
        onChange={(e) => setValue(e.target.value)}
        className="flex-1 rounded-md border border-slate-300 bg-white px-3 py-2 text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
        autoComplete="off"
      />
      <button
        type="submit"
        className="rounded-md bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 dark:bg-indigo-500 dark:hover:bg-indigo-400"
      >
        Add
      </button>
    </form>
  );
}
