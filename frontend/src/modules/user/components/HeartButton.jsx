import React from 'react';
import { Heart } from 'lucide-react';
import { toggleFavourite, useFavourites } from '../lib/favourites';

/** Saves a dish as a favourite on this phone; favourites lead "Your usuals" on Home. */
export function HeartButton({ itemId, name, className = '' }) {
  const favourites = useFavourites();
  const on = favourites.includes(itemId);
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={on ? `Remove ${name} from favourites` : `Save ${name} as a favourite`}
      onClick={(e) => {
        e.stopPropagation();
        toggleFavourite(itemId);
      }}
      className={`inline-flex shrink-0 items-center justify-center rounded-full p-1 transition active:scale-90 cursor-pointer ${
        on ? 'text-rose-500' : 'text-zinc-300 hover:text-zinc-500'
      } ${className}`}
    >
      <Heart className={`h-4 w-4 ${on ? 'fill-current motion-safe:animate-badge-pop' : ''}`} />
    </button>
  );
}

export default HeartButton;
