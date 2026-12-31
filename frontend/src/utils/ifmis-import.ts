/**
 * Importing vouchers already approved in IFMIS: each file (a Model 19, 22 or 21 PDF or photo, or the Model 19 Excel/CSV) is read
 * the way the hand forms read it, checked against the register, and turned into the same requests the hand forms send.
 * Nothing is recorded here: a voucher that is ready goes to the Team Leader and Department Head like any other.
 */
import {
  CreateReturnRequest,
  CreateStockInRequest,
  CreateStockOutRequest,
  CreateTransferRequest,
  Department,
  Employee,
  ItemCondition,
  ItemStatus,
  ItemWithRelations,
} from '../types/asset-management';
import {
  isDisposalForm,
  isModel19,
  isModel21,
  isModel22,
  parseModel19,
  parseModel21,
  parseModel21Particulars,
  parseModel22,
  readPdfPages,
  rowsToText,
  sameEmployeeId,
  PdfRow,
} from './slip-reader';
import { ocrRows } from './slip-ocr';
import { receiptsFromRows, readModel19File, stockInRequestFor, StoreOption, ImportReceipt, TEMPLATE_COLUMNS } from './model19-import';
import { findByTag, printedTag } from './asset-tag';
import { nameKey } from '../hooks/useStoreKeepers';
import { departmentLabel } from './department';
import { StoreOp } from './store-action';

export type IfmisForm = 'Model 19' | 'Model 22' | 'Model 21';
/** ready: can be sent as it is · look: something does not match ATS · dup: already in ATS, never recorded twice */
export type VoucherCheck = 'ready' | 'look' | 'dup';

export type ImportRequest =
  | { kind: 'stock-in'; payload: CreateStockInRequest }
  | { kind: 'stock-out'; payload: CreateStockOutRequest }
  | { kind: 'transfer'; payload: CreateTransferRequest }
  | { kind: 'return'; payload: CreateReturnRequest };

export interface ReadVoucher {
  key: string;
  file: File;
  form: IfmisForm;
  /** The hand form that records it */
  op: Exclude<StoreOp, 'dispose'>;
  /** As IFMIS printed it */
  number: string;
  dateGc?: string;
  what: string;
  sub: string;
  items: number;
  check: VoucherCheck;
  note: string;
  /** Who the hand form opens on, when it is fixed there */
  personId?: string;
  itemIds?: string[];
  /** The requests sent for approval, when it is ready (the source file is added when sent) */
  requests: ImportRequest[];
}

/** A file that could not be read as a voucher */
export interface UnreadFile {
  file: File;
  note: string;
}

export interface ImportContext {
  items: ItemWithRelations[];
  employees: Employee[];
  departments: Department[];
  /** Every store location, "Store · Location" */
  stores: StoreOption[];
  /** Where the store man works: the location a receipt goes into when the voucher doesn't say */
  defaultStore?: StoreOption;
  /** The store men of each location, to tell a return (to the store man) from a transfer */
  keepersOf: (locationId: string) => { employeeId: string; payrollId?: string }[];
  userId: string;
}

let seq = 0;
const nextKey = () => `v${++seq}`;
const isPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
const isSheet = (f: File) => /\.(xlsx|csv)$/i.test(f.name) || f.type === 'text/csv';
const isPhoto = (f: File) => f.type.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(f.name);
const round2 = (n: number) => Math.round(n * 100) / 100;
const word = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
/** Every problem found, not only the first: a few in full, then how many more */
const noteOf = (problems: string[], ok: string) =>
  problems.length === 0 ? ok : problems.length <= 3 ? problems.join(' ') : `${problems.slice(0, 3).join(' ')} And ${problems.length - 3} more.`;
/** A photo can be misread: what is read from one is always checked on its form */
const FROM_PHOTO = 'Read from a photo: open it and check every value against the paper.';

const employeeByName = (employees: Employee[], name?: string) => {
  if (!name?.trim()) return undefined;
  const key = nameKey(name);
  const hits = employees.filter((e) => nameKey(e.fullNameEn) === key);
  return hits.length === 1 ? hits[0] : undefined;
};
const employeeOn = (employees: Employee[], payrollId?: string, name?: string) =>
  (payrollId ? employees.find((e) => sameEmployeeId(e.payrollId, payrollId)) : undefined) ?? employeeByName(employees, name);

