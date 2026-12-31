import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useRealtimeSync } from '../utils/realtime-sync';
import { DashboardSkeleton } from '../components/ui/Skeleton';
import { approvalRows, needsChiefDirector, voucherName } from '../components/assets/slip-groups';
import { daysInStore, requestLabel, shortDate, STALE_IN_STORE_DAYS } from '../components/assets/asset-state';
import { roleName } from '../utils/roles';
import { isConsumable, supplyKey } from '../utils/counting';
import { presetAssetsView } from '../utils/assets-view';
import { MyWork } from '../components/home/MyWork';
import { DashboardHighlights, LatestVoucher, highlightsOf } from '../components/dashboard/DashboardHighlights';
import { requestOpenItem } from '../components/assets/slip-groups';
import { requestPerson } from '../utils/store-action';
import { ApprovalStatus, AuditLogEntry, Employee, ItemStatus, ItemWithRelations, TransactionApproval, UserRole } from '../types/asset-management';

/**
 * A short dashboard for the people who do the work, by what they act on: the Team Leader's endorsement queue,
 * the Department Head's approval queue and directorate, the Data Encoder's requests and store. Managers and the
 * Chief Director have the executive dashboard instead. Everything here is counted the way the Approvals and Assets
 * pages count it: a voucher of several lines is one request, an item is one line received.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_DAYS = 7;

type View = 'team-leader' | 'department-head' | 'encoder' | 'admin';

/** Which view a person gets, by what they may do (a saved role setting can change a role's permissions) */
export function homeView(role: UserRole | undefined, permissions: string[] | undefined): View | undefined {
  const can = (p: string) => permissions?.includes(p) ?? false;
  if (can('approvals.authorize') || role === UserRole.DEPARTMENT_HEAD) return 'department-head';
  if (can('approvals.endorse') || role === UserRole.TEAM_LEADER) return 'team-leader';
  if (['stock-in.write', 'stock-out.write', 'transfers.write', 'disposals.write'].some(can) || role === UserRole.DATA_ENCODER) return 'encoder';
  if (can('roles.assign') || role === UserRole.SYSTEM_ADMIN) return 'admin';
  return undefined;
}

const dayOf = (a: { createdAt?: string; createdAtGc?: string }) => String(a.createdAt || a.createdAtGc || '').slice(0, 10);
const daysSince = (date: string | undefined, today: number) => {
  const ms = date ? Date.parse(date.slice(0, 10)) : NaN;
  return Number.isFinite(ms) ? Math.max(0, Math.floor((today - ms) / DAY_MS)) : undefined;
};
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** Fixed assets one by one: the units they hold */
const unitsOfFixed = (records: ItemWithRelations[]) =>
  records.filter((i) => (i.itemType ?? 'FIXED') !== 'CONSUMABLE').reduce((sum, i) => sum + (Number(i.quantity) || 1), 0);
/** Consumables by the different supplies: the same IFMIS item code (a stray space ignored) is one; no code, name and unit */
const supplies = (records: ItemWithRelations[]) => new Set(records.filter(isConsumable).map(supplyKey)).size;

