'use client';

import { useState } from 'react';
import { Save, Trash2, RefreshCw } from 'lucide-react';
import type { PromptPreset } from '@/lib/presets';

interface PresetPanelProps {
  presets: PromptPreset[];
  activePresetId: string;
  draftPrompt: string;
  appliedPrompt: string;
  onSelectPreset: (preset: PromptPreset) => void;
  onDraftChange: (text: string) => void;
  onApplyPrompt: () => void;
  onSaveNewPreset: (name: string) => void;
  onDeletePreset: (id: string) => void;
  isLiveConnected: boolean;
  cloudSyncEnabled: boolean;
}

export function PresetPanel({
  presets,
  activePresetId,
  draftPrompt,
  appliedPrompt,
  onSelectPreset,
  onDraftChange,
  onApplyPrompt,
  onSaveNewPreset,
  onDeletePreset,
  isLiveConnected,
  cloudSyncEnabled,
}: PresetPanelProps) {
  const [savingNew, setSavingNew] = useState(false);
  const [newName, setNewName] = useState('');

  const activePreset = presets.find((p) => p.id === activePresetId);
  const isDirty = draftPrompt !== appliedPrompt;

  const handleSaveSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    onSaveNewPreset(trimmed);
    setNewName('');
    setSavingNew(false);
  };

  return (
    <div className="flex flex-col space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-white">System prompt</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Sent as <span className="font-mono">systemInstruction</span>
            {cloudSyncEnabled ? ' · synced' : ' · saved locally'}
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setSavingNew((v) => !v)}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-white/[0.1] bg-[#1b1f27] px-2.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-[#252a34] whitespace-nowrap shrink-0"
          >
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            Save preset
          </button>
          {activePreset && !activePreset.builtIn && (
            <button
              type="button"
              onClick={() => onDeletePreset(activePreset.id)}
              aria-label={`Delete preset '${activePreset.name}'`}
              className="inline-flex min-h-[34px] items-center justify-center rounded-md border border-white/[0.08] px-2 py-1.5 text-xs text-slate-400 transition-colors hover:bg-red-500/10 hover:text-red-400 whitespace-nowrap shrink-0"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Preset selector tabs */}
      <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#0c0e12] p-1" role="tablist" aria-label="System prompt presets">
        {presets.map((preset) => {
          const selected = preset.id === activePresetId;
          return (
            <button
              key={preset.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => onSelectPreset(preset)}
              className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                selected
                  ? 'bg-[#1f2530] text-white shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {preset.name}
            </button>
          );
        })}
      </div>

      {savingNew && (
        <form onSubmit={handleSaveSubmit} className="flex items-center gap-2">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            maxLength={80}
            placeholder="Preset name..."
            aria-label="New preset name"
            className="flex-1 rounded-lg border border-white/[0.12] bg-[#0c0e12] px-3 py-1.5 text-xs text-white placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!newName.trim()}
            className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            Save
          </button>
          <button
            type="button"
            onClick={() => {
              setSavingNew(false);
              setNewName('');
            }}
            className="rounded-lg px-2.5 py-1.5 text-xs text-slate-400 hover:text-white whitespace-nowrap shrink-0"
          >
            Cancel
          </button>
        </form>
      )}

      <div className="space-y-2">
        <label htmlFor="system-prompt-editor" className="sr-only">
          System prompt text
        </label>
        <textarea
          id="system-prompt-editor"
          value={draftPrompt}
          onChange={(e) => onDraftChange(e.target.value)}
          rows={13}
          maxLength={8000}
          className="w-full resize-y rounded-lg border border-white/[0.08] bg-[#0c0e12] p-3.5 font-mono text-xs leading-relaxed text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
        />

        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-slate-500 tabular-nums">
            {isDirty ? (
              <span className="text-amber-400">Unapplied edits</span>
            ) : (
              <span>Applied</span>
            )}
            {' · '}
            {draftPrompt.length}/8000
          </span>

          <button
            type="button"
            onClick={onApplyPrompt}
            disabled={!draftPrompt.trim()}
            className={`inline-flex min-h-[38px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              isDirty
                ? 'bg-blue-600 text-white hover:bg-blue-500'
                : 'border border-white/[0.1] bg-[#1b1f27] text-slate-200 hover:bg-[#252a34]'
            } disabled:opacity-40`}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            {isLiveConnected ? 'Apply & reconnect' : 'Apply'}
          </button>
        </div>
      </div>
    </div>
  );
}
