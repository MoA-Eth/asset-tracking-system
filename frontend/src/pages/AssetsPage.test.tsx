import React from 'react';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AssetsPage } from './AssetsPage';
import { applySystemSettings, resetSystemSettings } from '../utils/system-settings';
import { api } from '../api/client';
import { UserRole } from '../types/asset-management';
import { readPdfRows, readPdfPages, PdfRow } from '../utils/slip-reader';
import { ocrRows } from '../utils/slip-ocr';

/** Lines of PDF text as the reader returns them: cells two spaces apart, laid out left to right */
const asRows = (lines: string[]): PdfRow[] =>
  lines.map((line, i) => ({ top: i * 14, cells: line.split(/\s{2,}/).map((text, j) => ({ x: j * 100, text })) }));

const ENCODER = ['stock-in.write', 'stock-out.write', 'transfers.write', 'disposals.write', 'inventory.read'];
const auth = vi.hoisted(() => ({ user: { id: 'enc', payrollId: 'ENC-1', permissions: [] as string[] } }));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), warning: vi.fn() }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('../context/ToastContext', () => ({ useToast: () => toast }));
vi.mock('../utils/slip-reader', async (importOriginal) => {
  const readPdfRows = vi.fn();
  return {
    ...(await importOriginal<typeof import('../utils/slip-reader')>()),
    readPdfRows,
    // The receive form reads pages with their count; by default a one-page PDF with the rows above
    readPdfPages: vi.fn(async (file: File) => ({ rows: await readPdfRows(file), pages: 1, pagesRead: 1 })),
  };
});
// OCR runs in the browser with its own engine: here a scan reads as whatever a test says
vi.mock('../utils/slip-ocr', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../utils/slip-ocr')>()),
  ocrRows: vi.fn(async () => []),
}));
vi.mock('../api/client', () => ({
  api: {
    getOrganizations: vi.fn(async () => []), createOrganization: vi.fn(), getItems: vi.fn(), getDepartments: vi.fn(), getEmployees: vi.fn(), getLocations: vi.fn(), getStores: vi.fn(), getApprovals: vi.fn(),
    getPrograms: vi.fn(async () => []),
    getItemById: vi.fn(), transferItem: vi.fn(), updateTransfer: vi.fn(), registerReturn: vi.fn(), registerStockOut: vi.fn(),
    registerStockIn: vi.fn(), updateStockIn: vi.fn(), uploadSlip: vi.fn(), registerDisposal: vi.fn(), updateDisposal: vi.fn(), setIfmisTag: vi.fn(),
    resubmitApprovals: vi.fn(), cancelApprovals: vi.fn(),
  },
}));

const store = { id: 'LOC-1', name: 'Central Store', storeId: 'S1', storeName: 'Head office', siteName: 'Head office', roomNumber: 'Central Store' };
const holder = { id: 'E1', fullNameEn: 'Bikila Desta', payrollId: 'MOA/1' };
const receiver = { id: 'E2', fullNameEn: 'Kebede Alemu', payrollId: 'MOA/2' };
const item = (id: string, name: string, status: string, extra: object = {}) => ({
  id, itemCode: `MOA-${id}`, name, status, quantity: 1, uom: 'EA', unitCostETB: 1000, category: 'IT_EQUIPMENT',
  ifmisSlipNumber: `M19-${id}`, ifmisSlipDateGc: '2026-09-01', createdAtGc: '2026-09-01T08:00:00Z',
  storeLocationId: 'LOC-1', storeLocation: store, history: [],
  ...(status === 'ISSUED' ? { currentCustodianId: 'E1', currentCustodian: holder } : {}),
  ...extra,
});
const request = (id: string, type: string, itemId: string, extra: object = {}) => ({
  id, transactionType: type, itemId, itemCode: `MOA-${itemId}`, itemName: itemId, ifmisSlipNumber: `REQ-${id}`,
  ifmisSlipDateGc: '2026-10-01', ifmisSlipDateEc: '2019-01-21', status: 'PENDING', currentStage: 1,
  createdAtGc: '2026-10-01T10:00:00Z', createdAtEc: '2019-01-21', purposeOrRemarks: '', requestedById: 'enc', ...extra,
});

// One record in each state an asset passes through
const items = [
  item('R1', 'Scanner', 'PENDING_STOCK_IN'),
  item('S1', 'Desk', 'AVAILABLE', { quantity: 7 }),
  item('S1-1', 'Desk', 'ISSUED', { quantity: 3, parentItemId: 'S1' }),
  item('I1', 'Laptop', 'ISSUED'),
  item('P1', 'Printer', 'ISSUED'),
  item('O1', 'Chair', 'PENDING_STOCK_OUT'),
  item('X1', 'Broken tablet', 'REJECTED'),
  item('D1', 'Old printer', 'DISPOSED'),
  item('Q1', 'Filing cabinet', 'PENDING_DISPOSAL'),
  item('S2', 'Generator', 'AVAILABLE'),
  item('B1', 'Camera', 'AVAILABLE'),
];
const approvals = [
  request('A-R1', 'STOCK_IN', 'R1', { currentStage: 2 }),
  request('A-P1', 'TRANSFER', 'P1', { recipientEmployeeId: 'E2', recipientEmployee: receiver }),
  request('A-O1', 'STOCK_OUT', 'O1', { recipientEmployeeId: 'E2', recipientEmployee: receiver }),
  request('OLD', 'TRANSFER', 'I1', { status: 'APPROVED', reviewedAtGc: '2026-09-20' }),
  // A rejected issue from the batch, then an approved partial issue filed under the unit it created
  request('NO-S1', 'STOCK_OUT', 'S1', { status: 'REJECTED', reviewedAtGc: '2026-09-05', reviewRemarks: 'Wrong slip' }),
  request('ISS', 'STOCK_OUT', 'S1', { status: 'APPROVED', reviewedAtGc: '2026-09-10', requestDetails: { quantity: 3, issuedItemCode: 'MOA-S1-1' } }),
  request('NO', 'STOCK_OUT', 'S2', { status: 'REJECTED', reviewedAtGc: '2026-09-30', reviewRemarks: 'Budget line closed' }),
  request('BACK', 'RETURN', 'B1', { status: 'APPROVED', reviewedAtGc: '2026-09-25' }),
  request('DSP', 'DISPOSAL', 'D1', { status: 'APPROVED', reviewedAtGc: '2026-09-28', requestDetails: { quantity: 1, reason: 'Damaged beyond repair', recipientName: 'Scrap dealer' } }),
  request('A-Q1', 'DISPOSAL', 'Q1', { requestDetails: { quantity: 1, reason: 'Gift / donation', recipientName: 'Kality School' } }),
];

const rowOf = (code: string) => screen.getAllByRole('row').find((r) => within(r).queryByText(code, { exact: true }))!;
const menuFor = async (user: ReturnType<typeof userEvent.setup>, code: string) => {
  await user.click(screen.getByRole('button', { name: `Actions for ${code}` }));
  return screen.getAllByRole('menuitem').map((m) => m.textContent?.trim());
};

beforeEach(() => {
  window.localStorage.clear();
  vi.resetAllMocks();
  applySystemSettings({ showScannedSlipField: true });
  if (!window.URL.createObjectURL) {
    window.URL.createObjectURL = vi.fn(() => 'blob:mock');
    window.URL.revokeObjectURL = vi.fn();
  } else {
    vi.spyOn(window.URL, 'createObjectURL').mockReturnValue('blob:mock');
    vi.spyOn(window.URL, 'revokeObjectURL').mockImplementation(vi.fn());
  }
  auth.user.permissions = [...ENCODER];
  vi.mocked(api.getItems).mockResolvedValue(items as any);
  vi.mocked(api.getDepartments).mockResolvedValue([]);
  vi.mocked(api.getEmployees).mockResolvedValue([holder, receiver] as any);
  vi.mocked(api.getLocations).mockResolvedValue([store] as any);
  vi.mocked(api.getStores).mockResolvedValue([
    {
      id: 'S1', name: 'Head office', address: '', isActive: true, locations: [store],
      storeKeepers: [{ employeeId: 'SM1', fullNameEn: 'Abebe Store Man', fullNameAm: '', payrollId: '0001', isActive: true }],
    },
  ] as any);
  vi.mocked(api.getApprovals).mockResolvedValue(approvals as any);
});

afterAll(() => {
  resetSystemSettings();
});

/** A form's own Submit / Save changes button, at the bottom of the form, and its Cancel */
const submitOf = (record: HTMLElement, formId: string) =>
  within(record.querySelector(`form#${formId}`) as HTMLElement).getByRole('button', { name: /^(Submit|Save changes)/ });
const cancelOf = (record: HTMLElement, formId: string) =>
  within(record.querySelector(`form#${formId}`) as HTMLElement).getByRole('button', { name: 'Cancel' });

