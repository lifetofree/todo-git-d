/**
 * App component tests (§9: App.test.tsx).
 *
 * Drives the todo UI through the §4 acceptance criteria:
 *  - add (Enter), complete/un-complete (re-insert by createdAt), edit (Enter/Esc/
 *    blur, empty-cancel, unchanged-noop, 500-char cap), delete (confirm stubbed),
 *    clear-completed (gated + confirm stubbed), theme cycle + persist, empty
 *    state hint, incomplete-first sort.
 *
 * fetch is stubbed so the real hooks work without network or backend.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

// --- fetch stub: /auth/me returns a known user; everything else no-ops. ---
const fetchStub = vi.fn(async (input: URL | string, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input.toString();
  const method = init?.method ?? 'GET';
  if (url.endsWith('/auth/me') && method === 'GET') {
    return new Response(JSON.stringify({ user: { id: 'u1', email: 'a@b.co' } }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  if (url.endsWith('/tasks/sync')) {
    return new Response(JSON.stringify({ acks: [], serverState: [], deletedIds: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  if (url.endsWith('/auth/logout')) return new Response(null, { status: 204 });
  return new Response('{}', { status: 200 });
});

beforeEach(() => {
  vi.stubGlobal('fetch', fetchStub);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

import App from '../App';

beforeEach(() => {
  localStorage.clear();
});

describe('Todo UI (authenticated)', () => {
  it('shows the empty-state hint when there are no tasks', async () => {
    render(<App />);
    expect(await screen.findByPlaceholderText(/press Enter/i)).toBeInTheDocument();
    expect(screen.getByText(/No tasks yet/i)).toBeInTheDocument();
  });

  it('adds a task on Enter and shows it in the incomplete group', async () => {
    const user = userEvent.setup();
    render(<App />);
    const input = await screen.findByPlaceholderText(/press Enter/i);
    await user.type(input, 'Buy milk{Enter}');
    expect(screen.getByText('Buy milk')).toBeInTheDocument();
    expect(input).toHaveValue('');
  });

  it('ignores Enter on empty/whitespace input', async () => {
    const user = userEvent.setup();
    render(<App />);
    const input = await screen.findByPlaceholderText(/press Enter/i);
    await user.type(input, '   {Enter}');
    expect(screen.queryByText(/No tasks yet/i)).toBeInTheDocument();
  });

  it('toggles completion and keeps incomplete-first order', async () => {
    const user = userEvent.setup();
    render(<App />);
    const input = await screen.findByPlaceholderText(/press Enter/i);
    await user.type(input, 'first{Enter}');
    await user.type(input, 'second{Enter}');

    const checkboxes = screen.getAllByRole('checkbox');
    await user.click(checkboxes[0]); // complete "first"

    // "second" (incomplete) should appear before "first" (completed).
    const items = screen.getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('second');
  });

  it('edits inline: Enter commits trimmed', async () => {
    const user = userEvent.setup();
    render(<App />);
    const input = await screen.findByPlaceholderText(/press Enter/i);
    await user.type(input, 'typo{Enter}');

    await user.click(screen.getByText('typo'));
    const edit = screen.getByDisplayValue('typo');
    await user.clear(edit);
    await user.type(edit, 'fixed{Enter}');
    expect(screen.getByText('fixed')).toBeInTheDocument();
  });

  it('edit: Escape cancels and reverts', async () => {
    const user = userEvent.setup();
    render(<App />);
    const input = await screen.findByPlaceholderText(/press Enter/i);
    await user.type(input, 'keep{Enter}');

    await user.click(screen.getByText('keep'));
    const edit = screen.getByDisplayValue('keep');
    await user.clear(edit);
    await user.type(edit, 'changed{Escape}');
    expect(screen.getByText('keep')).toBeInTheDocument();
  });

  it('edit: empty trimmed value cancels and reverts', async () => {
    const user = userEvent.setup();
    render(<App />);
    const input = await screen.findByPlaceholderText(/press Enter/i);
    await user.type(input, 'keep{Enter}');

    await user.click(screen.getByText('keep'));
    const edit = screen.getByDisplayValue('keep');
    await user.clear(edit);
    await user.type(edit, '   {Enter}');
    expect(screen.getByText('keep')).toBeInTheDocument();
  });

  it('edit: unchanged value is a no-op', async () => {
    const user = userEvent.setup();
    render(<App />);
    const input = await screen.findByPlaceholderText(/press Enter/i);
    await user.type(input, 'same{Enter}');

    await user.click(screen.getByText('same'));
    const edit = screen.getByDisplayValue('same');
    await user.type(edit, '{Enter}');
    expect(screen.getByText('same')).toBeInTheDocument();
  });

  it('delete is gated by confirm()', async () => {
    const user = userEvent.setup();
    render(<App />);
    const input = await screen.findByPlaceholderText(/press Enter/i);
    await user.type(input, 'doomed{Enter}');

    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await user.click(screen.getByRole('button', { name: /Delete/i }));
    expect(confirmSpy).toHaveBeenCalledWith('Delete this task?');
    expect(screen.getByText('doomed')).toBeInTheDocument(); // not deleted

    confirmSpy.mockReturnValue(true);
    await user.click(screen.getByRole('button', { name: /Delete/i }));
    expect(screen.queryByText('doomed')).not.toBeInTheDocument();
  });

  it('Clear completed only renders when ≥1 task is completed', async () => {
    const user = userEvent.setup();
    render(<App />);
    const input = await screen.findByPlaceholderText(/press Enter/i);
    expect(screen.queryByRole('button', { name: /Clear completed/i })).not.toBeInTheDocument();

    await user.type(input, 'a{Enter}');
    await user.click(screen.getAllByRole('checkbox')[0]);
    expect(screen.getByRole('button', { name: /Clear completed/i })).toBeInTheDocument();
  });

  it('Clear completed removes completed tasks after confirm()', async () => {
    const user = userEvent.setup();
    render(<App />);
    const input = await screen.findByPlaceholderText(/press Enter/i);
    await user.type(input, 'a{Enter}');
    await user.type(input, 'b{Enter}');
    await user.click(screen.getAllByRole('checkbox')[0]); // complete 'a'

    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await user.click(screen.getByRole('button', { name: /Clear completed/i }));
    expect(screen.queryByText('a')).not.toBeInTheDocument();
    expect(screen.getByText('b')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Clear completed/i })).not.toBeInTheDocument();
  });

  it('theme toggle cycles and persists', async () => {
    const user = userEvent.setup();
    render(<App />);
    const toggle = await screen.findByRole('button', { name: /Theme: system/i });
    await user.click(toggle);
    expect(localStorage.getItem('todo-r:v1:theme')).toBe('light');
    await user.click(screen.getByRole('button', { name: /Theme: light/i }));
    expect(localStorage.getItem('todo-r:v1:theme')).toBe('dark');
    await user.click(screen.getByRole('button', { name: /Theme: dark/i }));
    expect(localStorage.getItem('todo-r:v1:theme')).toBe('system');
  });

  it('enforces the 500-char input cap', async () => {
    const user = userEvent.setup();
    render(<App />);
    const input = (await screen.findByPlaceholderText(/press Enter/i)) as HTMLInputElement;
    const long = 'x'.repeat(600);
    await user.type(input, long);
    expect(input.value.length).toBeLessThanOrEqual(500);
  });
});
