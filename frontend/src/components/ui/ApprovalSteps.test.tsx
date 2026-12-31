import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { approvalSteps, ApprovalVoucher } from './ApprovalSteps';

vi.mock('./SlipViewerModal', () => ({ useSlip: () => ({ status: 'ready', kind: 'image', objectUrl: 'blob:voucher' }) }));

const request = (extra: Record<string, unknown>) =>
  ({ id: 'r', transactionType: 'STOCK_OUT', status: 'PENDING', currentStage: 1, totalAmount: 5000, createdAtGc: '2026-12-29', requestedBy: { fullNameEn: 'Bikila Desta' }, ...extra }) as any;
const states = (a: any) => approvalSteps(a).map((s) => `${s.who}: ${s.state} (${s.tone})`);

describe('Approval steps', () => {
  it('waits for the Team Leader first', () => {
    expect(states(request({}))).toEqual([
      expect.stringMatching(/^Bikila Desta: Sent .*\(done\)$/),
      'Team Leader: Waiting (now)',
      'Department Head: Not started (later)',
    ]);
  });

  it('names who endorsed it, then waits for the Chief Director when the request needs them', () => {
    const s = states(request({ currentStage: 2, endorsedById: 'tl', endorsedBy: { fullNameEn: 'Tigist Alemu' }, requiredRole: 'CHIEF_DIRECTOR' }));
    expect(s[1]).toMatch(/^Team Leader: Endorsed by Tigist Alemu.*\(done\)$/);
    expect(s[2]).toBe('Chief Director: Waiting (now)');
  });

  it('shows the step it was sent back from', () => {
    const s = states(request({ status: 'REJECTED', returnedFromStage: 2, endorsedById: 'tl', returnedBy: { fullNameEn: 'Dawit Head' } }));
    expect(s[1]).toMatch(/Endorsed.*\(done\)/);
    expect(s[2]).toMatch(/^Department Head: Sent back by Dawit Head.*\(back\)$/);
  });

  it('is done at every step once approved', () => {
    expect(approvalSteps(request({ status: 'APPROVED', currentStage: 2, endorsedById: 'tl' })).every((s) => s.tone === 'done')).toBe(true);
  });
});

describe('The signed voucher in a review', () => {
  it('warns when none is attached', () => {
    render(<ApprovalVoucher approval={request({})} onOpen={vi.fn()} />);
    expect(screen.getByRole('note')).toHaveTextContent('No signed voucher attached');
  });

  it('shows it here on request, or opens it full size', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    render(<ApprovalVoucher approval={request({ ifmisSlipAttachmentUrl: '/api/uploads/slips/m22.png' })} onOpen={onOpen} />);
    expect(screen.queryByRole('img', { name: 'Signed voucher' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'View voucher' }));
    expect(screen.getByRole('img', { name: 'Signed voucher' })).toHaveAttribute('src', 'blob:voucher');
    await user.click(screen.getByRole('button', { name: 'Open the voucher full size' }));
    expect(onOpen).toHaveBeenCalledWith('/api/uploads/slips/m22.png');
  });
});
