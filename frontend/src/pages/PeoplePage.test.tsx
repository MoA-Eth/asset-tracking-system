import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PeoplePage } from './PeoplePage';
import { api } from '../api/client';
import { requestStoreAction } from '../utils/store-action';

let permissions: string[] = ['stock-out.write', 'transfers.write'];
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u', role: 'DATA_ENCODER', permissions } }) }));
vi.mock('../api/client', () => ({
  api: { getItems: vi.fn(), getApprovals: vi.fn(), getEmployees: vi.fn(), getDepartments: vi.fn(), getLocations: vi.fn() },
}));
// The forms have tests of their own: here, what they are opened with
vi.mock('../components/assets/IssueForm', () => ({
  StockOutForm: (p: any) => <div data-testid="issue-form">recipient:{p.initialRecipientId}</div>,
}));
vi.mock('../components/assets/TransferForm', () => ({
  TransferForm: (p: any) => <div data-testid="transfer-form">{p.asReturn ? 'return' : 'transfer'}:{p.initialItemIds.join(',')}</div>,
}));
vi.mock('../components/ui/Model22PrintModal', () => ({ Model22PrintModal: () => null }));
vi.mock('../components/ui/Model21PrintModal', () => ({ Model21PrintModal: () => null }));

const person = (id: string, name: string, extra: Record<string, unknown> = {}) =>
  ({ id, fullNameEn: name, payrollId: `P-${id}`, departmentId: 'DEP-1', jobTitle: 'Expert', isActive: true, ...extra }) as any;
const held = (id: string, custodian: string, extra: Record<string, unknown> = {}) =>
  ({ id, itemCode: `MOA-${id}`, name: `Laptop ${id}`, quantity: 1, uom: 'EA', unitCostETB: 1000, status: 'ISSUED', currentCustodianId: custodian, history: [], ...extra }) as any;

beforeEach(() => {
  vi.clearAllMocks();
  permissions = ['stock-out.write', 'transfers.write'];
  vi.mocked(api.getEmployees).mockResolvedValue([
    person('A', 'Abebe Kebede'),
    person('B', 'Sara Tadesse'),
    person('C', 'Kebede Old', { isActive: false }),
  ]);
  vi.mocked(api.getItems).mockResolvedValue([
    held('1', 'A'),
    held('2', 'A'),
    held('3', 'C'),
    held('4', 'A', { status: 'AVAILABLE', currentCustodianId: null }),
  ]);
  vi.mocked(api.getApprovals).mockResolvedValue([]);
  vi.mocked(api.getDepartments).mockResolvedValue([{ id: 'DEP-1', code: 'PP', nameEn: 'Plant Protection', nameAm: '' }] as any);
  vi.mocked(api.getLocations).mockResolvedValue([]);
});

describe('People', () => {
  it('lists who holds items, with what they hold; those who left can be shown alone', async () => {
    const user = userEvent.setup();
    render(<PeoplePage onNavigate={vi.fn()} />);
    const table = await screen.findByRole('table');
    const abebe = within(table).getByText('Abebe Kebede').closest('tr')!;
    expect(abebe).toHaveTextContent('2');
    expect(within(table).queryByText('Sara Tadesse')).toBeNull();

    await user.click(screen.getByRole('button', { name: /Left, still holding \(1\)/ }));
    expect(within(screen.getByRole('table')).getByText('Kebede Old')).toBeInTheDocument();
    expect(within(screen.getByRole('table')).queryByText('Abebe Kebede')).toBeNull();
  });

  it("opens a person's holdings, and returns the ticked ones to the store", async () => {
    const user = userEvent.setup();
    render(<PeoplePage onNavigate={vi.fn()} />);
    await user.click(await screen.findByRole('button', { name: /Open Abebe Kebede/ }));
    expect(screen.getByText('What Abebe holds now')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Return to store/ })).toBeDisabled();

    await user.click(screen.getByRole('checkbox', { name: /Laptop 2/ }));
    await user.click(screen.getByRole('button', { name: /Return 1 to store/ }));
    expect(screen.getByTestId('transfer-form')).toHaveTextContent('return:2');
  });

  it('issues to the person opened', async () => {
    const user = userEvent.setup();
    render(<PeoplePage onNavigate={vi.fn()} />);
    await user.click(await screen.findByRole('button', { name: /Open Abebe Kebede/ }));
    await user.click(screen.getByRole('button', { name: 'Issue to Abebe' }));
    expect(screen.getByTestId('issue-form')).toHaveTextContent('recipient:A');
  });

  it('asks who is receiving when Issue is chosen in the menu, and opens the form for them', async () => {
    const user = userEvent.setup();
    requestStoreAction('issue');
    render(<PeoplePage onNavigate={vi.fn()} />);
    expect(await screen.findByText('Issue: who is receiving?')).toBeInTheDocument();
    // Anyone still working here can receive, whether they hold anything or not; not those who left
    const table = screen.getByRole('table');
    expect(within(table).getByText('Sara Tadesse')).toBeInTheDocument();
    expect(within(table).queryByText('Kebede Old')).toBeNull();
    await user.click(within(table).getByRole('button', { name: /Issue to Sara Tadesse/ }));
    expect(screen.getByTestId('issue-form')).toHaveTextContent('recipient:B');
  });

  it('hears the menu while it is open', async () => {
    render(<PeoplePage onNavigate={vi.fn()} />);
    await screen.findByRole('table');
    act(() => requestStoreAction('return'));
    expect(screen.getByText('Return: who is bringing items back?')).toBeInTheDocument();
  });

  it('does not offer to issue or move items without the permission', async () => {
    permissions = [];
    const user = userEvent.setup();
    render(<PeoplePage onNavigate={vi.fn()} />);
    await user.click(await screen.findByRole('button', { name: /Open Abebe Kebede/ }));
    expect(screen.queryByRole('button', { name: /Issue to/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Return/ })).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });
});

describe('Who holds what, as a report', () => {
  it('opens the person found by the search on Store work', async () => {
    const { requestPerson } = await import('../utils/store-action');
    requestPerson('A');
    render(<PeoplePage onNavigate={vi.fn()} />);
    expect(await screen.findByText('What Abebe holds now')).toBeInTheDocument();
  });

  it("is read-only for a Manager, who can't read the requests", async () => {
    permissions = ['reports.read', 'inventory.read'];
    const user = userEvent.setup();
    render(<PeoplePage onNavigate={vi.fn()} />);
    expect(await screen.findByRole('heading', { name: 'Who holds what' })).toBeInTheDocument();
    expect(api.getApprovals).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: /Open Abebe Kebede/ }));
    expect(screen.queryByRole('button', { name: /Issue to|Transfer|Return/ })).toBeNull();
  });
});
