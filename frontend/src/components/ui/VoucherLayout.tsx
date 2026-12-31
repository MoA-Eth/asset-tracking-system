import React, { useState } from 'react';
import { Printer, FileText, ChevronRight, Pencil } from 'lucide-react';
import { CloseButton } from './CloseButton';
import { BackButton } from './BackButton';
import { MoaLogo } from './MoaLogo';
import { VoucherStatusBanner, VoucherApprovalState } from './VoucherStatusBanner';
import { api } from '../../api/client';
import { useRealtimeSync } from '../../utils/realtime-sync';

/** The requests each printed form records */
const TYPES_OF: Record<string, string[]> = { 'Model 19': ['STOCK_IN'], 'Model 22': ['STOCK_OUT'], 'Model 21': ['TRANSFER', 'RETURN'], Disposal: ['DISPOSAL'] };

/**
 * A voucher opened while its request waits: decided meanwhile (here or in another tab), its banner follows, so an
 * approved voucher is not left reading NOT YET APPROVED until it is opened again.
 */
function useLiveApprovalState(model: string, number: string, opened?: VoucherApprovalState, isOpen = true): VoucherApprovalState | undefined {
  const [state, setState] = useState(opened);
  const [from, setFrom] = useState(opened);
  if (from !== opened) { setFrom(opened); setState(opened); }
  const types = TYPES_OF[model];
  const watch = isOpen && opened === 'PENDING' && Boolean(types && number?.trim());
  useRealtimeSync(() => {
    api.getApprovals().then((all) => {
      const lines = (Array.isArray(all) ? all : []).filter((a) => types.includes(a.transactionType as string) && (a.ifmisSlipNumber ?? '').trim().toLowerCase() === number.trim().toLowerCase());
      if (lines.length === 0) return;
      if (lines.every((a) => a.status === 'APPROVED')) setState(undefined);
      else if (lines.some((a) => a.status === 'REJECTED')) setState('REJECTED');
      else if (lines.every((a) => a.status === 'CANCELLED')) setState('CANCELLED');
    }).catch(() => undefined);
  }, { enabled: watch, intervalMs: 15000 });
  return state;
}

/**
 * The one layout every printed voucher (Model 19, 21, 22) shares, so they read the same on screen and on paper:
 * toolbar, letterhead, details box, table styling, totals, signature lines and footer.
 * Each voucher only supplies its own fields and table columns.
 */

/** Amounts on every voucher: thousands separators and two decimals */
export const formatVoucherAmount = (value: number | string | undefined): string => {
  const num = Number(value) || 0;
  const decimals = (String(num).split('.')[1] || '').length;
  const maxDigits = Math.min(Math.max(decimals, 2), 6);
  return num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: maxDigits });
};

/** The value to print, or a dash when nothing was recorded */
export const orDash = (value: React.ReactNode): React.ReactNode =>
  value === undefined || value === null || value === '' ? '—' : value;

const printTimestamp = (): string => {
  const now = new Date();
  const date = now.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  const time = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true }).toLowerCase();
  return `${date} @ ${time}`;
};

// Table styling shared by every voucher grid
export const VOUCHER_TABLE_WRAP = 'overflow-x-auto border border-slate-400 print:border-black';
export const VOUCHER_TABLE = 'w-full text-left text-[10px] border-collapse';
export const VOUCHER_HEAD_ROW = 'bg-slate-100 print:bg-slate-200 border-b border-slate-400 print:border-black font-bold text-slate-900';
export const VOUCHER_TH = 'p-1.5 border-r border-slate-400 print:border-black last:border-r-0';
export const VOUCHER_BODY = 'divide-y divide-slate-300 print:divide-black';
export const VOUCHER_TD = 'p-1.5 border-r border-slate-300 print:border-black last:border-r-0';

