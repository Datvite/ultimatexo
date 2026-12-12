'use client';

import { Eye, EyeOff, RotateCcw, Sparkles } from 'lucide-react';
import { CoachInsight, MoveClassification } from '@/engine/types';
import { cn } from '@/lib/utils';
import { CoachAvatar } from './BotAvatar';
import { ClassificationPill } from './ClassificationBadge';

const MOTIF_LABELS: Record<string, string> = {
  MACRO_WIN_FOUND: 'Macro Win',
  MACRO_WIN_MISSED: 'Missed Win',
  FORCED_MATE_SEQUENCE: 'Forced Sequence',
  FREE_MOVE_GIFT: 'Free-Move Gift',
  SMART_FREE_MOVE_SACRIFICE: 'Tactical Sacrifice',
  LOCAL_BOARD_CAPTURE: 'Board Capture',
  LOCAL_THREAT_IGNORED: 'Threat Ignored',
  MACRO_FORK_CREATED: 'Macro Fork',
  LOCAL_FORK_CREATED: 'Local Fork',
  CENTER_DOMINANCE: 'Center Control',
  SAFE_ROUTING: 'Safe Routing',
  DANGEROUS_ROUTING: 'Dangerous Routing',
  OPENING_THEORY: 'Opening Theory',
  ONLY_DEFENSE: 'Only Move',
  MISSED_PUNISHMENT: 'Missed Punishment',
};

export function CoachPanel({
  insight,
  classification,
  showFollowUp,
  onToggleFollowUp,
  onRetryMistake,
  canRetry = false,
  retryActive = false,
  className,
}: {
  insight: CoachInsight | null;
  classification?: MoveClassification | null;
  showFollowUp?: boolean;
  onToggleFollowUp?: () => void;
  onRetryMistake?: () => void;
  canRetry?: boolean;
  retryActive?: boolean;
  className?: string;
}) {
  if (!insight) {
    return (
      <div
        className={cn(
          'rounded-xl bg-[var(--bg-panel)] border border-white/10 p-4 flex items-center gap-3',
          className
        )}
      >
        <CoachAvatar size={46} />
        <div>
          <div className="text-sm font-bold text-white flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-[var(--accent-green)]" />
            <span>Virtual Coach Ready</span>
          </div>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Step through any move or run Game Review to get tactical insights and follow-up lines.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        'rounded-xl bg-[var(--bg-panel)] border border-white/10 p-4 shadow-lg',
        className
      )}
    >
      <div className="flex items-start gap-3">
        <CoachAvatar size={46} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--accent-green)]">
              Coach Commentary
            </span>
            {classification && <ClassificationPill classification={classification} />}
          </div>

          <h3 className="text-sm sm:text-base font-bold text-white mt-1 leading-snug">
            {insight.headline}
          </h3>
          <p className="text-xs sm:text-sm text-[var(--text-secondary)] mt-1 leading-relaxed">
            {insight.message}
          </p>

          {insight.motifs.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mt-2.5">
              {insight.motifs.map((m) => (
                <span
                  key={m}
                  className="px-2 py-0.5 rounded bg-[var(--bg-sidebar)] border border-white/8 text-[10px] font-semibold text-[var(--text-secondary)]"
                >
                  {MOTIF_LABELS[m] ?? m}
                </span>
              ))}
            </div>
          )}

          {(insight.followUpPv.length > 0 || canRetry) && (
            <div className="flex flex-wrap items-center gap-2 mt-3 pt-2.5 border-t border-white/8">
              {insight.followUpPv.length > 0 && onToggleFollowUp && (
                <button
                  type="button"
                  onClick={onToggleFollowUp}
                  className={cn(
                    'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors',
                    showFollowUp
                      ? 'bg-[#5c8bb0] text-white'
                      : 'bg-[var(--bg-panel-elevated)] hover:bg-[var(--bg-panel-hover)] text-white'
                  )}
                >
                  {showFollowUp ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  <span>{showFollowUp ? 'Hide Follow-Up' : 'Show Follow-Up'}</span>
                </button>
              )}

              {canRetry && onRetryMistake && (
                <button
                  type="button"
                  onClick={onRetryMistake}
                  className={cn(
                    'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors',
                    retryActive
                      ? 'bg-[#f5b642] text-black'
                      : 'bg-[var(--accent-green)] hover:bg-[var(--accent-green-hover)] text-white'
                  )}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{retryActive ? 'Cancel Retry' : 'Retry Mistake'}</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
