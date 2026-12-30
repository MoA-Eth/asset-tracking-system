import { ApprovalStatus, ItemStatus, ItemWithRelations, TransactionApproval } from '../types/asset-management';
import { costOf } from './item-cost';

/**
 * Store records read the same way everywhere: the Assets register and the People page share these, so a request
 * waiting on a record, or what can still be issued, never differs between the two.
 */

/** The open requests of each record, oldest first: several issue requests can wait on one record */
export function openRequestsByItem(approvals: TransactionApproval[]): Map<string, TransactionApproval[]> {
  const map = new Map<string, TransactionApproval[]>();
  for (const a of approvals) {
    if (a.status === ApprovalStatus.PENDING) map.set(a.itemId, [...(map.get(a.itemId) ?? []), a]);
  }
  const when = (a: TransactionApproval) => String(a.createdAt ?? a.createdAtGc ?? '');
  for (const list of map.values()) list.sort((x, y) => when(x).localeCompare(when(y)));
  return map;
}

/** The open request a record is known by: the oldest */
export function firstOpenRequest(open: Map<string, TransactionApproval[]>): Map<string, TransactionApproval> {
  return new Map([...open].map(([id, list]) => [id, list[0]] as const));
}

/**
 * What the issue form may offer: records in store with no transfer, return or disposal waiting on them. Units already
 * asked for on issues still waiting are noted, as those can still be requested from what is left.
 */
export function issuableItems(items: ItemWithRelations[], approvals: TransactionApproval[]): ItemWithRelations[] {
  const onIssues = new Map<string, number>();
  const blocked = new Set<string>();
  for (const a of approvals) {
    if (a.status !== ApprovalStatus.PENDING) continue;
    if (a.transactionType !== 'STOCK_OUT') blocked.add(a.itemId);
    else onIssues.set(a.itemId, (onIssues.get(a.itemId) ?? 0) + (Number(a.requestDetails?.quantity) || 0));
  }
  return items.flatMap((i): ItemWithRelations[] => {
    if (blocked.has(i.id)) return [];
    if (i.status !== ItemStatus.AVAILABLE && i.status !== ItemStatus.PENDING_STOCK_OUT) return [];
    return onIssues.get(i.id) ? [{ ...i, unitsOnPendingIssues: onIssues.get(i.id) }] : [i];
  });
}

/** What one person holds: their issued records (a partial issue is its own record, split off the batch) */
export interface Holdings {
  items: ItemWithRelations[];
  units: number;
  value: number;
}

/** Each employee's holdings, by employee id. Records held by an outside organization belong to no employee */
export function holdingsByEmployee(items: ItemWithRelations[]): Map<string, Holdings> {
  const map = new Map<string, Holdings>();
  for (const i of items) {
    if (i.status !== ItemStatus.ISSUED && i.status !== ItemStatus.UNDER_TRANSFER) continue;
    if (!i.currentCustodianId || i.heldByOrganization) continue;
    const units = Number(i.quantity) || 1;
    const h = map.get(i.currentCustodianId) ?? { items: [], units: 0, value: 0 };
    h.items.push(i);
    h.units += units;
    h.value += units * costOf(i);
    map.set(i.currentCustodianId, h);
  }
  return map;
}

/** What can be disposed of: records in store with no request of any kind waiting on them */
export function disposableItems(items: ItemWithRelations[], approvals: TransactionApproval[]): ItemWithRelations[] {
  const waiting = new Set(approvals.filter((a) => a.status === ApprovalStatus.PENDING).map((a) => a.itemId));
  return items.filter((i) => i.status === ItemStatus.AVAILABLE && !waiting.has(i.id));
}
