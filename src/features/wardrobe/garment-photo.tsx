'use client';

import Image from 'next/image';
import { useEffect, useRef, useState } from 'react';
import { ImageOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { PrivateGarmentPhoto } from './private-photo';
import type { PrivatePhoto } from './photo-contract';
import {
  catalogImage,
  colors,
  getType,
  type ColorId,
  type TypeId,
} from '@/features/onboarding/catalog';

export type PhotoStatus = 'loading' | 'ready' | 'error';

// Remount this component with a type/color key; stale loads cannot authorize Add.
export function GarmentPhoto({
  typeId,
  photo,
  color,
  onReady,
  onStatusChange,
  priority = false,
  compact = false,
  sizes = '(max-width: 359px) calc(100vw - 32px), (max-width: 767px) calc((100vw - 48px) / 2), (max-width: 1279px) 30vw, 300px',
}: {
  typeId: TypeId;
  photo?: PrivatePhoto;
  color: ColorId;
  onReady?: (ready: boolean) => void;
  onStatusChange?: (status: PhotoStatus) => void;
  priority?: boolean;
  compact?: boolean;
  sizes?: string;
}) {
  const [status, setStatus] = useState<PhotoStatus>('loading');
  const [attempt, setAttempt] = useState(0);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const label = `${colors[color].name} ${getType(typeId).name}, AI-generated sample`;
  if (photo)
    return (
      <PrivateGarmentPhoto
        photo={photo}
        onReady={onReady}
        onStatusChange={onStatusChange}
        compact={compact}
      />
    );
  return (
    <div className="garment-photo" aria-busy={status === 'loading'}>
      {status === 'error' ? (
        <div className="garment-photo-error">
          {!compact && <Icon icon={ImageOff} />}
          {!compact && <p>Photo unavailable</p>}
          <Button
            variant="outline"
            onClick={() => {
              setAttempt((n) => n + 1);
              setStatus('loading');
              onReady?.(false);
              onStatusChange?.('loading');
            }}
          >
            {compact ? (
              <span>
                Photo unavailable
                <br />
                Retry photo
              </span>
            ) : (
              'Retry photo'
            )}
          </Button>
        </div>
      ) : (
        <>
          <Image
            key={attempt}
            src={catalogImage(typeId, color)}
            alt={label}
            fill
            sizes={sizes}
            priority={priority}
            onLoad={() => {
              if (!live.current) return;
              setStatus('ready');
              onReady?.(true);
              onStatusChange?.('ready');
            }}
            onError={() => {
              if (!live.current) return;
              setStatus('error');
              onReady?.(false);
              onStatusChange?.('error');
            }}
          />
          {status === 'loading' && (
            <div className="garment-photo-skeleton" role="status">
              <span className="sr-only">Loading photo…</span>
            </div>
          )}
        </>
      )}
    </div>
  );
}
