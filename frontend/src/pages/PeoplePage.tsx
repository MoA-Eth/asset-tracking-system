import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { usePageTitle } from '../utils/page-title';
import { AlertCircle, ArrowLeft, ArrowRightLeft, PackageMinus, Printer, RefreshCw, Search, Undo2, X } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import {
  Department,
  Employee,
  ItemWithRelations,
  Location,
  Model21Voucher,
  Model22Voucher,
  TransactionApproval,
  UserRole,
} from '../types/asset-management';
import { StockOutForm } from '../components/assets/IssueForm';
import { TransferForm } from '../components/assets/TransferForm';
import { Model22PrintModal } from '../components/ui/Model22PrintModal';
import { Model21PrintModal } from '../components/ui/Model21PrintModal';
import { btn, table } from '../components/ui/theme';
import { formatETBTotal } from '../utils/eth-date';
import { valueOf } from '../utils/item-cost';
import { firstOpenRequest, holdingsByEmployee, issuableItems, openRequestsByItem, Holdings } from '../utils/store-data';
import { onStoreAction, requestPerson, StoreOp, takeIfmisForm, takePerson, takeStoreAction } from '../utils/store-action';
import { requestOpenItem } from '../components/assets/slip-groups';
import { RecordDetailModal } from '../components/ui/RecordDetailModal';
import { CustodyListModal } from '../components/ui/CustodyListModal';
import { personHistory } from '../utils/person-history';

/**
 * Who holds what, read from the person's side. Issue, transfer and return start here: pick the person, then what
 * they receive or hand on. The forms are the register's own, so what they record is the same.
 */

type Show = 'holders' | 'left' | 'all';
type Form = { kind: 'issue' } | { kind: 'transfer' | 'return'; itemIds: string[] };

/** The top bar's title while the picker serves one of the store operations */
const PICK_PAGE: Record<'issue' | 'transfer' | 'return', { title: string; subtitle: string }> = {
  issue: { title: 'Issue items', subtitle: 'Model 22: sign items out to a person' },
  transfer: { title: 'Transfer items', subtitle: 'Model 21: move items from one person to another' },
  return: { title: 'Return items', subtitle: 'Model 21: bring items back to the store' },
};

const NO_HOLDINGS: Holdings = { items: [], units: 0, value: 0 };

const PICK_TEXT: Record<'issue' | 'transfer' | 'return', { title: string; hint: string }> = {
  issue: { title: 'Who is receiving?', hint: 'Choose the person. The items and the Model 22 come next.' },
  transfer: { title: 'Who holds the items now?', hint: 'Choose the person, tick what moves, then who gets it.' },
  return: { title: 'Who is bringing items back?', hint: 'Choose the person, then tick what comes back to the store.' },
};

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('');

const sinceOf = (item: ItemWithRelations) => item.history?.[item.history.length - 1]?.dateEc ?? '';

interface PeoplePageProps {
  onNavigate: (tab: string) => void;
}

