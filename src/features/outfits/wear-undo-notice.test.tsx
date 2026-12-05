import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { WearUndoNotice } from './wear-undo-notice';
import type { WearEvent } from './wear-contract';
const event: WearEvent = {
  id: crypto.randomUUID(),
  outfitId: 'outfit',
  occurredAt: '2026-12-05T12:00:00Z',
  localDate: '2026-12-05',
  timezone: 'Europe/Berlin',
  undone: false,
};
const tick = (ms: number) => act(() => vi.advanceTimersByTime(ms));
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());
function notice(change = {}) {
  return {
    event,
    pending: false,
    recovery: false,
    disabled: false,
    onUndo: vi.fn(),
    onDismiss: vi.fn(),
    ...change,
  };
}
it('offers Undo for ten seconds after confirmation and shows the fixed account-local date', () => {
  const props = notice();
  render(<WearUndoNotice {...props} />);
  expect(screen.getByRole('status')).toHaveTextContent(
    'Wear saved. 2026-12-05 · Europe/Berlin',
  );
  tick(9999);
  expect(props.onDismiss).not.toHaveBeenCalled();
  tick(1);
  expect(props.onDismiss).toHaveBeenCalledOnce();
});
it('pauses on hover and resumes the remaining time without restarting the full window', () => {
  const props = notice();
  render(<WearUndoNotice {...props} />);
  tick(4000);
  const panel = screen.getByRole('status').parentElement!;
  fireEvent.pointerEnter(panel);
  tick(30000);
  expect(props.onDismiss).not.toHaveBeenCalled();
  fireEvent.pointerLeave(panel);
  tick(5999);
  expect(props.onDismiss).not.toHaveBeenCalled();
  tick(1);
  expect(props.onDismiss).toHaveBeenCalledOnce();
});
it('pauses for keyboard focus, invokes Undo and preserves its focused control after confirmation', () => {
  const props = notice();
  const view = render(<WearUndoNotice {...props} />);
  const button = screen.getByRole('button', { name: 'Undo' });
  act(() => button.focus());
  tick(20000);
  expect(props.onDismiss).not.toHaveBeenCalled();
  fireEvent.click(button);
  expect(props.onUndo).toHaveBeenCalledOnce();
  view.rerender(
    <WearUndoNotice {...props} event={{ ...event, undone: true }} />,
  );
  expect(screen.getByRole('button', { name: 'Undone' })).toHaveFocus();
  fireEvent.click(button);
  expect(props.onUndo).toHaveBeenCalledOnce();
  act(() => button.blur());
  tick(10000);
  expect(props.onDismiss).toHaveBeenCalledOnce();
});
it('retains failed or pending Undo while recovery remains available', () => {
  const props = notice({ recovery: true });
  const view = render(<WearUndoNotice {...props} />);
  tick(30000);
  expect(props.onDismiss).not.toHaveBeenCalled();
  view.rerender(<WearUndoNotice {...props} recovery={false} pending />);
  tick(30000);
  expect(props.onDismiss).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Undoing…' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Undoing…' }));
  expect(props.onUndo).not.toHaveBeenCalled();
  view.rerender(<WearUndoNotice {...props} recovery={false} />);
  tick(10000);
  expect(props.onDismiss).toHaveBeenCalledOnce();
});
