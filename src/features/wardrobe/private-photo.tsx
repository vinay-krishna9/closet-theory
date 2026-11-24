'use client';
import Image from 'next/image';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useAccount } from '@/features/account/runtime';
import type { PrivatePhoto } from './photo-contract';
import type { PhotoStatus } from './garment-photo';

export function PrivateGarmentPhoto({
  photo,
  onReady,
  onStatusChange,
  compact = false,
}: {
  photo: PrivatePhoto;
  onReady?: (ready: boolean) => void;
  onStatusChange?: (status: PhotoStatus) => void;
  compact?: boolean;
}) {
  const account = useAccount();
  const [attempt, setAttempt] = useState(0),
    [state, setState] = useState({ key: '', url: '', error: false });
  const image = useRef<HTMLImageElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const key = `${account.userId}:${photo.id}:${attempt}`;
  const callbacks = useRef({ onReady, onStatusChange });
  useEffect(() => {
    callbacks.current = { onReady, onStatusChange };
  }, [onReady, onStatusChange]);
  useEffect(() => {
    if (!account.userId || !account.verified) return;
    let active = true,
      objectUrl = '';
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    const element = container.current;
    const clear = () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      objectUrl = '';
      element?.querySelector('img')?.removeAttribute('src');
    };
    const hidden = () => {
      active = false;
      controller.abort();
      clear();
    };
    const shown = (event: PageTransitionEvent) => {
      if (event.persisted) setAttempt((value) => value + 1);
    };
    window.addEventListener('pagehide', hidden);
    window.addEventListener('pageshow', shown);
    callbacks.current.onReady?.(false);
    callbacks.current.onStatusChange?.('loading');
    void (async () => {
      try {
        const response = await fetch(
          `/api/account/photos/${photo.id}?owner=${encodeURIComponent(account.userId!)}&variant=thumbnail`,
          { cache: 'no-store', signal: controller.signal },
        );
        if (
          !response.ok ||
          !response.headers.get('content-type')?.startsWith('image/png')
        )
          throw new Error('Photo unavailable');
        const blob = await response.blob();
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setState({ key, url: objectUrl, error: false });
      } catch {
        if (active) {
          setState({ key, url: '', error: true });
          callbacks.current.onReady?.(false);
          callbacks.current.onStatusChange?.('error');
        }
      } finally {
        clearTimeout(timeout);
      }
    })();
    return () => {
      active = false;
      controller.abort();
      clearTimeout(timeout);
      clear();
      window.removeEventListener('pagehide', hidden);
      window.removeEventListener('pageshow', shown);
    };
  }, [account.userId, account.verified, photo.id, key]);
  const current = state.key === key && account.verified ? state : null;
  return (
    <div
      ref={container}
      className="garment-photo"
      aria-busy={!current?.url && !current?.error}
    >
      {current?.error ? (
        <div className="garment-photo-error">
          {!compact && <p>Private photo unavailable</p>}
          <Button
            variant="outline"
            onClick={() => setAttempt((value) => value + 1)}
          >
            Retry photo
          </Button>
        </div>
      ) : current?.url ? (
        <Image
          ref={image}
          src={current.url}
          alt={
            photo.variant === 'cutout'
              ? 'Your garment photo, background removed'
              : 'Your garment photo, original background retained'
          }
          fill
          unoptimized
          sizes="(max-width: 767px) 45vw, 300px"
          onLoad={() => {
            callbacks.current.onReady?.(true);
            callbacks.current.onStatusChange?.('ready');
          }}
          onError={() => {
            setState({ key, url: '', error: true });
            callbacks.current.onReady?.(false);
            callbacks.current.onStatusChange?.('error');
          }}
        />
      ) : (
        <div className="garment-photo-skeleton" role="status">
          <span className="sr-only">Loading private photo…</span>
        </div>
      )}
    </div>
  );
}
