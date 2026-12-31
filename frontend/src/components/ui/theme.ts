/**
 * One look for every page, the tip reporting system's staff area: blue (moa-green, see index.css) is the only
 * action color; other colors only describe status. Pages are told apart by their icon and title, not by button
 * colors.
 */

/** Buttons */
export const btn = {
  /** Main action of a page, e.g. "Register goods received", "Issue asset" */
  primary:
    'inline-flex items-center justify-center gap-2 h-10 px-4 border border-moa-green bg-moa-green hover:border-moa-green-hover hover:bg-moa-green-hover active:border-moa-green-deep active:bg-moa-green-deep disabled:opacity-60 disabled:cursor-not-allowed text-white font-semibold text-base whitespace-nowrap rounded-[3px] transition-colors cursor-pointer shrink-0 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
  /** Second action next to the main one, e.g. "Return to store" beside "New transfer" */
  secondary:
    'inline-flex items-center justify-center gap-2 h-10 px-4 bg-white active:bg-ghost-active text-moa-green border border-line hover:border-moa-green disabled:opacity-60 disabled:cursor-not-allowed font-semibold text-base whitespace-nowrap rounded-[3px] transition-colors cursor-pointer shrink-0 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
  /** Small action inside a table row: Edit, Print, Return… */
  row: 'inline-flex items-center justify-center gap-1 px-2 py-1 bg-white text-ink-muted hover:text-moa-green border border-line hover:border-moa-green rounded-[3px] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap',
  /** Icon inside a row action */
  rowIcon: 'w-3.5 h-3.5 text-moa-green',
  /** Row action that isn't available right now (the reason goes in its title) */
  rowLocked:
    'inline-flex items-center justify-center gap-1 px-2 py-1 bg-surface-muted text-slate-400 border border-line-soft rounded-[3px] text-xs font-semibold cursor-not-allowed whitespace-nowrap',
  /** Active tab in a page's tab switcher */
  tabActive: 'bg-moa-green text-white',
} as const;

/** Tables */
export const table = {
  /** Header row: small labels on a light background */
  headRow: 'table-head bg-table-head border-b border-line-soft text-left text-sm font-semibold text-ink-muted',
  /** Body row */
  row: 'hover:bg-row-hover transition',
  /** Row just created or updated by the user */
  rowHighlight: 'bg-[#e8f1fc] border-l-4 border-moa-green',
  /** Item / tracking code: a quiet second line under the name */
  code: 'text-xs text-ink-muted tabular-nums',
  /** Actions column ("⋮"), pinned to the right edge so it stays visible when the table scrolls */
  actionsHead: 'sticky right-0 z-[1] bg-table-head w-12 text-right',
  actionsCell: 'sticky right-0 z-[1] bg-white w-12 text-right whitespace-nowrap shadow-[-10px_0_10px_-10px_rgba(25,33,43,0.18)]',
  /** Search box above a table */
  search:
    'w-full h-10 pl-8 pr-8 bg-white border border-field hover:border-field-hover rounded-[3px] text-base text-ink placeholder-slate-400 focus:outline-none focus:border-focus-ring focus:shadow-[inset_0_0_0_1px_var(--color-focus-ring)] transition-colors',
} as const;

/** Status colors, shared by every badge and chip: the tip reporting system's status tags */
export type StatusTone = 'inStore' | 'issued' | 'partly' | 'pending' | 'approved' | 'rejected' | 'neutral';

export const statusTone: Record<StatusTone, string> = {
  /** Units in store / available: done (green) */
  inStore: 'bg-[#cce2d8] text-[#005a30] border-transparent',
  /** Units with custodians: in progress (blue) */
  issued: 'bg-[#d2e2f1] text-[#0c2d4a] border-transparent',
  /** Some units out, the rest in store: a lighter blue */
  partly: 'bg-[#e4eef8] text-[#0c2d4a] border-transparent',
  /** Waiting for approval, a pending request, or being transferred: needs someone (yellow) */
  pending: 'bg-[#fff7bf] text-[#594d00] border-transparent',
  /** A request that was approved: done (green) */
  approved: 'bg-[#cce2d8] text-[#005a30] border-transparent',
  /** A request that was rejected (red) */
  rejected: 'bg-[#f4cdc6] text-[#2a0b06] border-transparent',
  /** Disposed or unknown */
  neutral: 'bg-surface-muted text-ink border-transparent',
};

/** Shape shared by status badges */
export const pill = 'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold border whitespace-nowrap';