describe('Assets page', () => {
  it('lists each asset with where it is and what it waits for', async () => {
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    expect(await screen.findByText('MOA-S1')).toBeInTheDocument();
    // The unit issued from MOA-S1 is folded under its batch
    expect(screen.getAllByRole('row').slice(1)).toHaveLength(items.length - 1);
    expect(rowOf('MOA-R1')).toHaveTextContent('Receipt pending');
    expect(within(rowOf('MOA-R1')).getByTitle(/With Dept\. Head/)).toBeInTheDocument();
    expect(rowOf('MOA-S2')).toHaveTextContent('In store');
    expect(rowOf('MOA-S2')).toHaveTextContent('Head office · Central Store');
    expect(rowOf('MOA-P1')).toHaveTextContent('Transfer pending');
    // Where a request would send it: on hover, not on a line of its own
    expect(within(rowOf('MOA-P1')).getByTitle(/→ Kebede Alemu/)).toBeInTheDocument();
    expect(rowOf('MOA-O1')).toHaveTextContent('Issue pending');
    expect(rowOf('MOA-I1')).toHaveTextContent('Issued');
    expect(rowOf('MOA-X1')).toHaveTextContent('Rejected');
    expect(rowOf('MOA-D1')).toHaveTextContent('Disposed');
    expect(rowOf('MOA-Q1')).toHaveTextContent('Disposal pending');
    expect(within(rowOf('MOA-Q1')).getByTitle(/→ Kality School/)).toBeInTheDocument();
  });

  it('shows a partly issued batch as one row, with its issued units underneath', async () => {
    const user = userEvent.setup();
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    const batch = rowOf('MOA-S1');
    expect(batch).toHaveTextContent('Partly issued');
    expect(batch).toHaveTextContent('10 ea');
    // One short line under the units for what is unusual; the full breakdown and who holds them on hover
    expect(within(batch).getByText('3 issued')).toBeInTheDocument();
    expect(within(batch).getByTitle('3 issued · 7 in store')).toBeInTheDocument();
    expect(within(batch).getByTitle(/3 with Bikila Desta/)).toBeInTheDocument();
    expect(batch).not.toHaveTextContent('7 in store');
    expect(screen.queryByText('MOA-S1-1')).not.toBeInTheDocument();

    await user.click(within(batch).getByRole('button', { name: 'Show 1 issued record' }));
    expect(rowOf('MOA-S1-1')).toHaveTextContent('Issued');
    expect(rowOf('MOA-S1-1')).toHaveTextContent('Bikila Desta');
    await user.click(within(rowOf('MOA-S1')).getByRole('button', { name: 'Hide 1 issued record' }));
    expect(screen.queryByText('MOA-S1-1')).not.toBeInTheDocument();
  });

  it('unfolds a batch when a search finds one of its units', async () => {
    const user = userEvent.setup();
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    await user.type(screen.getByRole('textbox', { name: 'Search assets' }), 'MOA-S1-1');
    expect(screen.getAllByRole('row').slice(1).map((r) => within(r).getAllByText(/^MOA-/)[0].textContent)).toEqual(['MOA-S1', 'MOA-S1-1']);
  });

  it('says why the last request was rejected, until a new one is made', async () => {
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    expect(rowOf('MOA-S2')).toHaveTextContent('In store');
    expect(within(rowOf('MOA-S2')).getByTitle(/issue rejected/i)).toBeInTheDocument();
    expect(within(rowOf('MOA-S2')).getByTitle(/Budget line closed/)).toBeInTheDocument();
    // Approved requests leave no note
    expect(within(rowOf('MOA-I1')).queryByTitle(/rejected/i)).not.toBeInTheDocument();
    // The batch's later issue was approved (its record is the unit it created), so the old rejection is gone
    expect(within(rowOf('MOA-S1')).queryByTitle(/rejected/i)).not.toBeInTheDocument();
  });

  it('filters by state and counts each filter', async () => {
    const user = userEvent.setup();
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    // The status tabs are in sight without opening the filters
    expect(within(screen.getByRole('group', { name: 'Status' })).getByRole('button', { name: /^Pending 4$/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(within(screen.getByRole('group', { name: 'Status' })).getByRole('button', { name: /^Issued/ }));
    // The batch shows with only its issued unit unfolded
    expect(screen.getAllByRole('row').slice(1).map((r) => within(r).getAllByText(/^MOA-/)[0].textContent)).toEqual(['MOA-I1', 'MOA-S1', 'MOA-S1-1']);
    // Rejected: the rejected receipt, and the record whose issue was turned down
    await user.click(screen.getByRole('button', { name: /^Rejected 2$/ }));
    expect(screen.getAllByRole('row').slice(1).map((r) => within(r).getAllByText(/^MOA-/)[0].textContent).sort()).toEqual(['MOA-S2', 'MOA-X1']);
    // Disposed: only what an approved disposal took off the register
    await user.click(screen.getByRole('button', { name: /^Disposed 1$/ }));
    expect(screen.getAllByRole('row').slice(1).map((r) => within(r).getAllByText(/^MOA-/)[0].textContent)).toEqual(['MOA-D1']);
  });

  it('counts items with a waiting issue or disposal as in store, and a receipt sent back as rejected, not pending', async () => {
    const user = userEvent.setup();
    vi.mocked(api.getApprovals).mockResolvedValue(
      approvals.map((a) => (a.id === 'A-R1' ? { ...a, status: 'REJECTED', reviewedAtGc: '2026-10-02', reviewRemarks: 'Wrong supplier' } : a)) as any,
    );
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    const pills = within(screen.getByRole('group', { name: 'Status' }));
    const codes = () => screen.getAllByRole('row').slice(1).map((r) => within(r).getAllByText(/^MOA-/)[0].textContent).sort();
    // The chair on a waiting issue and the cabinet on a waiting disposal are still on the shelf
    await user.click(pills.getByRole('button', { name: /^In store 5$/ }));
    expect(codes()).toEqual(['MOA-B1', 'MOA-O1', 'MOA-Q1', 'MOA-S1', 'MOA-S2']);
    // Only what an approver can act on is pending; the scanner's receipt is with its requester
    await user.click(pills.getByRole('button', { name: /^Pending 3$/ }));
    expect(codes()).toEqual(['MOA-O1', 'MOA-P1', 'MOA-Q1']);
    await user.click(pills.getByRole('button', { name: /^Rejected 3$/ }));
    expect(codes()).toEqual(['MOA-R1', 'MOA-S2', 'MOA-X1']);
    // All has no number: it mixes items on the register with receipts waiting or rejected and items gone
    expect(pills.getByRole('button', { name: 'All' })).toHaveAttribute('title', 'Every item, whatever its status');
  });

  it('shows what was received when part of a batch was disposed of, so the lines add up', async () => {
    vi.mocked(api.getItems).mockResolvedValue([
      ...items,
      item('L1', 'Lap Top Computer', 'AVAILABLE', { quantity: 17 }),
      item('L1-1', 'Lap Top Computer', 'DISPOSED', { quantity: 15, parentItemId: 'L1' }),
    ] as any);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-L1');
    const batch = rowOf('MOA-L1');
    // What is held, out of what the Model 19 brought in
    expect(batch).toHaveTextContent('17 of 32 ea');
    expect(within(batch).getByText('15 disposed')).toBeInTheDocument();
    // What was received, and how it adds up, on hover
    expect(within(batch).getByTitle('32 received · 0 issued · 17 in store · 15 disposed')).toBeInTheDocument();
    // Nothing disposed: no received line
    expect(within(rowOf('MOA-S1')).queryByText(/received$/)).not.toBeInTheDocument();

    // Its record says what was received, not what is left, and what was disposed of
    const user = userEvent.setup();
    await user.click(batch.querySelector('td')!);
    expect(await screen.findByText('32 ea received · 17 ea on the register')).toBeInTheDocument();
    const box = (label: string) => screen.getByText(label, { selector: 'p.uppercase' }).previousElementSibling?.textContent;
    expect(box('Received')).toBe('32');
    expect(box('Disposed')).toBe('15');
    expect(box('In store')).toBe('17');
  });

  it('says where the units are when a request covers only some of them, hides reversed pieces, and says where disposed ones went', async () => {
    const user = userEvent.setup();
    vi.mocked(api.getItems).mockResolvedValue([
      ...items,
      // As the server sends it: 17 on the register, all in store, 6 of them asked for
      item('L1', 'Lap Top Computer', 'PENDING_DISPOSAL', { quantity: 17, balance: { total: 17, issued: 0, available: 17, pending: 0, requested: 6 } }),
      item('L1-1', 'Lap Top Computer', 'DISPOSED', { quantity: 15, parentItemId: 'L1' }),
      // A disposal reversed: its piece holds nothing
      item('L1-2', 'Lap Top Computer', 'REJECTED', { quantity: 0, parentItemId: 'L1' }),
    ] as any);
    vi.mocked(api.getApprovals).mockResolvedValue([
      ...approvals,
      request('L1-DSP', 'DISPOSAL', 'L1', { requestDetails: { quantity: 6, recipientName: 'South Ethiopia Bureau' } }),
      request('L1-DONE', 'DISPOSAL', 'L1', { status: 'APPROVED', reviewedAtGc: '2026-10-26', requestDetails: { quantity: 15, recipientName: 'Oromia Bureau', disposedItemCode: 'MOA-L1-1' } }),
    ] as any);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-L1');

    // 6 of the 17 are asked for: one pill saying the record is in store, with the request visible underneath
    const batch = rowOf('MOA-L1');
    expect(within(batch).getByText('In store')).toBeInTheDocument();
    expect(within(batch).getByTitle(/^Disposal pending: 6 of 17/)).toBeInTheDocument();
    expect(batch).toHaveTextContent('Disposal pending: 6 of 17');
    // A request for every unit still reads as a whole: the filing cabinet's disposal is for its 1 unit
    expect(rowOf('MOA-Q1')).toHaveTextContent('Disposal pending');
    expect(rowOf('MOA-Q1')).not.toHaveTextContent('In store');

    // The reversed, empty piece is not listed under the batch
    await user.click(within(batch).getByRole('button', { name: 'Show 1 disposed record' }));
    expect(screen.queryByText('MOA-L1-2')).not.toBeInTheDocument();

    // A disposed record says where it went
    await user.click(rowOf('MOA-L1-1').querySelector('td')!);
    expect(await screen.findByText('Disposed to')).toBeInTheDocument();
    expect(screen.queryByText('Kept in')).not.toBeInTheDocument();

    // The batch's record names what its requested units wait for
    await user.click(screen.getByRole('button', { name: 'Close record' }));
    await user.click(rowOf('MOA-L1').querySelector('td')!);
    const requested = await screen.findByText('Disposal requested', { selector: 'p.uppercase' });
    expect(requested.previousElementSibling?.textContent).toBe('6');
  });

  it('shows a unit price before and with VAT, and a batch disposed of in full as all disposed', async () => {
    const user = userEvent.setup();
    vi.mocked(api.getItems).mockResolvedValue([
      ...items,
      item('BKT', 'Bucket', 'AVAILABLE', { quantity: 100, unitCostETB: 540, vatApplicable: true, totalAmount: 62100 }),
      item('G1', 'Guest chair', 'DISPOSED', { quantity: 0, unitCostETB: 6910.67 }),
      item('G1-1', 'Guest chair', 'DISPOSED', { quantity: 260, unitCostETB: 6910.67, parentItemId: 'G1' }),
    ] as any);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-BKT');

    // Every unit gone: what was received, and that it all went, not "0 of 260"
    expect(rowOf('MOA-G1')).toHaveTextContent('260 eaall disposed');
    expect(rowOf('MOA-G1')).not.toHaveTextContent('0 of 260');

    // The table's unit cost is with VAT; the record names both figures
    expect(rowOf('MOA-BKT')).toHaveTextContent('621.00');
    await user.click(rowOf('MOA-BKT').querySelector('td')!);
    const price = (await screen.findByText('before VAT ·')).parentElement!;
    expect(price).toHaveTextContent(/540\.00\s*before VAT ·\s*ETB 621\.00\s*with VAT/);
  });

  it('says which Model 21 moved a record', async () => {
    const user = userEvent.setup();
    vi.mocked(api.getItems).mockResolvedValue([
      ...items,
      item('C1', 'Swivel chair', 'ISSUED'),
      item('C1-1', 'Swivel chair', 'ISSUED', { parentItemId: 'C1', currentCustodianId: 'E2', currentCustodian: receiver }),
    ] as any);
    vi.mocked(api.getApprovals).mockResolvedValue([
      ...approvals,
      // One chair from store to each of two people: the first split off, the second the record itself
      request('T1', 'TRANSFER', 'C1', { status: 'APPROVED', ifmisSlipNumber: '0004207', reviewedAtGc: '2026-10-26', requestDetails: { quantity: 1, transferredItemCode: 'MOA-C1-1' } }),
      request('T2', 'TRANSFER', 'C1', { status: 'APPROVED', ifmisSlipNumber: '0004208', reviewedAtGc: '2026-10-26', requestDetails: { quantity: 1 } }),
    ] as any);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-C1');
    // The returned camera is in store, and says which Model 21 brought it back
    expect(within(rowOf('MOA-B1')).getByTitle(/Returned on Model 21 No\. REQ-BACK/)).toBeInTheDocument();
    // Issued shows both chairs (the one split off unfolds under its record), each with its own Model 21 on hover
    await user.click(within(screen.getByRole('group', { name: 'Status' })).getByRole('button', { name: /^Issued/ }));
    expect(rowOf('MOA-C1')).toHaveTextContent('Issued');
    expect(within(rowOf('MOA-C1')).getByTitle(/Transferred on Model 21 No\. 0004208/)).toBeInTheDocument();
    expect(within(rowOf('MOA-C1-1')).getByTitle(/Transferred on Model 21 No\. 0004207/)).toBeInTheDocument();
    // There is no filter for moves any more: they are history, not a state
    expect(screen.queryByRole('button', { name: /Transferred \/ returned/ })).not.toBeInTheDocument();
  });

  it('flags a waiting disposal on a form already approved for the record', async () => {
    vi.mocked(api.getApprovals).mockResolvedValue([
      ...approvals,
      request('Q1-DONE', 'DISPOSAL', 'Q1', { status: 'APPROVED', ifmisSlipNumber: 'REQ-A-Q1', reviewedAtGc: '2026-09-26', requestDetails: { quantity: 1 } }),
    ] as any);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    // A short warning stays in the row; the explanation on hover
    expect(rowOf('MOA-Q1')).toHaveTextContent('Duplicate: reject');
    expect(within(rowOf('MOA-Q1')).getByTitle('Already disposed of on this disposal form No. REQ-A-Q1 (approved 09/26/2026): reject this copy')).toBeInTheDocument();
    // A waiting request on a new number is not flagged
    expect(rowOf('MOA-O1')).not.toHaveTextContent('Duplicate');
  });

  it('offers the next step for each state', async () => {
    const user = userEvent.setup();
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');

    // Viewing and printing are on the record, not in this menu
    expect(await menuFor(user, 'MOA-S1')).toEqual(['Issue (Model 22)', 'Transfer (Model 21)', 'Duplicate as new receipt', 'Dispose']);
    await user.keyboard('{Escape}');
    expect(await menuFor(user, 'MOA-I1')).toEqual(['Transfer (Model 21)', 'Return to store (Model 21)', 'Duplicate as new receipt']);
    await user.keyboard('{Escape}');
    await user.click(within(rowOf('MOA-S1')).getByRole('button', { name: 'Show 1 issued record' }));
    // A piece split off a batch has no Duplicate: the registration it came from has
    expect(await menuFor(user, 'MOA-S1-1')).toEqual(['Transfer (Model 21)', 'Return to store (Model 21)']);
    await user.keyboard('{Escape}');
    expect(await menuFor(user, 'MOA-B1')).toEqual(['Issue (Model 22)', 'Transfer (Model 21)', 'Duplicate as new receipt', 'Dispose']);
    await user.keyboard('{Escape}');
    expect(await menuFor(user, 'MOA-P1')).toEqual(['Edit transfer', 'Duplicate as new receipt']);
    await user.keyboard('{Escape}');
    // A record on a pending issue is still in store: another Model 22 can ask for it until the last approver approves
    expect(await menuFor(user, 'MOA-O1')).toEqual(['Edit issue', 'Issue (Model 22)', 'Duplicate as new receipt']);
    await user.keyboard('{Escape}');
    expect(await menuFor(user, 'MOA-X1')).toEqual(['Duplicate as new receipt']);
    await user.keyboard('{Escape}');
    // Its record offers it too: receiving it again is the one thing left to do
    await user.click(rowOf('MOA-X1').querySelector('td')!);
    expect(within(screen.getByRole('toolbar', { name: 'Asset actions' })).getByRole('button', { name: 'Duplicate as new receipt' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close record' }));
    await user.keyboard('{Escape}');
    expect(await menuFor(user, 'MOA-Q1')).toEqual(['Edit disposal', 'Duplicate as new receipt']);
    await user.keyboard('{Escape}');
    expect(await menuFor(user, 'MOA-D1')).toEqual(['Duplicate as new receipt']);
    await user.keyboard('{Escape}');
    // Endorsed by the Team Leader: the receipt can no longer be edited here
    await menuFor(user, 'MOA-R1');
    expect(screen.getByRole('menuitem', { name: /Edit receipt/ })).toBeDisabled();
  });

  it('opens the issue form with the record already chosen', async () => {
    const user = userEvent.setup();
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    await menuFor(user, 'MOA-S1');
    await user.click(screen.getByRole('menuitem', { name: 'Issue (Model 22)' }));
    const record = screen.getByRole('region', { name: 'Asset record MOA-S1' });
    expect(record.querySelector('form#stock-out-form')).not.toBeNull();
    // Submit is the form's own button and stays off until the required fields are filled
    expect(submitOf(record, 'stock-out-form')).toBeEnabled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    // Issued from the item's own menu, the Model 22 is for that item only: no lines can be added
    expect(within(record).queryByRole('button', { name: 'Add item' })).toBeNull();
    // ...and the item itself is fixed: no picker to switch to another one
    expect(record.querySelector('#stock-out-item')).toBeNull();
    expect(within(record).getByText(/Issued from this item's menu/)).toBeInTheDocument();
  });

  describe('reading a Model 21 PDF into the transfer form', () => {
    // An asset with an IFMIS-style tag, issued to Bikila Desta (MOA/1)
    const gps = item('T1', 'Handheld GPS', 'ISSUED', { itemCode: 'MOA-072351' });
    const model21 = (fromId: string, toId: string) =>
      asRows([
        'Fixed Asset Internal Transfer Form',
        'Model/21',
        'Model # 0004399',
        'From Employee Name :  Desta, Bikila  To : Alemu, Kebede',
        `From Employee ID :  ${fromId}  To : ${toId}`,
        'Book :  MOA MC BOOK',
        '1  Handheld GPS  MOA-072351  1  624,285.50  322,547.54  301,738.01  05-OCT-26',
      ]);
    const openTransfer = async (user: ReturnType<typeof userEvent.setup>) => {
      vi.mocked(api.getItems).mockResolvedValue([...items, gps] as any);
      render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
      await screen.findByText('MOA-S1');
      await menuFor(user, 'MOA-072351');
      await user.click(screen.getByRole('menuitem', { name: 'Transfer (Model 21)' }));
      const record = screen.getByRole('region', { name: 'Asset record MOA-072351' });
      // The Model 21 PDF goes in the box at the top of the form; there is no Import button
      expect(within(record).queryByRole('button', { name: /Import/ })).toBeNull();
      return record;
    };

    it('fills the voucher and the recipient when the asset is with the employee the form names', async () => {
      const user = userEvent.setup();
      vi.mocked(readPdfRows).mockResolvedValue(model21('MOA/1', 'MOA/2'));
      const record = await openTransfer(user);
      await user.upload(document.querySelector('#transfer-form input[type="file"]') as HTMLInputElement, new File(['%PDF'], 'model21.pdf', { type: 'application/pdf' }));

      expect(await within(record).findByText(/Filled in from the Model 21: .*recipient \(Kebede Alemu\)/)).toBeInTheDocument();
      expect(within(record).getByDisplayValue('0004399')).toBeInTheDocument();
      expect(within(record).getByDisplayValue('MOA MC BOOK')).toBeInTheDocument();
    });

    it('fills the vehicle details printed under the table, and shows them', async () => {
      const user = userEvent.setup();
      const at = (top: number, ...cells: [number, string][]): PdfRow => ({ top, cells: cells.map(([x, text]) => ({ x, text })) });
      vi.mocked(readPdfRows).mockResolvedValue([
        ...model21('MOA/1', 'MOA/2'),
        at(222, [262, 'Plate No'], [320, '4-23794'], [435, 'tire no']),
        at(231, [262, 'Engine No'], [300, '1HZ-0641864'], [435, 'R240514711'], [560, 'Remark']),
        at(240, [262, 'Accessory'], [435, 'R240504703'], [560, 'The right side mirror is missing.']),
        at(249, [262, 'jack with handle'], [360, '1'], [435, 'YY0219']),
        at(258, [262, 'key'], [360, '2']),
      ]);
      const record = await openTransfer(user);
      // A GPS is no vehicle: its details are tucked away until there are some
      expect(within(record).queryByRole('region', { name: 'Vehicle details' })).toBeNull();
      await user.upload(document.querySelector('#transfer-form input[type="file"]') as HTMLInputElement, new File(['%PDF'], 'model21.pdf', { type: 'application/pdf' }));

      expect(await within(record).findByText(/vehicle details \(plate, engine, accessories, 3 tire numbers, remark\)/)).toBeInTheDocument();
      const vehicle = within(record).getByRole('region', { name: 'Vehicle details' });
      expect(within(vehicle).getByDisplayValue('4-23794')).toBeInTheDocument();
      expect(within(vehicle).getByDisplayValue('1HZ-0641864')).toBeInTheDocument();
      expect(within(vehicle).getByDisplayValue('R240514711, R240504703, YY0219')).toBeInTheDocument();
      expect(within(vehicle).getByLabelText(/Jack with handle/)).toHaveValue('1');
      expect(within(vehicle).getByLabelText(/Keys/)).toHaveValue('2');
      expect(within(record).getByDisplayValue('The right side mirror is missing.')).toBeInTheDocument();
    });

    it('keeps the order of operations: an asset held by someone else is not filled in', async () => {
      const user = userEvent.setup();
      vi.mocked(readPdfRows).mockResolvedValue(model21('MOA/2', 'MOA/1'));
      const record = await openTransfer(user);
      await user.upload(document.querySelector('#transfer-form input[type="file"]') as HTMLInputElement, new File(['%PDF'], 'model21.pdf', { type: 'application/pdf' }));

      expect(await within(record).findByText(/MOA-072351 is held by Bikila Desta, not by the employee the form transfers it from/)).toBeInTheDocument();
      expect(within(record).queryByText(/recipient \(/)).toBeNull();
    });

    it('reads only a Model 21: a Model 19 is sent to Receive items', async () => {
      const user = userEvent.setup();
      vi.mocked(readPdfRows).mockResolvedValue(asRows(['Print Model19 Report', 'INV Model 19 No. :  0000044']));
      const record = await openTransfer(user);
      await user.upload(document.querySelector('#transfer-form input[type="file"]') as HTMLInputElement, new File(['%PDF'], 'model19.pdf', { type: 'application/pdf' }));

      expect(await within(record).findByText(/This is a Model 19 receipt, not a Model 21/)).toBeInTheDocument();
      expect(within(record).queryByDisplayValue('0000044')).toBeNull();
    });

    it('transfers every asset on a multi-line Model 21 that fits, each as its own request', async () => {
      const user = userEvent.setup();
      const second = item('T2', 'Laptop', 'ISSUED', { itemCode: 'MOA-072352' });
      vi.mocked(readPdfRows).mockResolvedValue(
        asRows([
          'Fixed Asset Internal Transfer Form',
          'Model/21',
          'Model # 0004399',
          'From Employee ID :  MOA/1  To : MOA/2',
          'Book :  MOA MC BOOK',
          '1  Handheld GPS  MOA-072351  1  624,285.50  322,547.54  301,738.01  05-OCT-26',
          '2  Laptop  MOA-072352  1  60,000.00  20,000.00  40,000.00  05-OCT-26',
          '3  Projector  MOA-072353  1  30,000.00  10,000.00  20,000.00  05-OCT-26',
        ]),
      );
      vi.mocked(api.transferItem).mockResolvedValue({} as any);
      vi.mocked(api.getItems).mockResolvedValue([...items, gps, second] as any);
      render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
      await screen.findByText('MOA-S1');
      await menuFor(user, 'MOA-072351');
      await user.click(screen.getByRole('menuitem', { name: 'Transfer (Model 21)' }));
      const record = screen.getByRole('region', { name: 'Asset record MOA-072351' });
      await user.upload(document.querySelector('#transfer-form input[type="file"]') as HTMLInputElement, new File(['%PDF'], 'model21.pdf', { type: 'application/pdf' }));

      const others = await within(record).findByRole('region', { name: 'Other assets on this form' });
      expect(within(others).getByText('Will be transferred')).toBeInTheDocument();
      // An asset that was never received can't be transferred
      expect(within(others).getByText(/No asset here has the tag MOA-072353/)).toBeInTheDocument();

      // The IFMIS PDF is kept as the copy of every request on the form (until a signed copy is attached)
      vi.mocked(api.uploadSlip).mockResolvedValue({ url: '/api/uploads/slips/model21.pdf' } as any);
      await user.click(submitOf(record, 'transfer-form'));
      expect(api.transferItem).toHaveBeenCalledTimes(2);
      expect(api.transferItem).toHaveBeenNthCalledWith(1, expect.objectContaining({ itemId: 'T1', toEmployeeId: 'E2', model21No: '0004399', ifmisSlipAttachmentUrl: '/api/uploads/slips/model21.pdf' }));
      expect(api.transferItem).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ itemId: 'T2', toEmployeeId: 'E2', model21No: '0004399', book: 'MOA MC BOOK', ifmisSlipAttachmentUrl: '/api/uploads/slips/model21.pdf' }),
      );
      // The PDF's depreciation and book value are not taken: they are left to be entered
      expect(vi.mocked(api.transferItem).mock.calls[1][0]).toMatchObject({ depreciation: undefined, bookValue: undefined });
    });

    it('reads a Model 21 to a store man as a return to his store, and returns every asset on it', async () => {
      const user = userEvent.setup();
      const second = item('T2', 'Laptop', 'ISSUED', { itemCode: 'MOA-072352' });
      vi.mocked(readPdfRows).mockResolvedValue(
        asRows([
          'Fixed Asset Internal Transfer Form',
          'Model/21',
          'Model # 0004400',
          'From Employee Name :  Desta, Bikila  To : Man, Abebe Store',
          // 0001: the store man of Head office
          'From Employee ID :  MOA/1  To : 0001',
          'Book :  MOA MC BOOK',
          '1  Handheld GPS  MOA-072351  1  624,285.50  322,547.54  301,738.01  05-OCT-26',
          '2  Laptop  MOA-072352  1  60,000.00  20,000.00  40,000.00  05-OCT-26',
        ]),
      );
      vi.mocked(api.registerReturn).mockResolvedValue({} as any);
      vi.mocked(api.getItems).mockResolvedValue([...items, gps, second] as any);
      render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
      await screen.findByText('MOA-S1');
      await menuFor(user, 'MOA-072351');
      await user.click(screen.getByRole('menuitem', { name: 'Transfer (Model 21)' }));
      const record = screen.getByRole('region', { name: 'Asset record MOA-072351' });
      await user.upload(document.querySelector('#transfer-form input[type="file"]') as HTMLInputElement, new File(['%PDF'], 'model21.pdf', { type: 'application/pdf' }));

      // Not a transfer to the store man in person: back to his store, received by him
      expect(await within(record).findByText(/return to store \(Head office · Central Store\), received by \(Abebe Store Man\)/)).toBeInTheDocument();
      expect(within(record).queryByText(/recipient \(/)).toBeNull();
      const others = within(record).getByRole('region', { name: 'Other assets on this form' });
      expect(within(others).getByText('Will be returned')).toBeInTheDocument();

      await user.type(within(record).getByLabelText(/Reason for return/), 'Project ended');
      vi.mocked(api.uploadSlip).mockResolvedValue({ url: '/api/uploads/slips/model21.pdf' } as any);
      await user.click(within(record.querySelector('form#transfer-form') as HTMLElement).getByRole('button', { name: /Submit return to store/ }));
      expect(api.transferItem).not.toHaveBeenCalled();
      expect(api.registerReturn).toHaveBeenCalledTimes(2);
      expect(api.registerReturn).toHaveBeenNthCalledWith(1, expect.objectContaining({ itemId: 'T1', model21No: '0004400', returnReason: 'Project ended' }));
      expect(api.registerReturn).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ itemId: 'T2', model21No: '0004400', storeRecipientId: 'SM1', ifmisSlipAttachmentUrl: '/api/uploads/slips/model21.pdf' }),
      );
      expect(vi.mocked(api.registerReturn).mock.calls[1][0]).toMatchObject({ depreciation: undefined, bookValue: undefined });
    });

    describe('an asset IFMIS knows by its own tag number', () => {
      // Received here under a system code; IFMIS names it MOA-016341 on its Model 21
      const truck = item('V1', 'Isuzu Truck', 'ISSUED', { itemCode: 'MOA-VEH-2026-0001' });
      const model21For = (tag: string) =>
        asRows([
          'Fixed Asset Internal Transfer Form',
          'Model/21',
          'Model # 0004400',
          'From Employee Name :  Desta, Bikila  To : Alemu, Kebede',
          'From Employee ID :  MOA/1  To : MOA/2',
          'Book :  MOA MC BOOK',
          `1  Isuzu Truck  ${tag}  1  624,285.50  322,547.54  301,738.01  05-OCT-26`,
        ]);
      const openTruck = async (user: ReturnType<typeof userEvent.setup>, asset: object) => {
        vi.mocked(api.getItems).mockResolvedValue([...items, asset] as any);
        render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
        await screen.findByText('MOA-S1');
        await menuFor(user, 'MOA-VEH-2026-0001');
        await user.click(screen.getByRole('menuitem', { name: 'Transfer (Model 21)' }));
        return screen.getByRole('region', { name: 'Asset record MOA-VEH-2026-0001' });
      };

      it('offers to record a tag no asset has on the asset, then reads the form again', async () => {
        const user = userEvent.setup();
        vi.mocked(readPdfRows).mockResolvedValue(model21For('MOA-016341'));
        vi.mocked(api.setIfmisTag).mockResolvedValue({ item: { ...truck, ifmisTagNumber: 'MOA-016341' } } as any);
        const record = await openTruck(user, truck);
        await user.upload(document.querySelector('#transfer-form input[type="file"]') as HTMLInputElement, new File(['%PDF'], 'model21.pdf', { type: 'application/pdf' }));

        expect(await within(record).findByText(/No asset here has the tag MOA-016341/)).toBeInTheDocument();
        const prompt = within(record).getByRole('group', { name: 'Unknown IFMIS tag numbers' });
        // The asset the form is open for is offered first
        expect(within(prompt).getByText(/MOA-VEH-2026-0001 · Isuzu Truck/)).toBeInTheDocument();
        await user.click(within(prompt).getByRole('button', { name: 'Save as its IFMIS tag' }));

        expect(api.setIfmisTag).toHaveBeenCalledWith('V1', 'MOA-016341');
        expect(await within(record).findByText(/Filled in from the Model 21: .*recipient \(Kebede Alemu\)/)).toBeInTheDocument();
        expect(within(record).queryByRole('group', { name: 'Unknown IFMIS tag numbers' })).toBeNull();
      });

      it('finds the asset by its IFMIS tag once it has one', async () => {
        const user = userEvent.setup();
        vi.mocked(readPdfRows).mockResolvedValue(model21For('moa-016341'));
        const record = await openTruck(user, { ...truck, ifmisTagNumber: 'MOA-016341' });
        await user.upload(document.querySelector('#transfer-form input[type="file"]') as HTMLInputElement, new File(['%PDF'], 'model21.pdf', { type: 'application/pdf' }));

        expect(await within(record).findByText(/Filled in from the Model 21: .*recipient \(Kebede Alemu\)/)).toBeInTheDocument();
        expect(within(record).queryByRole('group', { name: 'Unknown IFMIS tag numbers' })).toBeNull();
        expect(api.setIfmisTag).not.toHaveBeenCalled();
      });
    });
  });

  it('records the IFMIS tag number on a fixed asset from its record', async () => {
    const user = userEvent.setup();
    const laptop = item('L1', 'Laptop', 'AVAILABLE', { itemCode: 'MOA-IT-2026-0001' });
    vi.mocked(api.getItems).mockResolvedValue([laptop] as any);
    vi.mocked(api.setIfmisTag).mockResolvedValue({ item: { ...laptop, ifmisTagNumber: 'MOA-016342' } } as any);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await user.click(await screen.findByText('MOA-IT-2026-0001'));
    const record = screen.getByRole('region', { name: 'Asset record MOA-IT-2026-0001' });

    await user.click(within(record).getByRole('button', { name: 'Add' }));
    await user.type(within(record).getByRole('textbox', { name: 'IFMIS tag number' }), 'MOA-016342{Enter}');

    expect(api.setIfmisTag).toHaveBeenCalledWith('L1', 'MOA-016342');
    expect(await within(record).findByText('MOA-016342')).toBeInTheDocument();
  });

  it('opens the transfer form with the asset already chosen', async () => {
    const user = userEvent.setup();
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    await menuFor(user, 'MOA-I1');
    await user.click(screen.getByRole('menuitem', { name: 'Transfer (Model 21)' }));
    const record = screen.getByRole('region', { name: 'Asset record MOA-I1' });
    expect(record.querySelector('form#transfer-form')).not.toBeNull();
    // Submit is the form's own button and stays off until the required fields are filled
    expect(submitOf(record, 'transfer-form')).toBeEnabled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('transfers an issued asset typed in by hand, with no PDF', async () => {
    const user = userEvent.setup();
    vi.mocked(api.transferItem).mockResolvedValue({} as any);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    await menuFor(user, 'MOA-I1');
    await user.click(screen.getByRole('menuitem', { name: 'Transfer (Model 21)' }));
    const record = screen.getByRole('region', { name: 'Asset record MOA-I1' });

    await user.type(within(record).getByPlaceholderText('Number on the Model 21 form'), 'M21-55');
    await user.type(within(record).getByPlaceholderText('Book the form comes from'), 'Book 2');
    await user.click(within(record).getByRole('combobox', { name: /To employee/ }));
    await user.click(screen.getByRole('option', { name: /Kebede Alemu/ }));
    expect(submitOf(record, 'transfer-form')).toBeEnabled();
    await user.click(submitOf(record, 'transfer-form'));

    await vi.waitFor(() => expect(api.transferItem).toHaveBeenCalledTimes(1));
    expect(api.transferItem).toHaveBeenCalledWith(expect.objectContaining({ itemId: 'I1', toEmployeeId: 'E2', model21No: 'M21-55', book: 'Book 2' }));
  });

  it('transfers multiple assets on the same Model 21 voucher added using Add item button', async () => {
    const user = userEvent.setup();
    vi.mocked(api.transferItem).mockResolvedValue({} as any);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    await menuFor(user, 'MOA-I1');
    await user.click(screen.getByRole('menuitem', { name: 'Transfer (Model 21)' }));
    const record = screen.getByRole('region', { name: 'Asset record MOA-I1' });

    await user.type(within(record).getByPlaceholderText('Number on the Model 21 form'), 'M21-MULTI');
    await user.type(within(record).getByPlaceholderText('Book the form comes from'), 'Book Multi');
    await user.click(within(record).getByRole('combobox', { name: /To employee/ }));
    await user.click(screen.getByRole('option', { name: /Kebede Alemu/ }));

    // Click "+ Add item" button in table footer
    const addItemBtn = within(record).getByRole('button', { name: /Add item/i });
    await user.click(addItemBtn);

    // Pick a second asset in row 2
    const secondSelect = within(record).getByRole('combobox', { name: 'Item 2 asset' });
    await user.click(secondSelect);
    // Select an available item from store, e.g., MOA-S1
    await user.click(screen.getByRole('option', { name: /^MOA-S1 — Desk/ }));

    expect(submitOf(record, 'transfer-form')).toBeEnabled();
    await user.click(submitOf(record, 'transfer-form'));

    await vi.waitFor(() => expect(api.transferItem).toHaveBeenCalledTimes(2));
    expect(api.transferItem).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ itemId: 'I1', toEmployeeId: 'E2', model21No: 'M21-MULTI', book: 'Book Multi' })
    );
    expect(api.transferItem).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ itemId: 'S1', toEmployeeId: 'E2', model21No: 'M21-MULTI', book: 'Book Multi' })
    );
  });

  it('returns an issued asset to store from the transfer form, by choosing a store', async () => {
    const user = userEvent.setup();
    vi.mocked(api.registerReturn).mockResolvedValue({ id: 'ret-1' } as any);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    await menuFor(user, 'MOA-I1');
    // Return has its own action too; choosing a store in the transfer form still makes it a return
    expect(screen.getByRole('menuitem', { name: 'Return to store (Model 21)' })).toBeInTheDocument();
    await user.click(screen.getByRole('menuitem', { name: 'Transfer (Model 21)' }));
    const record = screen.getByRole('region', { name: 'Asset record MOA-I1' });
    expect(record.querySelector('form#transfer-form')).not.toBeNull();
    expect(submitOf(record, 'transfer-form')).toBeEnabled();
    // A transfer to an employee: the return-only fields are not there
    expect(within(record).getByLabelText(/To employee/)).toBeInTheDocument();
    expect(within(record).queryByLabelText(/Condition on return/)).toBeNull();

    // Choosing a store turns it into a transfer to that store
    await user.selectOptions(within(record).getByLabelText(/Return to store/), 'LOC-1');
    expect(within(record).queryByText('To employee')).toBeNull();
    // Condition is not asked on a return
    expect(within(record).queryByLabelText(/Condition/)).toBeNull();
    expect(within(record).getByLabelText(/Reason for return/)).toBeInTheDocument();
    expect(submitOf(record, 'transfer-form')).toHaveTextContent('Submit return to store for approval');

    await user.type(within(record).getByPlaceholderText('Number on the Model 21 form'), 'RET-77');
    await user.type(within(record).getByPlaceholderText('Book the form comes from'), 'Book 3');
    await user.type(within(record).getByLabelText(/Reason for return/), 'Work finished');
    await user.click(submitOf(record, 'transfer-form'));

    expect(api.registerReturn).toHaveBeenCalledWith(expect.objectContaining({
      itemId: 'I1', ifmisSlipNumber: 'RET-77', returnReason: 'Work finished',
    }));
    expect(vi.mocked(api.registerReturn).mock.calls[0][0].condition).toBeUndefined();
    expect(api.transferItem).not.toHaveBeenCalled();
  });

  it('opens Return to store with the form already set to take the asset back to its store', async () => {
    const user = userEvent.setup();
    vi.mocked(api.registerReturn).mockResolvedValue({ id: 'ret-2' } as any);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    await menuFor(user, 'MOA-I1');
    await user.click(screen.getByRole('menuitem', { name: 'Return to store (Model 21)' }));
    const record = screen.getByRole('region', { name: 'Asset record MOA-I1' });

    // A return from the start: no recipient to choose, the reason is asked and required
    expect(within(record).queryByText('To employee')).toBeNull();
    expect(within(record).getByLabelText(/Reason for return/)).toBeInTheDocument();
    expect(within(record).getByText('Reason for return').closest('label')?.textContent).not.toMatch(/optional/i);
    expect(submitOf(record, 'transfer-form')).toHaveTextContent('Submit return to store for approval');

    await user.type(within(record).getByPlaceholderText('Number on the Model 21 form'), 'RET-78');
    await user.type(within(record).getByPlaceholderText('Book the form comes from'), 'Book 3');
    await user.type(within(record).getByLabelText(/Reason for return/), 'Leaving the project');
    await user.click(submitOf(record, 'transfer-form'));

    await vi.waitFor(() => expect(api.registerReturn).toHaveBeenCalledTimes(1));
    expect(api.registerReturn).toHaveBeenCalledWith(expect.objectContaining({ itemId: 'I1', ifmisSlipNumber: 'RET-78', returnReason: 'Leaving the project' }));
    expect(api.transferItem).not.toHaveBeenCalled();
  });

  it('starts a new receipt from an existing item, without its number, quantity or serial', async () => {
    const user = userEvent.setup();
    vi.mocked(api.getItems).mockResolvedValue(items.map((i) => (i.id === 'S1' ? {
      ...i, transactionType: 'PO Receipt', poNumber: 'PO-2026-014', source: 'Abay Furniture', buyer: 'Kebede Alemu',
      programName: 'Office renewal', deliveredBy: 'Abay driver', vatApplicable: true,
    } : i)) as any);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    await menuFor(user, 'MOA-S1');
    await user.click(screen.getByRole('menuitem', { name: 'Duplicate as new receipt' }));
    const panel = screen.getByRole('region', { name: 'Receive items' });
    // The title says what it was copied from; the item keeps its real name
    expect(within(panel).getByRole('heading', { name: 'Duplicate of MOA-S1 · Desk' })).toBeInTheDocument();
    // What the item is comes across
    expect(within(panel).getByLabelText(/Item description/i)).toHaveValue('Desk');
    // So does where it came from and who handed it over
    expect(within(panel).getByLabelText(/PO number/i)).toHaveValue('PO-2026-014');
    expect(within(panel).getByLabelText(/Program/i)).toHaveValue('Office renewal');
    expect(within(panel).getByLabelText(/Delivered by/i)).toHaveValue('Abay driver');
    expect(within(panel).getByLabelText(/VAT applicable/i)).toBeChecked();
    expect(within(panel).getByLabelText(/Category/i)).not.toHaveValue('');
    expect(within(panel).getByLabelText('Item type')).toHaveTextContent('Fixed asset');
    // What differs every time starts empty
    expect(within(panel).getByLabelText(/Model 19 No/i)).toHaveValue('');
    // Quantity is 1 and editable
    expect(within(panel).getByLabelText(/^Quantity/i)).toHaveValue('1');
    expect(within(panel).getByLabelText(/^Quantity/i)).not.toBeDisabled();
    // Serial number is no longer asked on a receipt
    expect(within(panel).queryByLabelText(/Serial number/i)).toBeNull();
    // No tag number is asked: the system gives the record its code
    expect(within(panel).queryByLabelText(/Tag number/i)).toBeNull();
  });

  it('opens the disposal form in the record and submits the request', async () => {
    const user = userEvent.setup();
    vi.mocked(api.registerDisposal).mockResolvedValue(request('NEW', 'DISPOSAL', 'S2', { requestDetails: { quantity: 1, reason: 'Gift / donation' } }) as any);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    await menuFor(user, 'MOA-S2');
    await user.click(screen.getByRole('menuitem', { name: 'Dispose' }));
    const record = screen.getByRole('region', { name: 'Asset record MOA-S2' });
    expect(record.querySelector('form#disposal-form')).not.toBeNull();
    // Submit is the form's own button and stays off until the required fields are filled
    expect(submitOf(record, 'disposal-form')).toBeEnabled();

    await user.type(within(record).getByLabelText(/^Disposal form No\./), 'DSP-0007');
    // Typed as IFMIS names it; saved in capitals as IFMIS prints it
    await user.type(within(record).getByLabelText(/Disposal type/), 'donation');
    await user.type(within(record).getByLabelText(/Sold \/ transferred \/ donated to/), 'Kality School');
    expect(submitOf(record, 'disposal-form')).toBeEnabled();
    await user.click(submitOf(record, 'disposal-form'));

    expect(api.registerDisposal).toHaveBeenCalledWith(expect.objectContaining({
      itemId: 'S2', quantity: 1, storekeeperEmployeeId: 'SM1', disposalNo: 'DSP-0007', reason: 'DONATION', recipientName: 'Kality School', bookValue: 1000,
    }));
  });

  it('reads a disposal form PDF: this item, then every other asset on it that is in store, each as its own request', async () => {
    const user = userEvent.setup();
    const tablets = [
      item('T43', 'Tablet Computer', 'AVAILABLE', { itemCode: 'MOA-000343' }),
      item('T44', 'Tablet Computer', 'AVAILABLE', { itemCode: 'MOA-000344' }),
      // Issued: it has to come back to store before it can be disposed of
      item('T45', 'Tablet Computer', 'ISSUED', { itemCode: 'MOA-000345' }),
    ];
    vi.mocked(api.getItems).mockResolvedValue(tablets as any);
    vi.mocked(api.registerDisposal).mockResolvedValue(request('NEW', 'DISPOSAL', 'T43', { requestDetails: { quantity: 1, reason: 'Gift / donation' } }) as any);
    const r = (top: number, ...cells: [number, string][]): PdfRow => ({ top, cells: cells.map(([x, text]) => ({ x, text })) });
    vi.mocked(readPdfRows).mockResolvedValue([
      r(49, [444, 'Fixed Asset Disposal Form']),
      r(92, [60, 'Sold /Transferred / Donated to :'], [221, 'Test Region Office'], [821, 'No:'], [849, '0000015/2013']),
      r(109, [813, 'Date:'], [849, '26-NOV-21']),
      r(143, [53, 'S.No'], [173, 'Tag Number'], [576, 'Disposal Type'], [653, 'Original Cost'], [830, 'Book Value']),
      r(159, [572, 'DONATION']),
      r(168, [79, '1'], [94, 'Tablet Computer'], [168, 'MOA-000343'], [679, '15,640.00'], [783, '0.00'], [859, '15,640.00']),
      r(186, [572, 'DONATION']),
      r(195, [79, '2'], [94, 'Tablet Computer'], [168, 'MOA-000344'], [679, '15,640.00'], [783, '0.00'], [859, '15,640.00']),
      r(213, [572, 'DONATION']),
      r(222, [79, '3'], [94, 'Tablet Computer'], [168, 'MOA-000345'], [679, '15,640.00'], [783, '0.00'], [859, '15,640.00']),
    ]);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-000343');
    await menuFor(user, 'MOA-000343');
    await user.click(screen.getByRole('menuitem', { name: 'Dispose' }));
    const record = screen.getByRole('region', { name: 'Asset record MOA-000343' });
    expect(within(record).queryByRole('button', { name: /Import/ })).toBeNull();
    await user.upload(document.querySelector('#disposal-form input[type="file"]') as HTMLInputElement, new File(['%PDF'], 'disposal.pdf', { type: 'application/pdf' }));

    expect(await within(record).findByText(/Filled in from the disposal form/)).toBeInTheDocument();
    expect(within(record).getByDisplayValue('0000015/2013')).toBeInTheDocument();
    expect(within(record).getByDisplayValue('Test Region Office')).toBeInTheDocument();
    const others = within(record).getByRole('region', { name: 'Other assets on this form' });
    expect(within(others).getByText('Will be disposed of')).toBeInTheDocument();
    expect(within(others).getByText(/MOA-000345 is issued to someone; take it back to store first/)).toBeInTheDocument();

    // With no signed copy yet, the IFMIS PDF is kept as the copy of every request on the form
    vi.mocked(api.uploadSlip).mockResolvedValue({ url: '/api/uploads/slips/disposal.pdf' } as any);
    await user.click(submitOf(record, 'disposal-form'));
    await vi.waitFor(() => expect(api.registerDisposal).toHaveBeenCalledTimes(2));
    expect(api.registerDisposal).toHaveBeenNthCalledWith(1, expect.objectContaining({ itemId: 'T43', disposalNo: '0000015/2013', reason: 'DONATION', recipientName: 'Test Region Office', ifmisSlipAttachmentUrl: '/api/uploads/slips/disposal.pdf' }));
    expect(api.registerDisposal).toHaveBeenNthCalledWith(2, expect.objectContaining({ itemId: 'T44', disposalNo: '0000015/2013', disposalDateGc: '2021-11-26', ifmisSlipAttachmentUrl: '/api/uploads/slips/disposal.pdf' }));
    // The form's book value (15,640) is not taken from the PDF
    expect(vi.mocked(api.registerDisposal).mock.calls.map((c: any[]) => c[0].bookValue)).not.toContain(15640);
  });

  it('finds the item on a disposal form by its serial number when its IFMIS tag is not recorded yet', async () => {
    const user = userEvent.setup();
    const laptop = item('L9', 'Lap Top Computer', 'AVAILABLE', { itemCode: 'MOA-IT-2026-0009', serialNumber: '5CG1091THZ', unitCostETB: 80378 });
    vi.mocked(api.getItems).mockResolvedValue([laptop] as any);
    const r = (top: number, ...cells: [number, string][]): PdfRow => ({ top, cells: cells.map(([x, text]) => ({ x, text })) });
    // As IFMIS prints it: the type above the number, the description wrapped, the tag, serial and figures lower
    vi.mocked(readPdfRows).mockResolvedValue([
      r(132, [604, 'Fixed Asset Disposal Form']),
      r(180, [183, 'Sold /Transferred / Donated to :'], [361, 'East Shawa Zone Agriculture Office/Umer Ahmed'], [1018, 'No:'], [1048, '0001765/2018']),
      r(199, [1008, 'Date:'], [1036, '28-JUL-26']),
      r(233, [175, 'S.No'], [240, 'Asset Description'], [310, 'Tag Number'], [393, 'Serial Number'], [745, 'Disposal Type'], [830, 'Original Cost'], [1027, 'Book Value']),
      r(256, [742, 'TRANSFER']),
      r(257, [203, '1'], [221, 'Lap Top']),
      r(261, [304, 'MOA-004344']),
      r(263, [385, '5CG1091THZ']),
      r(267, [221, 'Computer'], [858, '80,378.00'], [948, '80,378.00'], [1083, '0.00']),
    ]);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-IT-2026-0009');
    await menuFor(user, 'MOA-IT-2026-0009');
    await user.click(screen.getByRole('menuitem', { name: 'Dispose' }));
    const record = screen.getByRole('region', { name: 'Asset record MOA-IT-2026-0009' });
    await user.upload(document.querySelector('#disposal-form input[type="file"]') as HTMLInputElement, new File(['%PDF'], 'disposal.pdf', { type: 'application/pdf' }));

    expect(await within(record).findByText(/Filled in from the disposal form: .*disposal type/)).toBeInTheDocument();
    expect(within(record).queryByText(/Filled in from the disposal form: .*book value/)).toBeNull();
    expect(within(record).getByDisplayValue('0001765/2018')).toBeInTheDocument();
    expect(within(record).getByDisplayValue('TRANSFER')).toBeInTheDocument();
    expect(within(record).getByDisplayValue('East Shawa Zone Agriculture Office/Umer Ahmed')).toBeInTheDocument();
    // The book value stays the item's own cost from its Model 19 (the PDF's 0 is not taken), and can be edited
    expect(within(record).getByLabelText(/Book value/)).not.toHaveValue('0');
    // Found by its serial, so nothing to ask
    expect(within(record).queryByRole('group', { name: 'Unknown IFMIS tag numbers' })).toBeNull();
  });

  it('does not offer an asset the form already names for another line\'s unknown tag', async () => {
    const user = userEvent.setup();
    const laptop = item('L9', 'Lap Top Computer', 'AVAILABLE', { itemCode: 'MOA-IT-2026-0009', serialNumber: '5CG1091THZ' });
    const spare = item('L8', 'Spare Laptop', 'AVAILABLE', { itemCode: 'MOA-IT-2026-0008' });
    vi.mocked(api.getItems).mockResolvedValue([laptop, spare] as any);
    const r = (top: number, ...cells: [number, string][]): PdfRow => ({ top, cells: cells.map(([x, text]) => ({ x, text })) });
    vi.mocked(readPdfRows).mockResolvedValue([
      r(132, [604, 'Fixed Asset Disposal Form']),
      r(180, [183, 'Sold /Transferred / Donated to :'], [361, 'East Shawa Zone Agriculture Office'], [1018, 'No:'], [1048, '0001765/2018']),
      r(233, [175, 'S.No'], [240, 'Asset Description'], [310, 'Tag Number'], [393, 'Serial Number'], [745, 'Disposal Type'], [830, 'Original Cost'], [1027, 'Book Value']),
      r(257, [203, '1'], [221, 'Lap Top Computer'], [304, 'MOA-004344'], [385, '5CG1091THZ'], [742, 'TRANSFER'], [858, '80,378.00'], [948, '80,378.00'], [1083, '0.00']),
      r(287, [203, '2'], [221, 'Lap Top Computer'], [304, 'MOA-004242'], [385, '5CG1093639'], [742, 'TRANSFER'], [858, '80,378.00'], [948, '80,378.00'], [1083, '0.00']),
    ]);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-IT-2026-0009');
    await menuFor(user, 'MOA-IT-2026-0009');
    await user.click(screen.getByRole('menuitem', { name: 'Dispose' }));
    const record = screen.getByRole('region', { name: 'Asset record MOA-IT-2026-0009' });
    await user.upload(document.querySelector('#disposal-form input[type="file"]') as HTMLInputElement, new File(['%PDF'], 'disposal.pdf', { type: 'application/pdf' }));

    const prompt = await within(record).findByRole('group', { name: 'Unknown IFMIS tag numbers' });
    expect(within(prompt).getByText('MOA-004242')).toBeInTheDocument();
    // This laptop is line 1 (found by its serial), so only the other asset is offered, and none is picked for you
    await user.click(within(prompt).getByRole('combobox'));
    expect(screen.queryByRole('option', { name: /MOA-IT-2026-0009/ })).toBeNull();
    expect(screen.getByRole('option', { name: /MOA-IT-2026-0008/ })).toBeInTheDocument();
    expect(within(prompt).getByRole('button', { name: 'Save as its IFMIS tag' })).toBeDisabled();
  });

  it('takes a photo in the IFMIS PDF box: it is kept as the copy and nothing is read from it', async () => {
    const user = userEvent.setup();
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    await menuFor(user, 'MOA-S2');
    await user.click(screen.getByRole('menuitem', { name: 'Dispose' }));
    const record = screen.getByRole('region', { name: 'Asset record MOA-S2' });
    const box = document.querySelector('#disposal-form input[type="file"]') as HTMLInputElement;
    expect(box.accept).toMatch(/image\/jpeg/);
    await user.upload(box, new File(['jpeg'], 'model22b-photo.jpg', { type: 'image/jpeg' }));

    expect(await within(record).findByText(/This is a photo\. It is attached .*Nothing was read from it/)).toBeInTheDocument();
    expect(readPdfRows).not.toHaveBeenCalled();
  });

  it('on a disposal form that names this item by an IFMIS tag it lacks, offers to record the tag on it', async () => {
    const user = userEvent.setup();
    const chair = item('C1', 'Office Chair', 'AVAILABLE', { itemCode: 'MOA-OF-2026-0001' });
    vi.mocked(api.getItems).mockResolvedValue([chair] as any);
    vi.mocked(api.setIfmisTag).mockResolvedValue({ item: { ...chair, ifmisTagNumber: 'MOA-000350' } } as any);
    const r = (top: number, ...cells: [number, string][]): PdfRow => ({ top, cells: cells.map(([x, text]) => ({ x, text })) });
    vi.mocked(readPdfRows).mockResolvedValue([
      r(49, [444, 'Fixed Asset Disposal Form']),
      r(92, [60, 'Sold /Transferred / Donated to :'], [221, 'Test Region Office'], [821, 'No:'], [849, '0000016/2013']),
      r(143, [53, 'S.No'], [173, 'Tag Number'], [576, 'Disposal Type'], [653, 'Original Cost'], [830, 'Book Value']),
      r(159, [572, 'DONATION']),
      r(168, [79, '1'], [94, 'Office Chair'], [168, 'MOA-000350'], [679, '2,500.00'], [783, '0.00'], [859, '2,500.00']),
    ]);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-OF-2026-0001');
    await menuFor(user, 'MOA-OF-2026-0001');
    await user.click(screen.getByRole('menuitem', { name: 'Dispose' }));
    const record = screen.getByRole('region', { name: 'Asset record MOA-OF-2026-0001' });
    await user.upload(document.querySelector('#disposal-form input[type="file"]') as HTMLInputElement, new File(['%PDF'], 'disposal.pdf', { type: 'application/pdf' }));

    expect(await within(record).findByText(/MOA-OF-2026-0001 isn't on this disposal form/)).toBeInTheDocument();
    const prompt = within(record).getByRole('group', { name: 'Unknown IFMIS tag numbers' });
    await user.click(within(prompt).getByRole('button', { name: 'Save as its IFMIS tag' }));

    expect(api.setIfmisTag).toHaveBeenCalledWith('C1', 'MOA-000350');
    // Read again with the tag known: the book value is still not taken from the PDF
    expect(await within(record).findByText(/The form was read|Filled in from the disposal form/)).toBeInTheDocument();
    expect(within(record).queryByText(/Filled in.*book value/)).toBeNull();
  });

  it('is read-only for approvers', async () => {
    const user = userEvent.setup();
    auth.user.permissions = ['inventory.read', 'approvals.read', 'approvals.endorse'];
    render(<AssetsPage currentRole={UserRole.TEAM_LEADER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    expect(screen.queryByRole('button', { name: /Register assets/ })).not.toBeInTheDocument();
    // Nothing to do from a row: no menu. The record opens from the row and prints from there
    for (const code of ['MOA-S1', 'MOA-I1', 'MOA-P1']) expect(within(rowOf(code)).queryByRole('button', { name: `Actions for ${code}` })).toBeNull();
    await user.click(within(rowOf('MOA-S1')).getByText('MOA-S1'));
    expect(screen.getByRole('region', { name: 'Asset record MOA-S1' })).toBeInTheDocument();
  });
});

describe('Asset record', () => {
  const open = async (user: ReturnType<typeof userEvent.setup>, code: string) => {
    await user.click(within(rowOf(code)).getByText(code));
    return screen.getByRole('region', { name: `Asset record ${code}` });
  };
  const toolbarOf = (record: HTMLElement) => within(within(record).getByRole('toolbar')).getAllByRole('button').map((b) => b.getAttribute('aria-label') || b.textContent?.trim());

  it('shows every issue waiting on a record: status, recipients, the record, and one Edit each', async () => {
    const user = userEvent.setup();
    const endale = { id: 'E3', fullNameEn: 'Endale Alebachew', payrollId: 'MOA/3' };
    // 45 inner tubes; two Model 22s of 5 each, both endorsed and with the Department Head, as on production
    vi.mocked(api.getItems).mockResolvedValue([item('T1', 'Inner Tube 7.50 X 16', 'PENDING_STOCK_OUT', { quantity: 45, itemType: 'CONSUMABLE', balance: { total: 45, issued: 0, available: 45, pending: 0, requested: 10 } })] as any);
    vi.mocked(api.getApprovals).mockResolvedValue([
      request('M102', 'STOCK_OUT', 'T1', { ifmisSlipNumber: '0000102', currentStage: 2, createdAtGc: '2026-10-22T08:00:00Z', recipientEmployeeId: 'E2', recipientEmployee: receiver, requestDetails: { quantity: 5 } }),
      request('M195', 'STOCK_OUT', 'T1', { ifmisSlipNumber: '0000195', currentStage: 2, createdAtGc: '2026-10-22T09:00:00Z', recipientEmployeeId: 'E3', recipientEmployee: endale, requestDetails: { quantity: 5 } }),
    ] as any);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    const row = (await screen.findByText('MOA-T1')).closest('tr')!;
    expect(within(row).getByText('2 issues pending')).toBeInTheDocument();
    expect(within(row).getByTitle(/With Dept\. Head/)).toBeInTheDocument();
    expect(within(row).getByTitle('→ Kebede Alemu · 5 ea, Endale Alebachew · 5 ea')).toBeInTheDocument();
    const record = await open(user, 'MOA-T1');
    expect(within(record).getByText('2 issue requests are waiting on this record')).toBeInTheDocument();
    expect(within(record).getAllByRole('listitem').find((li) => li.textContent?.startsWith('Model 22 0000195'))).toHaveTextContent('Model 22 0000195 · 5 ea → Endale Alebachew · With Dept. Head');
    // One Edit for each, locked once the Team Leader endorsed it; another Model 22 can still ask for units in store
    expect(toolbarOf(record)).toEqual(['Edit issue 0000102', 'Edit issue 0000195', 'Issue (Model 22)']);
    expect(within(within(record).getByRole('toolbar')).getByRole('button', { name: 'Edit issue 0000195' })).toBeDisabled();
    // The lock says which Model 22 it is about
    expect(within(record).getAllByText(/^Model 22 0000195: The Team Leader has endorsed it/).length).toBeGreaterThan(0);
  });

  it('two issues on one record, one with each approver, say where each one is', async () => {
    vi.mocked(api.getItems).mockResolvedValue([item('T1', 'Inner Tube', 'PENDING_STOCK_OUT', { quantity: 45 })] as any);
    vi.mocked(api.getApprovals).mockResolvedValue([
      request('M1', 'STOCK_OUT', 'T1', { currentStage: 2, recipientEmployee: receiver, requestDetails: { quantity: 5 } }),
      request('M2', 'STOCK_OUT', 'T1', { currentStage: 1, recipientEmployee: holder, requestDetails: { quantity: 2 } }),
    ] as any);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    const row = (await screen.findByText('MOA-T1')).closest('tr')!;
    expect(within(row).getByTitle(/1 with (Dept\. Head|Team Leader) · 1 with (Dept\. Head|Team Leader)/)).toBeInTheDocument();
  });

  it("doesn't show an issue that lost to the one that issued the record", async () => {
    vi.mocked(api.getItems).mockResolvedValue([item('T2', 'Coupon', 'ISSUED')] as any);
    vi.mocked(api.getApprovals).mockResolvedValue([
      request('WON', 'STOCK_OUT', 'T2', { status: 'APPROVED', reviewedAtGc: '2026-10-22' }),
      request('LOST', 'STOCK_OUT', 'T2', { status: 'CANCELLED', reviewedAtGc: '2026-10-22T12:00:00Z', reviewRemarks: 'Nothing left' }),
    ] as any);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    const row = (await screen.findByText('MOA-T2')).closest('tr')!;
    expect(within(row).getByText('Issued')).toBeInTheDocument();
    expect(within(row).queryByText(/cancelled|rejected/i)).toBeNull();
  });

  it('opens a row as a full-width record, with the next steps in the toolbar', async () => {
    const user = userEvent.setup();
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    const record = await open(user, 'MOA-S2');
    expect(toolbarOf(record)).toEqual(['Issue (Model 22)', 'Transfer (Model 21)', 'Dispose']);
    // The record has the whole page: no list squeezed in beside it
    expect(screen.queryByRole('complementary', { name: 'Asset list' })).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    // The last rejection shows in Custody
    expect(within(record).getByText('Budget line closed')).toBeInTheDocument();
    // The record has continuous Custody and Requests sections with no tabs
    expect(within(record).getByText('Custody & location')).toBeInTheDocument();
    expect(within(record).getByText('Transaction requests')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Close record' }));
    expect(screen.queryByRole('region', { name: /Asset record/ })).not.toBeInTheDocument();
    expect(rowOf('MOA-S2')).toBeInTheDocument();
  });

  it('does not allow editing a rejected batch or record and locks all modification actions', async () => {
    const user = userEvent.setup();
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    const record = await open(user, 'MOA-X1');

    // Nothing to edit or move: the one action is receiving it again
    expect(within(within(record).getByRole('toolbar', { name: 'Asset actions' })).getAllByRole('button').map((b) => b.textContent?.trim())).toEqual(['Duplicate as new receipt']);
    expect(within(record).queryByRole('button', { name: /Edit/i })).not.toBeInTheDocument();
    expect(within(record).queryByRole('button', { name: /Add|Change/i })).not.toBeInTheDocument();

    // Clear archived lock banner
    expect(within(record).getByText('Rejected record · Archived')).toBeInTheDocument();
    expect(within(record).getByText(/Rejected batches and records cannot be edited/i)).toBeInTheDocument();
  });

  it('goes back to the list as it was left, and steps to the previous and next asset', async () => {
    const user = userEvent.setup();
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    // Narrow the list, then open an asset from it
    await user.type(screen.getByRole('textbox', { name: 'Search assets' }), 'Generator');
    expect(rowOf('MOA-S2')).toBeInTheDocument();
    const first = await open(user, 'MOA-S2');

    // Only one asset matches, so there is nowhere to step to
    expect(within(first).getByText('1 of 1')).toBeInTheDocument();
    expect(within(first).getByRole('button', { name: 'Previous asset' })).toBeDisabled();
    expect(within(first).getByRole('button', { name: 'Next asset' })).toBeDisabled();

    // Closing it goes back to the list: the same search and the same single result
    expect(within(first).queryByRole('button', { name: 'Back to assets' })).toBeNull();
    await user.click(within(first).getByRole('button', { name: 'Close record' }));
    expect(screen.queryByRole('region', { name: /Asset record/ })).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Search assets' })).toHaveValue('Generator');
    expect(rowOf('MOA-S2')).toBeInTheDocument();
    expect(screen.queryByText('MOA-S1')).not.toBeInTheDocument();
  });

  it('opens the next and the previous asset from the record, and with the arrow keys', async () => {
    const user = userEvent.setup();
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    const second = await open(user, 'MOA-S2');
    const codeOf = (record: HTMLElement) => /Asset record (.+)/.exec(record.getAttribute('aria-label') || '')![1];
    const start = codeOf(second);
    const position = /(\d+) of (\d+)/.exec(second.textContent || '')!;
    expect(Number(position[2])).toBeGreaterThan(1);

    // Step whichever way there is a neighbour, then back; the position moves with it
    const nextButton = within(second).getByRole('button', { name: 'Next asset' }) as HTMLButtonElement;
    const previousButton = within(second).getByRole('button', { name: 'Previous asset' }) as HTMLButtonElement;
    expect(nextButton.disabled && previousButton.disabled).toBe(false);
    const [forward, backward, key, backKey] = nextButton.disabled
      ? ['Previous asset', 'Next asset', '{ArrowUp}', '{ArrowDown}']
      : ['Next asset', 'Previous asset', '{ArrowDown}', '{ArrowUp}'];
    await user.click(within(second).getByRole('button', { name: forward }));
    const moved = screen.getByRole('region', { name: /Asset record/ });
    expect(codeOf(moved)).not.toBe(start);
    await user.click(within(moved).getByRole('button', { name: backward }));
    expect(codeOf(screen.getByRole('region', { name: /Asset record/ }))).toBe(start);

    // The arrow keys do the same
    await user.keyboard(key);
    expect(codeOf(screen.getByRole('region', { name: /Asset record/ }))).not.toBe(start);
    await user.keyboard(backKey);
    expect(codeOf(screen.getByRole('region', { name: /Asset record/ }))).toBe(start);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('region', { name: /Asset record/ })).not.toBeInTheDocument();
  });

  it('shows a batch with its totals and opens an issued unit from Custody', async () => {
    const user = userEvent.setup();
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    const batch = await open(user, 'MOA-S1');
    expect(within(batch).getByText('Partly issued')).toBeInTheDocument();
    expect(within(batch).getByText('Received').previousSibling).toHaveTextContent('10');
    await user.click(within(batch).getByRole('button', { name: /MOA-S1-1/ }));

    const unit = screen.getByRole('region', { name: 'Asset record MOA-S1-1' });
    expect(toolbarOf(unit)).toEqual(['Transfer (Model 21)', 'Return to store (Model 21)']);
    expect(within(unit).getByRole('button', { name: 'MOA-S1' })).toBeInTheDocument();
    expect(within(unit).getByText('Approved')).toBeInTheDocument();
  });

  it('corrects a receipt in place while it waits for the Team Leader', async () => {
    const user = userEvent.setup();
    vi.mocked(api.getApprovals).mockResolvedValue(approvals.map((a) => (a.id === 'A-R1' ? { ...a, currentStage: 1 } : a)) as any);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    const record = await open(user, 'MOA-R1');
    // Opens in view mode first with prominent Edit receipt button
    expect(toolbarOf(record)).toEqual(['Edit receipt']);
    expect(within(record).getByText('Receipt waiting for the Team Leader')).toBeInTheDocument();

    // Clicking Edit receipt enters edit mode with Save and Cancel
    await user.click(within(record).getByRole('button', { name: 'Edit receipt' }));
    // The form's own Submit and Cancel replace the toolbar while it is open
    expect(within(record).queryByRole('toolbar')).toBeNull();
    expect(record.querySelector('form#stock-in-form')).not.toBeNull();
    expect(submitOf(record, 'stock-in-form')).toHaveTextContent('Save changes');

    // Cancel exits edit mode back to view mode
    await user.click(cancelOf(record, 'stock-in-form'));
    expect(toolbarOf(record)).toEqual(['Edit receipt']);
  });

  it('adds an item to a pending receipt while correcting it, on the same Model 19', async () => {
    const user = userEvent.setup();
    vi.mocked(api.getApprovals).mockResolvedValue(approvals.map((a) => (a.id === 'A-R1' ? { ...a, currentStage: 1 } : a)) as any);
    vi.mocked(api.updateStockIn).mockResolvedValue({ id: 'R1', itemCode: 'MOA-R1' } as any);
    vi.mocked(api.registerStockIn).mockResolvedValue({ item: { id: 'N1', itemCode: 'MOA-N1' }, items: [{ id: 'N1', itemCode: 'MOA-N1' }] } as any);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    const record = await open(user, 'MOA-R1');
    await user.click(within(record).getByRole('button', { name: 'Edit receipt' }));

    await user.click(within(record).getByRole('button', { name: 'Add item' }));
    await user.type(within(record).getByLabelText('Item 2 item code'), '108101101.0007');
    await user.type(within(record).getByLabelText('Item 2 description'), 'Printer toner');
    await user.selectOptions(within(record).getByLabelText('Item 2 category'), 'OFFICE_SUPPLIES');
    await user.type(within(record).getByLabelText('Item 2 unit price'), '4500');
    expect(submitOf(record, 'stock-in-form')).toHaveTextContent('Save changes and add 1 item');
    await user.click(submitOf(record, 'stock-in-form'));

    await vi.waitFor(() => expect(api.registerStockIn).toHaveBeenCalled());
    expect(api.updateStockIn).toHaveBeenCalled();
    const sent = vi.mocked(api.registerStockIn).mock.calls[0][0];
    expect(sent.ifmisSlipNumber).toBe(vi.mocked(api.updateStockIn).mock.calls[0][1].ifmisSlipNumber);
    expect(sent.items).toEqual([expect.objectContaining({ name: 'Printer toner', ifmisItemCode: '108101101.0007' })]);
  });

  it('opens a pending issue in view mode, and allows editing with Save and Cancel', async () => {
    const user = userEvent.setup();
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    const record = await open(user, 'MOA-O1');
    // Opens in view mode first with prominent Edit issue button
    expect(toolbarOf(record)).toEqual(['Edit issue', 'Issue (Model 22)']);
    expect(within(record).getByText('Issue request waiting for the Team Leader')).toBeInTheDocument();

    // Clicking Edit issue enters edit mode with Save and Cancel
    await user.click(within(record).getByRole('button', { name: 'Edit issue' }));
    // The form's own Submit and Cancel replace the toolbar while it is open
    expect(within(record).queryByRole('toolbar')).toBeNull();
    expect(record.querySelector('form#stock-out-form')).not.toBeNull();
    expect(submitOf(record, 'stock-out-form')).toHaveTextContent('Save changes');

    // Cancel exits edit mode back to view mode
    await user.click(cancelOf(record, 'stock-out-form'));
    expect(toolbarOf(record)).toEqual(['Edit issue', 'Issue (Model 22)']);
    expect(within(record).getByText('Issue request waiting for the Team Leader')).toBeInTheDocument();
  });

  it('opens a pending transfer in view mode, and allows editing with Save and Cancel', async () => {
    const user = userEvent.setup();
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    const record = await open(user, 'MOA-P1');
    // Opens in view mode first with prominent Edit transfer button
    expect(toolbarOf(record)).toEqual(['Edit transfer']);
    expect(within(record).getByText('Transfer request waiting for the Team Leader')).toBeInTheDocument();

    // Clicking Edit transfer enters edit mode with Save and Cancel
    await user.click(within(record).getByRole('button', { name: 'Edit transfer' }));
    // The form's own Submit and Cancel replace the toolbar while it is open
    expect(within(record).queryByRole('toolbar')).toBeNull();
    expect(record.querySelector('form#transfer-form')).not.toBeNull();
    expect(submitOf(record, 'transfer-form')).toHaveTextContent('Save changes');

    // Cancel exits edit mode back to view mode
    await user.click(cancelOf(record, 'transfer-form'));
    expect(toolbarOf(record)).toEqual(['Edit transfer']);
    expect(within(record).getByText('Transfer request waiting for the Team Leader')).toBeInTheDocument();
  });

  it('opens a pending return in view mode, and allows editing with Save and Cancel', async () => {
    const user = userEvent.setup();
    // A pending return on MOA-I1, with the Team Leader
    vi.mocked(api.getApprovals).mockResolvedValue([...approvals, request('RET', 'RETURN', 'I1')] as any);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    const record = await open(user, 'MOA-I1');
    // Opens in view mode first with prominent Edit button
    expect(toolbarOf(record)).toEqual(['Edit return to store']);
    expect(within(record).getByText('Return to store request waiting for the Team Leader')).toBeInTheDocument();

    // Clicking Edit enters edit mode with Save and Cancel
    await user.click(within(record).getByRole('button', { name: 'Edit return to store' }));
    // The form's own Submit and Cancel replace the toolbar while it is open
    expect(within(record).queryByRole('toolbar')).toBeNull();
    expect(record.querySelector('form#transfer-form')).not.toBeNull();
    expect(submitOf(record, 'transfer-form')).toHaveTextContent('Save changes');

    // Cancel exits edit mode back to view mode
    await user.click(cancelOf(record, 'transfer-form'));
    expect(toolbarOf(record)).toEqual(['Edit return to store']);
    expect(within(record).getByText('Return to store request waiting for the Team Leader')).toBeInTheDocument();
  });

  it('keeps the header to the name, code and status while a correction form is open', async () => {
    const user = userEvent.setup();
    vi.mocked(api.getApprovals).mockResolvedValue([...approvals, request('RET', 'RETURN', 'I1')] as any);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    const record = await open(user, 'MOA-I1');
    // Viewing: where it is shown in the header
    expect(within(record).getByTitle(/^Location .* Custody:/)).toBeInTheDocument();
    await user.click(within(record).getByRole('button', { name: 'Edit return to store' }));
    expect(record.querySelector('form#transfer-form')).not.toBeNull();
    expect(within(record).queryByTitle(/^Location .* Custody:/)).toBeNull();
    // The name and code stay
    expect(within(record).getAllByText('MOA-I1').length).toBeGreaterThan(0);
  });

  it.each([
    [
      'a Model 21 transfer form',
      ['Fixed Asset Internal Transfer Form', 'Model/21', 'Model # 0004399', 'From Employee ID :  109870  To : 110347', '1  Handheld GPS  MOA-072351  2  624,285.50  322,547.54  301,738.01  05-OCT-26'],
      /This is a Model 21 transfer form\. Read it on the transfer form of the asset/,
    ],
    [
      'a disposal form',
      ['Fixed Asset Disposal Form', 'Model/22/B', 'No:  0000015/2013', '1  Tablet Computer  MOA-000343  15,640.00  0.00  15,640.00'],
      /This is a Fixed Asset Disposal Form \(Model 22\/B\)\. Read it on the disposal form of the asset/,
    ],
  ])('takes only a Model 19 on the receive form: %s is refused, not attached and fills nothing', async (_label, lines, message) => {
    const user = userEvent.setup();
    vi.mocked(readPdfRows).mockResolvedValue(asRows(lines));
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    await user.click(screen.getByRole('button', { name: /Register assets/i }));
    const panel = screen.getByRole('region', { name: 'Receive items' });
    await user.upload(panel.querySelector('input[type="file"]') as HTMLInputElement, new File(['%PDF-1.4'], 'other-form.pdf', { type: 'application/pdf' }));

    expect(await within(panel).findByText(message)).toBeInTheDocument();
    expect(within(panel).getByText(/so it was not attached and nothing was filled in/)).toBeInTheDocument();
    expect(toast.warning).toHaveBeenCalledWith('Not a Model 19', expect.any(String));
    // Not kept as the receipt's scanned copy
    expect(within(panel).queryByText('other-form.pdf')).toBeNull();
    expect(within(panel).getByText('Click to choose the Model 19 PDF saved from IFMIS, or a photo')).toBeInTheDocument();
    expect(within(panel).getByText('Click to attach the signed Model 19, scanned')).toBeInTheDocument();
    expect(within(panel).getByLabelText(/Model 19 No/i)).toHaveValue('');
    expect(within(panel).getByLabelText(/Item description/i)).toHaveValue('');
  });

  it('registers every line of a multi-line Model 19, each as its own record', async () => {
    const user = userEvent.setup();
    const r = (top: number, ...cells: [number, string][]): PdfRow => ({ top, cells: cells.map(([x, text]) => ({ x, text })) });
    vi.mocked(readPdfRows).mockResolvedValue([
      r(98, [640, 'Print Model19 Report']),
      r(146, [680, 'INV Model 19 No. :'], [812, '0000044']),
      r(162, [714, 'PO Number :'], [812, '186']),
      r(193, [677, 'Transaction Type :'], [812, 'PO Receipt']),
      r(208, [742, 'Source :'], [812, 'TEST TRADING']),
      r(283, [95, 'S/No.'], [135, 'Item Code'], [278, 'Item Description'], [403, 'UOM'], [440, 'Sub'], [826, 'Qty']),
      r(316, [88, '1'], [128, '107101102.4336'], [270, 'Sulfa Drug In Vial'], [403, 'PKT'], [435, 'AMedicine'], [510, 'Medical'], [826, '100'], [960, '825'], [1050, '82500']),
      r(366, [88, '2'], [124, '105101102.0415'], [268, 'Streptomycine'], [403, 'EA'], [435, 'AMedicine'], [510, 'Agricultural'], [826, '50'], [960, '341'], [1050, '17050']),
      r(630, [910, 'Grand Total'], [1050, '99550']),
    ]);
    vi.mocked(api.registerStockIn).mockResolvedValue({
      item: { id: 'N1', itemCode: 'MOA-N1' },
      items: [{ id: 'N1', itemCode: 'MOA-N1' }, { id: 'N2', itemCode: 'MOA-N2' }],
    } as any);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    await user.click(screen.getByRole('button', { name: /Register assets/i }));
    const panel = screen.getByRole('region', { name: 'Receive items' });
    await user.upload(panel.querySelector('input[type="file"]') as HTMLInputElement, new File(['%PDF'], 'model19.pdf', { type: 'application/pdf' }));

    // The first line fills the form; the second is row 2
    const others = await within(panel).findByRole('region', { name: 'Items (2)' });
    expect(within(others).getByLabelText('Item 2 description')).toHaveValue('Streptomycine');
    expect(within(others).getByLabelText('Item 2 category')).toHaveValue('AGRI_MACHINERY');
    expect(within(others).getByLabelText('Item 2 quantity')).toHaveValue('50');
    const submit = within(panel).getByRole('button', { name: 'Submit 2 items for approval' });

    // Item type comes from the IFMIS code (starting with 1: consumable)
    expect(within(panel).getByLabelText('Item type')).toHaveTextContent('Consumable');
    expect(within(others).getByLabelText('Item 2 item type')).toHaveTextContent('Consumable');
    // All fields are optional: submit is enabled
    expect(submit).toBeEnabled();
    await user.selectOptions(within(panel).getByLabelText(/Receiving store/i), 'S1');
    // A fixed asset line (its code starts with 3) is one item: its quantity becomes 1 and is greyed out
    const code2 = within(others).getByLabelText('Item 2 item code');
    await user.clear(code2);
    await user.type(code2, '305101102.0415');
    expect(within(others).getByLabelText('Item 2 item type')).toHaveTextContent('Fixed asset');
    // Quantity remains editable and keeps slip quantity
    expect(within(others).getByLabelText('Item 2 quantity')).toHaveValue('50');
    expect(within(others).getByLabelText('Item 2 quantity')).not.toBeDisabled();
    // A fixed asset is received in the slip's quantity: no advice to split it
    expect(within(others).queryByText(/a fixed asset is one item/)).toBeNull();
    // Back to the slip's code: a consumable again
    await user.clear(code2);
    await user.type(code2, '105101102.0415');
    expect(within(others).getByLabelText('Item 2 item type')).toHaveTextContent('Consumable');
    await user.clear(within(others).getByLabelText('Item 2 quantity'));
    await user.type(within(others).getByLabelText('Item 2 quantity'), '50');
    expect(submit).toBeEnabled();
    vi.mocked(api.uploadSlip).mockResolvedValue({ url: '/api/uploads/slips/model19.pdf' } as any);
    await user.click(submit);

    // The attached PDF is uploaded first, then every line is registered in one go
    await vi.waitFor(() => expect(api.registerStockIn).toHaveBeenCalled());
    expect(api.registerStockIn).toHaveBeenCalledWith(
      expect.objectContaining({
        ifmisSlipNumber: '0000044',
        items: [
          // The sub inventory printed on the slip is kept for every line
          expect.objectContaining({ name: 'Sulfa Drug In Vial', quantity: 100, subInventory: 'AMedicine' }),
          expect.objectContaining({ name: 'Streptomycine', category: 'AGRI_MACHINERY', itemType: 'CONSUMABLE', condition: 'NEW', uom: 'EA', quantity: 50, unitCostETB: 341, ifmisItemCode: '105101102.0415', subInventory: 'AMedicine' }),
        ],
      }),
    );
  });

  it('warns when the Model 19 line was already received', async () => {
    const user = userEvent.setup();
    const r = (top: number, ...cells: [number, string][]): PdfRow => ({ top, cells: cells.map(([x, text]) => ({ x, text })) });
    // MOA-S2 (Generator) was received on M19-S2
    vi.mocked(readPdfRows).mockResolvedValue([
      r(98, [640, 'Print Model19 Report']),
      r(146, [680, 'INV Model 19 No. :'], [812, 'M19-S2']),
      r(283, [95, 'S/No.'], [135, 'Item Code'], [278, 'Item Description'], [403, 'UOM'], [826, 'Qty']),
      r(316, [88, '1'], [128, '107101102.4336'], [270, 'Generator'], [403, 'EA'], [510, 'Agricultural'], [826, '1'], [960, '825'], [1050, '825']),
    ]);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    await user.click(screen.getByRole('button', { name: /Register assets/i }));
    const panel = screen.getByRole('region', { name: 'Receive items' });
    await user.upload(panel.querySelector('input[type="file"]') as HTMLInputElement, new File(['%PDF'], 'model19.pdf', { type: 'application/pdf' }));

    expect(await within(panel).findByText(/This slip's item was already received as MOA-S2/)).toBeInTheDocument();
  });

  it('fills the receipt from an IFMIS Model 19, with the IFMIS code as the item code of a consumable', async () => {
    const user = userEvent.setup();
    const r = (top: number, ...cells: [number, string][]): PdfRow => ({ top, cells: cells.map(([x, text]) => ({ x, text })) });
    vi.mocked(readPdfRows).mockResolvedValue([
      r(85, [470, 'MoA-Program to Build Resilience for Food and Nutrition Security in the Horn of Africa']),
      r(98, [640, 'Print Model19 Report']),
      r(146, [680, 'INV Model 19 No. :'], [812, '0000044']),
      r(162, [714, 'PO Number :'], [812, '186']),
      r(178, [697, 'Received Date :'], [812, '25-Sep-2026']),
      r(193, [677, 'Transaction Type :'], [812, 'PO Receipt']),
      r(208, [742, 'Source :'], [812, 'TEST TRADING ONE MEMBER']),
      r(223, [812, 'P.L.C']),
      r(240, [748, 'Buyer :'], [812, 'Tesfaye, Abel Girma']),
      r(283, [95, 'S/No.'], [135, 'Item Code'], [278, 'Item Description'], [403, 'UOM'], [826, 'Qty']),
      r(316, [88, '1'], [128, '107101102.4336'], [270, 'Sulfa Drug In Vial'], [403, 'PKT'], [435, 'AMedicine'], [510, 'Medical'], [826, '100'], [960, '825'], [1050, '82500']),
      r(330, [510, 'Supplies &']),
      r(366, [88, '2'], [124, '105101102.0415'], [268, 'Streptomycine'], [403, 'EA'], [435, 'AMedicine'], [510, 'Agricultural'], [826, '50'], [960, '341'], [1050, '17050']),
      r(630, [910, 'Grand Total'], [1050, '99550']),
    ]);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    await user.click(screen.getByRole('button', { name: /Register assets/i }));
    const panel = screen.getByRole('region', { name: 'Receive items' });
    await user.upload(panel.querySelector('input[type="file"]') as HTMLInputElement, new File(['%PDF'], 'model19.pdf', { type: 'application/pdf' }));

    expect(await within(panel).findByText(/This slip lists 2 items, one row each/)).toBeInTheDocument();
    expect(within(panel).getByLabelText(/Model 19 No/i)).toHaveValue('0000044');
    expect(within(panel).getByLabelText(/Transaction type/i)).toHaveValue('PO Receipt');
    expect(within(panel).getByLabelText(/Source/i)).toHaveValue('TEST TRADING ONE MEMBER P.L.C');
    expect(within(panel).getByLabelText(/Item description/i)).toHaveValue('Sulfa Drug In Vial');
    expect(within(panel).getByLabelText(/^Category/i)).toHaveValue('LAB_EQUIPMENT');
    expect(within(panel).getByLabelText(/Unit of measure/i)).toHaveValue('PKT');
    expect(within(panel).getByLabelText(/^Quantity/i)).toHaveValue('100');
    // The IFMIS code says what it is: 1… a consumable. A code starting with 3 would be a fixed asset
    const code = within(panel).getByLabelText(/IFMIS item code/i);
    expect(code).toHaveValue('107101102.4336');
    expect(within(panel).getByLabelText('Item type')).toHaveTextContent('Consumable');
    expect(within(panel).queryByLabelText(/Tag number/i)).toBeNull();
    await user.clear(code);
    await user.type(code, '307101102.4336');
    expect(within(panel).getByLabelText('Item type')).toHaveTextContent('Fixed asset');
    // No tag number is asked, even for a fixed asset
    expect(within(panel).queryByLabelText(/Tag number/i)).toBeNull();
  });

  it('attaches a photo of the signed slip without reading it: only PDFs saved from IFMIS are read', async () => {
    const user = userEvent.setup();
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    await user.click(screen.getByRole('button', { name: /Register assets/i }));
    const panel = screen.getByRole('region', { name: 'Receive items' });
    const signed = within(panel).getByRole('region', { name: 'Store and signatures' });
    await user.upload(signed.querySelector('input[type="file"]') as HTMLInputElement, new File(['x'], 'model19-photo.jpg', { type: 'image/jpeg' }));

    expect(await within(signed).findByText('model19-photo.jpg')).toBeInTheDocument();
    expect(readPdfRows).not.toHaveBeenCalled();
    expect(within(panel).queryByRole('status')).toBeNull();

    // The attached copy can be viewed before the receipt is saved, to check the fields against it
    await user.click(within(panel).getByRole('button', { name: 'View' }));
    const viewer = screen.getByRole('dialog', { name: 'IFMIS slip model19-photo.jpg' });
    expect(within(viewer).getByText('Attached, not saved yet')).toBeInTheDocument();
    expect(within(viewer).getByRole('img', { name: 'IFMIS slip model19-photo.jpg' })).toBeInTheDocument();
  });

  it('reads the IFMIS PDF at the top, then keeps what it filled in when the signed scan is attached', async () => {
    const user = userEvent.setup();
    const r = (top: number, ...cells: [number, string][]): PdfRow => ({ top, cells: cells.map(([x, text]) => ({ x, text })) });
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    await user.click(screen.getByRole('button', { name: /Register assets/i }));
    const panel = screen.getByRole('region', { name: 'Receive items' });
    // One place to read the IFMIS PDF: the box at the top, no Import receipt button
    expect(screen.queryByRole('button', { name: 'Import receipt' })).toBeNull();
    await user.type(within(panel).getByLabelText(/Item description/i), 'Typed by hand');

    vi.mocked(readPdfRows).mockResolvedValueOnce([
      r(98, [640, 'Print Model19 Report']),
      r(146, [680, 'INV Model 19 No. :'], [812, '0000051']),
      r(193, [677, 'Transaction Type :'], [812, 'PO Receipt']),
    ]);
    await user.upload(panel.querySelector('input[type="file"]') as HTMLInputElement, new File(['%PDF'], 'model19.pdf', { type: 'application/pdf' }));
    expect(await within(panel).findByText(/Filled in from the slip/)).toBeInTheDocument();
    expect(within(panel).getByText('model19.pdf')).toBeInTheDocument();
    expect(within(panel).getByLabelText(/Model 19 No/i)).toHaveValue('0000051');
    expect(within(panel).getByLabelText(/Item description/i)).toHaveValue('Typed by hand');

    // The signed printout, scanned to a PDF (no text), is the copy: it is not read and clears nothing
    vi.mocked(readPdfRows).mockClear();
    const signed = within(panel).getByRole('region', { name: 'Store and signatures' });
    await user.upload(signed.querySelector('input[type="file"]') as HTMLInputElement, new File(['%PDF'], 'signed-scan.pdf', { type: 'application/pdf' }));
    expect(await within(signed).findByText('signed-scan.pdf')).toBeInTheDocument();
    expect(readPdfRows).not.toHaveBeenCalled();
    expect(within(panel).getByLabelText(/Model 19 No/i)).toHaveValue('0000051');
  });

  it('reads a scanned Model 19 with OCR: fills the header, says the items must be added, keeps the scan as the copy', async () => {
    const user = userEvent.setup();
    vi.mocked(readPdfRows).mockResolvedValue([]);
    // The scan's header reads well; its table did not
    vi.mocked(ocrRows).mockResolvedValueOnce(asRows(['Print Model19 Report', 'INV Model 19 No. :  0000070', 'PO Number :  104', 'Received By Name :  BAHIA']));
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    await user.click(screen.getByRole('button', { name: /Register assets/i }));
    const panel = screen.getByRole('region', { name: 'Receive items' });
    await user.upload(panel.querySelector('input[type="file"]') as HTMLInputElement, new File(['x'], 'scan.pdf', { type: 'application/pdf' }));
    expect(await within(panel).findByText(/Filled in from the scan: Model 19 No\., PO number\. A scan can be misread, so check every value against the paper/)).toBeInTheDocument();
    expect(within(panel).getByText(/The item lines on this scan could not be read: add the items yourself\./)).toBeInTheDocument();
    expect(within(panel).getByLabelText(/Model 19 No/i)).toHaveValue('0000070');
    // The handwritten name by the signature isn't taken from a scan
    expect(within(panel).queryByText(/received by BAHIA/)).toBeNull();
    expect(within(within(panel).getByRole('region', { name: 'Store and signatures' })).getByText('scan.pdf')).toBeInTheDocument();
  });

  it("attaches a scan that can't be read as a Model 19, and keeps what was typed", async () => {
    const user = userEvent.setup();
    vi.mocked(readPdfRows).mockResolvedValue([]);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    await user.click(screen.getByRole('button', { name: /Register assets/i }));
    const panel = screen.getByRole('region', { name: 'Receive items' });
    await user.type(within(panel).getByLabelText(/Model 19 No/i), '0000077');
    await user.upload(panel.querySelector('input[type="file"]') as HTMLInputElement, new File(['x'], 'scan.pdf', { type: 'application/pdf' }));
    expect(await within(panel).findByText(/This scan or photo couldn't be read as a Model 19\. It is attached below as the signed copy/)).toBeInTheDocument();
    expect(within(within(panel).getByRole('region', { name: 'Store and signatures' })).getByText('scan.pdf')).toBeInTheDocument();
    expect(within(panel).getByLabelText(/Model 19 No/i)).toHaveValue('0000077');
    // It says how to get a file that can be read
    expect(within(panel).getByText(/ask whoever printed it from IFMIS to save it as a PDF and send you that file/)).toBeInTheDocument();
  });

  it('opens an endorsed stage-2 record in view mode with locked actions and accurate banner', async () => {
    const user = userEvent.setup();
    // MOA-R1 has currentStage: 2 (endorsed by Team Leader, awaiting Dept. Head)
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    const record = await open(user, 'MOA-R1');
    // Does not auto-open in edit mode because stage 2 is locked
    expect(record.querySelector('form#stock-in-form')).toBeNull();
    expect(toolbarOf(record)).toEqual(['Edit receipt']);
    expect(within(record).getByRole('button', { name: 'Edit receipt' })).toBeDisabled();
    expect(within(record).getByText('Receipt endorsed · waiting for the Department Head')).toBeInTheDocument();
  });

  it.each([
    ['MOA-O1', 'Edit issue', 'stock-out-form'],
    ['MOA-P1', 'Edit transfer', 'transfer-form'],
    ['MOA-I1', 'Edit return to store', 'transfer-form'],
  ])('⋮ → Edit on %s opens its record with the request form in place', async (code, label, formId) => {
    const user = userEvent.setup();
    // A pending return on MOA-I1, with the Team Leader
    vi.mocked(api.getApprovals).mockResolvedValue([...approvals, request('RET', 'RETURN', 'I1')] as any);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    await menuFor(user, code);
    await user.click(screen.getByRole('menuitem', { name: label }));

    const record = screen.getByRole('region', { name: `Asset record ${code}` });
    expect(record.querySelector(`form#${formId}`)).not.toBeNull();
    expect(submitOf(record, formId)).toHaveTextContent('Save changes');
    // No pop-up: the form is in the record
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await user.click(cancelOf(record, formId));
    expect(record.querySelector(`form#${formId}`)).toBeNull();
  });

  it('shows an asset issued to an outside organization with the organization as holder, and offers no return or transfer', async () => {
    const user = userEvent.setup();
    vi.mocked(api.getItems).mockResolvedValue([
      ...items,
      item('H1', 'Projector', 'ISSUED', { currentCustodianId: null, currentCustodian: null, heldByOrganization: 'Oromia Bureau of Agriculture', heldByContact: 'Mantegbosh Mirku' }),
    ] as any);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    const record = await open(user, 'MOA-H1');
    expect(within(record).getByText('Held by').nextSibling).toHaveTextContent('Oromia Bureau of Agriculture');
    expect(within(record).getByText('Mantegbosh Mirku')).toBeInTheDocument();
    expect(within(record).getByText(/Return and transfer aren.t available for it yet/)).toBeInTheDocument();
    expect(within(record).queryByRole('button', { name: /Transfer|Return/ })).toBeNull();
  });

  it('opens the receipt form in the record from ⋮ → Edit receipt as well', async () => {
    const user = userEvent.setup();
    vi.mocked(api.getApprovals).mockResolvedValue(approvals.map((a) => (a.id === 'A-R1' ? { ...a, currentStage: 1 } : a)) as any);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    await menuFor(user, 'MOA-R1');
    await user.click(screen.getByRole('menuitem', { name: 'Edit receipt' }));
    const record = screen.getByRole('region', { name: 'Asset record MOA-R1' });
    expect(submitOf(record, 'stock-in-form')).toHaveTextContent('Save changes');
  });

  it('prints each voucher from the list of requests, with no printer in the header', async () => {
    const user = userEvent.setup();
    // MOA-S1-1 was issued, then transferred: it has a Model 22 and a Model 21
    vi.mocked(api.getApprovals).mockResolvedValue([...approvals, request('T-S11', 'TRANSFER', 'S1-1', { status: 'APPROVED', reviewedAtGc: '2026-09-15' })] as any);
    vi.mocked(api.getItemById).mockResolvedValue(undefined as any);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    const batch = await open(user, 'MOA-S1');
    await user.click(within(batch).getByRole('button', { name: /MOA-S1-1/ }));
    const unit = screen.getByRole('region', { name: 'Asset record MOA-S1-1' });

    // No printer in the header or the toolbar
    expect(within(unit).queryByRole('button', { name: 'Print a voucher' })).toBeNull();
    expect(toolbarOf(unit).some((b) => /print/i.test(b ?? ''))).toBe(false);
    const links = within(unit).getAllByRole('button', { name: /^Print Model/ }).map((b) => b.textContent?.trim());
    expect(links).toEqual(expect.arrayContaining(['Print Model 22', 'Print Model 21']));
    await user.click(within(unit).getByRole('button', { name: 'Print Model 21' }));
    expect((await screen.findAllByText('Fixed Asset Internal Transfer Form')).length).toBeGreaterThan(0);
  });

  it('prints the Model 19 of a receipt from its request', async () => {
    const user = userEvent.setup();
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    const record = await open(user, 'MOA-R1');
    await user.click(within(record).getByRole('button', { name: 'Print Model 19' }));
    expect((await screen.findAllByText('Goods Receiving Report')).length).toBeGreaterThan(0);
  });

  it('locks the receipt once the Team Leader has endorsed it', async () => {
    const user = userEvent.setup();
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    const record = await open(user, 'MOA-R1');
    expect(within(within(record).getByRole('toolbar')).getByRole('button', { name: 'Edit receipt' })).toBeDisabled();
    expect(within(record).getAllByText(/The Team Leader has endorsed it: now only the Department Head can correct it/).length).toBeGreaterThan(0);
  });

  describe('an approver corrects a request waiting for them, instead of rejecting it', () => {
    const fromOthers = () => approvals.map((a) => ({ ...a, requestedById: 'E9' }));

    it('the Department Head edits an endorsed receipt', async () => {
      const user = userEvent.setup();
      auth.user.permissions = ['inventory.read', 'approvals.read', 'approvals.authorize'];
      vi.mocked(api.getApprovals).mockResolvedValue(fromOthers() as any);
      render(<AssetsPage currentRole={UserRole.DEPARTMENT_HEAD} onNavigate={vi.fn()} />);
      await screen.findByText('MOA-S1');
      const record = await open(user, 'MOA-R1');
      const edit = within(within(record).getByRole('toolbar')).getByRole('button', { name: 'Edit receipt' });
      expect(edit).toBeEnabled();
      await user.click(edit);
      expect(record.querySelector('form#stock-in-form')).not.toBeNull();
    });

    it('the Team Leader edits an issue waiting for endorsement', async () => {
      const user = userEvent.setup();
      auth.user.permissions = ['inventory.read', 'approvals.read', 'approvals.endorse'];
      vi.mocked(api.getApprovals).mockResolvedValue(fromOthers() as any);
      render(<AssetsPage currentRole={UserRole.TEAM_LEADER} onNavigate={vi.fn()} />);
      await screen.findByText('MOA-S1');
      const record = await open(user, 'MOA-O1');
      expect(within(within(record).getByRole('toolbar')).getByRole('button', { name: 'Edit issue' })).toBeEnabled();
    });

    it('not an endorsed receipt for the Team Leader', async () => {
      const user = userEvent.setup();
      auth.user.permissions = ['inventory.read', 'approvals.read', 'approvals.endorse'];
      vi.mocked(api.getApprovals).mockResolvedValue(fromOthers() as any);
      render(<AssetsPage currentRole={UserRole.TEAM_LEADER} onNavigate={vi.fn()} />);
      await screen.findByText('MOA-S1');
      expect(within(await open(user, 'MOA-R1')).queryByRole('toolbar')).toBeNull();
    });

    it('not on their own request', async () => {
      const user = userEvent.setup();
      auth.user.permissions = ['inventory.read', 'approvals.read', 'approvals.endorse'];
      render(<AssetsPage currentRole={UserRole.TEAM_LEADER} onNavigate={vi.fn()} />);
      await screen.findByText('MOA-S1');
      const record = await open(user, 'MOA-O1');
      expect(within(record).queryByRole('toolbar')).toBeNull();
    });
  });

  it('is read-only for approvers: no actions, and vouchers print from the requests', async () => {
    const user = userEvent.setup();
    auth.user.permissions = ['inventory.read', 'approvals.read', 'approvals.endorse'];
    render(<AssetsPage currentRole={UserRole.TEAM_LEADER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    const record = await open(user, 'MOA-I1');
    expect(within(record).queryByRole('toolbar')).toBeNull();
    expect(within(record).getAllByRole('button', { name: /^Print Model/ }).length).toBeGreaterThan(0);
  });

  it('navigates through records with arrow keys and closes on Escape', async () => {
    const user = userEvent.setup();
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    const record = await open(user, 'MOA-S2');
    expect(record).toBeInTheDocument();

    await user.keyboard('{ArrowDown}');
    expect(await screen.findByRole('region', { name: /Asset record MOA-X1/ })).toBeInTheDocument();

    await user.keyboard('{ArrowUp}');
    expect(await screen.findByRole('region', { name: /Asset record MOA-S2/ })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('region', { name: /Asset record/ })).not.toBeInTheDocument();
  });

  it('filters by store location and asset category', async () => {
    const user = userEvent.setup();
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');

    const filterBtn = screen.getByRole('button', { name: /Filter assets/i });
    await user.click(filterBtn);

    const locSelect = screen.getByRole('combobox', { name: 'Filter by store location' });
    const catSelect = screen.getByRole('combobox', { name: 'Filter by asset category' });

    await user.selectOptions(locSelect, 'LOC-1');
    expect(screen.getByText('MOA-S1')).toBeInTheDocument();

    await user.selectOptions(catSelect, 'IT_EQUIPMENT');
    expect(screen.getByText('MOA-S1')).toBeInTheDocument();

    const resetBtn = screen.getByRole('button', { name: /Clear filters/ });
    await user.click(resetBtn);
    expect(locSelect).toHaveValue('ALL');
    expect(catSelect).toHaveValue('ALL');
  });

  it('renders copy buttons and quick action badges on asset record', async () => {
    const user = userEvent.setup();
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    const record = await open(user, 'MOA-S2');

    const copyBtn = within(record).getByRole('button', { name: 'Copy item code' });
    expect(copyBtn).toBeInTheDocument();
    expect(within(record).getAllByText('IT Equipment & Accessories').length).toBeGreaterThanOrEqual(1);
  });

  it('sorts table columns when column headers are clicked and resets', async () => {
    const user = userEvent.setup();
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');

    // Click Asset column header to sort
    const assetHeader = screen.getByRole('button', { name: 'Asset' });
    await user.click(assetHeader);

    // Click Unit cost header
    const costHeader = screen.getByRole('button', { name: 'Unit cost' });
    await user.click(costHeader);

    // Click again to reverse sort direction
    await user.click(costHeader);

    // Reset sort via clear filters
    const resetBtn = screen.getByRole('button', { name: /Clear filters/ });
    expect(resetBtn).toBeInTheDocument();
    await user.click(resetBtn);
    expect(screen.queryByRole('button', { name: /Clear filters/ })).not.toBeInTheDocument();
  });

  it('shows a Total column (unit cost × quantity), sortable largest first', async () => {
    const user = userEvent.setup();
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');

    const headers = screen.getAllByRole('columnheader').map((h) => h.textContent?.trim());
    const costCol = headers.indexOf('Unit cost');
    const totalCol = headers.indexOf('Total');
    expect(totalCol).toBe(costCol + 1);

    const amount = (text?: string | null) => Number((text ?? '').replace(/[^0-9.]/g, '')) || 0;
    const qtyCol = headers.findIndex((h) => /^Qty/.test(h ?? ''));
    const bodyRows = () => screen.getAllByRole('row').slice(1).filter((r) => r.querySelectorAll('td').length > totalCol);
    // Each single (non-batch) row: its total is its unit cost × its quantity
    for (const r of bodyRows()) {
      const cells = r.querySelectorAll('td');
      const qty = amount(cells[qtyCol]?.textContent?.split(/\s/)[0]);
      if (r.textContent?.includes('issued') || qty === 0) continue;
      expect(amount(cells[totalCol].textContent)).toBeCloseTo(amount(cells[costCol].textContent) * qty, 0);
    }

    await user.click(screen.getByRole('button', { name: 'Total' }));
    const totals = bodyRows().map((r) => amount(r.querySelectorAll('td')[totalCol].textContent));
    expect(totals).toEqual([...totals].sort((a, b) => b - a));
  });

  it('exports filtered assets to CSV when Export CSV is clicked', async () => {
    const user = userEvent.setup();
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');

    await user.click(screen.getByRole('button', { name: /asset export and print actions/i }));
    await user.click(screen.getByRole('menuitem', { name: /Export CSV/i }));

    expect(toast.success).toHaveBeenCalledWith(
      'CSV Exported',
      expect.stringMatching(/Exported \d+ asset records/)
    );
  });

  it('exports what the dashboard counts: units in store and issued, the item code, and whether it is on the register', async () => {
    const user = userEvent.setup();
    vi.mocked(api.getItems).mockResolvedValue([
      // 6 on the shelf, 4 of them on a waiting disposal: all 6 are in store until it is approved
      item('L1', 'Lap Top Computer', 'PENDING_DISPOSAL', { quantity: 6, balance: { total: 6, issued: 0, available: 6, pending: 0, requested: 4 } }),
      item('T1', 'Toner', 'AVAILABLE', { itemType: 'CONSUMABLE', quantity: 5, ifmisItemCode: '102101103.0021', balance: { total: 5, issued: 0, available: 5, pending: 0, requested: 0 } }),
      item('R1', 'Scanner', 'PENDING_STOCK_IN', { quantity: 2, balance: { total: 2, issued: 0, available: 0, pending: 2, requested: 0 } }),
    ] as any);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-L1');
    await user.click(screen.getByRole('button', { name: /asset export and print actions/i }));
    await user.click(screen.getByRole('menuitem', { name: /Export CSV/i }));

    const blob = (() => { const calls = vi.mocked(window.URL.createObjectURL).mock.calls; return calls[calls.length - 1][0] as Blob; })();
    const lines = (await blob.text()).replace(/^﻿/, '').trim().split(/\r?\n/);
    const header = lines[0].split(',');
    const col = (name: string) => header.findIndex((h) => h.replace(/"/g, '') === name);
    const rowOfCode = (code: string) => lines.find((l) => l.includes(code))!.split(',').map((c) => c.replace(/"/g, ''));
    expect(header.map((h) => h.replace(/"/g, ''))).toEqual(expect.arrayContaining(['IFMIS Item Code', 'On Register']));
    expect(rowOfCode('MOA-L1')[col('In Store Quantity')]).toBe('6');
    expect(rowOfCode('MOA-L1')[col('On Register')]).toBe('Yes');
    expect(rowOfCode('MOA-T1')[col('IFMIS Item Code')]).toBe('102101103.0021');
    // A receipt still waiting for approval is listed, but not on the register
    expect(rowOfCode('MOA-R1')[col('On Register')]).toBe('No');
    expect(rowOfCode('MOA-R1')[col('In Store Quantity')]).toBe('0');
  });

  it('displays Clear all filters in the empty state when no assets match and resets on click', async () => {
    const user = userEvent.setup();
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');

    const searchInput = screen.getByRole('textbox', { name: 'Search assets' });
    await user.type(searchInput, 'NON_EXISTENT_ASSET_XYZ');

    expect(screen.getByText('No assets match')).toBeInTheDocument();
    const clearBtn = screen.getByRole('button', { name: 'Clear all filters' });
    expect(clearBtn).toBeInTheDocument();

    await user.click(clearBtn);
    expect(await screen.findByText('MOA-S1')).toBeInTheDocument();
    expect(searchInput).toHaveValue('');
  });

  it('displays computed Total valuation in the asset record item details', async () => {
    const user = userEvent.setup();
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    const record = await open(user, 'MOA-S2');

    expect(within(record).getByText('Total valuation')).toBeInTheDocument();
    expect(within(record).getAllByText(/ETB 1,000/).length).toBeGreaterThanOrEqual(2);
  });

  it('opens sliding panel when "+ Register assets" is clicked, and closes on Cancel, CloseButton, and Escape', async () => {
    const user = userEvent.setup();
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');

    // Click "+ Register assets" in header
    await user.click(screen.getByRole('button', { name: /Register assets/i }));

    // Region opens with Fishbowl TitleBar
    const panel = screen.getByRole('region', { name: 'Receive items' });
    expect(panel).toBeInTheDocument();
    expect(within(panel).getByText('Register assets · Model 19')).toBeInTheDocument();
    expect(within(panel).getByText('New Delivery')).toBeInTheDocument();
    // Submit sits in the form's footer, after the last section
    const submit = within(panel).getByRole('button', { name: /Submit for approval/i });
    expect(panel.querySelector('form#stock-in-form')).toContainElement(submit);
    expect(within(panel).getByText('Received by (store man)').compareDocumentPosition(submit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // The registration has the whole page: no list beside it, and a way back
    expect(screen.queryByRole('complementary', { name: 'Asset list' })).not.toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Close registration' })).toBeInTheDocument();

    // 1. Cancel button closes it
    await user.click(within(panel).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('region', { name: 'Receive items' })).not.toBeInTheDocument();

    // 2. CloseButton closes it
    await user.click(screen.getByRole('button', { name: /Register assets/i }));
    const panel2 = screen.getByRole('region', { name: 'Receive items' });
    await user.click(within(panel2).getByRole('button', { name: 'Close registration' }));
    expect(screen.queryByRole('region', { name: 'Receive items' })).not.toBeInTheDocument();

    // 3. Escape key closes it
    await user.click(screen.getByRole('button', { name: /Register assets/i }));
    expect(screen.getByRole('region', { name: 'Receive items' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('region', { name: 'Receive items' })).not.toBeInTheDocument();
  });

  it('records a donation without PO number, supplier, buyer or price', async () => {
    const user = userEvent.setup();
    vi.mocked(api.registerStockIn).mockResolvedValue({ item: { id: 'D-1', itemCode: 'MOA-D1' }, items: [{ id: 'D-1', itemCode: 'MOA-D1' }] } as any);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    await user.click(screen.getByRole('button', { name: /Register assets/i }));
    const panel = screen.getByRole('region', { name: 'Receive items' });

    // Nobody picks purchase or donation: the PO number decides, as on the Model 19
    expect(within(panel).queryByLabelText(/Type of provision/i)).toBeNull();
    const po = within(panel).getByLabelText(/PO number/i);
    // With a PO number: a purchase, with its supplier, buyer and price
    await user.type(po, '186');
    for (const label of [/Source/i, /Buyer/i, /Unit price/i]) expect(within(panel).getByLabelText(label)).toBeInTheDocument();
    // Clearing PO number: item fields like Unit price remain displayed without requiring PO Number
    await user.clear(po);
    expect(within(panel).getByLabelText(/Unit price/i)).toBeInTheDocument();
    await user.selectOptions(within(panel).getByLabelText(/Transaction type/i), 'Donation / Grant Receipt');
    for (const label of [/Source/i, /Buyer/i]) expect(within(panel).queryByLabelText(label)).toBeNull();
    await user.selectOptions(within(panel).getByLabelText(/Transaction type/i), 'Donation / Grant Receipt');

    await user.type(within(panel).getByLabelText(/Model 19 No/i), '0000777');
    await user.selectOptions(within(panel).getByLabelText(/Receiving store/i), 'S1');
    await user.type(within(panel).getByLabelText(/Item description/i), 'Donated tablet');
    await user.selectOptions(within(panel).getByLabelText(/^Category/i), 'IT_EQUIPMENT');
    // A code starting with 3: a fixed asset
    await user.type(within(panel).getByLabelText(/IFMIS item code/i), '305101101.0001');
    // A fixed asset: one item, quantity 1
    expect(within(panel).getByLabelText(/^Quantity/i)).toHaveValue('1');
    const submit = within(panel).getByRole('button', { name: /Submit for approval/i });
    expect(submit).toBeEnabled();
    await user.click(submit);

    await vi.waitFor(() => expect(api.registerStockIn).toHaveBeenCalled());
    const sent = vi.mocked(api.registerStockIn).mock.calls[0][0];
    expect(sent).toMatchObject({ provisionType: 'DONATION', unitCostETB: 0, transactionType: 'Donation / Grant Receipt' });
    expect(sent.poNumber).toBeUndefined();
    expect(sent.source).toBeUndefined();
    expect(sent.buyer).toBeUndefined();
    expect(sent.items?.[0]).toMatchObject({ quantity: 1, unitCostETB: 0, totalAmount: 0 });
    expect(sent.items?.[0].itemCode).toBeUndefined();
  });

  it('submits a new asset registration from the form footer and triggers Model 19 print modal', async () => {
    const user = userEvent.setup();
    vi.mocked(api.registerStockIn).mockResolvedValue({
      item: { id: 'NEW-ITEM-1', itemCode: 'MOA-NEW-1', name: 'Precision Workstation' } as any,
      items: [{ id: 'NEW-ITEM-1', itemCode: 'MOA-NEW-1', name: 'Precision Workstation' } as any],
    });

    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');

    await user.click(screen.getByRole('button', { name: /Register assets/i }));
    const panel = screen.getByRole('region', { name: 'Receive items' });
    const submitBtn = within(panel).getByRole('button', { name: /Submit for approval/i });

    // In unfulfilled mode, submit is allowed with partial data
    expect(submitBtn).toBeEnabled();
    expect(within(panel).queryByText(/Unfulfilled fields are optional/i)).toBeNull();
    // Who received the goods is a store man of the receiving store: nobody can be named before the store is chosen
    expect(within(panel).getByText('Pick the store first.')).toBeInTheDocument();

    // Fill form
    await user.type(within(panel).getByLabelText(/Model 19 No/i), '0000999');
    await user.selectOptions(within(panel).getByLabelText(/Transaction type/i), 'Direct Delivery');
    // A purchase: it has a PO number
    await user.type(within(panel).getByLabelText(/PO number/i), '186');
    await user.type(within(panel).getByLabelText(/Source/i), 'Tech Supplies Ltd');

    // Receiving store
    await user.selectOptions(within(panel).getByLabelText(/Receiving store/i), 'S1');
    // The store's only store man receives the goods
    expect(await within(panel).findByText('Abebe Store Man')).toBeInTheDocument();

    // Item details
    await user.type(within(panel).getByLabelText(/Item description/i), 'Precision Workstation');
    await user.selectOptions(within(panel).getByLabelText(/Category/i), 'IT_EQUIPMENT');
    // The IFMIS item code is optional in unfulfilled onboarding
    expect(submitBtn).toBeEnabled();
    await user.type(within(panel).getByLabelText(/IFMIS item code/i), '108101101.0021');
    expect(within(panel).getByLabelText('Item type')).toHaveTextContent('Consumable');
    expect(submitBtn).toBeEnabled();

    // Unit price
    const unitPrice = within(panel).getByLabelText(/Unit price/i);
    await user.clear(unitPrice);
    await user.type(unitPrice, '75000');

    // The unit of measure
    const uom = within(panel).getByLabelText(/Unit of measure/i);
    expect(submitBtn).toBeEnabled();
    await user.selectOptions(uom, 'KG');

    // The quantity defaults to 1: it is editable, and any number is accepted as typed
    const quantity = within(panel).getByLabelText(/^Quantity/i);
    expect(quantity).toHaveValue('1');
    expect(quantity).toHaveAttribute('placeholder', '0');
    expect(submitBtn).toBeEnabled();
    await user.clear(quantity);
    await user.type(quantity, '12');
    expect(quantity).toHaveValue('12');

    // Submit from the footer
    expect(submitBtn).toBeEnabled();
    expect(within(panel).queryByText('Fill in all required fields (*) to submit')).not.toBeInTheDocument();
    await user.click(submitBtn);

    // Verify API called with proper payload
    expect(api.registerStockIn).toHaveBeenCalledWith(expect.objectContaining({
      name: 'Precision Workstation',
      category: 'IT_EQUIPMENT',
      itemType: 'CONSUMABLE',
      ifmisSlipNumber: '0000999',
      unitCostETB: 75000,
      storeLocationId: 'LOC-1',
      receivedByEmployeeId: 'SM1',
      items: [expect.objectContaining({ uom: 'KG', ifmisItemCode: '108101101.0021' })],
    }));

    // Success toast shown
    expect(toast.success).toHaveBeenCalledWith(
      'Receipt registered',
      expect.stringContaining('Precision Workstation')
    );

    // Panel is closed
    expect(screen.queryByRole('region', { name: 'Receive items' })).not.toBeInTheDocument();
  });
});

describe('AssetsPage: time in store, totals and remembered view', () => {
  beforeEach(() => {
    auth.user.permissions = ENCODER;
    // Fixtures were received on 2026-09-01, so on this day they have been in store 36 days
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-07T09:00:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('tags records waiting in store more than 30 days', async () => {
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    // Desk (batch remainder), Generator and Camera are in store; issued and pending records are not tagged
    expect(screen.getAllByTitle(/36 days in store/)).toHaveLength(3);
  });

  it('filters to stale stock and remembers the filter after the page is opened again', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');

    await user.click(screen.getByRole('button', { name: /Filter assets/i }));
    await user.click(screen.getByRole('button', { name: /Over 30 days/ }));
    expect(screen.getByText('In store over 30 days')).toBeInTheDocument();
    expect(screen.getByText('MOA-S2')).toBeInTheDocument();
    expect(screen.queryByText('MOA-I1')).not.toBeInTheDocument();

    unmount();
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S2');
    expect(screen.getByText('In store over 30 days')).toBeInTheDocument();
    expect(screen.queryByText('MOA-I1')).not.toBeInTheDocument();
  });

  it('totals the value of the listed assets, leaving out pending and rejected receipts and disposed assets', async () => {
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    // 10 desks + laptop + printer + chair + generator + camera + cabinet awaiting disposal at 1,000 each
    // (the disposed printer and the rejected receipt don't count); 7 desks + generator + camera in store
    const totals = screen.getByRole('group', { name: 'Totals of listed assets' });
    expect(within(totals).getByText(/Total value/).textContent).toMatch(/16,000/);
    expect(within(totals).getByText(/In store/).textContent).toMatch(/9,000/);
  });
});

describe('Receiving form: Delivered by follows the buyer', () => {
  beforeEach(() => {
    auth.user.permissions = ENCODER;
  });

  it('fills Delivered by from the buyer until a different name is typed, and follows again when cleared', async () => {
    const user = userEvent.setup();
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    await user.click(screen.getByRole('button', { name: /Register assets/i }));
    const panel = screen.getByRole('region', { name: 'Receive items' });
    // A purchase: it has a PO number
    await user.type(within(panel).getByLabelText(/PO number/i), '186');

    const buyer = within(panel).getByLabelText(/Buyer/);
    const deliveredBy = within(panel).getByPlaceholderText(/Same as the buyer/);

    await user.type(buyer, 'Abebe Kebede');
    expect(deliveredBy).toHaveValue('Abebe Kebede');

    // Someone else delivered: their name sticks while the buyer changes
    await user.clear(deliveredBy);
    await user.type(deliveredBy, 'Driver Tesfaye');
    await user.type(buyer, ' Jr');
    expect(deliveredBy).toHaveValue('Driver Tesfaye');

    // Cleared: follows the buyer again
    await user.clear(deliveredBy);
    await user.type(buyer, '.');
    expect(deliveredBy).toHaveValue('Abebe Kebede Jr.');
  });
});

describe('Receiving form: replacing or racing slips', () => {
  const r = (top: number, ...cells: [number, string][]): PdfRow => ({ top, cells: cells.map(([x, text]) => ({ x, text })) });
  const slip = (no: string, lines: [string, string][], extraHeader: PdfRow[] = []): PdfRow[] => [
    r(98, [640, 'Print Model19 Report']),
    r(146, [680, 'INV Model 19 No. :'], [812, no]),
    ...extraHeader,
    r(283, [95, 'S/No.'], [135, 'Item Code'], [278, 'Item Description'], [403, 'UOM'], [826, 'Qty']),
    ...lines.map(([code, desc], i) => r(316 + i * 50, [88, String(i + 1)], [128, code], [270, desc], [403, 'EA'], [435, 'AMedicine'], [510, 'Medical'], [826, '10'], [960, '5'], [1050, '50'])),
  ];
  const openReceive = async (user: ReturnType<typeof userEvent.setup>) => {
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    await user.click(screen.getByRole('button', { name: /Register assets/i }));
    const panel = screen.getByRole('region', { name: 'Receive items' });
    const upload = (name: string) => user.upload(panel.querySelector('input[type="file"]') as HTMLInputElement, new File(['%PDF'], name, { type: 'application/pdf' }));
    return { panel, upload };
  };

  beforeEach(() => {
    auth.user.permissions = ENCODER;
  });

  it('replaces what a wrong slip filled in, including its extra item lines, when the right slip is attached', async () => {
    const user = userEvent.setup();
    const { panel, upload } = await openReceive(user);

    vi.mocked(readPdfRows).mockResolvedValueOnce(
      slip('WRONG-1', [['101.1', 'Wrong item'], ['101.2', 'Wrong extra A'], ['101.3', 'Wrong extra B']], [r(162, [714, 'PO Number :'], [812, '999'])])
    );
    await upload('wrong.pdf');
    expect(await within(panel).findByLabelText('Item 2 description')).toBeInTheDocument();
    expect(within(panel).getByLabelText(/PO number/i)).toHaveValue('999');

    // The person types a source by hand: it must survive the swap
    await user.type(within(panel).getByLabelText(/Source/i), 'Typed supplier');

    vi.mocked(readPdfRows).mockResolvedValueOnce(slip('RIGHT-1', [['202.1', 'Right item']], [r(162, [714, 'PO Number :'], [812, '777'])]));
    await upload('right.pdf');
    await vi.waitFor(() => expect(within(panel).getByLabelText(/Model 19 No/i)).toHaveValue('RIGHT-1'));
    expect(within(panel).getByLabelText(/Item description/i)).toHaveValue('Right item');
    // The wrong slip's extra lines and its PO number are gone; what was typed is kept
    expect(within(panel).queryByLabelText('Item 2 description')).toBeNull();
    expect(within(panel).getByLabelText(/PO number/i)).toHaveValue('777');
    expect(within(panel).getByLabelText(/Source/i)).toHaveValue('Typed supplier');
  });

  it('fills a duplicated receipt from the slip: what the duplicate copied is replaced, what the slip lacks is kept', async () => {
    const user = userEvent.setup();
    vi.mocked(api.getItems).mockResolvedValue(items.map((i) => (i.id === 'S1' ? {
      ...i, poNumber: 'PO-OLD', source: 'Old supplier', programName: 'Office renewal', ifmisItemCode: '305101101.0001',
    } : i)) as any);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    await menuFor(user, 'MOA-S1');
    await user.click(screen.getByRole('menuitem', { name: 'Duplicate as new receipt' }));
    const panel = screen.getByRole('region', { name: 'Receive items' });
    expect(within(panel).getByLabelText(/Item description/i)).toHaveValue('Desk');

    vi.mocked(readPdfRows).mockResolvedValueOnce(slip('NEW-19', [['101.1', 'Printer toner'], ['101.2', 'Stapler']], [r(162, [714, 'PO Number :'], [812, '555'])]));
    await user.upload(panel.querySelector('input[type="file"]') as HTMLInputElement, new File(['%PDF'], 'new.pdf', { type: 'application/pdf' }));
    await vi.waitFor(() => expect(within(panel).getByLabelText(/Model 19 No/i)).toHaveValue('NEW-19'));
    // The slip's first item and PO take the place of the duplicated ones, and its other items follow
    expect(within(panel).getByLabelText(/Item description/i)).toHaveValue('Printer toner');
    expect(within(panel).getByLabelText(/PO number/i)).toHaveValue('555');
    expect(within(panel).getByLabelText('Item 2 description')).toHaveValue('Stapler');
    // The slip names no program: the duplicated one stays
    expect(within(panel).getByLabelText(/Program/i)).toHaveValue('Office renewal');
  });

  it('uses the slip chosen last when an earlier one finishes reading later', async () => {
    const user = userEvent.setup();
    const { panel, upload } = await openReceive(user);

    let finishFirst!: (rows: PdfRow[]) => void;
    vi.mocked(readPdfPages)
      .mockImplementationOnce(() => new Promise((resolve) => { finishFirst = (rows) => resolve({ rows, pages: 1, pagesRead: 1 }); }))
      .mockResolvedValueOnce({ rows: slip('SECOND-1', [['303.1', 'Second slip item']]), pages: 1, pagesRead: 1 });

    await upload('first.pdf');
    await upload('second.pdf');
    await vi.waitFor(() => expect(within(panel).getByLabelText(/Model 19 No/i)).toHaveValue('SECOND-1'));

    // The first, slower read arrives now and must not take over
    finishFirst(slip('FIRST-1', [['404.1', 'First slip item']]));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(within(panel).getByLabelText(/Model 19 No/i)).toHaveValue('SECOND-1');
    expect(within(panel).getByText('second.pdf')).toBeInTheDocument();
    expect(within(panel).queryByText('first.pdf')).toBeNull();
  });

  it('warns when a slip has more pages than were read', async () => {
    const user = userEvent.setup();
    const { upload } = await openReceive(user);
    vi.mocked(readPdfPages).mockResolvedValueOnce({ rows: slip('LONG-1', [['505.1', 'Item']]), pages: 40, pagesRead: 30 });
    await upload('long.pdf');
    await vi.waitFor(() =>
      expect(toast.warning).toHaveBeenCalledWith('Slip only partly read', expect.stringMatching(/40 pages; only the first 30 were read/))
    );
  });
});

describe('Receiving form: store and signatures from the Model 19', () => {
  beforeEach(() => {
    auth.user.permissions = ENCODER;
  });

  it('fills Delivered by and, from the store man who received it, the receiving store', async () => {
    const user = userEvent.setup();
    const r = (top: number, ...cells: [number, string][]): PdfRow => ({ top, cells: cells.map(([x, text]) => ({ x, text })) });
    vi.mocked(readPdfRows).mockResolvedValueOnce([
      r(63, [482, 'Print Model19 Report']),
      r(101, [515, 'INV Model 19 No. :'], [613, '0000006']),
      r(197, [59, 'S/No.'], [91, 'Item Code'], [203, 'Item Description'], [302, 'UOM'], [625, 'Qty']),
      r(219, [55, '1'], [85, '108101101.0021'], [198, 'Fuel Visa Card'], [305, 'EA'], [328, 'Stationery'], [387, 'Fuel and'], [621, '10'], [729, '1'], [783, '10']),
      r(410, [58, 'Delivered By : Name : Kebede, Tolosa Ayana'], [454, 'Received By : Name : Man, Abebe Store']),
    ]);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    await user.click(screen.getByRole('button', { name: /Register assets/i }));
    const panel = screen.getByRole('region', { name: 'Receive items' });
    await user.upload(panel.querySelector('input[type="file"]') as HTMLInputElement, new File(['%PDF'], 'model19.pdf', { type: 'application/pdf' }));

    expect(await within(panel).findByText(/Filled in from the slip:.*delivered by, receiving store, received by/)).toBeInTheDocument();
    expect(within(panel).getByLabelText(/Receiving store/i)).toHaveValue('S1');
    expect(within(panel).getByPlaceholderText(/Same as the buyer/)).toHaveValue('Kebede, Tolosa Ayana');
  });
});

describe('Receiving form: the encoder’s own store', () => {
  beforeEach(() => {
    auth.user.permissions = ENCODER;
  });

  it('starts a new receipt in the store the signed-in person is store man of', async () => {
    const user = userEvent.setup();
    const kality = { id: 'LOC-2', name: 'Main', storeId: 'S2', storeName: 'Kality', siteName: 'Kality', roomNumber: 'Main' };
    vi.mocked(api.getLocations).mockResolvedValue([store, kality] as any);
    vi.mocked(api.getStores).mockResolvedValue([
      { id: 'S1', name: 'Head office', address: '', isActive: true, locations: [{ id: 'L1', storeId: 'S1', name: 'Main', isActive: true }],
        storeKeepers: [{ employeeId: 'SM1', fullNameEn: 'Abebe Store Man', fullNameAm: '', payrollId: '0001', isActive: true }] },
      { id: 'S2', name: 'Kality', address: '', isActive: true, locations: [{ id: 'L2', storeId: 'S2', name: 'Main', isActive: true }],
        storeKeepers: [{ employeeId: 'enc', fullNameEn: 'Store Encoder', fullNameAm: '', payrollId: 'ENC-1', isActive: true }] },
    ] as any);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    await user.click(screen.getByRole('button', { name: /Register assets/i }));
    const panel = screen.getByRole('region', { name: 'Receive items' });
    await vi.waitFor(() => expect(within(panel).getByLabelText(/Receiving store/i)).toHaveValue('S2'));
  });
});

describe('Receiving form: item type from the IFMIS code, for PDFs and older records', () => {
  const r = (top: number, ...cells: [number, string][]): PdfRow => ({ top, cells: cells.map(([x, text]) => ({ x, text })) });

  beforeEach(() => {
    auth.user.permissions = ENCODER;
  });

  it('registers a fixed asset read from a Model 19 (code starting with 3): no tag is asked and the IFMIS code is kept', async () => {
    const user = userEvent.setup();
    vi.mocked(readPdfRows).mockResolvedValueOnce([
      r(98, [640, 'Print Model19 Report']),
      r(146, [680, 'INV Model 19 No. :'], [812, '0000088']),
      r(193, [677, 'Transaction Type :'], [812, 'PO Receipt']),
      r(208, [742, 'Source :'], [812, 'TEST COMPUTERS PLC']),
      r(283, [95, 'S/No.'], [135, 'Item Code'], [278, 'Item Description'], [403, 'UOM'], [826, 'Qty']),
      r(316, [88, '1'], [128, '305101101.0001'], [270, 'Dell Latitude Laptop'], [403, 'EA'], [435, 'AStore'], [510, 'Computer'], [826, '1'], [960, '50000'], [1050, '50000']),
      r(630, [910, 'Grand Total'], [1050, '50000']),
    ]);
    vi.mocked(api.registerStockIn).mockResolvedValue({ item: { id: 'N9', itemCode: 'MOA-099001' }, items: [{ id: 'N9', itemCode: 'MOA-099001' }] } as any);
    vi.mocked(api.uploadSlip).mockResolvedValue({ url: '/api/uploads/slips/model19.pdf' } as any);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    await user.click(screen.getByRole('button', { name: /Register assets/i }));
    const panel = screen.getByRole('region', { name: 'Receive items' });
    await user.upload(panel.querySelector('input[type="file"]') as HTMLInputElement, new File(['%PDF'], 'model19.pdf', { type: 'application/pdf' }));

    await vi.waitFor(() => expect(within(panel).getByLabelText(/IFMIS item code/i)).toHaveValue('305101101.0001'));
    expect(within(panel).getByLabelText('Item type')).toHaveTextContent('Fixed asset');
    // No tag is asked: only the store is left to choose
    expect(within(panel).queryByLabelText(/Tag number/i)).toBeNull();
    await user.selectOptions(within(panel).getByLabelText(/Receiving store/i), 'S1');

    const submit = within(panel).getByRole('button', { name: /Submit for approval/i });
    await vi.waitFor(() => expect(submit).toBeEnabled());
    await user.click(submit);
    await vi.waitFor(() => expect(api.registerStockIn).toHaveBeenCalled());
    const sent = JSON.stringify(vi.mocked(api.registerStockIn).mock.calls[0][0]);
    expect(sent).toMatch(/"itemType":"FIXED"/);
    // The system gives the record its code
    expect(sent).not.toMatch(/"itemCode"/);
    expect(sent).toMatch(/"ifmisItemCode":"305101101.0001"/);
  });

  it('corrects an older fixed asset that has a tag but no IFMIS code: the missing code does not block it', async () => {
    const user = userEvent.setup();
    const legacy = item('L1', 'Old laptop', 'PENDING_STOCK_IN', {
      itemCode: 'MOA-001234', itemType: 'FIXED', transactionType: 'PO Receipt', source: 'Old vendor', condition: 'GOOD',
    });
    vi.mocked(api.getItems).mockResolvedValue([...items, legacy] as any);
    vi.mocked(api.getApprovals).mockResolvedValue([...approvals, request('A-L1', 'STOCK_IN', 'L1', { currentStage: 1 })] as any);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-001234');
    await user.click(within(rowOf('MOA-001234')).getByText('MOA-001234'));
    const record = screen.getByRole('region', { name: 'Asset record MOA-001234' });
    await user.click(within(record).getByRole('button', { name: 'Edit receipt' }));

    // Still a fixed asset, known by its tag; the empty IFMIS code is not asked for
    expect(within(record).getByLabelText('Item type')).toHaveTextContent('Fixed asset');
    expect(within(record).getByLabelText(/IFMIS item code/i)).toHaveValue('');
    expect(within(record).queryByText(/Still needed:.*IFMIS item code/)).toBeNull();
    expect(submitOf(record, 'stock-in-form')).toBeEnabled();
  });
});

describe('Receiving form: one table for every item', () => {
  beforeEach(() => {
    auth.user.permissions = ENCODER;
  });

  it('adds items by hand as rows of the same table, and removes them', async () => {
    const user = userEvent.setup();
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    await user.click(screen.getByRole('button', { name: /Register assets/i }));
    const panel = screen.getByRole('region', { name: 'Receive items' });

    expect(within(panel).getByRole('region', { name: 'Items (1)' })).toBeInTheDocument();
    expect(within(panel).queryByLabelText('Item 2 description')).toBeNull();
    // No cards: the item is a row; one Remarks box for the whole receipt, none per item
    expect(within(panel).queryByText('Item received')).toBeNull();
    expect(within(panel).getAllByLabelText(/Remark/i)).toEqual([within(panel).getByRole('textbox', { name: 'Remarks' })]);
    // No tag number column, for any item
    expect(within(panel).queryByRole('columnheader', { name: 'Tag number' })).toBeNull();

    await user.click(within(panel).getByRole('button', { name: 'Add item' }));
    expect(within(panel).getByRole('region', { name: 'Items (2)' })).toBeInTheDocument();
    await user.type(within(panel).getByLabelText('Item 2 item code'), '305101101.0002');
    expect(within(panel).getByLabelText('Item 2 item type')).toHaveTextContent('Fixed asset');
    expect(within(panel).queryByLabelText('Item 2 tag number')).toBeNull();
    expect(within(panel).getByRole('button', { name: 'Submit 2 items for approval' })).toBeEnabled();

    await user.click(within(panel).getByRole('button', { name: 'Remove item 2' }));
    expect(within(panel).queryByLabelText('Item 2 description')).toBeNull();
    expect(within(panel).getByRole('button', { name: 'Submit for approval' })).toBeInTheDocument();
  });
});

describe('Receiving form: footer notes', () => {
  beforeEach(() => {
    auth.user.permissions = ENCODER;
  });

  it('does not display Still needed or unfulfilled note in receive form', async () => {
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Register assets/i }));
    const panel = screen.getByRole('region', { name: 'Receive items' });

    expect(within(panel).queryByText(/Still needed/i)).toBeNull();
    expect(within(panel).queryByText(/Unfulfilled fields are optional/i)).toBeNull();
    expect(within(panel).getByRole('button', { name: /Submit for approval/i })).toBeEnabled();
  });

  it('on submit, lists what the items still need instead of saving made-up values', async () => {
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Register assets/i }));
    const panel = screen.getByRole('region', { name: 'Receive items' });

    await user.click(within(panel).getByRole('button', { name: /Submit for approval/i }));
    // Said once, by the button, and the first empty field is opened; the type follows from the code, so it isn't asked
    expect(within(panel).getByText('Still needed before submitting: item 1 (description, item code, category).')).toBeInTheDocument();
    expect(within(panel).getByLabelText(/Item description/i)).toHaveFocus();

    // Only the code typed: nothing like "Unspecified Item" or a default category is saved
    await user.type(within(panel).getByLabelText(/IFMIS item code/i), '108101101.0021');
    await user.click(within(panel).getByRole('button', { name: /Submit for approval/i }));
    expect(within(panel).getByText('Still needed before submitting: item 1 (description, category).')).toBeInTheDocument();
    expect(api.registerStockIn).not.toHaveBeenCalled();
  });

  it('shows item 1 its type like the other lines, and lets it be switched', async () => {
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Register assets/i }));
    const panel = screen.getByRole('region', { name: 'Receive items' });

    await user.type(within(panel).getByLabelText(/IFMIS item code/i), '108101101.0021');
    const badge = within(panel).getByRole('button', { name: 'Item type' });
    expect(badge).toHaveTextContent('Consumable');
    await user.click(badge);
    expect(within(panel).getByRole('button', { name: 'Item type' })).toHaveTextContent('Fixed asset');
  });

  it('asks before Cancel or Reset throw away what was entered; Keep editing keeps it', async () => {
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Register assets/i }));
    const panel = screen.getByRole('region', { name: 'Receive items' });

    await user.type(within(panel).getByLabelText(/Item description/i), 'Office chair');
    await user.click(within(panel).getByRole('button', { name: 'Cancel' }));
    expect(within(panel).getByText("Close the form? What you entered won't be saved.")).toBeInTheDocument();
    await user.click(within(panel).getByRole('button', { name: 'Keep editing' }));
    expect(within(panel).getByLabelText(/Item description/i)).toHaveValue('Office chair');

    await user.click(within(panel).getByRole('button', { name: /Reset/i }));
    await user.click(within(panel).getByRole('button', { name: 'Clear' }));
    expect(within(panel).getByLabelText(/Item description/i)).toHaveValue('');
  });

  it('shows the VAT switch by the grand total, with how much of it is VAT', async () => {
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Register assets/i }));
    const panel = screen.getByRole('region', { name: 'Receive items' });

    await user.type(within(panel).getByLabelText(/Unit price/i), '1000');
    await user.click(within(panel).getByLabelText('VAT applicable (15% for all items)'));
    expect(within(panel).getByText(/Grand total/).textContent).toMatch(/1,150\.00.*incl\. VAT.*150\.00/);
  });
});

describe('Receiving form: provision from the PO number on the Model 19', () => {
  const r = (top: number, ...cells: [number, string][]): PdfRow => ({ top, cells: cells.map(([x, text]) => ({ x, text })) });
  const model19 = (header: PdfRow[]): PdfRow[] => [
    r(98, [640, 'Print Model19 Report']),
    r(146, [680, 'INV Model 19 No. :'], [812, '0000321']),
    ...header,
    r(283, [95, 'S/No.'], [135, 'Item Code'], [278, 'Item Description'], [403, 'UOM'], [826, 'Qty']),
    r(316, [88, '1'], [128, '108101101.0021'], [270, 'Printer paper'], [403, 'PKT'], [435, 'AStore'], [510, 'Stationery'], [826, '10'], [960, '450'], [1050, '4500']),
  ];
  const readSlip = async (header: PdfRow[]) => {
    const user = userEvent.setup();
    vi.mocked(readPdfRows).mockResolvedValueOnce(model19(header));
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    await user.click(screen.getByRole('button', { name: /Register assets/i }));
    const panel = screen.getByRole('region', { name: 'Receive items' });
    await user.upload(panel.querySelector('input[type="file"]') as HTMLInputElement, new File(['%PDF'], 'model19.pdf', { type: 'application/pdf' }));
    await vi.waitFor(() => expect(within(panel).getByLabelText(/Model 19 No/i)).toHaveValue('0000321'));
    return panel;
  };

  beforeEach(() => {
    auth.user.permissions = ENCODER;
  });

  it('is a purchase when the slip has a PO number', async () => {
    const panel = await readSlip([r(162, [714, 'PO Number :'], [812, '186']), r(193, [677, 'Transaction Type :'], [812, 'PO Receipt'])]);
    expect(within(panel).getByLabelText(/Unit price/i)).toBeInTheDocument();
    expect(within(panel).getByLabelText(/PO number/i)).toHaveValue('186');
  });

  it('is a donation when the slip has no PO number', async () => {
    const panel = await readSlip([]);
    expect(within(panel).getByLabelText(/PO number/i)).toHaveValue('');
    expect(within(panel).getByLabelText(/Transaction type/i)).toHaveValue('Donation / Grant Receipt');
    // A donation has no supplier or buyer fields, but displays unit price like a normal receipt
    expect(within(panel).queryByLabelText(/Source/i)).toBeNull();
    expect(within(panel).getByLabelText(/Unit price/i)).toBeInTheDocument();
  });

  it('displays pricing columns without requiring a PO number for non-donation transaction types', async () => {
    const panel = await readSlip([r(193, [677, 'Transaction Type :'], [812, 'Petty Cash Purchase Receipt'])]);
    expect(within(panel).getByLabelText(/Unit price/i)).toBeInTheDocument();
    expect(within(panel).getByLabelText(/Transaction type/i)).toHaveValue('Petty Cash Purchase Receipt');
  });
});

describe('Receiving form: the uploaded slip is shown open under the form', () => {
  const r = (top: number, ...cells: [number, string][]): PdfRow => ({ top, cells: cells.map(([x, text]) => ({ x, text })) });

  beforeEach(() => {
    auth.user.permissions = ENCODER;
  });

  it('previews the IFMIS PDF as soon as it is chosen, and switches to the signed copy', async () => {
    const user = userEvent.setup();
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    await user.click(screen.getByRole('button', { name: /Register assets/i }));
    const panel = screen.getByRole('region', { name: 'Receive items' });
    // Nothing chosen: no preview
    expect(within(panel).queryByRole('region', { name: 'Slip preview' })).toBeNull();

    vi.mocked(readPdfRows).mockResolvedValueOnce([r(98, [640, 'Print Model19 Report']), r(146, [680, 'INV Model 19 No. :'], [812, '0000061'])]);
    await user.upload(panel.querySelector('input[type="file"]') as HTMLInputElement, new File(['%PDF'], 'model19.pdf', { type: 'application/pdf' }));
    const preview = await within(panel).findByRole('region', { name: 'Slip preview' });
    // Open straight away, with no button to press
    expect(within(preview).getByTitle('IFMIS slip model19.pdf')).toBeInTheDocument();

    // With the signed copy too, both can be shown; the IFMIS PDF stays first
    const signed = within(panel).getByRole('region', { name: 'Store and signatures' });
    await user.upload(signed.querySelector('input[type="file"]') as HTMLInputElement, new File(['x'], 'signed.jpg', { type: 'image/jpeg' }));
    expect(within(preview).getByTitle('IFMIS slip model19.pdf')).toBeInTheDocument();
    await user.click(within(preview).getByRole('button', { name: 'Signed copy' }));
    expect(within(preview).getByRole('img', { name: 'IFMIS slip signed.jpg' })).toBeInTheDocument();

    // It can be put away and brought back
    await user.click(within(preview).getByRole('button', { name: 'Hide' }));
    expect(within(preview).queryByRole('img')).toBeNull();
    await user.click(within(preview).getByRole('button', { name: 'Show' }));
    expect(within(preview).getByRole('img', { name: 'IFMIS slip signed.jpg' })).toBeInTheDocument();
  });
  it('shows only one file uploader for the IFMIS PDF when showScannedSlipField is false', async () => {
    applySystemSettings({ showScannedSlipField: false });
    const user = userEvent.setup();
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');
    await user.click(screen.getByRole('button', { name: /Register assets/i }));
    const panel = screen.getByRole('region', { name: 'Receive items' });
    expect(within(panel).getByText('Click to choose the Model 19 PDF saved from IFMIS, or a photo')).toBeInTheDocument();
    expect(within(panel).queryByText('Click to attach the signed Model 19, scanned')).toBeNull();
  });

  it('places newly received items at the top of the asset table', async () => {
    const existing = [
      { id: 'item-old-1', itemCode: 'MOA-AG-0001', name: 'Old Tractor', createdAt: '2026-10-19T08:00:00.000Z', createdAtGc: '2026-10-19', status: 'AVAILABLE', quantity: 1, unitCostETB: 100 },
      { id: 'item-old-2', itemCode: 'MOA-IT-0001', name: 'Old Monitor', createdAt: '2026-10-20T08:00:00.000Z', createdAtGc: '2026-10-20', status: 'AVAILABLE', quantity: 1, unitCostETB: 200 },
    ];
    const newlyReceived = {
      id: 'item-new-1',
      itemCode: 'MOA-OF-0099',
      name: 'Newly Received Desk',
      createdAt: '2026-10-20T12:00:00.000Z',
      createdAtGc: '2026-10-20',
      status: 'PENDING_STOCK_IN',
      quantity: 1,
      unitCostETB: 300,
    };

    vi.mocked(api.getItems).mockResolvedValueOnce([...existing] as any);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('Old Tractor');

    // Simulate after submit: newly received item is present
    vi.mocked(api.getItems).mockResolvedValue([newlyReceived, ...existing] as any);
    act(() => {
      window.dispatchEvent(new CustomEvent('moa_approvals_updated'));
    });

    await screen.findByText('Newly Received Desk');
    const tableRows = screen.getAllByRole('row');
    // First data row (index 1 after the thead row) is the newly received item
    expect(within(tableRows[1]).getByText('Newly Received Desk')).toBeInTheDocument();
  });
});

describe('One row per Model 19', () => {
  beforeEach(() => {
    auth.user.permissions = [...ENCODER];
    vi.mocked(api.getItems).mockResolvedValue([
      item('L1', 'Dell Latitude', 'AVAILABLE', { ifmisSlipNumber: '0000051', poNumber: 'PO-14', totalAmount: 50000 }),
      item('L2', 'HP Printer', 'ISSUED', { ifmisSlipNumber: '0000051', poNumber: 'PO-14', totalAmount: 20000 }),
      item('L3', 'Toner', 'AVAILABLE', { ifmisSlipNumber: '0000051', poNumber: 'PO-14', itemType: 'CONSUMABLE', quantity: 10, totalAmount: 5000 }),
      // Same slip number, another PO: another receipt
      item('L4', 'Scanner', 'AVAILABLE', { ifmisSlipNumber: '0000051', poNumber: 'PO-15' }),
    ] as any);
  });

  it('shows the items of one Model 19 and PO as one row, and opens the receipt with its items', async () => {
    const user = userEvent.setup();
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    const slipRow = await screen.findByRole('row', { name: 'Open Model 19 0000051' });
    expect(within(slipRow).getByText('Dell Latitude, HP Printer +1')).toBeInTheDocument();
    // Single primary status badge for the parent row, with breakdown in tooltip
    expect(within(slipRow).getByText('Partly issued')).toBeInTheDocument();
    expect(within(slipRow).getByTitle(/2 in store · 1 issued/)).toBeInTheDocument();
    expect(within(slipRow).getByText('PO PO-14')).toBeInTheDocument();
    // Its items are not rows of their own; the other PO is
    expect(screen.queryByText('MOA-L1')).toBeNull();
    expect(screen.getByText('MOA-L4')).toBeInTheDocument();

    await user.click(within(slipRow).getByText('Dell Latitude, HP Printer +1'));
    const receipt = screen.getByRole('region', { name: 'Model 19 0000051' });
    // Its units (1 laptop, 1 printer, 10 toners), as its row's quantity counts them
    expect(within(receipt).getByText('12 ea · PO PO-14')).toBeInTheDocument();
    expect(within(receipt).getByText('2 In store')).toBeInTheDocument();
    expect(within(receipt).getByText('1 Issued')).toBeInTheDocument();
    const lines = within(receipt).getByRole('table', { name: 'Items on this Model 19' });
    expect(within(lines).getAllByRole('row')).toHaveLength(4); // header and 3 items

    // An item opens its own record, which leads back to the receipt
    await user.click(within(lines).getByText('HP Printer'));
    const record = screen.getByRole('region', { name: 'Asset record MOA-L2' });
    await user.click(within(record).getByRole('button', { name: /Model 19 #0000051/ }));
    expect(screen.getByRole('region', { name: 'Model 19 0000051' })).toBeInTheDocument();
  });

  it('shows the usual single badge when every item of the receipt stands the same way', async () => {
    vi.mocked(api.getItems).mockResolvedValue([
      item('L1', 'Dell Latitude', 'AVAILABLE', { ifmisSlipNumber: '0000051', poNumber: 'PO-14' }),
      item('L2', 'HP Printer', 'AVAILABLE', { ifmisSlipNumber: '0000051', poNumber: 'PO-14' }),
    ] as any);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    const slipRow = await screen.findByRole('row', { name: 'Open Model 19 0000051' });
    expect(within(slipRow).getByText('In store')).toBeInTheDocument();
    expect(within(slipRow).queryByText(/^d+ In store/)).toBeNull();
  });

  it('receives a rejected Model 19 again: every item comes across, and the same slip is not refused', async () => {
    const user = userEvent.setup();
    const rejected = { ifmisSlipNumber: '0000051', poNumber: 'PO-14', source: 'Abay Trading' };
    vi.mocked(api.getItems).mockResolvedValue([
      item('L1', 'Dell Latitude', 'REJECTED', { ...rejected, ifmisItemCode: '301101101.0001', unitCostETB: 50000 }),
      item('L2', 'HP Printer', 'REJECTED', { ...rejected, ifmisItemCode: '301101101.0002', unitCostETB: 20000 }),
      item('L3', 'Toner', 'REJECTED', { ...rejected, ifmisItemCode: '101101101.0003', itemType: 'CONSUMABLE', quantity: 10, unitCostETB: 500 }),
    ] as any);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    const slipRow = await screen.findByRole('row', { name: 'Open Model 19 0000051' });
    await user.click(within(slipRow).getByRole('button', { name: 'Actions for Model 19 0000051' }));
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent?.trim())).toEqual(['Duplicate as new receipt']);
    await user.click(screen.getByRole('menuitem', { name: 'Duplicate as new receipt' }));

    const panel = screen.getByRole('region', { name: 'Receive items' });
    expect(within(panel).getByRole('heading', { name: 'Duplicate of Model 19 #0000051 · 3 items' })).toBeInTheDocument();
    expect(within(panel).getByLabelText(/Item description/i)).toHaveValue('Dell Latitude');
    expect(within(panel).getByLabelText('Item 2 description')).toHaveValue('HP Printer');
    expect(within(panel).getByLabelText('Item 3 description')).toHaveValue('Toner');
    expect(within(panel).getByLabelText('Item 3 item code')).toHaveValue('101101101.0003');
    expect(within(panel).getByLabelText('Item 3 quantity')).toHaveValue('10');
    expect(within(panel).getByLabelText(/PO number/i)).toHaveValue('PO-14');
    expect(within(panel).getByLabelText(/Model 19 No/i)).toHaveValue('');

    // The rejected receipt doesn't count as received: typing its number again raises no duplicate warning
    await user.type(within(panel).getByLabelText(/Model 19 No/i), '0000051');
    expect(within(panel).queryByText(/Duplicate entrance is not permitted/)).toBeNull();
  });

  it('offers the duplicate on the open receipt too, but not to someone who cannot receive', async () => {
    const user = userEvent.setup();
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await user.click(within(await screen.findByRole('row', { name: 'Open Model 19 0000051' })).getByText('Dell Latitude, HP Printer +1'));
    await user.click(within(screen.getByRole('region', { name: 'Model 19 0000051' })).getByRole('button', { name: 'Duplicate as new receipt' }));
    expect(within(screen.getByRole('region', { name: 'Receive items' })).getByLabelText('Item 3 description')).toHaveValue('Toner');
  });

  it('issues the items of a Model 19 on one Model 22, from its row menu or the open receipt', async () => {
    const user = userEvent.setup();
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    const slipRow = await screen.findByRole('row', { name: 'Open Model 19 0000051' });
    await user.click(within(slipRow).getByRole('button', { name: 'Actions for Model 19 0000051' }));
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent?.trim())).toEqual(['Issue (Model 22)', 'Transfer (Model 21)', 'Duplicate as new receipt']);
    await user.click(screen.getByRole('menuitem', { name: 'Issue (Model 22)' }));

    // The receipt opens with the Model 22 in place of its details: the two items still in store, the issued one left out
    const receipt = screen.getByRole('region', { name: 'Model 19 0000051' });
    expect(within(receipt).queryByRole('toolbar', { name: 'Receipt actions' })).toBeNull();
    const chosen = within(receipt).getAllByRole('combobox', { name: /store item/i }).map((c) => (c as HTMLSelectElement).value || c.textContent);
    expect(chosen).toHaveLength(2);
    // The one left out is named, with why
    expect(within(receipt).getByText('Not on this Model 22: HP Printer (it is issued).')).toBeInTheDocument();
    await user.click(within(receipt).getByRole('button', { name: 'Cancel' }));
    expect(within(receipt).getByRole('toolbar', { name: 'Receipt actions' })).toBeInTheDocument();
    expect(within(within(receipt).getByRole('toolbar', { name: 'Receipt actions' })).getByRole('button', { name: 'Issue (Model 22)' })).toBeInTheDocument();
  });

  it('keeps the units on a pending issue in store, and shows them as requested, until the last approver approves', async () => {
    vi.mocked(api.getItems).mockResolvedValue([
      item('P1', 'Ballpoint pen', 'PENDING_STOCK_OUT', { ifmisSlipNumber: '0000090', itemType: 'CONSUMABLE', quantity: 50, balance: { total: 50, issued: 0, available: 50, pending: 0, requested: 10 } }),
    ] as any);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    const row = (await screen.findByText('MOA-P1')).closest('tr')!;
    expect(within(row).getByTitle('0 issued · 10 requested · 50 in store')).toBeInTheDocument();
  });

  it('offers no issue when nothing on the receipt is in store', async () => {
    const user = userEvent.setup();
    vi.mocked(api.getItems).mockResolvedValue([
      item('L1', 'Dell Latitude', 'ISSUED', { ifmisSlipNumber: '0000051', poNumber: 'PO-14' }),
      item('L2', 'HP Printer', 'ISSUED', { ifmisSlipNumber: '0000051', poNumber: 'PO-14' }),
    ] as any);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    const slipRow = await screen.findByRole('row', { name: 'Open Model 19 0000051' });
    await user.click(within(slipRow).getByRole('button', { name: 'Actions for Model 19 0000051' }));
    expect(screen.queryByRole('menuitem', { name: 'Issue (Model 22)' })).toBeNull();
  });

  it('finds a receipt by the name of one of its items', async () => {
    const user = userEvent.setup();
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByRole('row', { name: 'Open Model 19 0000051' });
    await user.type(screen.getByPlaceholderText(/search/i), 'toner');
    const slipRow = screen.getByRole('row', { name: 'Open Model 19 0000051' });
    // The item searched for leads the row's name instead of hiding behind "+1"
    expect(within(slipRow).getByText('Toner, Dell Latitude +1')).toBeInTheDocument();
    expect(screen.queryByText('MOA-L4')).toBeNull();
  });

  it('finds assets when searching for other models (Model 20, 21, 22) and their voucher numbers', async () => {
    vi.mocked(api.getItems).mockResolvedValue(items as any);
    vi.mocked(api.getApprovals).mockResolvedValue(approvals as any);
    const user = userEvent.setup();
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-S1');

    const searchBox = screen.getByRole('textbox', { name: 'Search assets' });

    // Search by Model 22 issue voucher number
    await user.clear(searchBox);
    await user.type(searchBox, 'REQ-ISS');
    expect(screen.getByText('MOA-S1')).toBeInTheDocument();
    expect(screen.queryByText('MOA-I1')).toBeNull();

    // Search by Model 21 transfer voucher number
    await user.clear(searchBox);
    await user.type(searchBox, 'REQ-OLD');
    expect(screen.getByText('MOA-I1')).toBeInTheDocument();
    expect(screen.queryByText('MOA-S1')).toBeNull();

    // Search by keyword "Model 22" finds assets with Model 22 issues
    await user.clear(searchBox);
    await user.type(searchBox, 'Model 22');
    expect(screen.getByText('MOA-S1')).toBeInTheDocument();
    expect(screen.getByText('MOA-O1')).toBeInTheDocument();
    expect(screen.queryByText('MOA-I1')).toBeNull();

    // Search by keyword "Model 21" finds assets with Model 21 transfers
    await user.clear(searchBox);
    await user.type(searchBox, 'Model 21');
    expect(screen.getByText('MOA-I1')).toBeInTheDocument();
    expect(screen.getByText('MOA-P1')).toBeInTheDocument();
    expect(screen.queryByText('MOA-S2')).toBeNull();
  });
});


describe('Assets: a rejected request', () => {
  const rejectedReceipt = request('A-R1', 'STOCK_IN', 'R1', {
    status: 'REJECTED', currentStage: 1, returnedFromStage: 2, returnRemarks: 'Price is entered as USD.',
    returnedBy: { fullNameEn: 'Getnet Taye' }, returnedAtGc: '2026-10-21',
  });

  it('says so with the reason, and is resubmitted or cancelled from its row', async () => {
    const user = userEvent.setup();
    vi.mocked(api.getApprovals).mockResolvedValue([rejectedReceipt, ...approvals.filter((a) => a.id !== 'A-R1')] as any);
    vi.mocked(api.resubmitApprovals).mockResolvedValue([] as any);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    const row = (await screen.findByText('MOA-R1')).closest('tr')!;
    expect(within(row).getByText('Rejected')).toBeInTheDocument();
    // Who rejected it (by stage) and why; the name and date are on hover
    expect(within(row).getByTitle(/by Department Head: Price is entered as USD\./)).toBeInTheDocument();

    expect(await menuFor(user, 'MOA-R1')).toEqual(['Edit receipt', 'Resubmit Model 19', 'Duplicate as new receipt', 'Cancel request']);
    await user.click(screen.getByRole('menuitem', { name: 'Resubmit Model 19' }));
    expect(api.resubmitApprovals).toHaveBeenCalledWith(['A-R1']);
    expect(toast.success).toHaveBeenCalledWith('Resubmitted for approval', 'Model 19 REQ-A-R1 went back to the Team Leader.');
  });

  it('is cancelled only once confirmed, with an optional reason', async () => {
    const user = userEvent.setup();
    vi.mocked(api.getApprovals).mockResolvedValue([rejectedReceipt, ...approvals.filter((a) => a.id !== 'A-R1')] as any);
    vi.mocked(api.cancelApprovals).mockResolvedValue([] as any);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-R1');
    await menuFor(user, 'MOA-R1');
    await user.click(screen.getByRole('menuitem', { name: 'Cancel request' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Cancel Model 19 REQ-A-R1?')).toBeInTheDocument();
    expect(within(dialog).getByText('Rejected because: Price is entered as USD.')).toBeInTheDocument();
    // Keep it: nothing is cancelled
    await user.click(within(dialog).getByRole('button', { name: 'Keep it' }));
    expect(api.cancelApprovals).not.toHaveBeenCalled();

    await menuFor(user, 'MOA-R1');
    await user.click(screen.getByRole('menuitem', { name: 'Cancel request' }));
    await user.type(within(screen.getByRole('dialog')).getByPlaceholderText(/Entered twice/), 'Entered twice');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel request' }));
    expect(api.cancelApprovals).toHaveBeenCalledWith(['A-R1'], 'Entered twice');
    expect(toast.success).toHaveBeenCalledWith('Request cancelled', 'Model 19 REQ-A-R1 is cancelled and its records are released.');
  });

  it('a request still waiting for approval has neither Resubmit nor Cancel', async () => {
    const user = userEvent.setup();
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-R1');
    const menu = await menuFor(user, 'MOA-R1');
    expect(menu).not.toContain('Resubmit Model 19');
    expect(menu).not.toContain('Cancel request');
  });

  it('a cancelled receipt reads as cancelled, and can be received again as a copy', async () => {
    const user = userEvent.setup();
    vi.mocked(api.getApprovals).mockResolvedValue([
      ...approvals,
      request('NO-X1', 'STOCK_IN', 'X1', { status: 'CANCELLED', reviewedAtGc: '2026-10-22', reviewRemarks: 'Entered twice' }),
    ] as any);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    const row = (await screen.findByText('MOA-X1')).closest('tr')!;
    expect(within(row).getByText('Cancelled')).toBeInTheDocument();
    expect(within(row).getByTitle(/Receipt cancelled/)).toBeInTheDocument();
    expect(await menuFor(user, 'MOA-X1')).toEqual(['Duplicate as new receipt']);
  });

  it('gives an in-store consumable item both Issue (Model 22) and Transfer (Model 21) in its 3-dot menu', async () => {
    const user = userEvent.setup();
    vi.mocked(api.getItems).mockResolvedValue([
      item('CON-1', 'Printer Toner', 'AVAILABLE', { itemType: 'CONSUMABLE', quantity: 20 }),
    ] as any);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('MOA-CON-1');
    const menu = await menuFor(user, 'MOA-CON-1');
    expect(menu).toContain('Issue (Model 22)');
    expect(menu).toContain('Transfer (Model 21)');
    expect(menu).not.toContain('Print Model 19');
    expect(menu).not.toContain('Print Model 22');
  });

  it('provides Transfer (Model 21) in addition to Issue (Model 22) on a Model 19 row when items are in store and has no print option in 3-dot menu', async () => {
    const user = userEvent.setup();
    vi.mocked(api.getItems).mockResolvedValue([
      item('SLIP-1', 'Stapler', 'AVAILABLE', { ifmisSlipNumber: 'M19-999', itemType: 'CONSUMABLE', quantity: 10 }),
      item('SLIP-2', 'Pen Box', 'AVAILABLE', { ifmisSlipNumber: 'M19-999', itemType: 'CONSUMABLE', quantity: 50 }),
    ] as any);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('Model 19');
    await user.click(screen.getByRole('button', { name: 'Actions for Model 19 M19-999' }));
    const options = screen.getAllByRole('menuitem').map((m) => m.textContent?.trim());
    expect(options).toContain('Issue (Model 22)');
    expect(options).toContain('Transfer (Model 21)');
    expect(options).not.toContain('Print Model 19');
    expect(options).not.toContain('Print Model 22');
  });

  it('allows adjusting a rejected multi-item batch together with Edit receipt and resubmitting', async () => {
    const user = userEvent.setup();
    const batchItems = [
      item('BATCH-1', 'Laptop Dell', 'PENDING_STOCK_IN', { ifmisSlipNumber: '0000888', poNumber: 'PO-99', category: 'IT_EQUIPMENT', itemType: 'FIXED', ifmisItemCode: '305101101.0001', unitCostETB: 45000, quantity: 2 }),
      item('BATCH-2', 'Monitor Dell', 'PENDING_STOCK_IN', { ifmisSlipNumber: '0000888', poNumber: 'PO-99', category: 'IT_EQUIPMENT', itemType: 'FIXED', ifmisItemCode: '305101101.0002', unitCostETB: 12000, quantity: 2 }),
    ];
    const batchApprovals = [
      request('APPR-B1', 'STOCK_IN', 'BATCH-1', { ifmisSlipNumber: '0000888', poNumber: 'PO-99', status: 'REJECTED', returnRemarks: 'Fix unit prices' }),
      request('APPR-B2', 'STOCK_IN', 'BATCH-2', { ifmisSlipNumber: '0000888', poNumber: 'PO-99', status: 'REJECTED', returnRemarks: 'Fix unit prices' }),
    ];
    vi.mocked(api.getItems).mockResolvedValue(batchItems as any);
    vi.mocked(api.getApprovals).mockResolvedValue(batchApprovals as any);
    vi.mocked(api.updateStockIn).mockResolvedValue({} as any);

    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    await screen.findByText('Model 19');
    await user.click(screen.getByRole('button', { name: 'Actions for Model 19 0000888' }));
    const options = screen.getAllByRole('menuitem').map((m) => m.textContent?.trim());
    expect(options).toContain('Edit receipt');
    expect(options).toContain('Resubmit Model 19');

    // Click Edit receipt to open the batch edit form
    await user.click(screen.getByRole('menuitem', { name: 'Edit receipt' }));
    expect(await screen.findByText(/Edit receipt · Model 19 #0000888 \(2 items\)/)).toBeInTheDocument();
    expect(screen.getByDisplayValue('Laptop Dell')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Monitor Dell')).toBeInTheDocument();

    // Verify submit button shows batch save & resubmit count
    const submitBtn = screen.getByRole('button', { name: 'Save and resubmit 2 items' });
    expect(submitBtn).toBeInTheDocument();

    // Click submit
    await user.click(submitBtn);
    expect(api.updateStockIn).toHaveBeenCalledWith('BATCH-1', expect.anything());
    expect(api.updateStockIn).toHaveBeenCalledWith('BATCH-2', expect.anything());
    expect(toast.success).toHaveBeenCalledWith(
      'Receipt updated',
      'Model 19 #0000888 (2 items) was adjusted and resubmitted for Team Leader endorsement.'
    );
  });
});


describe('Assets: the dashboard figures for what is listed', () => {
  const held = [
    item('L1', 'Laptop', 'AVAILABLE', { quantity: 7, itemType: 'FIXED' }),
    item('L1-1', 'Laptop', 'ISSUED', { quantity: 3, itemType: 'FIXED', parentItemId: 'L1', assignedDepartmentId: 'D1' }),
    item('F1', 'Diesel', 'AVAILABLE', { quantity: 1000, uom: 'LTR', itemType: 'CONSUMABLE', ifmisItemCode: '107201101.0007', category: 'FUEL_LUBRICANTS' }),
    item('T1', 'Toner', 'ISSUED', { quantity: 20, itemType: 'CONSUMABLE', ifmisItemCode: '107101102.0006', category: 'OFFICE_SUPPLIES', assignedDepartmentId: 'D2' }),
    // Waiting for approval: not on the register yet
    item('W1', 'Wheelbarrow', 'PENDING_STOCK_IN', { quantity: 5, itemType: 'FIXED' }),
  ];
  const figures = () => screen.findByRole('group', { name: 'Filter by asset type' });

  beforeEach(() => {
    vi.mocked(api.getItems).mockResolvedValue(held as any);
    vi.mocked(api.getApprovals).mockResolvedValue([]);
    vi.mocked(api.getDepartments).mockResolvedValue([{ id: 'D1', nameEn: 'Agricultural Extension' }, { id: 'D2', nameEn: 'Digital Agriculture' }] as any);
  });

  it('renders clean type filter buttons for All Types, Fixed Assets, and Consumables', async () => {
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    const group = await screen.findByRole('group', { name: 'Filter by asset type' });
    expect(within(group).getByRole('button', { name: 'All Types' })).toBeInTheDocument();
    expect(within(group).getByRole('button', { name: 'Fixed Assets' })).toBeInTheDocument();
    expect(within(group).getByRole('button', { name: 'Consumables' })).toBeInTheDocument();
  });

  it('opens on the directorate a stored view chose', async () => {
    localStorage.setItem('moa_assets_view_enc', JSON.stringify({ filter: 'ALL', department: 'D1', itemType: 'FIXED' }));
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    const group = await screen.findByRole('group', { name: 'Filter by asset type' });
    expect(within(group).getByRole('button', { name: 'Fixed Assets' })).toHaveClass('bg-white');
    expect(screen.getByText('Directorate: Agricultural Extension')).toBeInTheDocument();
    expect(screen.getByText('Type: Fixed asset')).toBeInTheDocument();
  });
});

describe('Assets: a Model 19 of several lines in one row', () => {
  const slip = (lines: [string, string, number, string][]) =>
    lines.map(([id, name, quantity, uom]) => item(id, name, 'AVAILABLE', { quantity, uom, itemType: 'FIXED', ifmisSlipNumber: '0000022', poNumber: '117/0' }));

  it('shows its units when its lines count in one unit, with each line on hover', async () => {
    vi.mocked(api.getItems).mockResolvedValue(slip([['B1', 'Electric Bus', 4, 'EA'], ['B2', 'Electric Minibus', 5, 'EA']]) as any);
    vi.mocked(api.getApprovals).mockResolvedValue([]);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    const qty = await screen.findByText('9 ea');
    expect(qty).toHaveAttribute('title', 'Electric Bus: 4 ea\nElectric Minibus: 5 ea');
  });

  it('counts its lines when they are in different units', async () => {
    vi.mocked(api.getItems).mockResolvedValue(slip([['F1', 'Diesel', 1000, 'LTR'], ['F2', 'Engine oil drum', 2, 'DRUM']]) as any);
    vi.mocked(api.getApprovals).mockResolvedValue([]);
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    expect(await screen.findByText('2 lines')).toBeInTheDocument();
  });
});

describe('One item opened from elsewhere', () => {
  it('opens as its own page, with its actions, and goes back to where it was opened from', async () => {
    const { requestOpenItem } = await import('../components/assets/slip-groups');
    const user = userEvent.setup();
    const onNavigate = vi.fn();
    const onBack = vi.fn();
    requestOpenItem('S2', { tab: 'people', label: 'Almaz Ayana', onBack });
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={onNavigate} />);

    const record = await screen.findByRole('region', { name: /Asset record/ });
    expect(within(within(record).getByRole('toolbar', { name: 'Asset actions' })).getByRole('button', { name: 'Issue (Model 22)' })).toBeInTheDocument();
    // Not stepped through a list it wasn't opened from
    expect(screen.queryByRole('button', { name: /Next asset/i })).toBeNull();

    await user.click(within(record).getByRole('button', { name: 'Almaz Ayana' }));
    expect(onBack).toHaveBeenCalled();
    expect(onNavigate).toHaveBeenCalledWith('people');
  });
});

describe('One item opened to dispose of', () => {
  it('opens with its disposal form', async () => {
    const { requestOpenItem } = await import('../components/assets/slip-groups');
    requestOpenItem('S2', { tab: 'dispose', label: 'Choose what to dispose of' }, 'dispose');
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    const record = await screen.findByRole('region', { name: 'Asset record MOA-S2' });
    expect(record.querySelector('form#disposal-form')).not.toBeNull();
  });
});

describe('Scanning a tag', () => {
  it('opens the asset when the scanner presses Enter, and clears the box for the next scan', async () => {
    const user = userEvent.setup();
    render(<AssetsPage currentRole={UserRole.DATA_ENCODER} onNavigate={vi.fn()} />);
    const search = await screen.findByRole('textbox', { name: 'Search assets' });
    await user.type(search, 'moa-s2{Enter}');
    expect(await screen.findByRole('region', { name: 'Asset record MOA-S2' })).toBeInTheDocument();
    // The box is empty for the next scan once the list is back
    const again = screen.queryByRole('textbox', { name: 'Search assets' }) as HTMLInputElement | null;
    expect(again?.value ?? '').toBe('');
  });
});
