'use client';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import type { WearEvent } from './wear-contract';

export function WearUndoNotice({
  event,
  pending,
  recovery,
  disabled,
  onUndo,
  onDismiss,
}: {
  event: WearEvent;
  pending: boolean;
  recovery: boolean;
  disabled: boolean;
  onUndo: () => void;
  onDismiss: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [interacting, setInteracting] = useState(false);
  const [hidden, setHidden] = useState(false);
  const remaining = useRef(10000);
  const dismiss = useRef(onDismiss);
  useEffect(() => {
    dismiss.current = onDismiss;
  }, [onDismiss]);
  const paused =
    hovered ||
    focused ||
    interacting ||
    pending ||
    recovery ||
    hidden ||
    disabled;
  useEffect(() => {
    const changed = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', changed);
    changed();
    return () => document.removeEventListener('visibilitychange', changed);
  }, []);
  useEffect(() => {
    if (paused) return;
    const started = performance.now();
    const timer = setTimeout(() => dismiss.current(), remaining.current);
    return () => {
      clearTimeout(timer);
      remaining.current = Math.max(
        0,
        remaining.current - (performance.now() - started),
      );
    };
  }, [paused]);
  return (
    <div
      className="wear-notice wardrobe-inline-note"
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => {
        setHovered(false);
        setInteracting(false);
      }}
      onPointerDown={() => setInteracting(true)}
      onPointerUp={() => setInteracting(false)}
      onPointerCancel={() => setInteracting(false)}
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false);
      }}
    >
      <p role="status">
        {event.undone ? 'Wear undone.' : 'Wear saved.'}{' '}
        <time dateTime={event.localDate}>{event.localDate}</time> ·{' '}
        {event.timezone}
      </p>
      <Button
        variant="outline"
        disabled={!event.undone && (disabled || pending)}
        aria-disabled={event.undone || undefined}
        aria-busy={pending}
        onClick={() => {
          if (!event.undone) onUndo();
        }}
      >
        {event.undone ? 'Undone' : pending ? 'Undoing…' : 'Undo'}
      </Button>
    </div>
  );
}
