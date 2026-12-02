'use client';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useAccount } from '@/features/account/runtime';
import { useWardrobe } from './account-provider';
import type { WardrobeItem } from './model';
import { PhotoEditor, type PhotoSaveInput } from './photo-editor';
import { savePrivatePhoto, retryPrivatePhotoCleanup } from './photo-client';

export function PhotoActions({ item }: { item?: WardrobeItem }) {
  const account = useAccount(),
    wardrobe = useWardrobe();
  const [open, setOpen] = useState(false),
    [opener, setOpener] = useState<HTMLElement | null>(null);
  const owner = useRef({
    alive: true,
    controllers: new Set<AbortController>(),
  });
  useEffect(() => {
    const scope = owner.current;
    scope.alive = true;
    return () => {
      scope.alive = false;
      for (const controller of scope.controllers) controller.abort();
      scope.controllers.clear();
    };
  }, []);
  if (wardrobe.mode !== 'account' || !account.userId || !account.verified)
    return null;
  async function save(input: PhotoSaveInput) {
    if (!owner.current.alive || !account.userId)
      throw new Error('The active account changed.');
    const controller = new AbortController();
    owner.current.controllers.add(controller);
    const timer = setTimeout(() => controller.abort(), 90000);
    try {
      const receipt = await savePrivatePhoto(
        input,
        account.userId,
        account.getToken,
        controller.signal,
      );
      if (!owner.current.alive) throw new Error('The active account changed.');
      await wardrobe.refresh();
      if (!owner.current.alive) throw new Error('The active account changed.');
      wardrobe.announce(
        receipt.cleanupPending
          ? 'Clothing saved. Photo cleanup is waiting; retry cleanup from the wardrobe notice.'
          : 'Clothing and private photo saved.',
      );
    } catch (error) {
      if (owner.current.alive) await wardrobe.refresh();
      throw error;
    } finally {
      clearTimeout(timer);
      owner.current.controllers.delete(controller);
    }
  }
  return (
    <>
      <Button
        variant="outline"
        disabled={wardrobe.pending || !wardrobe.loaded || !!wardrobe.loadError}
        onClick={(event) => {
          setOpener(event.currentTarget);
          setOpen(true);
        }}
      >
        {item ? 'Replace photo' : 'Upload photo'}
      </Button>
      {open && (
        <PhotoEditor
          initial={item}
          items={wardrobe.items}
          opener={opener}
          onSave={save}
          onReload={wardrobe.refresh}
          loadError={wardrobe.loadError}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
export function PhotoCleanupNotice() {
  const account = useAccount(),
    wardrobe = useWardrobe();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  if (!wardrobe.photoCleanupPending || !account.userId) return null;
  return (
    <section aria-label="Private photo cleanup" className="wardrobe-error">
      <p>
        Some old or interrupted photo uploads still need cleanup. Your saved
        clothing remains available.
      </p>
      {error && <p role="alert">{error}</p>}
      <Button
        variant="outline"
        disabled={busy}
        onClick={async () => {
          const controller = new AbortController();
          request.current = controller;
          setBusy(true);
          setError('');
          try {
            await retryPrivatePhotoCleanup(account.userId!, controller.signal);
            if (!controller.signal.aborted) await wardrobe.refresh();
          } catch {
            if (!controller.signal.aborted)
              setError(
                'Photo cleanup could not finish. Retry without clearing your wardrobe.',
              );
          } finally {
            if (!controller.signal.aborted) setBusy(false);
          }
        }}
      >
        Retry photo cleanup
      </Button>
    </section>
  );
}
