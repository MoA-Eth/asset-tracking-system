import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ReceivePage } from './ReceivePage';
import { api } from '../api/client';

let permissions: string[] = ['stock-in.write'];
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u', role: 'DATA_ENCODER', permissions } }) }));
vi.mock('../api/client', () => ({ api: { getItems: vi.fn(), getLocations: vi.fn(), getEmployees: vi.fn() } }));
// The Model 19 form has tests of its own: here, what it is given and what happens once it is sent
vi.mock('../components/assets/ReceiptForm', () => ({
  StockInForm: (p: any) => (
    <div data-testid="stock-in-form">
      {p.registered.map((r: any) => r.itemCode).join(',')}
      <button type="button" onClick={() => p.onSuccess({}, { slipNumber: '0000005' })}>Send</button>
      <button type="button" onClick={p.onCancel}>Cancel</button>
    </div>
  ),
}));
vi.mock('../components/ui/Model19PrintModal', () => ({ Model19PrintModal: (p: any) => (p.isOpen ? <div role="dialog" aria-label="Model 19 voucher" /> : null) }));
vi.mock('../components/assets/Model19ImportModal', () => ({ Model19ImportModal: () => null }));

beforeEach(() => {
  vi.clearAllMocks();
  permissions = ['stock-in.write'];
  vi.mocked(api.getItems).mockResolvedValue([
    { id: '1', itemCode: 'MOA-1', name: 'Laptop', status: 'AVAILABLE', ifmisSlipNumber: '0000004' },
    { id: '2', itemCode: 'MOA-2', name: 'Chair', status: 'REJECTED' },
  ] as any);
  vi.mocked(api.getLocations).mockResolvedValue([{ id: 'L1', siteName: 'Kality', name: 'Store-01', isActive: true }] as any);
  vi.mocked(api.getEmployees).mockResolvedValue([]);
});

describe('Receive goods', () => {
  it('opens the Model 19 form, warning of lines already received (not rejected ones)', async () => {
    render(<ReceivePage onNavigate={vi.fn()} />);
    expect(await screen.findByTestId('stock-in-form')).toHaveTextContent('MOA-1');
    expect(screen.getByTestId('stock-in-form')).not.toHaveTextContent('MOA-2');
  });

  it('prints the voucher once sent, and offers another delivery or Store work', async () => {
    const user = userEvent.setup();
    const onNavigate = vi.fn();
    render(<ReceivePage onNavigate={onNavigate} />);
    await user.click(await screen.findByRole('button', { name: 'Send' }));
    expect(screen.getByRole('dialog', { name: 'Model 19 voucher' })).toBeInTheDocument();
    expect(screen.getByText('Sent for approval')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Receive another delivery' }));
    expect(screen.getByTestId('stock-in-form')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onNavigate).toHaveBeenCalledWith('store-work');
  });

  it("says so to an account that doesn't receive goods", () => {
    permissions = [];
    render(<ReceivePage onNavigate={vi.fn()} />);
    expect(screen.getByText("This account doesn't receive goods.")).toBeInTheDocument();
  });
});
