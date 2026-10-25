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

export function DietaryPreferences() {
  const { session, toggleDietaryPreference } = useUserSession();
  const selectedPrefs = session.dietaryPreferences || [];

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <label className="text-xs font-semibold text-zinc-800 tracking-tight">
          Any food preferences?
        </label>
        <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
          Optional
        </span>
      </div>

      <div className="flex flex-wrap gap-2 pt-0.5">
        {DIETARY_PREFERENCES.map((pref) => {
          const isSelected = selectedPrefs.includes(pref.id);
          return (
            <button
              key={pref.id}
              type="button"
              onClick={() => toggleDietaryPreference(pref.id)}
              className={cn(
                'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-all duration-150 border cursor-pointer select-none',
                isSelected
                  ? 'bg-zinc-950 text-white border-zinc-950 shadow-xs'
                  : 'bg-white text-zinc-700 border-zinc-200/90 hover:border-zinc-300 hover:bg-zinc-50'
              )}
            >
              {isSelected ? (
                <Check className="w-3.5 h-3.5 stroke-[2.8] text-white shrink-0" />
              ) : (
                renderPreferenceIcon(pref.iconType)
              )}
              <span>{pref.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default DietaryPreferences;
