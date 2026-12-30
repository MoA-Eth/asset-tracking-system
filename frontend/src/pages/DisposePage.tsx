import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, ArrowLeft, RefreshCw, Search, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { ItemCondition, ItemWithRelations, TransactionApproval, UserRole } from '../types/asset-management';
import { requestOpenItem } from '../components/assets/slip-groups';
import { btn, table } from '../components/ui/theme';
import { formatETBTotal } from '../utils/eth-date';
import { valueOf } from '../utils/item-cost';
import { storeLocationLabel } from '../utils/location';
import { disposableItems } from '../utils/store-data';

/**
 * Disposal starts from the items: choose one in store, and its page opens with the disposal form. A disposal form
 * that lists several assets is read in that form, which adds the others.
 */

type Show = 'all' | 'worn';

const CONDITION_WORDS: Record<string, string> = {
  [ItemCondition.NEW]: 'New',
  [ItemCondition.GOOD]: 'Good',
  [ItemCondition.FAIR]: 'Fair',
  [ItemCondition.NEEDS_REPAIR]: 'Needs repair',
  [ItemCondition.DAMAGED]: 'Damaged',
};
const isWorn = (i: ItemWithRelations) => i.condition === ItemCondition.NEEDS_REPAIR || i.condition === ItemCondition.DAMAGED;

interface DisposePageProps {
  onNavigate: (tab: string) => void;
}

export const DisposePage: React.FC<DisposePageProps> = ({ onNavigate }) => {
  const { user } = useAuth();
  const canDispose = user?.role === UserRole.SUPER_ADMIN || (user?.permissions?.includes('disposals.write') ?? false);

  const [items, setItems] = useState<ItemWithRelations[]>([]);
  const [approvals, setApprovals] = useState<TransactionApproval[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [show, setShow] = useState<Show>('all');

  const load = useCallback(async () => {
    setError(null);
    try {
      const [i, a] = await Promise.all([api.getItems(), api.getApprovals()]);
      setItems(Array.isArray(i) ? i : []);
      setApprovals(Array.isArray(a) ? a : []);
    } catch (err) {
      setError((err instanceof Error && err.message) || 'The items in store could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const inStore = useMemo(() => disposableItems(items, approvals), [items, approvals]);
  const worn = useMemo(() => inStore.filter(isWorn).length, [inStore]);
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return inStore
      .filter((i) => (show === 'all' || isWorn(i)) && (!q || `${i.itemCode} ${i.name} ${i.serialNumber ?? ''} ${i.ifmisTagNumber ?? ''}`.toLowerCase().includes(q)))
      // Worn-out items first: those are the ones usually disposed of
      .sort((a, b) => Number(isWorn(b)) - Number(isWorn(a)) || a.name.localeCompare(b.name));
  }, [inStore, query, show]);

  const dispose = (item: ItemWithRelations) => {
    requestOpenItem(item.id, { tab: 'dispose', label: 'Choose what to dispose of' }, 'dispose');
    onNavigate('assets');
  };

  if (!canDispose) {
    return <p className="py-16 text-center text-sm text-ink-muted">This account doesn't dispose of items.</p>;
  }
  if (loading) {
    return (
      <div role="status" className="py-16 text-center text-sm text-slate-500">
        Loading…
      </div>
    );
  }
  if (error) {
    return (
      <div className="p-8 rounded-[10px] bg-red-50 border border-red-200 text-center space-y-3 max-w-md mx-auto my-12">
        <AlertCircle className="w-8 h-8 text-red-600 mx-auto" />
        <h3 className="text-sm font-bold text-red-900">The items could not be loaded</h3>
        <p className="text-xs text-red-700">{error}</p>
        <button type="button" onClick={() => { setLoading(true); load(); }} className={btn.secondary}>
          <RefreshCw className="w-3.5 h-3.5" />
          Try again
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3 animate-fadeIn">
      <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs">
        <button type="button" onClick={() => onNavigate('store-work')} className="inline-flex items-center gap-1 font-medium text-moa-green hover:underline cursor-pointer">
          <ArrowLeft className="h-3.5 w-3.5" />
          Store work
        </button>
        <span className="text-slate-400">/</span>
        <span className="text-slate-600">Dispose</span>
      </nav>

      <header>
        <h1 className="flex items-center gap-2 text-lg font-extrabold text-ink">
          <Trash2 className="h-5 w-5 text-moa-green" />
          Choose what to dispose of
        </h1>
        <p className="text-[13px] text-ink-muted">
          Items in store with no request waiting. Something issued to a person is returned to the store first.
        </p>
      </header>

      <div className="flex flex-wrap items-end gap-2.5">
        <label className="flex min-w-[240px] flex-1 flex-col gap-1 text-xs font-semibold text-ink-muted">
          Search
          <span className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Tag, item or serial number…" className={table.search} />
          </span>
        </label>
        <div role="group" aria-label="Show" className="flex h-10 overflow-hidden rounded-[3px] border border-line">
          {([
            ['all', `All in store (${inStore.length})`],
            ['worn', `Needs repair or damaged (${worn})`],
          ] as [Show, string][]).map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={show === id}
              onClick={() => setShow(id)}
              className={`px-3.5 text-[13px] font-semibold transition-colors cursor-pointer ${show === id ? 'bg-moa-green text-white' : 'bg-white text-ink hover:bg-slate-50'}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-x-auto rounded-[10px] border border-line-soft bg-white">
        <table className="w-full min-w-[760px] text-[13px]">
          <thead>
            <tr className={table.headRow}>
              <th className="px-4 py-2 font-normal">Item</th>
              <th className="px-3 py-2 font-normal">Store</th>
              <th className="px-3 py-2 font-normal">Condition</th>
              <th className="px-3 py-2 font-normal text-right">In store</th>
              <th className="px-3 py-2 font-normal text-right">Value</th>
              <th className="px-4 py-2 font-normal text-right">
                <span className="sr-only">Dispose</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line-soft">
            {rows.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-ink-muted">
                  {inStore.length === 0 ? 'Nothing in store can be disposed of right now.' : 'Nothing matches.'}
                </td>
              </tr>
            )}
            {rows.map((i) => {
              const units = Number(i.balance?.available ?? i.quantity) || 1;
              return (
                <tr key={i.id} className={table.row}>
                  <td className="px-4 py-2.5">
                    <span className="font-semibold text-ink">{i.name}</span>
                    <span className={`block ${table.code}`}>{i.itemCode}</span>
                  </td>
                  <td className="px-3 py-2.5 text-slate-700">{storeLocationLabel(i.storeLocation)}</td>
                  <td className={`px-3 py-2.5 ${isWorn(i) ? 'font-semibold text-amber-800' : 'text-ink-muted'}`}>{CONDITION_WORDS[i.condition] ?? '—'}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">
                    {units} {i.uom || 'EA'}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{formatETBTotal(valueOf(i, units))}</td>
                  <td className="px-4 py-2.5 text-right">
                    <button type="button" onClick={() => dispose(i)} aria-label={`Dispose of ${i.name} (${i.itemCode})`} className={btn.row}>
                      Dispose
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-ink-muted">
        {rows.length} {rows.length === 1 ? 'item' : 'items'}
      </p>
    </div>
  );
};
