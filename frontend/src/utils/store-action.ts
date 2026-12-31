/**
 * The store's operations, as the menu's Operations offers them. Issue, transfer and return start
 * from the person (the People page, asked to pick one); receiving has its own screen (the Model 19), and disposal
 * one to choose the items. A page hands the next one what to open here, for this visit only.
 */
export type StoreOp = 'receive' | 'issue' | 'transfer' | 'return' | 'dispose';

/** The operations, with the form each is recorded on and the permission it needs */
export const STORE_OPS: { op: StoreOp; label: string; form?: string; permission: string; what: string; start: string }[] = [
  { op: 'receive', label: 'Receive', form: 'M19', permission: 'stock-in.write', what: 'Goods arrived in the store: enter the IFMIS Model 19.', start: 'Start from the Model 19' },
  { op: 'issue', label: 'Issue', form: 'M22', permission: 'stock-out.write', what: 'Give items from the store to a person.', start: 'Start from the person' },
  { op: 'transfer', label: 'Transfer', form: 'M21', permission: 'transfers.write', what: 'Move items one person holds to another person.', start: 'Start from who holds them' },
  { op: 'return', label: 'Return', form: 'M21', permission: 'transfers.write', what: 'A person brings items back to the store.', start: 'Start from the person' },
  { op: 'dispose', label: 'Dispose', permission: 'disposals.write', what: 'Write off, sell or donate damaged or old items.', start: 'Start from the items' },
];

/** The side menu's ids for the operations ("op-issue"…): not pages of their own, they open the page an operation starts on */
export const opTabId = (op: StoreOp) => `op-${op}`;
export const opOfTab = (tab: string): StoreOp | null => {
  const op = tab.startsWith('op-') ? tab.slice(3) : '';
  return STORE_OPS.some((o) => o.op === op) ? (op as StoreOp) : null;
};

/** The page an operation starts on */
export const startTabOf = (op: StoreOp): 'receive' | 'dispose' | 'people' => (op === 'receive' || op === 'dispose' ? op : 'people');

let pending: StoreOp | null = null;
const listeners = new Set<(op: StoreOp) => void>();

/** Asks the page an operation starts on to begin it: the next one to take it does. An open page is told now */
export function requestStoreAction(op: StoreOp): void {
  pending = op;
  listeners.forEach((l) => l(op));
}

/** The operation asked for, once: taking it clears it */
export function takeStoreAction(only?: StoreOp[]): StoreOp | null {
  const op = pending;
  if (!op || (only && !only.includes(op))) return null;
  pending = null;
  return op;
}

/** An already open page hears of a new request (the menu clicked again while on it) */
export function onStoreAction(listener: (op: StoreOp) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

let pendingPerson: string | null = null;

/** Opens a person's page on the next visit to it (another page asked for them) */
export function requestPerson(employeeId: string): void {
  pendingPerson = employeeId;
}

/** The person asked for, once: taking it clears it */
export function takePerson(): string | null {
  const id = pendingPerson;
  pendingPerson = null;
  return id;
}

/** A voucher read on Import from IFMIS that needs a look: its hand form opens with the file read in */
export interface IfmisHandoff {
  op: Exclude<StoreOp, 'dispose'>;
  file: File;
  /** The person the form is for, when ATS knows them */
  personId?: string;
  /** The assets a transfer or return is of, when found on the register */
  itemIds?: string[];
}

let pendingIfmis: IfmisHandoff | null = null;

/** Opens the hand form of an operation on its next visit, with the IFMIS file read in */
export function requestIfmisForm(handoff: IfmisHandoff): void {
  pendingIfmis = handoff;
}

/** The IFMIS file asked for, once, when it is for one of these operations: taking it clears it */
export function takeIfmisForm(only: IfmisHandoff['op'][]): IfmisHandoff | null {
  const h = pendingIfmis;
  if (!h || !only.includes(h.op)) return null;
  pendingIfmis = null;
  return h;
}
