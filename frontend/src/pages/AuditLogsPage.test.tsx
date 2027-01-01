// @vitest-environment jsdom
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AuditLogsPage, actionLabel, activityKind } from './AuditLogsPage';
import { withRoleNames } from '../utils/roles';
import { api } from '../api/client';

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), warning: vi.fn() }));
vi.mock('../context/ToastContext', () => ({ useToast: () => toast }));
vi.mock('../api/client', () => ({ api: { getAuditLogs: vi.fn(), getItems: vi.fn(), getEmployees: vi.fn(), getApprovals: vi.fn() } }));

const entry = (id: string, action: string, userName: string, userRole: string, details: string, extra: object = {}) => ({
  id, action, userName, userRole, details, userId: 'u', entityType: 'ITEM', entityId: 'i', timestampGc: '2026-10-02 17:10:11', timestampEc: '2019-01-22 17:10:11', ...extra,
});
const logs = [
  entry('a1', 'APPROVE_STOCK_IN', 'Tigist Haile', 'DEPARTMENT_HEAD', 'STOCK_IN APPROVED by Tigist Haile (DEPARTMENT_HEAD) for item MOA-IT-2026-0079.', { ifmisSlipNumber: 'M19-0044' }),
  entry('a2', 'REJECT_STOCK_OUT', 'Mulugeta Bekele', 'TEAM_LEADER', 'STOCK_OUT REJECTED. Remarks: Wrong recipient'),
  entry('a3', 'REGISTER_STOCK_IN', 'Store Encoder', 'DATA_ENCODER', 'Registered Dell Latitude.', { ifmisSlipNumber: 'M19-0045' }),
  entry('a4', 'UPDATE_SYSTEM_SETTINGS', 'Admin Person', 'SYSTEM_ADMIN', 'Scanned slip attachment is now required.', {
    previousState: { slipAttachmentPolicy: 'OPTIONAL' },
    newState: { slipAttachmentPolicy: 'REQUIRED' },
  }),
];
const dataRows = () => screen.getAllByRole('row').filter((r) => within(r).queryAllByRole('cell').length === 6);

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.getAuditLogs).mockResolvedValue(logs as any);
});

