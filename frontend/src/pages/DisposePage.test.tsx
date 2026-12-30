import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DisposePage } from './DisposePage';
import { api } from '../api/client';
import { takePendingItem } from '../components/assets/slip-groups';

let permissions: string[] = ['disposals.write'];
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u', role: 'DATA_ENCODER', permissions } }) }));
vi.mock('../api/client', () => ({ api: { getItems: vi.fn(), getApprovals: vi.fn() } }));

const item = (id: string, extra: Record<string, unknown> = {}) =>
  ({ id, itemCode: `MOA-${id}`, name: `Item ${id}`, status: 'AVAILABLE', quantity: 1, uom: 'EA', unitCostETB: 100, condition: 'GOOD', ...extra }) as any;

beforeEach(() => {
  vi.clearAllMocks();
  permissions = ['disposals.write'];
  vi.mocked(api.getItems).mockResolvedValue([
    item('1'),
    item('2', { condition: 'DAMAGED' }),
    item('3', { status: 'ISSUED' }),
    item('4'),
  ]);
  vi.mocked(api.getApprovals).mockResolvedValue([{ id: 'r', itemId: '4', status: 'PENDING', transactionType: 'STOCK_OUT' }] as any);
});

describe('Choose what to dispose of', () => {
  it('lists items in store with nothing waiting on them, worn-out ones first', async () => {
    render(<DisposePage onNavigate={vi.fn()} />);
    const rows = within(await screen.findByRole('table')).getAllByRole('row').slice(1);
    expect(rows.map((r) => r.querySelector('td')?.textContent)).toEqual(['Item 2MOA-2', 'Item 1MOA-1']);

    await userEvent.setup().click(screen.getByRole('button', { name: 'Needs repair or damaged (1)' }));
    expect(within(screen.getByRole('table')).queryByText('Item 1')).toBeNull();
  });

  it("opens the chosen item with its disposal form, and back returns here", async () => {
    const onNavigate = vi.fn();
    render(<DisposePage onNavigate={onNavigate} />);
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Dispose of Item 1 (MOA-1)' }));
    expect(onNavigate).toHaveBeenCalledWith('assets');
    expect(takePendingItem(() => true)).toEqual({ itemId: '1', from: { tab: 'dispose', label: 'Choose what to dispose of' }, action: 'dispose' });
  });

  it("says so to an account that doesn't dispose of items", () => {
    permissions = [];
    render(<DisposePage onNavigate={vi.fn()} />);
    expect(screen.getByText("This account doesn't dispose of items.")).toBeInTheDocument();
  });
});
