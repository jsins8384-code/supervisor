'use client';

import { motion, AnimatePresence } from 'motion/react';
import { X, Lock } from 'lucide-react';

export interface OperatorSettings {
  fps: number;
  maxActions: number;
  confirmEveryAction: boolean;
  targetAppName: string;
  model: string;
}

interface SettingsModalProps {
  open: boolean;
  settings: OperatorSettings;
  onChange: (next: OperatorSettings) => void;
  onClose: () => void;
}

export function SettingsModal({ open, settings, onChange, onClose }: SettingsModalProps) {
  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="settings-modal-title"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 6 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="w-full max-w-lg rounded-xl border border-white/[0.1] bg-[#13161c] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/[0.08] px-6 py-4">
              <h2 id="settings-modal-title" className="text-base font-semibold text-white">
                Capture & safety settings
              </h2>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close settings"
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-white"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-5 px-6 py-5">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="block space-y-1.5">
                  <span className="text-sm font-medium text-slate-200">Frame rate (fps)</span>
                  <input
                    type="number"
                    min={0.2}
                    max={5}
                    step={0.1}
                    value={settings.fps}
                    onChange={(e) =>
                      onChange({
                        ...settings,
                        fps: Math.max(0.2, Math.min(5, Number(e.target.value) || 1)),
                      })
                    }
                    className="w-full rounded-lg border border-white/[0.1] bg-[#0c0e12] px-3 py-2 font-mono text-sm text-white tabular-nums focus:border-blue-500 focus:outline-none"
                  />
                  <span className="block text-xs text-slate-500">Default 1 fps · long edge 1280 · q 0.7</span>
                </label>

                <label className="block space-y-1.5">
                  <span className="text-sm font-medium text-slate-200">Max actions per objective</span>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    step={1}
                    value={settings.maxActions}
                    onChange={(e) =>
                      onChange({
                        ...settings,
                        maxActions: Math.max(1, Math.min(500, Math.round(Number(e.target.value) || 50))),
                      })
                    }
                    className="w-full rounded-lg border border-white/[0.1] bg-[#0c0e12] px-3 py-2 font-mono text-sm text-white tabular-nums focus:border-blue-500 focus:outline-none"
                  />
                  <span className="block text-xs text-slate-500">Stops automatically at limit</span>
                </label>
              </div>

              <label className="block space-y-1.5">
                <span className="text-sm font-medium text-slate-200">
                  Shared window app name (optional)
                </span>
                <input
                  type="text"
                  placeholder="e.g. Visual Studio Code, Terminal, Slack"
                  value={settings.targetAppName}
                  onChange={(e) => onChange({ ...settings, targetAppName: e.target.value })}
                  className="w-full rounded-lg border border-white/[0.1] bg-[#0c0e12] px-3 py-2 text-sm text-white placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                />
                <span className="block text-xs text-slate-500">
                  Used with <span className="font-mono">get_window_bounds</span> when sharing a single window so coordinates map accurately.
                </span>
              </label>

              <div className="space-y-3 border-t border-white/[0.08] pt-4">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-medium text-slate-200">Confirm before every action</div>
                    <p className="text-xs text-slate-500">
                      Pause every mouse click, scroll, and keystroke for manual approval.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={settings.confirmEveryAction}
                    aria-label="Confirm before every action"
                    onClick={() =>
                      onChange({
                        ...settings,
                        confirmEveryAction: !settings.confirmEveryAction,
                      })
                    }
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                      settings.confirmEveryAction ? 'bg-blue-600' : 'bg-white/[0.14]'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                        settings.confirmEveryAction ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-1.5 text-sm font-medium text-slate-200">
                      Risky-action confirmation
                      <Lock className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                    </div>
                    <p className="text-xs text-slate-500">
                      Always active. Blocks passwords, cards, and 2FA; gates destructive keywords and chat messages.
                    </p>
                  </div>
                  <span className="font-mono text-xs font-medium text-emerald-400 whitespace-nowrap shrink-0">
                    Always on
                  </span>
                </div>
              </div>

              <div className="border-t border-white/[0.08] pt-4">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>Live model</span>
                  <span className="font-mono text-slate-200">{settings.model}</span>
                </div>
                <div className="mt-1.5 flex items-center justify-between text-xs text-slate-400">
                  <span>Session voice · Thinking · Media</span>
                  <span className="font-mono text-slate-300">Mako · LOW · MEDIUM</span>
                </div>
              </div>
            </div>

            <div className="flex justify-end border-t border-white/[0.08] px-6 py-3.5">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] rounded-lg bg-blue-600 px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-500"
              >
                Done
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
