import { CircleSlash, Heart } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import type { OutfitPreference } from '@/lib/outfits/types';
export function OutfitPreferenceControls({
  preference,
  pending,
  disabled,
  onChange,
}: {
  preference: OutfitPreference;
  pending: boolean;
  disabled: boolean;
  onChange: (preference: OutfitPreference, opener: HTMLElement) => void;
}) {
  return (
    <div className="outfit-feedback" aria-busy={pending}>
      <div className="outfit-feedback-actions">
        <Button
          type="button"
          variant="outline"
          data-preference="favorite"
          aria-pressed={preference === 'favorite'}
          disabled={disabled}
          onClick={(event) =>
            onChange(
              preference === 'favorite' ? 'neutral' : 'favorite',
              event.currentTarget,
            )
          }
        >
          <Icon
            icon={Heart}
            fill={preference === 'favorite' ? 'currentColor' : 'none'}
          />
          Favorite
        </Button>
        <Button
          type="button"
          variant="outline"
          data-preference="disliked"
          aria-pressed={preference === 'disliked'}
          disabled={disabled}
          onClick={(event) =>
            onChange(
              preference === 'disliked' ? 'neutral' : 'disliked',
              event.currentTarget,
            )
          }
        >
          <Icon icon={CircleSlash} />
          Not for me
        </Button>
      </div>
      <p className="wardrobe-help">
        {pending
          ? 'Saving preference…'
          : preference === 'favorite'
            ? 'Favorite'
            : preference === 'disliked'
              ? 'Not for me'
              : 'No opinion'}
      </p>
    </div>
  );
}
