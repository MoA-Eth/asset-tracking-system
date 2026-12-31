import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MyWork } from './MyWork';
import { api } from '../../api/client';
import { assetsViewKey } from '../../utils/assets-view';
import { takePendingCorrection } from '../assets/slip-groups';

let permissions: string[] = [];
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'me', role: 'DATA_ENCODER', permissions } }) }));
vi.mock('../../utils/realtime-sync', () => ({ useRealtimeSync: vi.fn() }));
vi.mock('../../api/client', () => ({ api: { getApprovals: vi.fn() } }));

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
});

describe('My work, on the dashboard', () => {
  it("lists what was sent back to you, with the reason; not what you cancelled yourself", async () => {
    const onNavigate = vi.fn();
    render(<MyWork onNavigate={onNavigate} />);
    const sentBack = (await screen.findByText(/Issue sent back · Dell laptop/)).closest('li')!;
    expect(sentBack).toHaveTextContent('Reason: The tag does not match · by Tigist Team Leader');
    expect(screen.getAllByText(/sent back ·/)).toHaveLength(1);

    await userEvent.setup().click(within(sentBack).getByRole('button', { name: 'Correct it' }));
    expect(JSON.parse(localStorage.getItem(assetsViewKey('me'))!).filter).toBe('REJECTED');
    expect(onNavigate).toHaveBeenCalledWith('assets');
  });

  it('asks for the signed voucher still missing from a request waiting for its first approval', async () => {
    const onNavigate = vi.fn();
    render(<MyWork onNavigate={onNavigate} />);
    const missing = (await screen.findByRole('button', { name: /Add the signed voucher: issue · HP printer/ })).closest('li')!;
    expect(missing).toHaveTextContent("The signed Model 22 hasn't been added");
    // Only that one: the other has its voucher, and one past the first approval can no longer be changed
    expect(screen.getAllByRole('button', { name: /Add the signed voucher/ })).toHaveLength(1);

    await userEvent.setup().click(within(missing).getByRole('button', { name: /Add the signed voucher/ }));
    expect(takePendingCorrection(() => true)).toEqual({ itemId: 'i5', requestId: 'r5' });
    expect(onNavigate).toHaveBeenCalledWith('assets');
  });

  it('shows what you sent and who it is waiting for, and what was approved lately', async () => {
    render(<MyWork onNavigate={vi.fn()} />);
    const waiting = (await screen.findAllByText(/Issue to Almaz Ayana · APC UPS/))[0].closest('li')!;
    expect(waiting).toHaveTextContent('With the Department Head');
    expect(waiting).toHaveTextContent('Step 2 of 2');
    expect(screen.getByText(/Transfer: Office chair/).closest('li')).toHaveTextContent(/Approved .* · No\. 0000104Model 21/);
  });

  it('offers the operations this account may record, for phones where the side menu is folded away', async () => {
    const onNavigate = vi.fn();
    render(<MyWork onNavigate={onNavigate} />);
    const ops = screen.getByRole('navigation', { name: 'New operation' });
    expect(within(ops).getAllByRole('button').map((b) => b.textContent)).toEqual(['IssueM22', 'TransferM21', 'ReturnM21']);
    await userEvent.setup().click(within(ops).getByRole('button', { name: /Issue/ }));
    expect(onNavigate).toHaveBeenCalledWith('op-issue');
    await screen.findByText(/Recent activity/);
  });
});