interface VoucherShellProps {
  isOpen: boolean;
  onClose: () => void;
  onEdit?: () => void;
  /** e.g. "Model 19" — used in the toolbar and the print button's label */
  model: string;
  /** Form name in English and Amharic, shown in the toolbar */
  toolbarTitle: string;
  /** Form title printed under the ministry name */
  title: string;
  /** Voucher number printed beside the model in the letterhead */
  number: string;
  /** Optional line under the ministry name, e.g. the program */
  subheading?: string;
  approvalState?: VoucherApprovalState;
  /** Who returned or rejected the request, when and why, printed under the banner */
  approvalNote?: string;
  /** Who is printing; shown in the footer */
  printedBy?: string;
  children: React.ReactNode;
}

export const VoucherShell: React.FC<VoucherShellProps> = ({
  isOpen, onClose, onEdit, model, toolbarTitle, title, number, subheading, approvalState: openedState, approvalNote, printedBy, children,
}) => {
  const approvalState = useLiveApprovalState(model, number, openedState, isOpen);
  if (!isOpen) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-950/75 backdrop-blur-xs animate-fadeIn overflow-y-auto">
      <div className="bg-white border border-slate-300 rounded-2xl w-full max-w-6xl overflow-hidden shadow-2xl flex flex-col max-h-[96vh]">
        {/* Toolbar (not printed) */}
        <div className="p-3.5 bg-slate-900 text-white flex items-center justify-between print:hidden shrink-0 gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <BackButton
              onBack={onClose}
              label="Back to records"
              title="Back (Esc)"
              tone="dark"
            />
            <FileText className="w-5 h-5 text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <nav aria-label="Breadcrumb navigation" className="mb-0.5 flex items-center gap-1.5 text-xs text-slate-400">
                <span>Vouchers</span>
                <ChevronRight className="h-3 w-3 text-slate-500 shrink-0" aria-hidden="true" />
                <span className="text-slate-300 font-semibold">Official Printout</span>
              </nav>
              <h3 className="text-sm font-bold text-white truncate">{toolbarTitle}</h3>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onEdit && (
              <button
                type="button"
                onClick={onEdit}
                aria-label={`Edit ${model} request`}
                className="px-3 py-1.5 bg-white/10 hover:bg-white/20 border border-white/20 text-white rounded-xl text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer"
                title="Edit this request"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Edit</span>
              </button>
            )}
            <button
              onClick={() => window.print()}
              aria-label={`Print ${model} / PDF`}
              className="p-2 bg-moa-green hover:bg-moa-green-hover text-white font-bold rounded-xl transition flex items-center justify-center cursor-pointer shadow-xs h-8 w-8"
              title="Print Voucher / Save as PDF"
            >
              <Printer className="w-4 h-4" />
            </button>
            <CloseButton onClose={onClose} title="Close Preview" label="Close Preview" tone="dark" />
          </div>
        </div>

        {/* The paper */}
        <div className="p-6 sm:p-10 overflow-y-auto font-sans text-slate-950 bg-white relative print:p-0 print:overflow-visible print:text-black">
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none select-none overflow-hidden z-0" aria-hidden="true">
            <span className="text-[120px] sm:text-[160px] font-extrabold text-slate-300/15 transform -rotate-25 tracking-[0.2em]">MOA-ATS</span>
          </div>

          <div className="relative z-10 space-y-5 text-xs">
            <VoucherStatusBanner state={approvalState} note={approvalNote} />

            {/* Letterhead */}
            <div className="flex items-start justify-between gap-4 border-b border-slate-900 pb-3">
              <div className="w-16 h-16 shrink-0 flex items-center justify-center">
                <MoaLogo className="w-14 h-14" />
              </div>
              <div className="text-center flex-1">
                <h1 className="text-sm sm:text-base font-bold text-slate-900 tracking-tight">The Federal Democratic Republic of Ethiopia</h1>
                <h2 className="text-xs sm:text-sm font-bold text-slate-800 mt-0.5">Ministry of Agriculture</h2>
                {subheading && <p className="text-xs font-semibold text-slate-700 mt-0.5">{subheading}</p>}
                <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 tracking-wide mt-1 uppercase">{title}</h3>
              </div>
              <div className="text-right shrink-0 min-w-[130px]">
                <div className="font-bold text-xs sm:text-sm text-slate-900">{model}</div>
                <div className="font-bold text-xs text-slate-900 mt-1">
                  No. <span className="font-mono font-extrabold text-slate-950">{orDash(number)}</span>
                </div>
              </div>
            </div>

            {children}

            {/* Footer */}
            <div className="pt-6 border-t border-slate-300 print:border-slate-500 flex items-center justify-between gap-4 text-[10px] text-slate-600 font-mono">
              <p>
                Printed by <span className="font-bold text-slate-800">{orDash(printedBy)}</span> from the Asset Tracking System on {printTimestamp()}
              </p>
              <p className="font-bold shrink-0">Page 1 of 1</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export interface VoucherField {
  label: string;
  value?: React.ReactNode;
  mono?: boolean;
  /** Printed empty when there is no value, as IFMIS prints it, instead of a dash */
  blank?: boolean;
}

