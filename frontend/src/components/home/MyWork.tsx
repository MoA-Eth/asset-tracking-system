import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useRealtimeSync } from '../../utils/realtime-sync';
import { ApprovalStatus, TransactionApproval, UserRole } from '../../types/asset-management';
import { getNavOperations } from '../layout/navigation';
import { approvalRows, needsChiefDirector, requestCorrection } from '../assets/slip-groups';
import { recipientOf, requestLabel, shortDate } from '../assets/asset-state';
import { presetAssetsView } from '../../utils/assets-view';

/**
 * What needs the person who records store work, on their dashboard: requests sent back to them and those sent
 * without the signed voucher, what is waiting for approval and with whom, and the store's recent approved activity.
 */

const FORM_TAG: Record<string, string> = { STOCK_IN: 'Model 19', STOCK_OUT: 'Model 22', TRANSFER: 'Model 21', RETURN: 'Model 21', DISPOSAL: 'Disposal' };

type Row = { lead: TransactionApproval; members: TransactionApproval[]; total: number };

const whatOf = (r: Row) => (r.members.length > 1 ? `${r.members.length} items` : r.lead.itemName);
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const nounOf = (a: TransactionApproval) => requestLabel(a.transactionType, a.requestDetails).noun;

export const MyWork: React.FC<{ onNavigate: (tab: string) => void }> = ({ onNavigate }) => {
  const { user } = useAuth();
  const [approvals, setApprovals] = useState<TransactionApproval[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      const a = await api.getApprovals();
      setApprovals(Array.isArray(a) ? a : []);
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  useRealtimeSync(load);

  const me = user?.id;
  // On a phone the side menu (and its New operation) is folded away: the operations are offered here instead
  const operations = getNavOperations(user?.role === UserRole.SUPER_ADMIN ? undefined : user?.permissions ?? []);
  const lists = useMemo(() => {
    const mine = approvals.filter((a) => a.requestedById === me);
    // Sent back by an approver (one the requester cancelled is not waiting on them)
    const sentBack = approvalRows(mine.filter((a) => a.status === ApprovalStatus.REJECTED && a.returnedById && a.returnedById !== me));
    const pending = mine.filter((a) => a.status === ApprovalStatus.PENDING);
    const waiting = approvalRows(pending);
    // Sent without the signed voucher: it can still be added while the request waits for its first approval
    const noVoucher = approvalRows(pending.filter((a) => (a.currentStage ?? 1) === 1 && !a.ifmisSlipAttachmentUrl));
    const recent = approvalRows(approvals.filter((a) => a.status === ApprovalStatus.APPROVED && a.reviewedAtGc))
      .sort((x, y) => String(y.lead.reviewedAtGc).localeCompare(String(x.lead.reviewedAtGc)))
      .slice(0, 8);
    return { sentBack, waiting, noVoucher, recent };
  }, [approvals, me]);

  // Opens the request in its record's edit form, where the signed voucher is added
  const addVoucher = (a: TransactionApproval) => {
    requestCorrection(a.itemId, a.transactionType === 'STOCK_IN' ? undefined : a.id);
    onNavigate('assets');
  };
  const toSentBack = () => {
    presetAssetsView(me, { filter: 'REJECTED' });
    onNavigate('assets');
  };
  const withWhom = (r: Row) =>
    (r.lead.currentStage ?? 1) === 1 ? 'Team Leader' : needsChiefDirector(r.total) || r.lead.requiredRole === 'CHIEF_DIRECTOR' ? 'Chief Director' : 'Department Head';

  return (
    <div className="space-y-3">
      {operations.length > 0 && (
        <nav aria-label="New operation" className="flex gap-2 overflow-x-auto pb-0.5 lg:hidden">
          {operations.map((o) => {
            const Icon = o.icon;
            return (
              <button
                key={o.id}
                type="button"
                onClick={() => onNavigate(o.id)}
                className="inline-flex h-10 shrink-0 items-center gap-2 rounded-[5px] border border-line bg-white px-3.5 text-[13px] font-semibold text-ink hover:border-moa-green cursor-pointer"
              >
                <Icon className="h-4 w-4 text-moa-green" />
                {o.label}
                {o.formTag && <span className="text-[11px] font-mono text-ink-muted">{o.formTag}</span>}
              </button>
            );
          })}
        </nav>
      )}
        <div className="grid gap-3 lg:grid-cols-2 lg:items-start">
          <div className="space-y-3">
            <section className="rounded-[10px] border border-line-soft bg-white p-4">
              <h2 className="text-[15px] font-bold text-ink">Needs your action</h2>
              {loading ? (
                <p className="py-4 text-[13px] text-ink-muted">Loading…</p>
              ) : failed ? (
                <p className="py-4 text-[13px] text-red-700">Your requests could not be loaded.</p>
              ) : lists.sentBack.length === 0 && lists.noVoucher.length === 0 ? (
                <p className="py-4 text-[13px] text-ink-muted">Nothing needs you right now.</p>
              ) : (
                <ul className="mt-2 divide-y divide-line-soft">
                  {lists.sentBack.map((r) => (
                    <li key={r.lead.id} className="flex items-center justify-between gap-3 py-2.5">
                      <span className="min-w-0 text-[13px]">
                        <strong className="block truncate font-semibold text-ink">
                          {capital(nounOf(r.lead))} sent back · {whatOf(r)}
                        </strong>
                        <span className="block truncate text-xs text-ink-muted">
                          {r.lead.returnRemarks ? `Reason: ${r.lead.returnRemarks}` : 'Correct it and send it again, or cancel it'}
                          {r.lead.returnedBy?.fullNameEn ? ` · by ${r.lead.returnedBy.fullNameEn}` : ''}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={toSentBack}
                        className="inline-flex h-9 shrink-0 items-center rounded-[3px] bg-moa-green px-3.5 text-[13px] font-semibold text-white hover:bg-moa-green-deep cursor-pointer"
                      >
                        Correct it
                      </button>
                    </li>
                  ))}
                  {lists.noVoucher.map((r) => (
                    <li key={`v-${r.lead.id}`} className="flex items-center justify-between gap-3 py-2.5">
                      <span className="min-w-0 text-[13px]">
                        <strong className="block truncate font-semibold text-ink">
                          {capital(nounOf(r.lead))}
                          {recipientOf(r.lead) ? ` to ${recipientOf(r.lead)}` : ''} · {whatOf(r)}
                        </strong>
                        <span className="block truncate text-xs text-ink-muted">
                          The signed {FORM_TAG[r.lead.transactionType] ?? 'voucher'} hasn't been added
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => addVoucher(r.lead)}
                        aria-label={`Add the signed voucher: ${nounOf(r.lead)} · ${whatOf(r)}`}
                        className="inline-flex h-9 shrink-0 items-center rounded-[3px] border border-line bg-white px-3.5 text-[13px] font-semibold text-moa-green hover:border-moa-green cursor-pointer"
                      >
                        Add voucher
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="rounded-[10px] border border-line-soft bg-white p-4">
              <h2 className="text-[15px] font-bold text-ink">Waiting for approval</h2>
              {loading ? (
                <p className="py-4 text-[13px] text-ink-muted">Loading…</p>
              ) : lists.waiting.length === 0 ? (
                <p className="py-4 text-[13px] text-ink-muted">Nothing you sent is waiting.</p>
              ) : (
                <ul className="mt-2 divide-y divide-line-soft">
                  {lists.waiting.map((r) => (
                    <li key={r.lead.id} className="flex items-center justify-between gap-3 py-2.5 text-[13px]">
                      <span className="min-w-0">
                        <strong className="block truncate font-semibold text-ink">
                          {capital(nounOf(r.lead))}
                          {recipientOf(r.lead) ? ` to ${recipientOf(r.lead)}` : ''} · {whatOf(r)}
                        </strong>
                        <span className="block text-xs text-ink-muted">With the {withWhom(r)}</span>
                      </span>
                      <span className="shrink-0 text-xs font-semibold text-ink-muted">Step {(r.lead.currentStage ?? 1) === 1 ? 1 : 2} of 2</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <section className="rounded-[10px] border border-line-soft bg-white p-4">
            <h2 className="text-[15px] font-bold text-ink">Recent activity</h2>
            {loading ? (
              <p className="py-4 text-[13px] text-ink-muted">Loading…</p>
            ) : lists.recent.length === 0 ? (
              <p className="py-4 text-[13px] text-ink-muted">Nothing approved yet.</p>
            ) : (
              <ul className="mt-2 divide-y divide-line-soft">
                {lists.recent.map((r) => (
                  <li key={r.lead.id} className="flex items-start justify-between gap-3 py-2.5 text-[13px]">
                    <span className="min-w-0">
                      <span className="block text-ink">
                        {capital(nounOf(r.lead))}: {whatOf(r)}
                        {recipientOf(r.lead) ? ` to ${recipientOf(r.lead)}` : ''}
                      </span>
                      <span className="block text-xs text-ink-muted">
                        Approved {shortDate(r.lead.reviewedAtGc)}
                        {/* A receipt saved before its voucher number was known has a placeholder, not a number */}
                        {r.lead.ifmisSlipNumber && !/^PENDING-/i.test(r.lead.ifmisSlipNumber) ? ` · No. ${r.lead.ifmisSlipNumber}` : ''}
                      </span>
                    </span>
                    <span className="shrink-0 pt-px text-xs font-semibold text-ink-muted">{FORM_TAG[r.lead.transactionType] ?? ''}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
    </div>
  );
};
