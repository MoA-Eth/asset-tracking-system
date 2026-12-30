import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRight, ArrowRightLeft, House, LucideIcon, PackageMinus, PackagePlus, Search, Trash2, Undo2 } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useRealtimeSync } from '../utils/realtime-sync';
import { ApprovalStatus, Employee, ItemWithRelations, TransactionApproval, UserRole } from '../types/asset-management';
import { approvalRows, needsChiefDirector, requestCorrection, requestOpenItem } from '../components/assets/slip-groups';
import { recipientOf, requestLabel, shortDate } from '../components/assets/asset-state';
import { presetAssetsView } from '../utils/assets-view';
import { holdingsByEmployee } from '../utils/store-data';
import { STORE_OPS, StoreOp, opTabId, requestPerson } from '../utils/store-action';

/**
 * Home for those who record store work: the operations in one place, with what needs the encoder's attention
 * (requests sent back to them, and those sent without the signed voucher), what is waiting for approval, and the
 * store's recent activity. Each operation opens the page it starts on, asked to begin it.
 */

const ICONS: Record<StoreOp, LucideIcon> = {
  receive: PackagePlus,
  issue: PackageMinus,
  transfer: ArrowRightLeft,
  return: Undo2,
  dispose: Trash2,
};

const FORM_TAG: Record<string, string> = { STOCK_IN: 'Model 19', STOCK_OUT: 'Model 22', TRANSFER: 'Model 21', RETURN: 'Model 21', DISPOSAL: 'Disposal' };

type Row = { lead: TransactionApproval; members: TransactionApproval[]; total: number };

const whatOf = (r: Row) => (r.members.length > 1 ? `${r.members.length} items` : r.lead.itemName);
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const nounOf = (a: TransactionApproval) => requestLabel(a.transactionType, a.requestDetails).noun;
const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('');

interface StoreWorkPageProps {
  onNavigate: (tab: string) => void;
}

export const StoreWorkPage: React.FC<StoreWorkPageProps> = ({ onNavigate }) => {
  const { user } = useAuth();
  const can = (permission: string) => user?.role === UserRole.SUPER_ADMIN || (user?.permissions?.includes(permission) ?? false);
  const ops = STORE_OPS.filter((o) => can(o.permission));
  const readsRequests = can('approvals.read');

  const [approvals, setApprovals] = useState<TransactionApproval[]>([]);
  const [items, setItems] = useState<ItemWithRelations[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    try {
      const [a, i, e] = await Promise.all([
        readsRequests ? api.getApprovals() : Promise.resolve([]),
        api.getItems(),
        api.getEmployees(undefined, { includeInactive: true }),
      ]);
      setApprovals(Array.isArray(a) ? a : []);
      setItems(Array.isArray(i) ? i : []);
      setEmployees(Array.isArray(e) ? e : []);
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [readsRequests]);
  useEffect(() => {
    load();
  }, [load]);
  useRealtimeSync(load);

  const me = user?.id;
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

  const holdings = useMemo(() => holdingsByEmployee(items), [items]);
  const found = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];
    const people = employees
      .filter((e) => `${e.fullNameEn} ${e.payrollId}`.toLowerCase().includes(q))
      .slice(0, 4)
      .map((e) => {
        const held = holdings.get(e.id)?.items.length ?? 0;
        return {
          key: `p-${e.id}`,
          mark: initialsOf(e.fullNameEn),
          name: e.fullNameEn,
          note: `${e.payrollId}${held ? ` · holds ${held}` : ''}${e.isActive === false ? ' · no longer active' : ''}`,
          open: () => {
            requestPerson(e.id);
            onNavigate('people');
          },
        };
      });
    const nameOf = new Map(employees.map((e) => [e.id, e.fullNameEn]));
    const assets = items
      .filter((i) => `${i.itemCode} ${i.name} ${i.serialNumber ?? ''}`.toLowerCase().includes(q))
      .slice(0, 6 - people.length)
      .map((i) => {
        const holder = i.currentCustodianId ? nameOf.get(i.currentCustodianId) : undefined;
        return {
          key: `a-${i.id}`,
          mark: '#',
          name: i.name,
          note: `${i.itemCode}${holder ? ` · with ${holder}` : ''}`,
          open: () => {
            requestOpenItem(i.id, { tab: 'store-work', label: 'Home' });
            onNavigate('assets');
          },
        };
      });
    return [...people, ...assets];
  }, [query, employees, items, holdings, me, onNavigate]);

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
    <div className="space-y-4 animate-fadeIn">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-extrabold text-ink">
            <House className="h-5 w-5 text-moa-green" />
            Home
          </h1>
          <p className="text-[13px] text-ink-muted">What do you need to record? Issue, transfer and return start from the person.</p>
        </div>
        <div className="relative w-full sm:w-[340px]">
          <label className="flex flex-col gap-1 text-xs font-semibold text-ink-muted">
            Find a person or asset
            <span className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && found.length === 1) found[0].open();
                  if (e.key === 'Escape') setQuery('');
                }}
                placeholder="Name, employee ID or asset code…"
                aria-controls="store-work-found"
                className="h-10 w-full rounded-[3px] border border-field bg-white pl-8 pr-3 text-[13px] font-normal text-ink hover:border-field-hover focus:border-focus-ring focus:outline-none focus:shadow-[inset_0_0_0_1px_var(--color-focus-ring)]"
              />
            </span>
          </label>
          {query.trim().length >= 2 && (
            <ul
              id="store-work-found"
              aria-label="Found"
              className="absolute z-20 left-0 right-0 top-full mt-1 overflow-hidden rounded-[6px] border border-line bg-white shadow-lg"
            >
              {found.length === 0 && <li className="px-3 py-3 text-[13px] text-ink-muted">{loading ? 'Loading…' : 'Nobody and nothing matches.'}</li>}
              {found.map((f) => (
                <li key={f.key}>
                  <button type="button" onClick={f.open} className="flex w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-emerald-50/60 cursor-pointer">
                    <span aria-hidden="true" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-[11px] font-bold text-moa-green-deep">
                      {f.mark}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-[13px] font-semibold text-ink">{f.name}</span>
                      <span className="block truncate text-xs text-ink-muted">{f.note}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </header>

      {ops.length === 0 ? (
        <p className="rounded-[10px] border border-line-soft bg-white px-4 py-8 text-center text-[13px] text-ink-muted">
          This account doesn't record store work.
        </p>
      ) : (
        <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {ops.map((o) => {
            const Icon = ICONS[o.op];
            return (
              <button
                key={o.op}
                type="button"
                onClick={() => onNavigate(opTabId(o.op))}
                className="group flex flex-col gap-2 rounded-[10px] border border-line-soft bg-white p-4 text-left transition-colors hover:border-moa-green cursor-pointer focus-visible:outline-focus-ring"
              >
                <span className="flex items-center gap-2.5">
                  <span aria-hidden="true" className="flex h-9 w-9 items-center justify-center rounded-[5px] bg-emerald-50 text-moa-green">
                    <Icon className="h-[18px] w-[18px]" />
                  </span>
                  <span className="text-[15px] font-bold text-ink">{o.label}</span>
                  {o.form && <span className="ml-auto text-[11px] font-mono font-semibold text-ink-muted">{o.form}</span>}
                </span>
                <span className="text-[13px] text-ink-muted">{o.what}</span>
                <span className="mt-auto inline-flex items-center gap-1 text-xs font-semibold text-moa-green">
                  {o.start}
                  <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                </span>
              </button>
            );
          })}
        </div>
      )}

      {readsRequests && (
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
      )}
    </div>
  );
};
