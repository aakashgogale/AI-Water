import React from 'react';
import { cn } from '@/shared/utils/helpers';
import { TRACK_STEPS, describeOrder, formatClock } from '../lib/orderProgress';

const DOT = {
  amber: 'bg-amber-500',
  orange: 'bg-orange-500',
  green: 'bg-emerald-500',
  red: 'bg-rose-500',
};

/** Step-by-step timeline for one order on Your Orders: each stage with the time it happened. */
export function OrderProgress({ order, now }) {
  const view = describeOrder(order, now);
  if (['cancelled', 'expired'].includes(view.status)) return null;
  const dot = DOT[view.tone] ?? DOT.amber;

  return (
    <div className="rounded-xl bg-zinc-50 p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0" role="status" aria-live="polite">
          <p className="text-[13px] font-bold text-zinc-900">{view.title}</p>
          <p className="mt-0.5 text-[11px] font-medium text-zinc-500">{view.detail}</p>
        </div>
        {view.eta != null && (
          <div className="shrink-0 rounded-lg bg-white px-2 py-1 text-center ring-1 ring-zinc-200">
            <span className="block text-base font-extrabold leading-none tabular-nums text-zinc-950">{view.eta}</span>
            <span className="block text-[9px] font-bold uppercase tracking-wider text-zinc-400">min</span>
          </div>
        )}
      </div>

      <ol className="mt-3 grid grid-cols-4">
        {TRACK_STEPS.map((s, i) => {
          const done = i < view.step || (i === view.step && ['served', 'completed'].includes(view.status));
          const current = i === view.step && !done;
          const time = view.stepTimes[s.key];
          return (
            <li key={s.key} className="relative flex flex-col items-center text-center">
              {/* connector to the previous step */}
              {i > 0 && (
                <span
                  aria-hidden="true"
                  className={cn('absolute top-[7px] right-1/2 h-0.5 w-full', i <= view.step ? dot : 'bg-zinc-200')}
                />
              )}
              <span
                className={cn(
                  'relative z-10 flex h-4 w-4 items-center justify-center rounded-full ring-4 ring-zinc-50',
                  done ? dot : current ? 'bg-white' : 'bg-zinc-200',
                )}
              >
                {current && (
                  <>
                    <span className={cn('absolute inset-0 rounded-full opacity-40 motion-safe:animate-ping', dot)} />
                    <span className={cn('h-2 w-2 rounded-full', dot)} />
                  </>
                )}
              </span>
              <span className={cn('mt-1.5 text-[10px] font-bold', i <= view.step ? 'text-zinc-900' : 'text-zinc-400')}>{s.label}</span>
              <span className="text-[10px] tabular-nums text-zinc-400">{time ? formatClock(time) : '—'}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export default OrderProgress;