/** Boxed label/value pairs under the letterhead, two to a row */
export const VoucherDetails: React.FC<{ fields: VoucherField[] }> = ({ fields }) => (
  <dl className="grid grid-cols-1 sm:grid-cols-2 border-l border-t border-slate-400 print:border-black text-[11px]">
    {fields.map((f, i) => (
      <div
        key={f.label}
        // With an odd number of fields the last one spans the row, so the box has no empty half
        className={`flex items-baseline gap-2 p-2 border-r border-b border-slate-400 print:border-black ${
          fields.length % 2 === 1 && i === fields.length - 1 ? 'sm:col-span-2' : ''
        }`}
      >
        <dt className="font-bold text-slate-800 whitespace-nowrap min-w-[130px]">{f.label} :</dt>
        <dd className={`font-semibold text-slate-950 ${f.mono ? 'font-mono' : ''}`}>{f.blank ? f.value : orDash(f.value)}</dd>
      </div>
    ))}
  </dl>
);

/** Right-aligned totals box under the table; the last row is the grand total */
export const VoucherTotals: React.FC<{ rows: { label: string; value: number | undefined }[] }> = ({ rows }) => (
  <div className="flex justify-end">
    <div className="w-full sm:w-80 text-[11px] border border-slate-400 print:border-black divide-y divide-slate-300 print:divide-black">
      {rows.map((r, i) => {
        const last = i === rows.length - 1;
        return (
          <div key={r.label} className={`flex justify-between px-3 py-1.5 ${last ? 'bg-slate-100 print:bg-transparent' : ''}`}>
            <span className={last ? 'font-extrabold text-slate-900' : 'font-bold text-slate-700'}>{r.label}:</span>
            <span className={`font-mono ${last ? 'font-extrabold text-slate-950' : 'font-bold text-slate-900'}`}>
              {r.value === undefined ? '—' : formatVoucherAmount(r.value)}
            </span>
          </div>
        );
      })}
    </div>
  </div>
);

export interface Signatory {
  label: string;
  name?: string;
  title?: string;
  date?: string;
  signatureUrl?: string;
  stampUrl?: string;
  stampAmharicUrl?: string;
}