describe('Audit log', () => {
  it('lists entries as a table with the date, person, action, slip number and description', async () => {
    render(<AuditLogsPage />);
    expect(await screen.findByRole('columnheader', { name: 'Date & time' })).toBeInTheDocument();
    for (const name of ['Who', 'Action', 'Slip no.', 'What happened']) expect(screen.getByRole('columnheader', { name })).toBeInTheDocument();
    expect(dataRows()).toHaveLength(4);

    const first = dataRows()[0];
    expect(first).toHaveTextContent('2019-01-22 17:10');
    expect(first).toHaveTextContent('2026-10-02 G.C.');
    expect(first).toHaveTextContent('Tigist Haile');
    // Roles and actions are written out, not shown as codes
    expect(first).toHaveTextContent('Department Head');
    expect(first).toHaveTextContent('Approve receipt');
    expect(first).toHaveTextContent('M19-0044');
    expect(first).not.toHaveTextContent('DEPARTMENT_HEAD');
    expect(first).not.toHaveTextContent('APPROVE_STOCK_IN');
  });

  it('opens a row to show what changed, and closes it again', async () => {
    const user = userEvent.setup();
    render(<AuditLogsPage />);
    await user.click(await screen.findByRole('button', { name: 'Show details of Update system settings by Admin Person' }));
    expect(screen.getByText('Changes (1 of 1 fields)')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Before' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'After' })).toBeInTheDocument();
    expect(screen.getByText('OPTIONAL')).toBeInTheDocument();
    expect(screen.getByText('REQUIRED')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Hide details of Update system settings by Admin Person' }));
    expect(screen.queryByText('OPTIONAL')).not.toBeInTheDocument();

    // An entry without recorded values still says who did what, when, and to which record
    await user.click(screen.getByRole('button', { name: 'Show details of Register receipt by Store Encoder' }));
    expect(screen.getByText('REGISTER_STOCK_IN')).toBeInTheDocument();
    expect(screen.getByText('Store Encoder · Data Encoder')).toBeInTheDocument();
    expect(screen.queryByText(/^Changes/)).not.toBeInTheDocument();
  });

  it('filters by kind of activity, and an approval of a stock-in counts as an approval', async () => {
    const user = userEvent.setup();
    render(<AuditLogsPage />);
    await screen.findByRole('columnheader', { name: 'Who' });
    // The kinds are in the filter pop-up, which shuts the page off while open: pick one, then close it
    const pick = async (kind: string) => {
      await user.click(screen.getByRole('button', { name: /^Filter audit logs/ }));
      await user.click(screen.getByRole('button', { name: kind }));
      await user.keyboard('{Escape}');
    };
    await pick('Approvals');
    expect(dataRows()).toHaveLength(1);
    expect(dataRows()[0]).toHaveTextContent('Approve receipt');
    await pick('Receiving (M19)');
    expect(dataRows()).toHaveLength(1);
    expect(dataRows()[0]).toHaveTextContent('Register receipt');
    await pick('Users & settings');
    expect(dataRows()[0]).toHaveTextContent('Update system settings');
    await pick('Rejections');
    expect(dataRows()[0]).toHaveTextContent('Reject issue');
  });

  it('searches by person, slip number or description, and says when nothing matches', async () => {
    const user = userEvent.setup();
    render(<AuditLogsPage />);
    const search = await screen.findByRole('textbox', { name: 'Search the audit log' });
    await user.type(search, 'mulugeta');
    expect(dataRows()).toHaveLength(1);
    await user.clear(search);
    await user.type(search, 'M19-0045');
    expect(dataRows()[0]).toHaveTextContent('Store Encoder');
    await user.clear(search);
    await user.type(search, 'zzzz');
    expect(screen.getByText('No entries match')).toBeInTheDocument();
  });

  it('classifies and labels actions', () => {
    expect(activityKind('ENDORSE_TRANSFER')).toBe('APPROVAL');
    expect(activityKind('REJECT_RETURN')).toBe('REJECTION');
    expect(activityKind('REGISTER_RETURN')).toBe('TRANSFER');
    expect(activityKind('GRANT_ACCESS')).toBe('ADMIN');
    expect(activityKind('REGISTER_STOCK_OUT')).toBe('STOCK_OUT');
    // A disposal request is its own kind, not receiving; its decisions stay approvals and rejections
    expect(activityKind('REGISTER_DISPOSAL')).toBe('DISPOSAL');
    expect(activityKind('EDIT_DISPOSAL')).toBe('DISPOSAL');
    expect(activityKind('APPROVE_DISPOSAL')).toBe('APPROVAL');
    expect(activityKind('REJECT_DISPOSAL')).toBe('REJECTION');
    expect(actionLabel('RESET_ROLE_PERMISSIONS')).toBe('Reset role permissions');
    expect(withRoleNames('Rejected by Abebe (TEAM_LEADER); permissions updated for role MANAGER. The MANAGER word alone stays.')).toBe(
      'Rejected by Abebe (Team Leader); permissions updated for role Manager. The MANAGER word alone stays.',
    );
  });
});

describe('Audit log: an opened entry', () => {
  it('names the record, and the request behind it as it stands now, with who rejected it and why', async () => {
    const user = userEvent.setup();
    vi.mocked(api.getItems).mockResolvedValue([{ id: 'i', itemCode: 'MOA-IT-2026-0079', name: 'Dell Latitude', status: 'PENDING_STOCK_IN' }] as any);
    vi.mocked(api.getEmployees).mockResolvedValue([] as any);
    vi.mocked(api.getApprovals).mockResolvedValue([
      {
        id: 'r1', transactionType: 'STOCK_IN', itemId: 'i', ifmisSlipNumber: 'M19-0044', status: 'REJECTED', currentStage: 1, createdAtGc: '2026-10-01',
        totalAmount: 85000, requestedBy: { fullNameEn: 'Store Encoder' }, returnedBy: { fullNameEn: 'Getnet Taye' }, returnedAtGc: '2026-10-21',
        returnRemarks: 'Price is entered as USD.', returnCount: 2,
      },
    ] as any);
    render(<AuditLogsPage />);
    await user.click(await screen.findByRole('button', { name: 'Show details of Approve receipt by Tigist Haile' }));
    expect(await screen.findByText('Request, as it stands now')).toBeInTheDocument();
    expect(screen.getByText('MOA-IT-2026-0079')).toBeInTheDocument();
    expect(screen.getByText(/now Receipt pending/)).toBeInTheDocument();
    expect(screen.getByText('Rejected · with the requester to correct or cancel')).toBeInTheDocument();
    expect(screen.getByText(/Getnet Taye · 21 Oct 2026 · 2 times/)).toBeInTheDocument();
    expect(screen.getByText('Price is entered as USD.')).toBeInTheDocument();
    expect(screen.getByText(/ETB 85,000/)).toBeInTheDocument();
    // Loaded once, not on every entry opened
    await user.click(screen.getByRole('button', { name: 'Show details of Reject issue by Mulugeta Bekele' }));
    expect(api.getApprovals).toHaveBeenCalledTimes(1);
  });

  it('still opens when the requests or records cannot be read by this role', async () => {
    const user = userEvent.setup();
    vi.mocked(api.getItems).mockRejectedValue(new Error('forbidden'));
    vi.mocked(api.getEmployees).mockRejectedValue(new Error('forbidden'));
    vi.mocked(api.getApprovals).mockRejectedValue(new Error('forbidden'));
    render(<AuditLogsPage />);
    await user.click(await screen.findByRole('button', { name: 'Show details of Approve receipt by Tigist Haile' }));
    expect(screen.getByText('APPROVE_STOCK_IN')).toBeInTheDocument();
    expect(await screen.findByText('i')).toBeInTheDocument();
    expect(screen.queryByText('Request, as it stands now')).not.toBeInTheDocument();
  });
});
