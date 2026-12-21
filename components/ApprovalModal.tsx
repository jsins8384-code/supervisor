'use client';

import { motion, AnimatePresence } from 'motion/react';
import { ShieldAlert, MessageSquareWarning, Check, X } from 'lucide-react';
import type { RiskAssessment } from '@/lib/safety';

export interface PendingApproval {
  id: string;
  toolName: string;
  args: Record<string, unknown>;
  assessment: RiskAssessment;
  screenCoords?: { x: number; y: number };
  thumbnailDataUrl?: string;
}

interface ApprovalModalProps {
  pending: PendingApproval | null;
  onApprove: () => void;
  onReject: () => void;
}

export function ApprovalModal({ pending, onApprove, onReject }: ApprovalModalProps) {
  return (
    <AnimatePresence>
      {pending && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="approval-modal-title"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="w-full max-w-xl overflow-hidden rounded-xl border border-amber-500/40 bg-[#13161c] shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4 border-b border-white/[0.08] px-6 py-4">
              <div className="flex items-start gap-3">
                <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400">
                  {pending.assessment.category === 'chat_message' ? (
                    <MessageSquareWarning className="h-5 w-5" aria-hidden="true" />
                  ) : (
                    <ShieldAlert className="h-5 w-5" aria-hidden="true" />
                  )}
                </div>
                <div>
                  <h2 id="approval-modal-title" className="text-base font-semibold text-white">
                    {pending.assessment.category === 'chat_message'
                      ? 'Confirm message before sending'
                      : pending.assessment.category === 'destructive'
                        ? 'Risky action requires approval'
                        : 'Confirm action'}
                  </h2>
                  <p className="mt-0.5 text-sm text-slate-400">
                    Tool: <span className="font-mono text-slate-200">{pending.toolName}</span>
                    {pending.assessment.matchedKeywords.length > 0 && (
                      <>
                        {' · '}Triggered by{' '}
                        <span className="text-amber-300">
                          {pending.assessment.matchedKeywords.join(', ')}
                        </span>
                      </>
                    )}
                  </p>
                </div>
              </div>
            </div>

            <div className="space-y-4 px-6 py-5">
              {pending.assessment.reasons.length > 0 && (
                <p className="text-sm leading-relaxed text-amber-200/90">
                  {pending.assessment.reasons[0]}
                </p>
              )}

              {typeof pending.args.reason === 'string' && pending.args.reason.trim() && (
                <div className="space-y-1">
                  <div className="text-xs font-medium text-slate-400">Operator reason</div>
                  <p className="text-sm text-slate-200">{pending.args.reason}</p>
                </div>
              )}

              {typeof pending.args.text === 'string' && (
                <div className="space-y-1">
                  <div className="text-xs font-medium text-slate-400">Exact text to type</div>
                  <pre className="max-h-36 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-white/[0.08] bg-[#0c0e12] px-3 py-2.5 font-mono text-sm text-white">
                    {pending.args.text}
                  </pre>
                </div>
              )}

              <div className="space-y-1">
                <div className="text-xs font-medium text-slate-400">Arguments</div>
                <pre className="max-h-32 overflow-auto rounded-lg border border-white/[0.08] bg-[#0c0e12] px-3 py-2 font-mono text-xs text-slate-300 tabular-nums">
                  {JSON.stringify(pending.args, null, 2)}
                </pre>
              </div>

              {pending.screenCoords && (
                <p className="font-mono text-xs text-slate-400 tabular-nums">
                  Mapped screen coordinate: ({pending.screenCoords.x}, {pending.screenCoords.y})
                </p>
              )}

              {pending.thumbnailDataUrl && (
                <div className="overflow-hidden rounded-lg border border-white/[0.08] bg-black">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={pending.thumbnailDataUrl}
                    alt="Current shared screen frame before action"
                    className="max-h-40 w-full object-contain"
                  />
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-white/[0.08] bg-[#0f1217] px-6 py-3.5">
              <span className="text-xs text-slate-500">Press Esc to trigger Kill switch</span>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={onReject}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-white/[0.12] bg-[#1b1f27] px-4 py-2 text-sm font-medium text-slate-200 transition-colors hover:bg-[#252a34] whitespace-nowrap shrink-0"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                  Reject
                </button>
                <button
                  type="button"
                  onClick={onApprove}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-amber-500 whitespace-nowrap shrink-0"
                >
                  <Check className="h-4 w-4" aria-hidden="true" />
                  Approve
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