const Card: React.FC<{ label: string; value: React.ReactNode; note?: React.ReactNode; tone?: 'neutral' | 'warning' | 'purple'; onClick?: () => void; action?: string }> = ({
  label, value, note, tone = 'neutral', onClick, action,
}) => (
  <div className={`group relative overflow-hidden flex flex-col rounded-2xl border bg-white p-5 shadow-[0_2px_10px_-3px_rgba(15,23,42,0.06),0_1px_3px_rgba(15,23,42,0.04)] hover:shadow-[0_12px_24px_-8px_rgba(15,23,42,0.12),0_4px_8px_-2px_rgba(15,23,42,0.04)] transition-all duration-300 motion-safe:hover:-translate-y-0.5 ${tone === 'warning' ? 'border-amber-200/90 bg-gradient-to-b from-amber-50/50 via-white to-white hover:border-amber-300' : tone === 'purple' ? 'border-purple-200/90 bg-gradient-to-b from-purple-50/40 via-white to-white hover:border-purple-300' : 'border-slate-200/85 hover:border-slate-300'}`}>
    <span className={`absolute inset-x-0 top-0 h-1 ${tone === 'warning' ? 'bg-gradient-to-r from-amber-400 to-amber-600' : tone === 'purple' ? 'bg-gradient-to-r from-purple-500 to-indigo-600' : 'bg-gradient-to-r from-emerald-500 to-teal-600'}`} aria-hidden />
    <p className="text-xs font-bold uppercase tracking-wider text-slate-500 min-h-[2.25rem] flex items-center leading-snug">{label}</p>
    <div className={`mt-3 text-3xl font-extrabold tracking-tight tabular-nums ${tone === 'warning' ? 'text-amber-800' : tone === 'purple' ? 'text-purple-900' : 'text-slate-900'}`}>{value}</div>
    {note && <div className="mt-1 text-xs text-slate-500 font-normal leading-relaxed">{note}</div>}
    {onClick && action && (
      <button type="button" onClick={onClick} className={`mt-auto inline-flex items-center gap-1.5 self-start pt-4 text-xs font-semibold ${tone === 'purple' ? 'text-purple-700 hover:text-purple-900' : 'text-emerald-700 hover:text-emerald-900'} hover:underline cursor-pointer transition-colors`}>
        {action} <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
      </button>
    )}
  </div>
);

const ListPanel: React.FC<{ title: string; action?: { label: string; onClick: () => void }; empty: string; children?: React.ReactNode; count: number }> = ({
  title, action, empty, children, count,
}) => (
  <section className="rounded-2xl border border-slate-200/85 bg-white p-5 sm:p-6 shadow-[0_2px_8px_-2px_rgba(15,23,42,0.06),0_1px_3px_rgba(15,23,42,0.04)]">
    <div className="mb-4 flex items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
      <div className="flex items-center gap-2">
        <h2 className="text-[15px] font-bold tracking-tight text-slate-900">{title}</h2>
        <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 tabular-nums">
          {count}
        </span>
      </div>
      {action && (
        <button type="button" onClick={action.onClick} className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:text-emerald-900 hover:underline cursor-pointer transition-colors">
          {action.label} <ArrowRight className="h-3 w-3" />
        </button>
      )}
    </div>
    {count === 0 ? <p className="py-6 text-center text-xs text-slate-400">{empty}</p> : <ul className="divide-y divide-slate-100/90">{children}</ul>}
  </section>
);

/** One request (a voucher of several lines as one): what, which voucher, and how long it has waited */
const RequestRow: React.FC<{ lead: TransactionApproval; members: TransactionApproval[]; today: number; note?: string }> = ({ lead, members, today, note }) => {
  const days = daysSince(dayOf(lead), today) ?? 0;
  const what = members.length > 1 ? `${members.length} items` : lead.itemName;
  const kind = requestLabel(lead.transactionType, lead.requestDetails).noun;
  return (
    <li className="flex items-center gap-3 py-2.5 text-xs hover:bg-slate-50/70 -mx-2 px-2 rounded-lg transition-colors">
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold text-slate-900">{what}</p>
        <p className="truncate text-[11px] text-slate-500 mt-0.5">
          <span className="capitalize font-medium text-slate-700">{kind}</span> · {voucherName(lead.transactionType)} {lead.ifmisSlipNumber}
          {note ? ` · ${note}` : ''}
        </p>
      </div>
      <span className={`shrink-0 tabular-nums text-[11px] px-2.5 py-0.5 rounded-full font-medium ${days > 3 ? 'bg-amber-50 text-amber-800 border border-amber-200 font-semibold' : 'bg-slate-50 text-slate-600 border border-slate-200'}`}>
        {days === 0 ? 'today' : `${plural(days, 'day')}`}
      </span>
    </li>
  );
};