/** The rows of a CSV, quotes and commas inside quotes kept */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((v) => v.trim()));
}

async function readCsvReceipts(file: File, stores: StoreOption[]): Promise<ImportReceipt[]> {
  const [head, ...body] = parseCsv(await file.text());
  if (!head) throw new Error('The file is empty.');
  const at = new Map(head.map((h, i) => [h.trim().toLowerCase(), i]));
  const missing = ['Model 19 No.', 'Item Description', 'Quantity', 'Unit Price (ETB)'].filter((c) => !at.has(c.toLowerCase()));
  if (missing.length) throw new Error(`Columns ${missing.join(', ')} were not found: use the IFMIS export or the Model 19 template.`);
  return receiptsFromRows(
    body.map((r, n) => ({ row: n + 2, get: (c: (typeof TEMPLATE_COLUMNS)[number]) => { const i = at.get(c.toLowerCase()); return i === undefined ? undefined : r[i]; } })),
    stores,
  );
}

/** A Model 19 receipt as one voucher: ready when its header and every line pass the receive form's checks */
function receiptVoucher(file: File, r: ImportReceipt, ctx: ImportContext, extra: string[] = []): ReadVoucher {
  const problems = [...extra, ...r.problems, ...r.lines.flatMap((l) => l.problems.map((p) => `${l.name || `Row ${l.row}`}: ${p}`))];
  const total = round2(r.lines.reduce((s, l) => s + l.total, 0));
  return {
    key: nextKey(),
    file,
    form: 'Model 19',
    op: 'receive',
    number: r.model19No,
    dateGc: r.receivedDate || undefined,
    what: `Receive from ${r.source || r.buyer || 'supplier not named'}`,
    sub: `ETB ${total.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} · into ${r.storeLabel || 'no store named'}`,
    items: r.lines.length,
    check: problems.length ? 'look' : 'ready',
    note: noteOf(problems, 'Store, items and totals check out.'),
    requests: problems.length ? [] : [{ kind: 'stock-in', payload: stockInRequestFor(r, ctx.userId) }],
  };
}

/** A Model 19 PDF, read into the template's rows so the same checks apply */
function model19FromPdf(file: File, rows: PdfRow[], ctx: ImportContext): ReadVoucher {
  const slip = parseModel19(rows);
  const store = ctx.defaultStore;
  const totalsOff: string[] = [];
  const sheet = slip.lines.map((l, i) => {
    const base = (l.quantity ?? 0) * (l.unitPrice ?? 0);
    const vat = l.totalAmount !== undefined && Math.abs(l.totalAmount - base * 1.15) < Math.max(0.05, base * 0.0005) && Math.abs(l.totalAmount - base) > 0.05;
    if (l.totalAmount !== undefined && !vat && Math.abs(l.totalAmount - base) > Math.max(0.05, base * 0.0005)) {
      totalsOff.push(`${l.description || `Line ${i + 1}`}: the total ${l.totalAmount} is not quantity × unit price (${round2(base)}).`);
    }
    const cells: Partial<Record<(typeof TEMPLATE_COLUMNS)[number], unknown>> = {
      'Model 19 No.': slip.model19No ?? '',
      'PO No.': slip.poNumber ?? '',
      'Received Date (G.C.)': slip.receivedDate ?? '',
      'Transaction Type': slip.transactionType ?? '',
      'Source / Supplier': slip.source ?? '',
      Buyer: slip.buyer ?? '',
      'Program / Project': slip.programName ?? '',
      'Receiving Store': store?.label ?? '',
      'Delivered By': slip.deliveredBy ?? '',
      'IFMIS Item Code': l.itemCode ?? '',
      'Item Description': l.description ?? '',
      UoM: l.uom ?? '',
      Category: l.category ?? '',
      Quantity: l.quantity,
      'Unit Price (ETB)': l.unitPrice,
      'VAT 15%': vat ? 'yes' : 'no',
    };
    return { row: i + 1, get: (c: (typeof TEMPLATE_COLUMNS)[number]) => cells[c] };
  });
  const extra = [...(store ? [] : ['Choose the store the receipts go into, above the list.']), ...totalsOff];
  if (slip.lines.length === 0) extra.push('No item lines could be read.');
  const [receipt] = receiptsFromRows(sheet, ctx.stores);
  const r: ImportReceipt = receipt ?? {
    model19No: slip.model19No ?? '', poNumber: slip.poNumber ?? '', receivedDate: slip.receivedDate ?? '', transactionType: slip.transactionType ?? '',
    source: slip.source ?? '', buyer: slip.buyer ?? '', programName: slip.programName ?? '', storeLabel: store?.label ?? '', deliveredBy: '', lines: [], problems: [],
  };
  return receiptVoucher(file, r, ctx, extra);
}

