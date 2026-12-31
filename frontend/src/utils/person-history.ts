import { Employee, ItemWithRelations } from '../types/asset-management';

/**
 * What a person has held and handed on, read from the approved movements in each record's history: issued to them,
 * transferred to or from them, returned by them to the store. The history names people as written on the record
 * ("Almaz Ayana" or "Almaz Ayana (Agronomist)"), so a person is matched on their full name.
 */

export interface PersonEvent {
  key: string;
  itemId: string;
  form: 'Model 22' | 'Model 21';
  text: string;
  /** Ethiopian date as the history records it */
  dateEc: string;
  dateGc: string;
  slipNumber?: string;
}

/** "Almaz Ayana (Agronomist)" or "Almaz Ayana" names Almaz Ayana */
const names = (entity: string | undefined, fullName: string) =>
  !!entity && !!fullName && (entity === fullName || entity.startsWith(`${fullName} (`));

/** "Hana Tesfaye (Systems Officer)" → "Hana Tesfaye"; a store's status in brackets goes too */
const plain = (entity?: string) => (entity ?? '').replace(/\s*\([^)]*\)\s*$/, '').trim();

/** A placeholder number a receipt had before its voucher number was known is no number */
const slipOf = (n?: string) => (n && !/^PENDING-/i.test(n) ? n : undefined);

export function personHistory(items: ItemWithRelations[], person: Pick<Employee, 'fullNameEn'>): PersonEvent[] {
  const name = person.fullNameEn?.trim() ?? '';
  if (!name) return [];
  const first = name.split(/\s+/)[0];
  const seen = new Set<string>();
  const events: PersonEvent[] = [];
  for (const item of items) {
    for (const h of item.history ?? []) {
      let form: PersonEvent['form'] | null = null;
      let text = '';
      if (h.action === 'STOCK_OUT_APPROVED' && names(h.toEntity, name)) {
        form = 'Model 22';
        text = `${item.name} issued to ${first}`;
      } else if (h.action === 'TRANSFER_APPROVED' && names(h.toEntity, name)) {
        form = 'Model 21';
        const from = plain(h.fromEntity);
        text = `${item.name} transferred to ${first}${from && from !== 'Store' ? ` from ${from}` : ''}`;
      } else if (h.action === 'TRANSFER_APPROVED' && names(h.fromEntity, name)) {
        form = 'Model 21';
        const to = plain(h.toEntity);
        text = `${item.name} transferred from ${first}${to && to !== 'Store' ? ` to ${to}` : ''}`;
      } else if (h.action === 'RETURN_APPROVED' && names(h.fromEntity, name)) {
        form = 'Model 21';
        text = `${item.name} returned to the store by ${first}`;
      }
      if (!form) continue;
      // A partial issue or transfer is written on the batch and on the record split off it: list it once
      const key = `${h.action}|${slipOf(h.ifmisSlipNumber) ?? ''}|${item.name}|${h.dateGc}|${text}`;
      if (seen.has(key)) continue;
      seen.add(key);
      events.push({ key: `${item.id}-${h.id}`, itemId: item.id, form, text, dateEc: h.dateEc, dateGc: h.dateGc, slipNumber: slipOf(h.ifmisSlipNumber) });
    }
  }
  // Newest first
  return events.sort((a, b) => String(b.dateGc).localeCompare(String(a.dateGc)));
}