const SignatoryCard: React.FC<{ signatory: Signatory; idx: number }> = ({ signatory: s, idx }) => (
  <div
    key={`${s.label}-${idx}`}
    className="space-y-2.5 border border-slate-300 rounded-lg p-3.5 bg-slate-50/50 print:bg-transparent print:border-black/30 print:p-2 min-w-0 shadow-2xs print:shadow-none"
  >
    <div>
      <p className="font-bold text-slate-900 text-[11px]">{s.label}</p>
      {s.title && (
        <p className="text-[10px] text-slate-600 font-semibold truncate mt-0.5" title={s.title}>
          {s.title}
        </p>
      )}
    </div>
    {/* Name line: generous width so full name and title never overflow */}
    <div className="flex items-end gap-2 min-h-6 text-[11px]">
      <span className="font-semibold whitespace-nowrap text-slate-800">Name :</span>
      <span className="font-medium flex-1 border-b border-slate-500 print:border-black text-slate-950 pb-0.5" title={s.name}>
        {s.name || ' '}
      </span>
    </div>
    {/* Signature and official stamp line: wide flex container preventing any right-border overflow */}
    <div className="flex items-end gap-2 min-h-12 text-[11px]">
      <span className="font-semibold whitespace-nowrap pb-1 text-slate-800">Signature :</span>
      <div className="flex-1 border-b border-slate-500 print:border-black relative min-h-11 flex items-end justify-between px-2 gap-2 min-w-0">
        {s.signatureUrl && (
          <img
            src={s.signatureUrl}
            alt={`${s.label} signature`}
            className="max-h-10 max-w-[105px] shrink-0 object-contain mix-blend-multiply select-none"
          />
        )}
        {s.stampUrl && (
          <img
            src={s.stampUrl}
            alt={`${s.label} stamp`}
            className="max-h-10 max-w-[125px] shrink-0 object-contain mix-blend-multiply select-none mb-0.5"
          />
        )}
        {!s.signatureUrl && !s.stampUrl && (
          <span className="w-full text-transparent select-none">{' '}</span>
        )}
      </div>
    </div>
    {/* Date line */}
    <div className="flex items-end gap-2 h-5 text-[10px]">
      <span className="font-semibold whitespace-nowrap text-slate-800">Date :</span>
      <span className="font-mono text-slate-800 flex-1 border-b border-slate-400 print:border-black pb-0.5">
        {s.date || ' '}
      </span>
    </div>
  </div>
);

/** One column per signatory: role, title, name, digital signature & official stamp (or blank line), and date */
export const VoucherSignatures: React.FC<{ signatories: Signatory[]; columns?: 2 | 3 | 4 | 5 }> = ({ signatories, columns }) => {
  const isApprover = (s: Signatory) =>
    s.label.toLowerCase().includes('endorsed by') ||
    s.label.toLowerCase().includes('approved by') ||
    (!!s.signatureUrl && !!s.stampUrl);

  const approvers = signatories.filter(isApprover);
  const operational = signatories.filter((s) => !isApprover(s));

  // If there are official approvers alongside operational signatories (e.g. Model 21, Model 22, Model 19)
  // Give the official approvers (Endorsed By & Approved By) their own spacious 2-column row so nothing ever overflows
  if (approvers.length > 0 && operational.length > 0) {
    const opGrid = operational.length <= 2
      ? 'grid-cols-1 sm:grid-cols-2 print:grid-cols-2'
      : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 print:grid-cols-3';
    const appGrid = approvers.length === 1
      ? 'grid-cols-1 max-w-md print:max-w-none'
      : 'grid-cols-1 sm:grid-cols-2 print:grid-cols-2';

    return (
      <div className="pt-6 space-y-4">
        {/* Handover / Operational Signatures */}
        <div className={`grid gap-4 text-[11px] text-slate-900 ${opGrid}`}>
          {operational.map((s, idx) => (
            <SignatoryCard key={`${s.label}-${idx}`} signatory={s} idx={idx} />
          ))}
        </div>

        {/* Official Endorsement & Approval Signatures (Generous 2-column width preventing any overflow of name or stamp) */}
        <div className={`grid gap-4 text-[11px] text-slate-900 ${appGrid}`}>
          {approvers.map((s, idx) => (
            <SignatoryCard key={`${s.label}-${idx}`} signatory={s} idx={operational.length + idx} />
          ))}
        </div>
      </div>
    );
  }

  // Default layout: max 2 or 3 wide columns (never cramped 4 or 5 columns)
  const gridClass = (columns === 2 || signatories.length <= 2)
    ? 'grid-cols-1 sm:grid-cols-2 print:grid-cols-2'
    : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 print:grid-cols-3';

  return (
    <div className={`pt-6 grid gap-4 text-[11px] text-slate-900 ${gridClass}`}>
      {signatories.map((s, idx) => (
        <SignatoryCard key={`${s.label}-${idx}`} signatory={s} idx={idx} />
      ))}
    </div>
  );
};