/** A Model 22: who receives it, and each line matched to store stock with that IFMIS item code (oldest first) */
function model22FromPdf(file: File, rows: PdfRow[], ctx: ImportContext): ReadVoucher {
  const slip = parseModel22(rows);
  const problems: string[] = [];
  if (slip.vouchers > 1) problems.push(`This file holds ${slip.vouchers} Model 22s: only the first was read. Export them one per file.`);
  const receiver = employeeByName(ctx.employees, slip.receivedBy);
  const destination = slip.destination?.trim().toLowerCase();
  const dept = receiver
    ? ctx.departments.find((d) => d.id === receiver.departmentId)
    : destination ? ctx.departments.find((d) => [d.nameEn, departmentLabel(d)].some((n) => n?.toLowerCase() === destination)) : undefined;
  if (!receiver) problems.push(slip.receivedBy ? `${slip.receivedBy} is not an employee in ATS, or more than one has that name.` : 'The voucher names no one who received the items.');
  const taken = new Map<string, number>();
  const lines: { itemId: string; quantity: number }[] = [];
  const groups = new Map<string, { code: string; quantity: number; name: string }>();
  for (const l of slip.lines) {
    const code = l.itemCode?.trim() ?? '';
    const g = groups.get(code) ?? { code, quantity: 0, name: l.description ?? code };
    g.quantity += l.quantity ?? 0;
    groups.set(code, g);
  }
  for (const g of groups.values()) {
    if (!g.code) { problems.push(`${g.name}: the line has no IFMIS item code.`); continue; }
    const stock = ctx.items
      .filter((i) => i.status === ItemStatus.AVAILABLE && i.ifmisItemCode?.trim() === g.code)
      .sort((a, b) => (a.ifmisSlipDateGc || '').localeCompare(b.ifmisSlipDateGc || ''));
    let need = g.quantity || 1;
    for (const s of stock) {
      if (need <= 0) break;
      const free = (Number(s.quantity) || 1) - (taken.get(s.id) ?? 0);
      if (free <= 0) continue;
      const q = Math.min(free, need);
      lines.push({ itemId: s.id, quantity: q });
      taken.set(s.id, (taken.get(s.id) ?? 0) + q);
      need -= q;
    }
    if (stock.length === 0) problems.push(`Item code ${g.code} (${g.name}) is not in store in ATS.`);
    else if (need > 0) problems.push(`Only ${g.quantity - need} of the ${g.quantity} ${g.name} are in store in ATS.`);
  }
  if (slip.lines.length === 0) problems.push('No item lines could be read.');
  const ok = problems.length === 0;
  const payload: CreateStockOutRequest | undefined = ok
    ? {
        itemId: lines[0].itemId,
        ...(lines.length > 1 ? { lines } : { quantity: lines[0].quantity }),
        recipientType: 'INTERNAL',
        recipientEmployeeId: receiver!.id,
        targetDepartmentId: dept?.id,
        ifmisSlipNumber: slip.model22No ?? '',
        ifmisSlipDateGc: slip.issuedDate ?? '',
        registeredById: ctx.userId,
        transactionType: slip.transactionType,
        destination: dept ? departmentLabel(dept) : slip.destination,
        transportationCost: slip.transportationCost,
      } as CreateStockOutRequest
    : undefined;
  return {
    key: nextKey(),
    file,
    form: 'Model 22',
    op: 'issue',
    number: slip.model22No ?? '',
    dateGc: slip.issuedDate,
    what: `Issue to ${receiver?.fullNameEn ?? slip.receivedBy ?? slip.destination ?? 'someone not named'}`,
    sub: [receiver?.jobTitle, dept ? departmentLabel(dept) : slip.destination].filter(Boolean).join(' · ') || word(slip.lines.length, 'line'),
    items: slip.lines.reduce((s, l) => s + (l.quantity ?? 0), 0) || slip.lines.length,
    check: ok ? 'ready' : 'look',
    note: noteOf(problems, 'People and items match ATS.'),
    personId: receiver?.id,
    requests: payload ? [{ kind: 'stock-out', payload }] : [],
  };
}

