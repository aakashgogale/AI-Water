import React from 'react';

export function PromoBanner() {
  return (
    <div className="relative overflow-hidden bg-zinc-950 text-white rounded-3xl p-5 shadow-sm">
      <div className="grid grid-cols-12 items-center gap-3">
        {/* Left Text */}
        <div className="col-span-7 space-y-1.5 z-10">
          <h2 className="text-xl sm:text-2xl font-black leading-tight tracking-tight text-white">
            Good Food <br />
            Great Vibes
          </h2>
          <p className="text-[11px] text-zinc-400 font-normal">
            Fresh ingredients. Amazing taste.
          </p>

          {/* Pagination Dots: • • • */}
          <div className="flex items-center gap-1.5 pt-3">
            <span className="w-4 h-1.5 rounded-full bg-white transition-all" />
            <span className="w-1.5 h-1.5 rounded-full bg-zinc-600 transition-all" />
            <span className="w-1.5 h-1.5 rounded-full bg-zinc-600 transition-all" />
          </div>
        </div>

        {/* Right Food Visual */}
        <div className="col-span-5 flex justify-end">
          <div className="relative w-28 h-24 sm:w-32 sm:h-28">
            <img
              src="https://images.unsplash.com/photo-1568901346375-23c9450c58cd?w=400&auto=format&fit=crop&q=80"
              alt="Promo Burger"
              className="w-full h-full object-cover rounded-2xl transform rotate-3 hover:scale-105 transition-transform duration-300"
            />
          </div>
        </div>
      </div>
    </div>
  );
}

export default PromoBanner;

