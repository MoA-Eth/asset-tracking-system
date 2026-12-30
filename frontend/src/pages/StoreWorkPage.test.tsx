import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StoreWorkPage } from './StoreWorkPage';

let permissions: string[] = [];
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u', role: 'DATA_ENCODER', permissions } }) }));

describe('Store work', () => {
  it('offers only the operations this account may record', () => {
    permissions = ['stock-out.write', 'transfers.write'];
    render(<StoreWorkPage onNavigate={vi.fn()} />);
    expect(screen.getByRole('button', { name: /Issue/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Transfer/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Return/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Receive/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Dispose/ })).toBeNull();
  });

  it('opens the operation chosen', async () => {
    permissions = ['stock-in.write', 'stock-out.write'];
    const onNavigate = vi.fn();
    render(<StoreWorkPage onNavigate={onNavigate} />);
    await userEvent.setup().click(screen.getByRole('button', { name: /Issue/ }));
    expect(onNavigate).toHaveBeenCalledWith('op-issue');
  });

  it('says so when the account records none of them', () => {
    permissions = [];
    render(<StoreWorkPage onNavigate={vi.fn()} />);
    expect(screen.getByText("This account doesn't record store work.")).toBeInTheDocument();
  });
});