export const HomePage: React.FC<{ onNavigate: (tab: string) => void; currentRole: UserRole }> = ({ onNavigate, currentRole }) => {
  const { user } = useAuth();
  const view = homeView(currentRole, user?.permissions);
  const [approvals, setApprovals] = useState<TransactionApproval[]>([]);
  const [items, setItems] = useState<ItemWithRelations[]>([]);
  const [people, setPeople] = useState<Employee[]>([]);
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  // How far ATS matches IFMIS: the latest voucher recorded (for the store, who records them)
  const [latest, setLatest] = useState<LatestVoucher | null>(null);

  const load = useCallback(async () => {
    try {
      if (view === 'admin') {
        // Accounts: every employee (the deactivated too), and the audit log for changes to access
        const [e, l] = await Promise.all([api.getEmployees(undefined, { includeInactive: true }), api.getAuditLogs()]);
        setPeople(Array.isArray(e) ? e : []);
        setLogs(Array.isArray(l) ? l : []);
        setError(false);
        return;
      }
      // The approval queues need only the requests; the directorate and the store need the register too
      const [a, i] = await Promise.all([api.getApprovals(), view === 'team-leader' ? Promise.resolve([]) : api.getItems()]);
      setApprovals(Array.isArray(a) ? a : []);
      setItems(Array.isArray(i) ? i : []);
      setError(false);
      if (view === 'encoder') api.getIfmisSeries().then((r) => setLatest(r.latest)).catch(() => setLatest(null));
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [view]);
  useEffect(() => { load(); }, [load]);
  useRealtimeSync(load);

  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const thisWeek = (date?: string) => (daysSince(date, today) ?? Infinity) < WEEK_DAYS;
  const me = user?.id;

  const figures = useMemo(() => {
    const pending = approvals.filter((a) => a.status === ApprovalStatus.PENDING);
    const oldestFirst = <T extends { lead: TransactionApproval }>(rows: T[]) => [...rows].sort((x, y) => dayOf(x.lead).localeCompare(dayOf(y.lead)));
    const atStage1 = oldestFirst(approvalRows(pending.filter((a) => (a.currentStage ?? 1) === 1)));
    const atStage2 = oldestFirst(approvalRows(pending.filter((a) => a.currentStage === 2)));
    // Above 10 million birr a voucher goes to the Chief Director, not the Department Head
    const forHead = atStage2.filter((r) => !needsChiefDirector(r.total));
    const forChief = atStage2.length - forHead.length;
    const oldestDays = (rows: { lead: TransactionApproval }[]) => (rows.length ? daysSince(dayOf(rows[0].lead), today) : undefined);
    const sentBackByMe = approvalRows(approvals.filter((a) => a.returnedById === me && thisWeek(a.returnedAtGc))).length;
    const endorsedByMe = approvalRows(approvals.filter((a) => a.endorsedById === me && thisWeek(a.endorsedAtGc))).length;
    const approvedByMe = approvalRows(approvals.filter((a) => a.reviewedById === me && a.status === ApprovalStatus.APPROVED && thisWeek(a.reviewedAtGc))).length;

    // The Data Encoder's own requests
    const mine = approvals.filter((a) => a.requestedById === me);
    const myWaiting = oldestFirst(approvalRows(mine.filter((a) => a.status === ApprovalStatus.PENDING)));
    const mySentBack = oldestFirst(approvalRows(mine.filter((a) => a.status === ApprovalStatus.REJECTED)));
    const myThisWeek = approvalRows(mine.filter((a) => thisWeek(dayOf(a)))).length;

    // Items (one per line received, with the pieces issued from it) still on the shelf after the limit
    const shelf = items.filter((i) => [ItemStatus.AVAILABLE, ItemStatus.PENDING_STOCK_OUT, ItemStatus.PENDING_DISPOSAL].includes(i.status));
    // Counted as the dashboards count: fixed assets one by one (units), consumables by the different supplies (items)
    const stale = shelf.filter((i) => (daysInStore(i, now) ?? 0) > STALE_IN_STORE_DAYS);
    const staleFixedUnits = unitsOfFixed(stale);
    const staleConsumables = supplies(stale);

        // Physical Inventory Counts (ቆጠራ)
    const countRecords = items.filter((i) => i.isHistoricalData || /^(count-|ቆጠራ)/i.test(i.ifmisSlipNumber || ''));
    let countFixedUnits = 0;
    let countFixedItems = 0;
    let countConsumableUnits = 0;
    let countConsumableItems = 0;

    for (const i of countRecords) {
      let qty = Number(i.balance?.total ?? i.quantity) || 1;
      if (!i.quantity && !i.balance && i.notes) {
        try {
          const meta = JSON.parse(i.notes);
          if (meta.quantity) qty = Number(meta.quantity) || 1;
        } catch {}
      }

      if ((i.itemType ?? 'FIXED') === 'CONSUMABLE') {
        countConsumableItems++;
        countConsumableUnits += qty;
      } else {
        countFixedItems++;
        countFixedUnits += qty;
      }
    }

    const countTotalItems = countRecords.length;
    const countTotalUnits = countFixedUnits + countConsumableUnits;

    // The Department Head's directorate: what is issued to it, as items and fixed-asset units
    const held = items.filter((i) => i.assignedDepartmentId && i.assignedDepartmentId === user?.departmentId && (i.status === ItemStatus.ISSUED || i.status === ItemStatus.UNDER_TRANSFER));
    const heldUnits = unitsOfFixed(held);
    const heldConsumables = supplies(held);

    return {
      atStage1,
      forHead,
      forChief,
      oldestDays,
      sentBackByMe,
      endorsedByMe,
      approvedByMe,
      myWaiting,
      mySentBack,
      myThisWeek,
      staleFixedUnits,
      staleConsumables,
      heldUnits,
      heldConsumables,
      countTotalItems,
      countTotalUnits,
      countFixedItems,
      countFixedUnits,
      countConsumableItems,
      countConsumableUnits,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [approvals, items, me, user?.departmentId, today]);
  const highlights = useMemo(() => highlightsOf(items), [items]);

  if (loading) return <DashboardSkeleton />;
  if (error) {
    return (
      <div className="rounded-md border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
        The dashboard could not be loaded.{' '}
        <button type="button" onClick={load} className="font-semibold underline cursor-pointer">Try again</button>
      </div>
    );
  }
  if (!view) return <p className="text-sm text-slate-600">There is nothing to show here for your role.</p>;

  const toApprovals = () => onNavigate('approvals');
  const toAssets = () => onNavigate('assets');
  const toCountAssets = (itemType?: 'FIXED' | 'CONSUMABLE') => {
    presetAssetsView(user?.id, { sourceFilter: 'COUNT', itemType });
    onNavigate('assets');
  };
  const f = figures;
  const waitingNote = (rows: { lead: TransactionApproval }[]) => {
    const d = f.oldestDays(rows);
    return d === undefined ? 'Nothing waiting' : d === 0 ? 'Oldest came in today' : `Oldest waiting ${plural(d, 'day')}`;
  };
  const byType = (rows: { lead: TransactionApproval }[]) => {
    const counts = new Map<string, number>();
    for (const r of rows) {
      const noun = requestLabel(r.lead.transactionType, r.lead.requestDetails).noun;
      counts.set(noun, (counts.get(noun) ?? 0) + 1);
    }
    return [...counts.entries()].map(([noun, n]) => `${n} ${noun}${n === 1 ? '' : 's'}`).join(' · ');
  };

  if (view === 'admin') {
    const accounts = people.filter((p) => p.role);
    const canSignIn = accounts.filter((p) => p.isActive);
    // No sign-in times are kept: a temporary password not yet replaced means they haven't signed in since it was set
    const temporary = canSignIn.filter((p) => p.mustChangePassword);
    const deactivated = people.filter((p) => !p.isActive);
    const accessChanges = logs
      .filter((l) => l.entityType === 'USER' || /ROLE|ACCESS|PASSWORD/.test(l.action))
      .sort((x, y) => String(y.timestampGc).localeCompare(String(x.timestampGc)));
    const changesThisWeek = accessChanges.filter((l) => thisWeek(l.timestampGc)).length;
    const byRole = [...canSignIn.reduce((m, p) => m.set(p.role!, (m.get(p.role!) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]);
    const toUsers = () => onNavigate('settings-users');
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <Card label="Can sign in" value={plural(canSignIn.length, 'person', 'people')} note={`Of ${plural(people.length, 'employee')} on record`} onClick={toUsers} action="Manage users" />
          <Card
            label="Temporary password"
            value={temporary.length}
            note="Haven't signed in and chosen their own password yet"
            tone={temporary.length ? 'warning' : 'neutral'}
            onClick={toUsers}
            action="See who"
          />
          <Card label="Deactivated" value={plural(deactivated.length, 'employee')} note="Can't sign in or be picked on forms" />
          <Card label="Access changes this week" value={changesThisWeek} note="Roles, permissions and passwords" onClick={() => onNavigate('audit')} action="Audit log" />
        </div>
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <ListPanel title="Who can sign in, by role" count={byRole.length} empty="Nobody has access yet." action={{ label: 'Manage users', onClick: toUsers }}>
            {byRole.map(([role, n]) => (
              <li key={role} className="flex items-center justify-between py-2 text-xs">
                <span className="text-slate-700">{roleName(role)}</span>
                <span className="font-semibold tabular-nums text-slate-900">{n}</span>
              </li>
            ))}
          </ListPanel>
          <ListPanel title="Recent access changes" count={accessChanges.length} empty="No changes to access yet." action={{ label: 'Audit log', onClick: () => onNavigate('audit') }}>
            {accessChanges.slice(0, 6).map((l) => (
              <li key={l.id} className="py-2 text-xs">
                <p className="truncate text-slate-900">{l.details}</p>
                <p className="text-[11px] text-slate-500">{l.userName} · {l.timestampEc ? `${l.timestampEc} E.C.` : shortDate(l.timestampGc)}</p>
              </li>
            ))}
          </ListPanel>
        </div>
      </div>
    );
  }

  if (view === 'team-leader') {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Card label="Waiting for my endorsement" value={f.atStage1.length} note={byType(f.atStage1) || 'Nothing waiting'} tone={f.atStage1.length ? 'warning' : 'neutral'} onClick={toApprovals} action="Review" />
          <Card label="Oldest waiting" value={f.oldestDays(f.atStage1) === undefined ? '—' : plural(f.oldestDays(f.atStage1)!, 'day')} note="Since the request came in" />
          <Card label="This week" value={plural(f.endorsedByMe, 'endorsed', 'endorsed')} note={`${plural(f.sentBackByMe, 'sent back', 'sent back')} to the requester`} />
        </div>
        <ListPanel title="Waiting for my endorsement, oldest first" count={f.atStage1.length} empty="Nothing is waiting for you." action={{ label: 'Open approvals', onClick: toApprovals }}>
          {f.atStage1.slice(0, 6).map((r) => <RequestRow key={r.lead.id} lead={r.lead} members={r.members} today={today} />)}
        </ListPanel>
      </div>
    );
  }

  if (view === 'department-head') {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card label="Waiting for my approval" value={f.forHead.length} note={waitingNote(f.forHead)} tone={f.forHead.length ? 'warning' : 'neutral'} onClick={toApprovals} action="Review" />
          <Card label="With the Team Leader" value={f.atStage1.length} note="Not yet endorsed" />
          <Card label="This week" value={plural(f.approvedByMe, 'approved', 'approved')} note={`${plural(f.sentBackByMe, 'sent back', 'sent back')} to the requester`} />
          <Card label="My directorate holds" value={plural(f.heldUnits, 'fixed asset')} note={`and ${plural(f.heldConsumables, 'consumable item')}, issued to it`} onClick={toAssets} action="See assets" />
        </div>
        {f.forChief > 0 && (
          <p className="text-[11px] text-slate-500">{plural(f.forChief, 'request')} above 10 million birr {f.forChief === 1 ? 'goes' : 'go'} to the Chief Director.</p>
        )}
        <ListPanel title="Waiting for my approval, oldest first" count={f.forHead.length} empty="Nothing is waiting for you." action={{ label: 'Open approvals', onClick: toApprovals }}>
          {f.forHead.slice(0, 6).map((r) => <RequestRow key={r.lead.id} lead={r.lead} members={r.members} today={today} />)}
        </ListPanel>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* What needs them first: sent back, missing vouchers, waiting, and what was approved lately */}
      <MyWork onNavigate={onNavigate} />
      <DashboardHighlights
        longest={highlights.longest}
        holders={highlights.holders}
        latest={latest}
        onSeeStock={() => onNavigate('assets')}
        onSeePeople={() => onNavigate('people')}
        onOpenItem={(id) => { requestOpenItem(id); onNavigate('assets'); }}
        onOpenPerson={(id) => { requestPerson(id); onNavigate('people'); }}
      />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5">
        <Card label="Sent back to me" value={f.mySentBack.length} note="To correct and resubmit, or cancel" tone={f.mySentBack.length ? 'warning' : 'neutral'} onClick={toAssets} action="Correct" />
        <Card label="My requests waiting" value={f.myWaiting.length} note={waitingNote(f.myWaiting)} onClick={toAssets} action="View requests" />
        <Card
          label="In store over 30 days"
          value={plural(f.staleFixedUnits, 'fixed asset')}
          note={`and ${plural(f.staleConsumables, 'consumable item')}: should have been issued by now`}
          tone={f.staleFixedUnits || f.staleConsumables ? 'warning' : 'neutral'}
          onClick={toAssets}
          action="See them"
        />
        <Card label="Entered this week" value={plural(f.myThisWeek, 'request')} note="Receipts, issues, transfers and disposals" onClick={toAssets} action="Receive or issue" />
        <Card
          label="Physical Counts"
          value={
            <div className="flex flex-col">
              <div className="flex items-baseline gap-1.5">
                <span className="text-3xl font-extrabold tracking-tight">{f.countTotalItems}</span>
                <span className="text-base font-bold text-slate-700">items</span>
              </div>
              <div className="mt-0.5 text-xs font-bold text-purple-700 tabular-nums">
                ({f.countTotalUnits.toLocaleString()} total units)
              </div>
            </div>
          }
          note={
            <div className="mt-2.5 pt-2 border-t border-purple-100/90">
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    toCountAssets('FIXED');
                  }}
                  className="rounded-lg bg-purple-50/70 p-2 border border-purple-100/80 text-left hover:bg-purple-100/80 transition-colors cursor-pointer group/tile"
                  title="Filter to Fixed Assets count items"
                >
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-purple-900/70 group-hover/tile:text-purple-900">
                    Fixed
                  </span>
                  <span className="block text-xs font-extrabold text-slate-900 tabular-nums">
                    {f.countFixedItems} <span className="font-normal text-[10px] text-slate-500">items</span>
                  </span>
                  <span className="block text-[11px] font-semibold text-purple-900 tabular-nums">
                    {f.countFixedUnits.toLocaleString()} <span className="font-normal text-[10px] text-slate-500">units</span>
                  </span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    toCountAssets('CONSUMABLE');
                  }}
                  className="rounded-lg bg-purple-50/70 p-2 border border-purple-100/80 text-left hover:bg-purple-100/80 transition-colors cursor-pointer group/tile"
                  title="Filter to Consumables count items"
                >
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-purple-900/70 group-hover/tile:text-purple-900">
                    Consumable
                  </span>
                  <span className="block text-xs font-extrabold text-slate-900 tabular-nums">
                    {f.countConsumableItems} <span className="font-normal text-[10px] text-slate-500">items</span>
                  </span>
                  <span className="block text-[11px] font-semibold text-purple-900 tabular-nums">
                    {f.countConsumableUnits.toLocaleString()} <span className="font-normal text-[10px] text-slate-500">units</span>
                  </span>
                </button>
              </div>
            </div>
          }
          tone={f.countTotalItems ? 'purple' : 'neutral'}
          onClick={() => toCountAssets()}
          action="See count items"
        />
      </div>
    </div>
  );
};
