import React, { useEffect, useState } from 'react';
import { Utensils } from 'lucide-react';

/** Item photo that falls back to a neutral tile (never a stock photo of some other dish). */
export function FoodImage({ src, alt, className = '', iconClassName = 'w-6 h-6' }) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`bg-zinc-100 text-zinc-300 flex items-center justify-center ${className}`}
      >
        <Utensils className={iconClassName} />
      </div>
    );
  }

  return <img src={src} alt={alt} loading="lazy" onError={() => setFailed(true)} className={className} />;
}

export default FoodImage;
