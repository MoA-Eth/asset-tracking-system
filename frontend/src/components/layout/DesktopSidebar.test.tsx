import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DesktopSidebar } from './DesktopSidebar';
import { UserRole } from '../../types/asset-management';

const auth = vi.hoisted(() => ({
  user: { id: 'u1', fullNameEn: 'Store Encoder', role: 'DATA_ENCODER', allowedTabs: ['assets', 'reports', 'settings-employees', 'settings-stores'] } as any,
}));
vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ user: auth.user, role: auth.user.role, logout: vi.fn(), canAccessTab: (tab: string) => auth.user.allowedTabs.includes(tab) }),
}));

const setActiveTab = vi.fn();
const renderSidebar = () =>
  render(<DesktopSidebar activeTab="assets" setActiveTab={setActiveTab} currentRole={UserRole.DATA_ENCODER} collapsed={false} onToggleCollapse={vi.fn()} />);

describe('Side menu', () => {
  it('does not list Help among the pages: it is in the account menu', () => {
    renderSidebar();
    const nav = screen.getByRole('navigation', { name: 'Main navigation' });
    const names = within(nav).getAllByRole('button').map((b) => b.textContent?.trim());
    expect(names).not.toContain('Help');
    expect(names).not.toContain('Documentation');
    expect(names.indexOf('Assets')).toBeLessThan(names.indexOf('Reports'));
  });

  it('has Help in the account menu, right under Profile, and opens the manual', async () => {
    const user = userEvent.setup();
    renderSidebar();
    await user.click(screen.getByRole('button', { name: /Account menu for Store Encoder/ }));
    const items = screen.getAllByRole('menuitem').map((item) => item.textContent?.trim());
    expect(items[0]).toBe('Profile');
    expect(items[1]).toBe('Help');

    await user.click(screen.getByRole('menuitem', { name: 'Help' }));
    expect(setActiveTab).toHaveBeenCalledWith('docs');
  });

  it('gives an employee the same Help entry, with only My assets as a page', async () => {
    const user = userEvent.setup();
    auth.user = { id: 'u2', fullNameEn: 'Almaz Ayana', role: 'EMPLOYEE', allowedTabs: ['my-assets'] };
    renderSidebar();
    const nav = screen.getByRole('navigation', { name: 'Main navigation' });
    expect(within(nav).getAllByRole('button').map((b) => b.textContent?.trim())).toEqual(['My assets']);
    await user.click(screen.getByRole('button', { name: /Account menu for Almaz Ayana/ }));
    expect(screen.getByRole('menuitem', { name: 'Help' })).toBeInTheDocument();
  });
});

describe('Side menu: collapsed rail', () => {
  it('names each page in a quick tooltip beside the rail', async () => {
    auth.user = { id: 'u1', fullNameEn: 'Store Encoder', role: 'DATA_ENCODER', allowedTabs: ['assets', 'reports', 'settings-employees', 'settings-stores'] };
    const user = userEvent.setup();
    render(<DesktopSidebar activeTab="assets" setActiveTab={vi.fn()} currentRole={UserRole.DATA_ENCODER} collapsed onToggleCollapse={vi.fn()} />);
    const assets = screen.getByRole('button', { name: 'Assets' });
    expect(screen.queryByRole('tooltip')).toBeNull();
    await user.hover(assets);
    const tip = await screen.findByRole('tooltip');
    expect(tip).toHaveTextContent('Assets');
    expect(tip).toHaveTextContent('Assets');
    await user.unhover(assets);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });
});

describe('Side menu: remembered Settings group', () => {
  it('opens the way it was left', async () => {
    auth.user = { id: 'u1', fullNameEn: 'Store Encoder', role: 'DATA_ENCODER', allowedTabs: ['assets', 'reports', 'settings-employees', 'settings-stores'] };
    window.localStorage.clear();
    const user = userEvent.setup();
    const first = render(<DesktopSidebar activeTab="assets" setActiveTab={vi.fn()} currentRole={UserRole.DATA_ENCODER} collapsed={false} onToggleCollapse={vi.fn()} />);
    expect(screen.queryByText('Employees')).toBeNull();
    await user.click(screen.getByRole('button', { name: /Settings/ }));
    expect(screen.getByText('Employees')).toBeInTheDocument();
    first.unmount();

    render(<DesktopSidebar activeTab="assets" setActiveTab={vi.fn()} currentRole={UserRole.DATA_ENCODER} collapsed={false} onToggleCollapse={vi.fn()} />);
    expect(screen.getByText('Employees')).toBeInTheDocument();
    window.localStorage.clear();
  });
});

describe('Side menu: New operation', () => {
  const onToggleCollapse = vi.fn();
  const renderOn = (activeTab: string, collapsed = false) => {
    auth.user = { ...auth.user, allowedTabs: ['home', 'receive', 'assets', 'people', 'reports'], permissions: ['stock-in.write', 'stock-out.write'] };
    return render(<DesktopSidebar activeTab={activeTab} setActiveTab={setActiveTab} currentRole={UserRole.DATA_ENCODER} collapsed={collapsed} onToggleCollapse={onToggleCollapse} />);
  };

  it('shows the dashboard as current while receiving', () => {
    renderOn('receive');
    expect(screen.getByRole('button', { name: /Dashboard/ })).toHaveAttribute('aria-current', 'page');
  });

  it('offers the operations this account may record from New operation, on any page', async () => {
    setActiveTab.mockClear();
    renderOn('assets');
    expect(screen.queryByRole('menuitem', { name: /Issue/ })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /New operation/ }));
    const menu = screen.getByRole('menu', { name: 'New operation' });
    expect(within(menu).getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['ReceiveM19', 'IssueM22']);
    await userEvent.click(within(menu).getByRole('menuitem', { name: /Issue/ }));
    expect(setActiveTab).toHaveBeenCalledWith('op-issue');
    expect(screen.queryByRole('menu', { name: 'New operation' })).toBeNull();
  });

  it('opens the menu out from the collapsed rail, to show the list', async () => {
    onToggleCollapse.mockClear();
    renderOn('assets', true);
    await userEvent.click(screen.getByRole('button', { name: 'New operation' }));
    expect(onToggleCollapse).toHaveBeenCalled();
  });

  it('has no New operation for an account that records nothing', () => {
    auth.user = { ...auth.user, allowedTabs: ['approvals', 'assets', 'reports'], permissions: ['approvals.endorse'] };
    renderSidebar();
    expect(screen.queryByRole('button', { name: /New operation/ })).toBeNull();
  });
});