export const PeoplePage: React.FC<PeoplePageProps> = ({ onNavigate }) => {
  const { user } = useAuth();
  const can = (permission: string) => user?.role === UserRole.SUPER_ADMIN || (user?.permissions?.includes(permission) ?? false);
  const canIssue = can('stock-out.write');
  const canTransfer = can('transfers.write');
  // A Manager reads this as a report: no requests to see, so none are shown as waiting
  const readsRequests = can('approvals.read');
  // The item page is the register's; a reader of reports alone sees the item's details in a window instead
  const opensItemPage = user?.allowedTabs?.includes('assets') ?? false;
  const [viewingItemId, setViewingItemId] = useState<string | null>(null);
  const [printingCustody, setPrintingCustody] = useState(false);

  const [items, setItems] = useState<ItemWithRelations[]>([]);
  const [approvals, setApprovals] = useState<TransactionApproval[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [query, setQuery] = useState('');
  const [department, setDepartment] = useState('ALL');
  const [show, setShow] = useState<Show>('holders');
  // The operation a person is being chosen for (from the menu's Operations), if any
  const [pick, setPick] = useState<'issue' | 'transfer' | 'return' | null>(null);
  usePageTitle(pick ? PICK_PAGE[pick] : null);
  const [personId, setPersonId] = useState<string | null>(null);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [form, setForm] = useState<Form | null>(null);
  const [voucher22, setVoucher22] = useState<Model22Voucher | null>(null);
  const [voucher21, setVoucher21] = useState<Model21Voucher | null>(null);
  // An IFMIS voucher from Import from IFMIS that needed a look: its form opens with the file read in
  const [ifmisSlip, setIfmisSlip] = useState<File | undefined>(undefined);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [itemsRes, approvalsRes, empsRes, deptsRes, locsRes] = await Promise.all([
        api.getItems(),
        readsRequests ? api.getApprovals() : Promise.resolve([] as TransactionApproval[]),
        // People who left can still hold items: they are the ones to collect from
        api.getEmployees(undefined, { includeInactive: true }),
        api.getDepartments(),
        api.getLocations(),
      ]);
      setItems(itemsRes);
      setApprovals(approvalsRes);
      setEmployees(empsRes);
      setDepartments(deptsRes);
      setLocations(locsRes);
    } catch (err) {
      setError((err instanceof Error && err.message) || 'The people and their assets could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [readsRequests]);

  useEffect(() => {
    load();
  }, [load]);

  // Asked for by another page: open them straight away
  useEffect(() => {
    const id = takePerson();
    if (id) setPersonId(id);
    const fromIfmis = takeIfmisForm(['issue', 'transfer', 'return']);
    if (fromIfmis && (fromIfmis.op === 'issue' || fromIfmis.op === 'transfer' || fromIfmis.op === 'return')) {
      setIfmisSlip(fromIfmis.file);
      setPick(fromIfmis.op);
      setShow(fromIfmis.op === 'issue' ? 'all' : 'holders');
      if (fromIfmis.personId) {
        setPersonId(fromIfmis.personId);
        setForm(fromIfmis.op === 'issue' ? { kind: 'issue' } : { kind: fromIfmis.op, itemIds: fromIfmis.itemIds ?? [] });
      }
    }
  }, []);

  // Issue, Transfer or Return chosen under Operations: choose the person first
  useEffect(() => {
    const begin = (op: StoreOp) => {
      if (op !== 'issue' && op !== 'transfer' && op !== 'return') return;
      setPick(op);
      setPersonId(null);
      setForm(null);
      setTicked(new Set());
      // Transfers and returns are of what someone holds; anyone may receive an issue
      setShow(op === 'issue' ? 'all' : 'holders');
    };
    const op = takeStoreAction(['issue', 'transfer', 'return']);
    if (op) begin(op);
    return onStoreAction((next) => {
      // Taking it clears it, so the page does not start it again on its next visit
      if (takeStoreAction(['issue', 'transfer', 'return'])) begin(next);
    });
  }, []);

  const holdings = useMemo(() => holdingsByEmployee(items), [items]);
  const openByItem = useMemo(() => openRequestsByItem(approvals), [approvals]);
  const pendingByItem = useMemo(() => firstOpenRequest(openByItem), [openByItem]);
  const availableItems = useMemo(() => issuableItems(items, approvals), [items, approvals]);
  const deptName = useMemo(() => new Map(departments.map((d) => [d.id, d.nameEn])), [departments]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return employees
      .map((e) => ({ e, h: holdings.get(e.id) ?? NO_HOLDINGS }))
      .filter(({ e, h }) => {
        if (department !== 'ALL' && e.departmentId !== department) return false;
        if (q && !`${e.fullNameEn} ${e.payrollId} ${e.jobTitle ?? ''}`.toLowerCase().includes(q)) return false;
        // An issue goes to someone still working here
        if (pick === 'issue' && e.isActive === false) return false;
        if (show === 'holders') return h.items.length > 0;
        if (show === 'left') return e.isActive === false && h.items.length > 0;
        return true;
      })
      .sort((a, b) => b.h.value - a.h.value || a.e.fullNameEn.localeCompare(b.e.fullNameEn));
  }, [employees, holdings, query, department, show, pick]);

  const leftHolding = useMemo(
    () => employees.filter((e) => e.isActive === false && (holdings.get(e.id)?.items.length ?? 0) > 0).length,
    [employees, holdings],
  );

  const person = personId ? employees.find((e) => e.id === personId) : undefined;
  const personHoldings = person ? holdings.get(person.id) ?? NO_HOLDINGS : NO_HOLDINGS;

  const openPerson = (id: string) => {
    setPersonId(id);
    setTicked(new Set());
    // Chosen to receive an issue: the form opens straight away (so does a transfer or return read from IFMIS)
    setForm(pick === 'issue' ? { kind: 'issue' } : ifmisSlip && pick ? { kind: pick, itemIds: [] } : null);
  };
  const backToList = () => {
    setPersonId(null);
    setForm(null);
    setTicked(new Set());
  };
  const saved = async () => {
    setForm(null);
    setIfmisSlip(undefined);
    setTicked(new Set());
    setPick(null);
    await load();
  };

  if (loading) {
    return (
      <div role="status" className="py-16 text-center text-sm text-slate-500">
        Loading people…
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-8 rounded-[10px] bg-red-50 border border-red-200 text-center space-y-3 max-w-md mx-auto my-12">
        <AlertCircle className="w-8 h-8 text-red-600 mx-auto" />
        <h3 className="text-sm font-bold text-red-900">The people could not be loaded</h3>
        <p className="text-xs text-red-700">{error}</p>
        <button type="button" onClick={() => { setLoading(true); load(); }} className={btn.secondary}>
          <RefreshCw className="w-3.5 h-3.5" />
          Try again
        </button>
      </div>
    );
  }

  // ─── One person ───────────────────────────────────────────────────────────
  if (person) {
    const first = person.fullNameEn.split(/\s+/)[0];
    const choosable = personHoldings.items.filter((i) => !pendingByItem.has(i.id));
    const allTicked = choosable.length > 0 && choosable.every((i) => ticked.has(i.id));
    const tickedIds = personHoldings.items.filter((i) => ticked.has(i.id)).map((i) => i.id);
    // What they held before and handed on, newest first
    const history = personHistory(items, person);
    const openItem = (itemId: string) => {
      if (!opensItemPage) return setViewingItemId(itemId);
      // Back from the item returns to this person
      requestOpenItem(itemId, { tab: 'people', label: person.fullNameEn, onBack: () => requestPerson(person.id) });
      onNavigate('assets');
    };
    const toggle = (id: string) =>
      setTicked((t) => {
        const next = new Set(t);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });

    return (
      <div className="space-y-3 animate-fadeIn">
        <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs">
          <button type="button" onClick={backToList} className="inline-flex items-center gap-1 font-medium text-moa-green hover:underline cursor-pointer">
            <ArrowLeft className="h-3.5 w-3.5" />
            {pick ? 'Choose another person' : 'Who holds what'}
          </button>
          <span className="text-slate-400">/</span>
          <span className="text-slate-600">{person.fullNameEn}</span>
        </nav>

        <section className="rounded-[10px] border border-line-soft bg-white p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <span aria-hidden="true" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-sm font-bold text-moa-green-deep">
              {initialsOf(person.fullNameEn)}
            </span>
            <div className="min-w-0">
              <h1 className="flex flex-wrap items-center gap-2 text-lg font-bold text-ink">
                {person.fullNameEn}
                {person.isActive === false && (
                  <span className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-xs font-semibold text-rose-700">No longer active</span>
                )}
              </h1>
              <p className="text-sm text-ink-muted">
                {[person.jobTitle, person.payrollId, deptName.get(person.departmentId)].filter(Boolean).join(' · ')}
              </p>
              <p className="mt-0.5 text-sm text-ink-muted">
                Holds <strong className="text-ink">{personHoldings.items.length} {personHoldings.items.length === 1 ? 'record' : 'records'}</strong>
                {' '}({personHoldings.units} {personHoldings.units === 1 ? 'unit' : 'units'}) worth <strong className="text-ink">{formatETBTotal(personHoldings.value)}</strong>
              </p>
            </div>
          </div>
          {!form && (
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setPrintingCustody(true)} className={btn.secondary}>
                <Printer className="h-4 w-4" />
                Print custody list
              </button>
              {canIssue && person.isActive !== false && (
                <button type="button" onClick={() => setForm({ kind: 'issue' })} className={btn.primary}>
                  <PackageMinus className="h-4 w-4" />
                  Issue to {first}
                </button>
              )}
              {canTransfer && personHoldings.items.length > 0 && (
                <>
                  <button
                    type="button"
                    disabled={tickedIds.length === 0}
                    title={tickedIds.length === 0 ? `Tick ${first}'s items to transfer first` : undefined}
                    onClick={() => setForm({ kind: 'transfer', itemIds: tickedIds })}
                    className={`${btn.secondary} disabled:opacity-50 disabled:cursor-not-allowed`}
                  >
                    <ArrowRightLeft className="h-4 w-4" />
                    Transfer{tickedIds.length > 0 ? ` ${tickedIds.length}` : ''}
                  </button>
                  <button
                    type="button"
                    disabled={tickedIds.length === 0}
                    title={tickedIds.length === 0 ? `Tick the items ${first} is returning first` : undefined}
                    onClick={() => setForm({ kind: 'return', itemIds: tickedIds })}
                    className={`${btn.secondary} disabled:opacity-50 disabled:cursor-not-allowed`}
                  >
                    <Undo2 className="h-4 w-4" />
                    Return{tickedIds.length > 0 ? ` ${tickedIds.length}` : ''} to store
                  </button>
                </>
              )}
            </div>
          )}
        </section>

        {form ? (
          <section aria-label={form.kind === 'issue' ? `Issue to ${person.fullNameEn}` : form.kind === 'return' ? `Return from ${person.fullNameEn}` : `Transfer from ${person.fullNameEn}`} className="rounded-[10px] border border-line-soft bg-white">
            <header className="flex items-center justify-between gap-3 border-b border-line-soft px-5 py-3.5">
              <h2 className="text-lg font-bold text-ink">
                {form.kind === 'issue' ? `Issue to ${person.fullNameEn}` : form.kind === 'return' ? `Return to store from ${person.fullNameEn}` : `Transfer from ${person.fullNameEn}`}
                <span className="ml-2 text-xs font-semibold text-ink-muted">{form.kind === 'issue' ? 'Model 22' : 'Model 21'}</span>
              </h2>
              <button type="button" onClick={() => setForm(null)} aria-label="Close the form" className="inline-flex h-8 w-8 items-center justify-center rounded-[3px] text-slate-500 hover:bg-slate-100 hover:text-ink cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </header>
            <div className="px-5 py-5">
              {form.kind === 'issue' ? (
                <StockOutForm
                  key={`issue-to-${person.id}`}
                  availableItems={availableItems}
                  departments={departments}
                  employees={employees.filter((e) => e.isActive !== false)}
                  initialRecipientId={person.id}
                  initialSlip={ifmisSlip}
                  onCancel={() => setForm(null)}
                  onSuccess={(_result, voucher) => {
                    if (voucher) setVoucher22(voucher);
                    void saved();
                  }}
                />
              ) : (
                <TransferForm
                  key={`${form.kind}-${person.id}-${form.itemIds.join(',')}`}
                  items={items}
                  employees={employees.filter((e) => e.isActive !== false)}
                  departments={departments}
                  locations={locations}
                  pendingByItem={pendingByItem}
                  openByItem={openByItem}
                  initialItemIds={form.itemIds}
                  asReturn={form.kind === 'return'}
                  slip={ifmisSlip}
                  onCancel={() => setForm(null)}
                  onSaved={(voucher) => {
                    if (voucher) setVoucher21(voucher);
                    void saved();
                  }}
                />
              )}
            </div>
          </section>
        ) : (
          <div className="grid gap-3 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:items-start">
          <section className="rounded-[10px] border border-line-soft bg-white overflow-hidden">
            <h2 className="border-b border-line-soft px-4 py-3 text-lg font-bold text-ink">
              What {first} holds now
              {(pick === 'transfer' || pick === 'return') && personHoldings.items.length > 0 && (
                <span className="ml-2 text-xs font-medium text-ink-muted">Tick the items to {pick === 'transfer' ? 'transfer' : 'return'}</span>
              )}
            </h2>
            {personHoldings.items.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-ink-muted">{first} holds no assets.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className={table.headRow}>
                      {canTransfer && (
                        <th className="w-10 px-4 py-2">
                          <input
                            type="checkbox"
                            aria-label={`Tick all of ${first}'s items`}
                            checked={allTicked}
                            onChange={() => setTicked(allTicked ? new Set() : new Set(choosable.map((i) => i.id)))}
                            className="h-4 w-4 accent-moa-green cursor-pointer"
                          />
                        </th>
                      )}
                      <th className="px-4 py-2 font-normal">Item</th>
                      <th className="px-3 py-2 font-normal text-right">Quantity</th>
                      <th className="px-3 py-2 font-normal text-right">Value</th>
                      <th className="px-3 py-2 font-normal">Since</th>
                      <th className="px-4 py-2 font-normal">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line-soft">
                    {personHoldings.items.map((i) => {
                      const waiting = pendingByItem.get(i.id);
                      const units = Number(i.quantity) || 1;
                      return (
                        <tr key={i.id} className={table.row}>
                          {canTransfer && (
                            <td className="px-4 py-2.5">
                              <input
                                type="checkbox"
                                aria-label={`Tick ${i.name} (${i.itemCode})`}
                                checked={ticked.has(i.id)}
                                disabled={!!waiting}
                                title={waiting ? 'A request is waiting on this item' : undefined}
                                onChange={() => toggle(i.id)}
                                className="h-4 w-4 accent-moa-green cursor-pointer disabled:cursor-not-allowed"
                              />
                            </td>
                          )}
                          <td className="px-4 py-2.5">
                            <button
                              type="button"
                              onClick={() => openItem(i.id)}
                              className="text-left font-semibold text-ink hover:text-moa-green hover:underline cursor-pointer"
                            >
                              {i.name}
                            </button>
                            <span className={`block ${table.code}`}>{i.itemCode}</span>
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{units} {i.uom || 'EA'}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{formatETBTotal(valueOf(i, units))}</td>
                          <td className="px-3 py-2.5 text-ink-muted whitespace-nowrap">{sinceOf(i) || '—'}</td>
                          <td className="px-4 py-2.5 text-ink-muted">
                            {waiting ? 'Request waiting for approval' : i.status === 'UNDER_TRANSFER' ? 'Being transferred' : 'Held'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section aria-label={`History of ${person.fullNameEn}`} className="rounded-[10px] border border-line-soft bg-white">
            <h2 className="border-b border-line-soft px-4 py-3 text-lg font-bold text-ink">History</h2>
            {history.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-ink-muted">No approved issues, transfers or returns yet.</p>
            ) : (
              <ol className="divide-y divide-line-soft px-4">
                {history.map((e) => (
                  <li key={e.key} className="flex gap-3 py-2.5 text-sm">
                    <span className="w-16 shrink-0 pt-px text-xs font-bold text-ink-muted">{e.form}</span>
                    <span className="min-w-0">
                      <button type="button" onClick={() => openItem(e.itemId)} className="text-left text-ink hover:text-moa-green hover:underline cursor-pointer">
                        {e.text}
                      </button>
                      <span className="block text-xs text-ink-muted">
                        {e.dateEc || e.dateGc}
                        {e.slipNumber ? ` · No. ${e.slipNumber}` : ''}
                      </span>
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </section>
          </div>
        )}

        <CustodyListModal
          isOpen={printingCustody}
          onClose={() => setPrintingCustody(false)}
          person={person}
          directorate={deptName.get(person.departmentId)}
          items={personHoldings.items}
          sinceOf={sinceOf}
          printedBy={user?.fullNameEn}
        />
        <Model22PrintModal isOpen={!!voucher22} voucher={voucher22} onClose={() => setVoucher22(null)} />
        <Model21PrintModal isOpen={!!voucher21} voucher={voucher21} onClose={() => setVoucher21(null)} />
        {viewingItemId && <RecordDetailModal itemId={viewingItemId} onClose={() => setViewingItemId(null)} />}
      </div>
    );
  }

  // ─── Everyone ─────────────────────────────────────────────────────────────
  const showOptions: { id: Show; label: string }[] = [
    { id: 'holders', label: 'Holding items' },
    { id: 'left', label: `Left, still holding${leftHolding ? ` (${leftHolding})` : ''}` },
    { id: 'all', label: 'Everyone' },
  ];

  return (
    <div className="space-y-3 animate-fadeIn">
      {pick ? (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-emerald-200 bg-emerald-50 px-4 py-3">
          <div>
            <p className="text-sm font-bold text-emerald-900">{PICK_TEXT[pick].title}</p>
            <p className="text-xs text-emerald-800">{PICK_TEXT[pick].hint}</p>
          </div>
          <button type="button" onClick={() => onNavigate('home')} className={btn.secondary}>
            Cancel
          </button>
        </div>
      ) : null}

      <div className="flex flex-wrap items-end gap-2.5">
        <label className="flex min-w-[220px] flex-1 flex-col gap-1 text-xs font-semibold text-ink-muted">
          Search
          <span className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name, employee ID or job title…" className={table.search} />
          </span>
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold text-ink-muted">
          Directorate
          <select
            value={department}
            onChange={(e) => setDepartment(e.target.value)}
            className="h-10 min-w-[200px] rounded-[3px] border border-field bg-white px-3 text-sm font-normal text-ink hover:border-field-hover focus:border-focus-ring focus:outline-none focus:shadow-[inset_0_0_0_1px_var(--color-focus-ring)]"
          >
            <option value="ALL">All directorates</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>{d.nameEn}</option>
            ))}
          </select>
        </label>
        <div role="group" aria-label="Show" className="flex h-10 overflow-hidden rounded-[3px] border border-line">
          {showOptions.map((o) => (
            <button
              key={o.id}
              type="button"
              aria-pressed={show === o.id}
              onClick={() => setShow(o.id)}
              className={`px-3.5 text-sm font-semibold transition-colors cursor-pointer ${show === o.id ? 'bg-moa-green text-white' : 'bg-white text-ink hover:bg-slate-50'}`}
            >
              {o.label}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-x-auto rounded-[10px] border border-line-soft bg-white">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className={table.headRow}>
              <th className="px-4 py-2 font-normal">Person</th>
              <th className="px-3 py-2 font-normal">Directorate</th>
              <th className="px-3 py-2 font-normal text-right">Units held</th>
              <th className="px-3 py-2 font-normal text-right">Value</th>
              <th className="px-4 py-2 font-normal text-right">
                <span className="sr-only">Open</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line-soft">
            {rows.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-ink-muted">
                  {show === 'left' ? 'Nobody who has left still holds items.' : 'Nobody matches.'}
                </td>
              </tr>
            )}
            {rows.map(({ e, h }) => (
              <tr key={e.id} className={table.row}>
                <td className="px-4 py-2.5">
                  <span className="flex items-center gap-2.5">
                    <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-xs font-bold text-moa-green-deep">
                      {initialsOf(e.fullNameEn)}
                    </span>
                    <span className="min-w-0">
                      <span className="font-semibold text-ink">{e.fullNameEn}</span>
                      <span className="block text-xs text-ink-muted">
                        {[e.payrollId, e.jobTitle].filter(Boolean).join(' · ')}
                        {e.isActive === false && <span className="ml-1 font-semibold text-rose-700">· no longer active</span>}
                      </span>
                    </span>
                  </span>
                </td>
                <td className="px-3 py-2.5 text-slate-700">{deptName.get(e.departmentId) ?? '—'}</td>
                <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{h.items.length > 0 ? h.units : '—'}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{h.items.length > 0 ? formatETBTotal(h.value) : '—'}</td>
                <td className="px-4 py-2.5 text-right">
                  {/* The name in the label tells the rows' buttons apart for a screen reader */}
                  <button
                    type="button"
                    onClick={() => openPerson(e.id)}
                    aria-label={`${pick === 'issue' ? 'Issue to' : pick ? 'Choose' : 'Open'} ${e.fullNameEn}`}
                    className={pick ? btn.primary.replace('h-10', 'h-8') : btn.row}
                  >
                    {pick === 'issue' ? 'Issue to' : pick ? 'Choose' : 'Open'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-ink-muted">
        {rows.length} {rows.length === 1 ? 'person' : 'people'}
      </p>
    </div>
  );
};
