import React, { useState } from 'react';
import { ExternalLink, Eye, EyeOff, FileText, TriangleAlert } from 'lucide-react';
import { ApprovalStatus, TransactionApproval } from '../../types/asset-management';
import { needsChiefDirector } from '../assets/slip-groups';
import { shortDate } from '../assets/asset-state';
import { getSlipDisplayName } from '../../utils/slip-upload';
import { useSlip } from './SlipViewerModal';

/**
 * Where a request stands, step by step: who sent it, the Team Leader's endorsement, then the Department Head's (or,
 * above the threshold, the Chief Director's) decision. Each step says what happened, who did it and when.
 */

type Tone = 'done' | 'now' | 'back' | 'later';

const BAR: Record<Tone, string> = {
  done: 'border-moa-green',
  now: 'border-amber-600',
  back: 'border-red-700',
  later: 'border-slate-300',
};

const finalApprover = (a: TransactionApproval) =>
  a.requiredRole === 'CHIEF_DIRECTOR' || needsChiefDirector(a.totalAmount || 0) ? 'Chief Director' : 'Department Head';

export function approvalSteps(a: TransactionApproval): { who: string; state: string; tone: Tone }[] {
  const stage = a.currentStage ?? 1;
  const sentBack = a.status === ApprovalStatus.REJECTED;
  const backAt = sentBack ? a.returnedFromStage ?? stage : 0;
  const by = (name?: string, date?: string) => [name ? `by ${name}` : '', shortDate(date)].filter(Boolean).join(' · ');
  const backText = `Sent back ${by(a.returnedBy?.fullNameEn, a.returnedAtGc)}`.trim();

  const sent = { who: a.requestedBy?.fullNameEn ?? 'Requester', state: `Sent ${shortDate(a.createdAtGc)}`.trim(), tone: 'done' as Tone };

  const endorsed = !!a.endorsedById || stage >= 2 || a.status === ApprovalStatus.APPROVED;
  const lead = backAt === 1
    ? { state: backText, tone: 'back' as Tone }
    : endorsed
      ? { state: `Endorsed ${by(a.endorsedBy?.fullNameEn, a.endorsedAtGc)}`.trim(), tone: 'done' as Tone }
      : a.status === ApprovalStatus.PENDING
        ? { state: 'Waiting', tone: 'now' as Tone }
        : { state: 'Not reached', tone: 'later' as Tone };

  const head = backAt === 2
    ? { state: backText, tone: 'back' as Tone }
    : a.status === ApprovalStatus.APPROVED
      ? { state: `Approved ${by(a.reviewedBy?.fullNameEn, a.reviewedAtGc)}`.trim(), tone: 'done' as Tone }
      : a.status === ApprovalStatus.PENDING && stage >= 2
        ? { state: 'Waiting', tone: 'now' as Tone }
        : { state: a.status === ApprovalStatus.PENDING ? 'Not started' : 'Not reached', tone: 'later' as Tone };

  return [sent, { who: 'Team Leader', ...lead }, { who: finalApprover(a), ...head }];
}

export const ApprovalSteps: React.FC<{ approval: TransactionApproval }> = ({ approval }) => (
  <ol aria-label="Approval steps" className="grid grid-cols-3 gap-2.5">
    {approvalSteps(approval).map((s) => (
      <li key={s.who} className={`border-t-[3px] pt-1.5 ${BAR[s.tone]}`}>
        <span className="block text-xs font-semibold text-ink">{s.who}</span>
        <span className="block text-[11px] text-ink-muted">{s.state}</span>
      </li>
    ))}
  </ol>
);

const InlineSlip: React.FC<{ url: string }> = ({ url }) => {
  const slip = useSlip(url);
  if (slip.status === 'loading') return <p className="py-6 text-center text-ink-muted">Loading the voucher…</p>;
  if (slip.status === 'missing') return <p className="py-6 text-center text-ink-muted">The file could not be shown. Open it instead.</p>;
  return slip.kind === 'pdf' ? (
    <iframe title="Signed voucher" src={slip.objectUrl} className="h-[420px] w-full rounded-[4px] border border-line bg-white" />
  ) : (
    <img src={slip.objectUrl} alt="Signed voucher" className="max-h-[420px] w-full rounded-[4px] border border-line object-contain bg-white" />
  );
};

/**
 * Whether a request carries its signed copy: an attachment other than the IFMIS file it was read from (a voucher read
 * from IFMIS keeps that file as its copy until the signed one is added)
 */
export const hasSignedCopy = (a: Pick<TransactionApproval, 'ifmisSlipAttachmentUrl' | 'ifmisSourceFileUrl'>): boolean =>
  Boolean(a.ifmisSlipAttachmentUrl) && a.ifmisSlipAttachmentUrl !== a.ifmisSourceFileUrl;

/** The signed voucher, to compare names and tags against before deciding: shown here, or opened full size */
export const ApprovalVoucher: React.FC<{ approval: TransactionApproval; onOpen: (url: string) => void }> = ({ approval, onOpen }) => {
  const [shown, setShown] = useState(false);
  const signed = hasSignedCopy(approval);
  // Without its signed copy, a voucher read from IFMIS shows the IFMIS file instead
  const url = signed ? approval.ifmisSlipAttachmentUrl : approval.ifmisSourceFileUrl ?? approval.ifmisSlipAttachmentUrl;
  if (!url) {
    return (
      <div role="note" className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-xs">
        <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
        <div>
          <p className="font-bold text-amber-900">No signed voucher attached</p>
          <p className="text-[11px] text-amber-900/80">Send it back if the signed paper voucher is needed first.</p>
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-2 rounded-md border border-slate-200 bg-slate-50 p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <FileText className="h-5 w-5 shrink-0 text-emerald-700" />
          <div className="min-w-0">
            <p className="truncate font-bold text-slate-900">{signed ? 'Signed voucher attached' : 'Read from IFMIS · no signed copy attached'}</p>
            <p className="truncate text-[11px] text-slate-500">{getSlipDisplayName(url)} · compare the names and tags before you decide</p>
          </div>
        </div>
        <div className="flex shrink-0 gap-1.5">
          <button
            type="button"
            onClick={() => setShown((v) => !v)}
            aria-expanded={shown}
            className="flex items-center gap-1.5 rounded-[3px] border border-slate-300 bg-white px-3 py-1.5 font-bold text-slate-800 hover:bg-slate-100 cursor-pointer"
          >
            {shown ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            {shown ? 'Hide voucher' : 'View voucher'}
          </button>
          <button
            type="button"
            onClick={() => onOpen(url)}
            aria-label="Open the voucher full size"
            title="Open full size"
            className="flex items-center rounded-[3px] border border-slate-300 bg-white px-2 py-1.5 text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
      {shown && <InlineSlip url={url} />}
    </div>
  );
};
