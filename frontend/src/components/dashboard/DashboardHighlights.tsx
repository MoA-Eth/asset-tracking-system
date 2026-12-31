import React from 'react';
import { ItemStatus, ItemType, ItemWithRelations } from '../../types/asset-management';
import { daysInStore } from '../assets/asset-state';
import { formatGcToEcText } from '../../utils/eth-date';

/**
 * What has sat in store the longest (issue it before buying new) and who holds the most, beside the dashboard's cards,
 * with the date of the latest IFMIS voucher ATS holds.
 */

export interface LongestInStore {
  id: string;
  name: string;
  itemCode?: string;
  unitsInStore: number;
  uom?: string;
  storeName?: string | null;
  daysInStore: number;
}
export interface TopHolder {
  employeeId: string;
  name: string;
  jobTitle?: string | null;
  departmentName?: string | null;
  items: number;
}
export interface LatestVoucher {
  form: string;
  number: string;
  dateGc: string;
}

const IN_STORE: string[] = [ItemStatus.AVAILABLE, ItemStatus.PENDING_STOCK_OUT, ItemStatus.PENDING_DISPOSAL];
const WITH_PEOPLE: string[] = [ItemStatus.ISSUED, ItemStatus.UNDER_TRANSFER];
const units = (i: ItemWithRelations) => Number(i.quantity) || 1;

/** The same figures from the register's records, for a dashboard that has them already */
export function highlightsOf(items: ItemWithRelations[], today = new Date()): { longest: LongestInStore[]; holders: TopHolder[] } {
  const longest = items
    .filter((i) => IN_STORE.includes(i.status) && !i.parentItemId)
    .map((i) => ({ i, days: daysInStore(i, today) ?? 0 }))
    .sort((a, b) => b.days - a.days)
    .slice(0, 4)
    .map(({ i, days }) => ({ id: i.id, name: i.name, itemCode: i.itemCode, unitsInStore: units(i), uom: i.uom, storeName: i.storeLocation?.name, daysInStore: days }));
  const byHolder = new Map<string, TopHolder>();
  for (const i of items) {
    const who = i.currentCustodian;
    if (!who || !WITH_PEOPLE.includes(i.status)) continue;
    const h = byHolder.get(who.id) ?? { employeeId: who.id, name: who.fullNameEn, jobTitle: who.jobTitle, departmentName: i.assignedDepartment?.nameEn, items: 0 };
    // A supply counts once; an asset by its units
    h.items += (i.itemType ?? ItemType.FIXED) === ItemType.CONSUMABLE ? 1 : units(i);
    byHolder.set(who.id, h);
  }
  const holders = [...byHolder.values()].sort((a, b) => b.items - a.items || a.name.localeCompare(b.name)).slice(0, 4);
  return { longest, holders };
}

const age = (days: number) => (days >= 365 ? `${(days / 365).toFixed(1).replace(/\.0$/, '')} years` : days >= 60 ? `${Math.round(days / 30)} months` : `${days} days`);

const Card: React.FC<{ title: string; subtitle: string; action?: { label: string; onClick: () => void }; children: React.ReactNode }> = ({ title, subtitle, action, children }) => (
  <section aria-label={title} className="min-w-0 rounded-[10px] border border-line-soft bg-white p-5">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <h2 className="text-base font-bold text-ink">{title}</h2>
        <p className="mt-0.5 text-[13px] text-ink-muted">{subtitle}</p>
      </div>
      {action && (
        <button type="button" onClick={action.onClick} className="text-[13px] font-semibold text-moa-green hover:text-moa-green-deep cursor-pointer">
          {action.label}
        </button>
      )}
    </div>
    <ul className="mt-2.5">{children}</ul>
  </section>
);

export const DashboardHighlights: React.FC<{
  longest: LongestInStore[];
  holders: TopHolder[];
  latest?: LatestVoucher | null;
  onSeeStock?: () => void;
  onSeePeople?: () => void;
  onOpenItem?: (id: string) => void;
  onOpenPerson?: (id: string) => void;
}> = ({ longest, holders, latest, onSeeStock, onSeePeople, onOpenItem, onOpenPerson }) => (
  <div className="space-y-2">
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Card title="Longest in store" subtitle="Issue these before buying new" action={onSeeStock ? { label: 'See all', onClick: onSeeStock } : undefined}>
        {longest.length === 0 && <li className="border-t border-line-soft py-2.5 text-[13px] text-ink-muted">Nothing is in store.</li>}
        {longest.map((a) => (
          <li key={a.id} className="flex justify-between gap-3 border-t border-line-soft py-2.5 text-sm">
            <span className="min-w-0">
              {onOpenItem ? (
                <button type="button" onClick={() => onOpenItem(a.id)} className="text-left font-semibold text-ink hover:text-moa-green cursor-pointer">{a.name}</button>
              ) : (
                <strong className="font-semibold text-ink">{a.name}</strong>
              )}
              <span className="block text-[13px] text-ink-muted">{a.unitsInStore} {a.uom || 'EA'}{a.storeName ? ` in ${a.storeName}` : ''}</span>
            </span>
            <strong className={`shrink-0 font-bold ${a.daysInStore >= 365 ? 'text-red-700' : 'text-amber-800'}`}>{age(a.daysInStore)}</strong>
          </li>
        ))}
      </Card>
      <Card title="Who holds the most" subtitle="Items signed out to each person" action={onSeePeople ? { label: 'Everyone', onClick: onSeePeople } : undefined}>
        {holders.length === 0 && <li className="border-t border-line-soft py-2.5 text-[13px] text-ink-muted">No items are with people.</li>}
        {holders.map((h) => (
          <li key={h.employeeId} className="flex justify-between gap-3 border-t border-line-soft py-2.5 text-sm">
            <span className="min-w-0">
              {onOpenPerson ? (
                <button type="button" onClick={() => onOpenPerson(h.employeeId)} className="text-left font-semibold text-ink hover:text-moa-green cursor-pointer">{h.name}</button>
              ) : (
                <strong className="font-semibold text-ink">{h.name}</strong>
              )}
              <span className="block text-[13px] text-ink-muted">{[h.jobTitle, h.departmentName].filter(Boolean).join(' · ')}</span>
            </span>
            <strong className="shrink-0 font-bold text-ink">{h.items} item{h.items === 1 ? '' : 's'}</strong>
          </li>
        ))}
      </Card>
    </div>
    {latest && (
      <p className="text-[13px] text-ink-muted">
        Matches IFMIS up to <strong className="font-semibold text-ink">{formatGcToEcText(latest.dateGc)}</strong>: the latest voucher recorded is {latest.form} {latest.number}.
      </p>
    )}
  </div>
);
