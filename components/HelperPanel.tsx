'use client';

import { useState } from 'react';
import { Copy, Check, Plug, Unplug, Maximize2 } from 'lucide-react';
import type { HelperStatus } from '@/lib/helperClient';
import type { WindowBounds } from '@/lib/safety';

interface HelperPanelProps {
  url: string;
  token: string;
  status: HelperStatus;
  statusMessage?: string;
  screenBounds: WindowBounds | null;
  onUrlChange: (url: string) => void;
  onTokenChange: (token: string) => void;
  onConnect: () => void;
  onDisconnect: () => void;
  onRefreshScreenSize: () => void;
}

export function HelperPanel({
  url,
  token,
  status,
  statusMessage,
  screenBounds,
  onUrlChange,
  onTokenChange,
  onConnect,
  onDisconnect,
  onRefreshScreenSize,
}: HelperPanelProps) {
  const [copied, setCopied] = useState(false);

  const installCommand = 'cd local-helper && npm i && npm start';

  const copyCommand = async () => {
    try {
      await navigator.clipboard.writeText(installCommand);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="grid grid-cols-1 gap-6 p-5 lg:grid-cols-2">
      <div className="space-y-4">
        <div className="space-y-1">
          <h3 className="text-sm font-semibold text-white">Local macOS helper connection</h3>
          <p className="text-xs leading-relaxed text-slate-400">
            Start the Node helper on your Mac so approved clicks and keystrokes can control windows outside this browser tab.
          </p>
        </div>

        <div className="space-y-3">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-300">WebSocket endpoint</span>
            <input
              type="text"
              value={url}
              onChange={(e) => onUrlChange(e.target.value)}
              placeholder="ws://127.0.0.1:8765"
              className="w-full rounded-lg border border-white/[0.1] bg-[#0c0e12] px-3 py-2 font-mono text-xs text-white focus:border-blue-500 focus:outline-none"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-300">Pairing token</span>
            <input
              type="password"
              value={token}
              onChange={(e) => onTokenChange(e.target.value)}
              placeholder="Paste the random token printed by npm start"
              className="w-full rounded-lg border border-white/[0.1] bg-[#0c0e12] px-3 py-2 font-mono text-xs text-white placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {status === 'connected' ? (
            <>
              <button
                type="button"
                onClick={onDisconnect}
                className="inline-flex min-h-[38px] items-center gap-2 rounded-lg border border-white/[0.12] bg-[#1b1f27] px-4 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-[#252a34] whitespace-nowrap shrink-0"
              >
                <Unplug className="h-3.5 w-3.5" aria-hidden="true" />
                Disconnect
              </button>
              <button
                type="button"
                onClick={onRefreshScreenSize}
                className="inline-flex min-h-[38px] items-center gap-2 rounded-lg border border-white/[0.1] bg-[#0c0e12] px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-white/[0.06] whitespace-nowrap shrink-0"
              >
                <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                Check screen size
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onConnect}
              disabled={status === 'connecting'}
              className="inline-flex min-h-[38px] items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-500 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <Plug className="h-3.5 w-3.5" aria-hidden="true" />
              {status === 'connecting' ? 'Connecting...' : 'Connect helper'}
            </button>
          )}
        </div>

        {(statusMessage || screenBounds) && (
          <div className="space-y-1 text-xs">
            {statusMessage && (
              <p className={status === 'error' ? 'text-red-400' : 'text-slate-400'}>{statusMessage}</p>
            )}
            {screenBounds && (
              <p className="font-mono text-slate-300 tabular-nums">
                Detected bounds: {screenBounds.w}×{screenBounds.h} at ({screenBounds.x}, {screenBounds.y}) · scale {screenBounds.scaleFactor ?? 1}x
              </p>
            )}
          </div>
        )}
      </div>

      <div className="space-y-4 border-t border-white/[0.08] pt-5 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
        <div className="space-y-1">
          <h3 className="text-sm font-semibold text-white">macOS setup checklist</h3>
          <p className="text-xs text-slate-400">Run in the project folder on your Mac:</p>
        </div>

        <div className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.08] bg-[#0c0e12] px-3 py-2">
          <code className="truncate font-mono text-xs text-slate-200">{installCommand}</code>
          <button
            type="button"
            onClick={copyCommand}
            aria-label="Copy local helper start command"
            className="inline-flex shrink-0 items-center gap-1 rounded px-2 py-1 text-xs text-slate-400 hover:bg-white/[0.06] hover:text-white"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>

        <ol className="space-y-2 text-xs leading-relaxed text-slate-400">
          <li>
            <span className="font-medium text-slate-200">1. Accessibility permission:</span>{' '}
            System Settings &rarr; Privacy &amp; Security &rarr; Accessibility &rarr; enable your terminal app.
          </li>
          <li>
            <span className="font-medium text-slate-200">2. Screen Recording permission:</span>{' '}
            System Settings &rarr; Privacy &amp; Security &rarr; Screen Recording &rarr; enable your terminal app and browser.
          </li>
          <li>
            <span className="font-medium text-slate-200">3. Token pairing:</span>{' '}
            Paste the hex token printed on startup. It is held only in memory and checked with localhost-only restrictions.
          </li>
        </ol>
      </div>
    </div>
  );
}
