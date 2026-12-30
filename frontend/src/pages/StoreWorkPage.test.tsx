import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StoreWorkPage } from './StoreWorkPage';
import { api } from '../api/client';
import { takePerson } from '../utils/store-action';
import { assetsViewKey } from '../utils/assets-view';
import { takePendingCorrection, takePendingItem } from '../components/assets/slip-groups';

let permissions: string[] = [];
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'me', role: 'DATA_ENCODER', permissions } }) }));
vi.mock('../utils/realtime-sync', () => ({ useRealtimeSync: vi.fn() }));
vi.mock('../api/client', () => ({ api: { getApprovals: vi.fn(), getItems: vi.fn(), getEmployees: vi.fn() } }));

const request = (extra: Record<string, unknown>) =>
  ({ id: 'r', transactionType: 'STOCK_OUT', itemId: 'i', itemCode: 'MOA-1', itemName: 'Dell laptop', ifmisSlipNumber: '0000120', requestedById: 'me', status: 'PENDING', currentStage: 1, createdAtGc: '2026-12-29', ...extra }) as any;

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  permissions = ['stock-out.write', 'transfers.write', 'approvals.read'];
  vi.mocked(api.getApprovals).mockResolvedValue([
    request({ id: 'r1', ifmisSlipNumber: '0000101', status: 'REJECTED', returnedById: 'tl', returnRemarks: 'The tag does not match', returnedBy: { fullNameEn: 'Tigist Team Leader' } }),
    request({ id: 'r2', ifmisSlipNumber: '0000102', status: 'REJECTED', returnedById: 'me' }),
    request({ id: 'r3', ifmisSlipNumber: '0000103', itemName: 'APC UPS', currentStage: 2, recipientEmployee: { fullNameEn: 'Almaz Ayana' } }),
    request({ id: 'r4', ifmisSlipNumber: '0000104', itemName: 'Office chair', requestedById: 'other', status: 'APPROVED', reviewedAtGc: '2026-12-28', transactionType: 'TRANSFER' }),
    request({ id: 'r5', itemId: 'i5', ifmisSlipNumber: '0000105', itemName: 'HP printer', recipientEmployee: { fullNameEn: 'Hana Tesfaye' } }),
    request({ id: 'r6', ifmisSlipNumber: '0000106', itemName: 'Projector', ifmisSlipAttachmentUrl: '/uploads/slips/signed.pdf' }),
  ]);
  vi.mocked(api.getItems).mockResolvedValue([
    { id: 'i1', itemCode: 'MOA-IT-2026-0003', name: 'Dell Latitude 5540', status: 'ISSUED', currentCustodianId: 'e1', quantity: 1 },
  ] as any);
  vi.mocked(api.getEmployees).mockResolvedValue([{ id: 'e1', fullNameEn: 'Almaz Ayana', payrollId: 'MOA/EXT-102', isActive: true }] as any);
});

describe('Home', () => {
  it('offers only the operations this account may record', () => {
    render(<StoreWorkPage onNavigate={vi.fn()} />);
    expect(screen.getByRole('button', { name: /^Issue/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Return/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Receive/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Dispose/ })).toBeNull();
  });

  it('opens the operation chosen', async () => {
    const onNavigate = vi.fn();
    render(<StoreWorkPage onNavigate={onNavigate} />);
    await userEvent.setup().click(screen.getByRole('button', { name: /^Issue/ }));
    expect(onNavigate).toHaveBeenCalledWith('op-issue');
  });

  it("lists what was sent back to you, with the reason; not what you cancelled yourself", async () => {
    const onNavigate = vi.fn();
    render(<StoreWorkPage onNavigate={onNavigate} />);
    const sentBack = (await screen.findByText(/Issue sent back · Dell laptop/)).closest('li')!;
    expect(sentBack).toHaveTextContent('Reason: The tag does not match · by Tigist Team Leader');
    expect(screen.getAllByText(/sent back ·/)).toHaveLength(1);

    await userEvent.setup().click(within(sentBack).getByRole('button', { name: 'Correct it' }));
    expect(JSON.parse(localStorage.getItem(assetsViewKey('me'))!).filter).toBe('REJECTED');
    expect(onNavigate).toHaveBeenCalledWith('assets');
  });

  it('shows what you sent and who it is waiting for, and what was approved lately', async () => {
    render(<StoreWorkPage onNavigate={vi.fn()} />);
    const waiting = (await screen.findByText(/Issue to Almaz Ayana · APC UPS/)).closest('li')!;
    expect(waiting).toHaveTextContent('With the Department Head');
    expect(waiting).toHaveTextContent('Step 2 of 2');
    expect(screen.getByText(/Transfer: Office chair/).closest('li')).toHaveTextContent(/Approved .* · No\. 0000104Model 21/);
  });

  it('asks for the signed voucher still missing from a request waiting for its first approval', async () => {
    const onNavigate = vi.fn();
    render(<StoreWorkPage onNavigate={onNavigate} />);
    const missing = (await screen.findByRole('button', { name: /Add the signed voucher: issue · HP printer/ })).closest('li')!;
    expect(missing).toHaveTextContent('Issue to Hana Tesfaye · HP printer');
    expect(missing).toHaveTextContent("The signed Model 22 hasn't been added");
    // Only that one: the other has its voucher, and one past the first approval can no longer be changed
    expect(screen.getAllByRole('button', { name: /Add the signed voucher/ })).toHaveLength(1);

    await userEvent.setup().click(within(missing).getByRole('button', { name: /Add the signed voucher/ }));
    expect(takePendingCorrection(() => true)).toEqual({ itemId: 'i5', requestId: 'r5' });
    expect(onNavigate).toHaveBeenCalledWith('assets');
  });

  it('finds a person and opens them, or an asset and opens it in the register', async () => {
    const user = userEvent.setup();
    const onNavigate = vi.fn();
    render(<StoreWorkPage onNavigate={onNavigate} />);
    await screen.findByText(/Recent activity/);
    const search = screen.getByRole('searchbox', { name: /Find a person or asset/ });

    await user.type(search, 'almaz');
    await user.click(await screen.findByRole('button', { name: /Almaz Ayana.*MOA\/EXT-102 · holds 1/ }));
    expect(onNavigate).toHaveBeenLastCalledWith('people');
    expect(takePerson()).toBe('e1');

    await user.clear(search);
    await user.type(search, '0003');
    await user.click(screen.getByRole('button', { name: /Dell Latitude 5540.*MOA-IT-2026-0003 · with Almaz Ayana/ }));
    // It opens as its own page in the register, and goes back to Home
    expect(takePendingItem(() => true)).toEqual({ itemId: 'i1', from: { tab: 'store-work', label: 'Home' } });
    expect(onNavigate).toHaveBeenLastCalledWith('assets');
  });

  it('says so when the account records none of them', () => {
    permissions = [];
    render(<StoreWorkPage onNavigate={vi.fn()} />);
    expect(screen.getByText("This account doesn't record store work.")).toBeInTheDocument();
    expect(api.getApprovals).not.toHaveBeenCalled();
  });
});
