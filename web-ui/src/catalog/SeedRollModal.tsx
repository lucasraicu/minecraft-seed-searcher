import { useState, useEffect } from 'react';
import type { CatalogCandidate } from './types';
import { featureLabel, getFeatureIcon } from './constants';

export interface SeedRollModalProps {
  isOpen: boolean;
  onClose: () => void;
  candidates: CatalogCandidate[];
  onInspect: (candidate: CatalogCandidate) => void;
  tier: 'owner' | 'free' | 'plus';
  onUpgradeToPlus?: () => void;
}

const MAX_FREE_ROLLS_PER_DAY = 5;

export function SeedRollModal({
  isOpen,
  onClose,
  candidates,
  onInspect,
  tier,
  onUpgradeToPlus,
}: SeedRollModalProps) {
  const [selectedCandidate, setSelectedCandidate] = useState<CatalogCandidate | null>(null);
  const [isRolling, setIsRolling] = useState(false);
  const [copied, setCopied] = useState(false);
  const [dailyRollCount, setDailyRollCount] = useState<number>(() => {
    const today = new Date().toISOString().slice(0, 10);
    const storedDate = localStorage.getItem('catalog_roll_date');
    const storedCount = Number(localStorage.getItem('catalog_roll_count') || '0');
    return storedDate === today ? storedCount : 0;
  });

  const doRoll = () => {
    if (tier === 'free' && dailyRollCount >= MAX_FREE_ROLLS_PER_DAY) {
      return;
    }
    if (candidates.length === 0) return;

    setIsRolling(true);
    if (tier === 'free') {
      const today = new Date().toISOString().slice(0, 10);
      const newCount = dailyRollCount + 1;
      localStorage.setItem('catalog_roll_date', today);
      localStorage.setItem('catalog_roll_count', String(newCount));
      setDailyRollCount(newCount);
    }

    // Brief rolling excitement delay
    setTimeout(() => {
      const randomIndex = Math.floor(Math.random() * candidates.length);
      setSelectedCandidate(candidates[randomIndex]);
      setIsRolling(false);
    }, 450);
  };

  useEffect(() => {
    if (!isOpen) return;
    if (candidates.length > 0 && !selectedCandidate) {
      const randomIndex = Math.floor(Math.random() * candidates.length);
      setSelectedCandidate(candidates[randomIndex]);
    }
  }, [isOpen, candidates, selectedCandidate]);

  if (!isOpen) return null;

  const isFreeLimitReached = tier === 'free' && dailyRollCount >= MAX_FREE_ROLLS_PER_DAY;

  const handleCopySeed = async () => {
    if (!selectedCandidate) return;
    try {
      await navigator.clipboard.writeText(selectedCandidate.seed);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="roll-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-150"
    >
      <div className="relative w-full max-w-lg bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 bg-slate-950 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="text-2xl">🎲</span>
            <div>
              <h3 id="roll-modal-title" className="text-base font-bold text-white">
                Roll a Seed
              </h3>
              <p className="text-xs text-slate-400">
                Randomized discovery matching your active criteria.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {tier === 'free' ? (
              <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-950/80 text-amber-300 border border-amber-800/60">
                {Math.max(0, MAX_FREE_ROLLS_PER_DAY - dailyRollCount)} rolls left today
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-950 text-emerald-400 border border-emerald-800/80">
                {tier === 'owner' ? 'Owner Full Access' : 'Plus Unlimited'}
              </span>
            )}

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors"
              aria-label="Close roll modal"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-6 space-y-5">
          {isFreeLimitReached ? (
            <div className="p-5 bg-amber-950/30 border border-amber-800/60 rounded-xl text-center space-y-3">
              <span className="text-3xl block">⏳</span>
              <h4 className="text-base font-bold text-amber-200">
                Daily Free Rolls Limit Reached (5/5)
              </h4>
              <p className="text-xs text-slate-300 max-w-sm mx-auto leading-relaxed">
                Free accounts can roll up to 5 seeds per day. Upgrade to Plus Access for unlimited rolls, 50 results per query, and complete coordinate exports.
              </p>
              {onUpgradeToPlus && (
                <button
                  type="button"
                  onClick={() => {
                    onUpgradeToPlus();
                  }}
                  className="px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-md transition-all inline-block"
                >
                  Upgrade to Plus Access ($4.99/mo)
                </button>
              )}
            </div>
          ) : candidates.length === 0 ? (
            <div className="p-6 bg-slate-950 rounded-xl border border-slate-800 text-center space-y-2">
              <span className="text-3xl block">🔍</span>
              <p className="text-sm font-semibold text-slate-300">No matching seeds in current results</p>
              <p className="text-xs text-slate-400">
                Adjust your active filters or select a preset to generate a pool of candidates to roll from.
              </p>
            </div>
          ) : isRolling ? (
            <div className="py-12 text-center space-y-4">
              <div className="w-16 h-16 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin mx-auto" />
              <div className="text-sm font-semibold text-emerald-400 animate-pulse">
                Rolling seeds across saved worlds…
              </div>
            </div>
          ) : selectedCandidate ? (
            <div className="space-y-4 animate-in zoom-in-95 duration-150">
              {/* Rolled Seed Card */}
              <div className="p-4 bg-slate-950 rounded-xl border border-emerald-500/40 shadow-inner space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                    Rolled Candidate
                  </span>
                  <span className="text-xs font-semibold px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                    Score: {Math.round(selectedCandidate.score)}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-3 bg-slate-900 p-2.5 rounded-lg border border-slate-800">
                  <span className="font-mono text-sm sm:text-base font-bold text-white tracking-wide select-all break-all">
                    {selectedCandidate.seed}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopySeed}
                    className="px-3 py-1.5 rounded text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white shrink-0 transition-colors shadow-sm"
                  >
                    {copied ? '✓ Copied' : 'Copy'}
                  </button>
                </div>

                {/* Highlights */}
                {selectedCandidate.contributions && selectedCandidate.contributions.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <span className="text-[11px] text-slate-400 font-medium">Verified Features:</span>
                    <div className="flex flex-wrap gap-1.5">
                      {selectedCandidate.contributions.slice(0, 6).map((c, idx) => (
                        <span
                          key={idx}
                          className="px-2 py-0.5 rounded-md text-[11px] bg-slate-900 text-slate-200 border border-slate-700 flex items-center gap-1"
                        >
                          <span>{getFeatureIcon(c.feature || '')}</span>
                          <span>{featureLabel(c.feature || '')}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Action Buttons */}
              <div className="flex items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={doRoll}
                  className="flex-1 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-bold border border-slate-700 transition-colors flex items-center justify-center gap-2"
                >
                  <span>🎲</span>
                  <span>Roll Another Seed</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onInspect(selectedCandidate);
                  }}
                  className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-md transition-colors flex items-center justify-center gap-2"
                >
                  <span>🗺️</span>
                  <span>Inspect Full Map</span>
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
