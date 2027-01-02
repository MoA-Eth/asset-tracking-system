import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StoreOperationsPage } from './StoreOperationsPage';

const auth = vi.hoisted(() => ({
  user: { id: 'u1', role: 'DATA_ENCODER', permissions: ['stock-in.write', 'stock-out.write'], allowedTabs: ['store-operations', 'receive', 'people', 'import'] } as any,
}));
vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: auth.user, canAccessTab: (tab: string) => auth.user.allowedTabs.includes(tab) }),
}));

describe('Store operations page', () => {
  it('lists only the operations this account may record, and opens where each starts', async () => {
    const onNavigate = vi.fn();
    render(<StoreOperationsPage onNavigate={onNavigate} />);
    expect(screen.getByRole('button', { name: /^Receive/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Transfer/ })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /^Issue/ }));
    expect(onNavigate).toHaveBeenCalledWith('op-issue');
  });

  it('points to Import from IFMIS for vouchers that come as a file', async () => {
    const onNavigate = vi.fn();
    render(<StoreOperationsPage onNavigate={onNavigate} />);
    await userEvent.click(screen.getByRole('button', { name: 'Import from IFMIS' }));
    expect(onNavigate).toHaveBeenCalledWith('import');
  });
});
