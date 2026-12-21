'use client';

import { useState, useMemo } from 'react';
import { Download, Trash2, Search, X } from 'lucide-react';
import type { ActionLogEntry } from '@/lib/tools';

interface ActionLogPanelProps {
  entries: ActionLogEntry[];
  onExportJson: () => void;
  onClear: () => void;
}

function formatTime(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch {
    return iso;
  }
}

export function ActionLogPanel({ entries, onExportJson, onClear }: ActionLogPanelProps) {
  const [filter, setFilter] = useState('');
  const [zoomThumb, setZoomThumb] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(
      (entry) =>
        entry.tool.toLowerCase().includes(q) ||
        JSON.stringify(entry.args).toLowerCase().includes(q) ||
        JSON.stringify(entry.result).toLowerCase().includes(q)
    );
  }, [entries, filter]);

  return (
    <div className="flex flex-col">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] px-4 py-2.5">
        <div className="relative min-w-[200px] flex-1 max-w-xs">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500"
            aria-hidden="true"
          />
          <input
            type="text"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter actions..."
            aria-label="Filter action log"
            className="w-full rounded-md border border-white/[0.08] bg-[#0c0e12] py-1.5 pl-8 pr-3 text-xs text-slate-200 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-2">
          <span className="font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
            {entries.length} {entries.length === 1 ? 'action' : 'actions'}
          </span>
          <button
            type="button"
            onClick={onExportJson}
            disabled={entries.length === 0}
            className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.1] bg-[#1b1f27] px-2.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-[#252a34] disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Export JSON
          </button>
          <button
            type="button"
            onClick={onClear}
            disabled={entries.length === 0}
            aria-label="Clear action log"
            className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.08] px-2.5 py-1.5 text-xs text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-slate-200 disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            Clear
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
          <p className="text-sm font-medium text-slate-300">
            {entries.length === 0 ? 'No actions recorded yet' : 'No actions match your filter'}
          </p>
          <p className="mt-1 max-w-md text-xs text-slate-500">
            {entries.length === 0
              ? 'Every mouse click, keystroke, window focus, approval decision, and screenshot thumbnail will appear here.'
              : 'Try clearing the filter box to see all recorded tool calls.'}
          </p>
        </div>
      ) : (
        <div className="max-h-[300px] overflow-auto">
          <table className="w-full min-w-[680px] border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 bg-[#13161c] text-slate-400">
              <tr className="border-b border-white/[0.08]">
                <th className="px-4 py-2 font-medium whitespace-nowrap">Time</th>
                <th className="px-3 py-2 font-medium whitespace-nowrap">Tool</th>
                <th className="px-3 py-2 font-medium">Arguments & reason</th>
                <th className="px-3 py-2 font-medium whitespace-nowrap">Result</th>
                <th className="px-4 py-2 text-right font-medium whitespace-nowrap">Frame</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {filtered.map((entry) => (
                <tr key={entry.id} className="align-top transition-colors hover:bg-white/[0.025]">
                  <td className="px-4 py-2.5 font-mono text-slate-400 tabular-nums whitespace-nowrap">
                    {formatTime(entry.timestamp)}
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    <div className="font-mono font-medium text-slate-100">{entry.tool}</div>
                    {entry.riskLevel !== 'safe' && (
                      <div
                        className={`mt-0.5 text-[11px] font-medium ${
                          entry.riskLevel === 'blocked'
                            ? 'text-red-400'
                            : entry.riskLevel === 'risky'
                              ? 'text-amber-400'
                              : 'text-blue-400'
                        }`}
                      >
                        {entry.riskLevel === 'blocked'
                          ? 'Blocked'
                          : entry.riskLevel === 'risky'
                            ? 'Risky gate'
                            : 'Manual confirm'}
                      </div>
                    )}
                  </td>
                  <td className="max-w-[360px] px-3 py-2.5">
                    {typeof entry.args.reason === 'string' && entry.args.reason.trim() && (
                      <div className="mb-1 text-slate-200">{entry.args.reason}</div>
                    )}
                    <div className="truncate font-mono text-[11px] text-slate-500">
                      {JSON.stringify(entry.args)}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    <div
                      className={`font-medium ${entry.result.ok ? 'text-emerald-400' : 'text-red-400'}`}
                    >
                      {entry.result.ok ? 'OK' : 'Rejected / Error'}
                    </div>
                    {entry.result.error && (
                      <div className="mt-0.5 max-w-[180px] truncate text-[11px] text-red-300/80">
                        {entry.result.error}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">
                    {entry.thumbnailDataUrl ? (
                      <button
                        type="button"
                        onClick={() => setZoomThumb(entry.thumbnailDataUrl || null)}
                        aria-label={`Inspect screenshot for ${entry.tool} at ${formatTime(entry.timestamp)}`}
                        className="inline-block overflow-hidden rounded border border-white/[0.12] transition-opacity hover:opacity-90"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={entry.thumbnailDataUrl}
                          alt={`Screen thumbnail for ${entry.tool}`}
                          className="h-9 w-16 object-cover"
                        />
                      </button>
                    ) : (
                      <span className="text-[11px] text-slate-600">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {zoomThumb && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-6 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Action screenshot preview"
          onClick={() => setZoomThumb(null)}
        >
          <div className="relative max-w-4xl overflow-hidden rounded-xl border border-white/[0.12] bg-[#0c0e12]">
            <button
              type="button"
              onClick={() => setZoomThumb(null)}
              aria-label="Close screenshot preview"
              className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-lg bg-black/70 text-white hover:bg-black"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={zoomThumb}
              alt="Enlarged screenshot captured during action"
              className="max-h-[80vh] w-auto object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
}
