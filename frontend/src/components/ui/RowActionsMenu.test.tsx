import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Eye, Pencil, Printer } from 'lucide-react';
import { RowActionsMenu } from './RowActionsMenu';

const setup = (onView = vi.fn(), onEdit = vi.fn()) => {
  render(
    <RowActionsMenu
      label="MOA-IT-2026-0078"
      actions={[
        { label: 'View details', icon: Eye, onClick: onView },
        { label: 'Edit registration', icon: Pencil, onClick: onEdit, disabled: true, reason: 'The Team Leader has endorsed it.' },
        { label: 'Print Model 19', icon: Printer, hidden: true },
      ]}
    />,
  );
  return { onView, onEdit, user: userEvent.setup() };
};

describe('RowActionsMenu', () => {
  it('opens on click and shows only the visible actions', async () => {
    const { user } = setup();
    expect(screen.queryByRole('menu')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Actions for MOA-IT-2026-0078' }));
    expect(screen.getByRole('menuitem', { name: /View details/ })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: /Print Model 19/ })).toBeNull();
  });

  it('runs an action and closes', async () => {
    const { onView, user } = setup();
    await user.click(screen.getByRole('button', { name: /Actions for/ }));
    await user.click(screen.getByRole('menuitem', { name: /View details/ }));
    expect(onView).toHaveBeenCalledOnce();
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('shows a locked action with its reason and does not run it', async () => {
    const { onEdit, user } = setup();
    await user.click(screen.getByRole('button', { name: /Actions for/ }));
    const edit = screen.getByRole('menuitem', { name: /Edit registration/ });
    expect(edit).toHaveAttribute('aria-disabled', 'true');
    expect(edit.textContent).toContain('The Team Leader has endorsed it.');
    await user.click(edit);
    expect(onEdit).not.toHaveBeenCalled();
  });

  it('closes on Escape and puts focus back on the button', async () => {
    const { user } = setup();
    const trigger = screen.getByRole('button', { name: /Actions for/ });
    await user.click(trigger);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    await waitFor(() => expect(trigger).toHaveFocus());
  });
});