/** A Model 21: a transfer between people, or a return when it goes to the store man of a store */
function model21FromPdf(file: File, rows: PdfRow[], ctx: ImportContext): ReadVoucher {
  const slip = parseModel21(rowsToText(rows));
  const vehicle = parseModel21Particulars(rows);
  const problems: string[] = [];
  const from = employeeOn(ctx.employees, slip.fromEmployeeId, slip.fromName);
  const to = employeeOn(ctx.employees, slip.toEmployeeId, slip.toName);
  const assets = slip.lines.map((line) => ({ line, asset: line.tagNumber ? findByTag(ctx.items, line.tagNumber) : undefined }));
  // The store the voucher returns to: one whose store man receives it
  const returnTo = to ? ctx.stores.find((s) => ctx.keepersOf(s.id).some((k) => k.employeeId === to.id)) : undefined;
  const isReturn = Boolean(returnTo) && assets.every((a) => !a.asset || a.asset.status === ItemStatus.ISSUED);
  for (const { line, asset } of assets) {
    if (!line.tagNumber?.trim()) problems.push(`${line.description ?? 'A line'} has no tag number.`);
    else if (!asset) problems.push(`Tag ${line.tagNumber} is not on the ATS register.`);
    else if (asset.status !== ItemStatus.ISSUED && !(asset.status === ItemStatus.AVAILABLE && !isReturn)) {
      problems.push(`${printedTag(asset)} is ${asset.status === ItemStatus.AVAILABLE ? 'in store' : 'waiting on another request'} in ATS.`);
    } else if (asset.status === ItemStatus.ISSUED && from && asset.currentCustodianId !== from.id) {
      problems.push(`ATS shows ${printedTag(asset)} with ${asset.currentCustodian?.fullNameEn ?? 'someone else'}, not ${from.fullNameEn}.`);
    }
  }
  if (!from && assets.some((a) => a.asset?.status === ItemStatus.ISSUED)) problems.push(`${slip.fromName ?? slip.fromEmployeeId ?? 'The person it is from'} is not an employee in ATS.`);
  if (!to) problems.push(`${slip.toName ?? slip.toEmployeeId ?? 'The person it goes to'} is not an employee in ATS.`);
  if (slip.lines.length === 0) problems.push('No asset lines could be read.');
  const ok = problems.length === 0;
  const number = slip.model21No ?? '';
  const requests: ImportRequest[] = !ok
    ? []
    : assets.map(({ line, asset }, i) => {
        const shared = {
          itemId: asset!.id,
          quantity: Number(asset!.quantity) || 1,
          model21No: number,
          book: slip.book,
          origCost: line.origCost,
          depreciation: line.depreciation,
          bookValue: line.bookValue,
          ...(i === 0 && vehicle.chassisNumber ? { chassisNumber: vehicle.chassisNumber } : {}),
          ...(i === 0 && vehicle.plateNo ? { plateNo: vehicle.plateNo } : {}),
          ...(i === 0 && vehicle.engineNo ? { engineNo: vehicle.engineNo } : {}),
        };
        return isReturn
          ? { kind: 'return' as const, payload: { ...shared, ifmisSlipNumber: number, ifmisSlipDateGc: line.date ?? '', returnReason: `Returned on Model 21 No. ${number}`, condition: ItemCondition.GOOD, returningEmployeeId: from?.id ?? asset!.currentCustodianId ?? undefined, targetStoreLocationId: returnTo!.id, storeRecipientId: to!.id, registeredById: ctx.userId } }
          : { kind: 'transfer' as const, payload: { ...shared, ifmisSlipDateGc: line.date, toEmployeeId: to!.id, toDepartmentId: to!.departmentId || undefined, performedById: ctx.userId, remark: vehicle.remark } };
      });
  const firstName = assets[0]?.asset?.name ?? slip.lines[0]?.description ?? '';
  return {
    key: nextKey(),
    file,
    form: 'Model 21',
    op: isReturn ? 'return' : 'transfer',
    number,
    dateGc: slip.lines.find((l) => l.date)?.date,
    what: isReturn ? `Return from ${from?.fullNameEn ?? slip.fromName ?? 'someone not named'}` : `Transfer: ${from?.fullNameEn ?? slip.fromName ?? 'store'} to ${to?.fullNameEn ?? slip.toName ?? 'someone not named'}`,
    sub: isReturn ? `Into ${returnTo!.label} · condition: good` : slip.lines.length > 1 ? `${firstName} and ${word(slip.lines.length - 1, 'other asset')}` : firstName,
    items: slip.lines.length,
    check: ok ? 'ready' : 'look',
    note: problems.length ? noteOf(problems, '') : (isReturn ? `${from?.fullNameEn ?? 'They'} hold${from ? 's' : ''} ${slip.lines.length === 1 ? 'this item' : 'these items'} in ATS.` : 'People and tags match ATS.'),
    personId: from?.id,
    itemIds: assets.flatMap((a) => (a.asset ? [a.asset.id] : [])),
    requests,
  };
}

