import React from 'react';
import { DIETARY_PREFERENCES } from '@/shared/constants';
import { useUserSession } from '../context/UserSessionContext';
import { cn } from '@/shared/utils/helpers';
import { Check } from 'lucide-react';
import {
  VegIcon,
  EgglessIcon,
  JainIcon,
  VeganIcon,
  NoNutsIcon,
  NoDairyIcon,
  NoGlutenIcon,
} from '@/shared/assets/icons';

function renderPreferenceIcon(type) {
  switch (type) {
    case 'veg':
      return <VegIcon className="w-3.5 h-3.5 shrink-0" />;
    case 'eggless':
      return <EgglessIcon className="w-3.5 h-3.5 shrink-0" />;
    case 'jain':
      return <JainIcon className="w-3.5 h-3.5 shrink-0" />;
    case 'vegan':
      return <VeganIcon className="w-3.5 h-3.5 shrink-0" />;
    case 'no_nuts':
      return <NoNutsIcon className="w-3.5 h-3.5 shrink-0 text-red-500" />;
    case 'no_dairy':
      return <NoDairyIcon className="w-3.5 h-3.5 shrink-0" />;
    case 'no_gluten':
      return <NoGlutenIcon className="w-3.5 h-3.5 shrink-0" />;
    default:
      return null;
  }
}

export function DietaryPreferences({ showHeading = true, exclude = [] }) {
  const { session, toggleDietaryPreference } = useUserSession();
  const selectedPrefs = session.dietaryPreferences || [];

  return (
    <div className="space-y-2">
      {showHeading && (
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-zinc-800 tracking-tight">Any food preferences?</span>
          <span className="text-[11px] text-zinc-400">Optional</span>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {DIETARY_PREFERENCES.filter((pref) => !exclude.includes(pref.id)).map((pref) => {
          const isSelected = selectedPrefs.includes(pref.id);
          return (
            <button
              key={pref.id}
              type="button"
              aria-pressed={isSelected}
              onClick={() => toggleDietaryPreference(pref.id)}
              className={cn(
                'inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-xs transition-colors duration-150 cursor-pointer select-none',
                isSelected
                  ? 'border-zinc-900 bg-zinc-900 text-white font-semibold'
                  : 'border-zinc-200 bg-white text-zinc-700 font-medium hover:border-zinc-400'
              )}
            >
              {isSelected ? <Check className="w-3.5 h-3.5 stroke-[2.6] shrink-0" /> : renderPreferenceIcon(pref.iconType)}
              <span>{pref.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default DietaryPreferences;
