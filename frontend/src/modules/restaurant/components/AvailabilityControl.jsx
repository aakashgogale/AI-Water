import * as React from 'react';
import { cn } from '@/shared/lib/cn';
import { Toggle } from './ui';

/**
 * In stock / sold out for one dish. The switch is open-ended (off until someone turns it back on); "Out today"
 * switches it off for the rest of the day only, and it comes back on by itself tomorrow morning.
 * `save` is useSaveMenuItem().
 */
export function AvailabilityControl({ item, save, showLabel = true, className }) {
  const available = item.is_available !== false;
  const todayOnly = !available && Boolean(item.available_again_on);
  const busy = save.isPending && save.variables?.id === item.id;
  return (
    <div className={cn('flex items-center gap-2', className)}>
      <Toggle
        size="sm"
        label={available ? `Mark ${item.name} sold out` : `Mark ${item.name} available`}
        checked={available}
        disabled={busy}
        onChange={(v) => save.mutate({ id: item.id, data: { is_available: v } })}
      />
      {showLabel && (
        <span
          className={cn('whitespace-nowrap text-xs', available ? 'text-text-muted' : 'text-tone-amber-fg')}
          title={todayOnly ? 'Back on the menu by itself tomorrow' : undefined}
        >
          {available ? 'In stock' : todayOnly ? 'Sold out today' : 'Sold out'}
        </span>
      )}
      {available && (
        <button
          type="button"
          disabled={busy}
          onClick={() => save.mutate({ id: item.id, data: { sold_out_today: true } })}
          title="Sold out for the rest of today; back on by itself tomorrow"
          className="whitespace-nowrap rounded px-1 text-xs font-medium text-text-subtle hover:text-text hover:underline underline-offset-2 disabled:opacity-50 cursor-pointer"
        >
          Out today
        </button>
      )}
    </div>
  );
}

export default AvailabilityControl;