/** Reads one file into the vouchers it holds; a file that is not a voucher says why */
export async function readIfmisFile(file: File, ctx: ImportContext): Promise<ReadVoucher[] | UnreadFile> {
  try {
    if (isSheet(file)) {
      const receipts = /\.csv$/i.test(file.name) || file.type === 'text/csv' ? await readCsvReceipts(file, ctx.stores) : await readModel19File(file, ctx.stores);
      if (receipts.length === 0) return { file, note: 'No Model 19 lines were found in it.' };
      return receipts.map((r) => receiptVoucher(file, r, ctx));
    }
    const photo = isPhoto(file);
    if (!isPdf(file) && !photo) return { file, note: 'Not a PDF, photo, Excel or CSV file.' };
    let rows: PdfRow[] = photo ? await ocrRows(file, 1).catch(() => [] as PdfRow[]) : (await readPdfPages(file, 5)).rows;
    let text = rowsToText(rows);
    if (photo && !text.trim()) return { file, note: "Nothing could be read from this photo. Take it again flat and in good light, or use the IFMIS PDF." };
    // A scanned PDF has no text: read it with OCR
    if (!photo && (!text.trim() || !(isModel19(text) || isModel22(text) || isModel21(text)))) {
      try {
        const scanned = await ocrRows(file, 2);
        if (rowsToText(scanned).trim()) { rows = scanned; text = rowsToText(scanned); }
      } catch {
        // Left as read
      }
    }
    if (isDisposalForm(text)) return { file, note: 'This is a disposal form: record it from Dispose under Store operations.' };
    const read = isModel19(text) ? model19FromPdf(file, rows, ctx) : isModel22(text) ? model22FromPdf(file, rows, ctx) : isModel21(text) ? model21FromPdf(file, rows, ctx) : undefined;
    if (read) return [photo ? { ...read, check: read.check === 'ready' ? 'look' : read.check, requests: [], note: read.check === 'ready' ? FROM_PHOTO : `${FROM_PHOTO} ${read.note}` } : read];
    return { file, note: photo ? 'This photo could not be read as a Model 19, 22 or 21.' : 'Not a Model 19, 22 or 21 from IFMIS.' };
  } catch (err) {
    return { file, note: err instanceof Error ? err.message : 'The file could not be read.' };
  }
}

/** The same form and number twice in what was read: the later ones are not recorded again */
export function markRepeats(vouchers: ReadVoucher[]): ReadVoucher[] {
  const seen = new Set<string>();
  return vouchers.map((v) => {
    // As the server compares them: the text before the last run of digits, and that number
    const m = v.number.trim().match(/^(.*?)(\d+)(\D*)$/);
    const id = `${v.form}|${m ? `${m[1].replace(/\s+/g, '').toLowerCase()}#${Number(m[2])}` : v.number.toLowerCase()}`;
    if (!v.number || !seen.has(id)) {
      seen.add(id);
      return v;
    }
    return { ...v, check: 'dup', note: 'The same voucher is in another file here. It is recorded once.', requests: [] };
  });
}

/** The request with the IFMIS file (and the signed copy, when one was added) it was read from */
export function withFiles(r: ImportRequest, sourceUrl: string, signedUrl?: string): ImportRequest {
  const files = { ifmisSourceFileUrl: sourceUrl, ...(signedUrl ? { ifmisSlipAttachmentUrl: signedUrl } : {}) };
  return { ...r, payload: { ...r.payload, ...files } } as ImportRequest;
}

