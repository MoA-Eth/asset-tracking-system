import React from 'react';
import { MoreVertical, Lock, LucideIcon } from 'lucide-react';
import { Button, Header, Menu, MenuItem, MenuSection, MenuTrigger, Popover, Separator } from 'react-aria-components';

export interface RowAction {
  label: string;
  icon: LucideIcon;
  onClick?: () => void;
  /** Shown greyed out with a lock; `reason` explains why */
  disabled?: boolean;
  reason?: string;
  /** Hide the action entirely */
  hidden?: boolean;
}

interface RowActionsMenuProps {
  actions: RowAction[];
  /** Names the row for screen readers, e.g. the item code */
  label: string;
}

type Kind = 'work' | 'look' | 'danger';

/**
 * What an action is, from its label, so the menu can order and mark them without every caller saying so:
 * the steps of the work first, then looking and printing, with a destructive one set apart.
 */
const kindOf = (label: string): Kind => {
  if (/^(View|Print)\b/i.test(label)) return 'look';
  if (/^(Dispose|Delete|Remove|Cancel)\b/i.test(label)) return 'danger';
  return 'work';
};

const KINDS: Kind[] = ['work', 'look', 'danger'];

/**
 * "⋮" button that opens a row's actions (View, Edit, Print…), so tables don't need a wide Actions column.
 * Built on React Aria's menu, as the tip reporting system's menus are: arrow keys and typing move between the
 * actions, Escape closes it and puts focus back on the button, and it is drawn on top so a table can't clip it.
 */
export const RowActionsMenu: React.FC<RowActionsMenuProps> = ({ actions, label }) => {
  const visible = actions.filter((a) => !a.hidden);
  if (visible.length === 0) return null;
  // Stable: actions of the same kind keep the order the page gave them
  const groups = KINDS.map((kind) => visible.filter((a) => kindOf(a.label) === kind)).filter((g) => g.length > 0);

  return (
    <MenuTrigger>
      <Button
        aria-label={`Actions for ${label}`}
        className="inline-flex h-8 w-8 rounded-full items-center justify-center transition-colors cursor-pointer outline-none text-slate-600 data-[hovered]:bg-slate-100 data-[hovered]:text-slate-900 data-[pressed]:bg-slate-200 data-[focus-visible]:outline-2 data-[focus-visible]:outline-focus-ring"
      >
        <span title="Actions" className="inline-flex">
          <MoreVertical className="h-[18px] w-[18px]" strokeWidth={2.25} aria-hidden="true" />
        </span>
      </Button>
      <Popover
        placement="bottom end"
        offset={6}
        className="w-62 overflow-hidden rounded-[var(--radius-control)] border border-line bg-white text-left shadow-[0_8px_24px_rgba(25,33,43,0.16)] outline-none animate-fadeIn"
      >
        <Menu aria-label={`Actions for ${label}`} className="outline-none">
          {groups.map((group, gi) => (
            <React.Fragment key={gi}>
              {gi > 0 && <Separator className="my-1 border-t border-line-soft" />}
              <MenuSection className="pb-1">
                {gi === 0 && (
                  <Header className="border-b border-line-soft bg-surface-muted px-3 py-2 text-xs font-semibold text-ink-muted mb-1">
                    Actions · <span className="font-mono text-ink">{label}</span>
                  </Header>
                )}
                {group.map((a) => {
                  const Icon = a.disabled ? Lock : a.icon;
                  const danger = kindOf(a.label) === 'danger';
                  return (
                    <MenuItem
                      key={a.label}
                      id={a.label}
                      textValue={a.label}
                      isDisabled={a.disabled}
                      onAction={a.onClick}
                      className={`group mx-1 flex items-start gap-2.5 rounded-[var(--radius-control)] px-2 py-1.5 text-sm font-medium outline-none cursor-pointer data-[disabled]:cursor-not-allowed data-[disabled]:text-slate-400 ${
                        danger ? 'text-error data-[focused]:bg-[#f4cdc6]/50' : 'text-ink data-[focused]:bg-ghost-hover'
                      }`}
                    >
                      <span
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-control)] ${
                          a.disabled ? 'bg-slate-100 text-slate-400' : danger ? 'bg-[#f4cdc6]/60 text-error' : 'bg-surface-muted text-ink-muted group-data-[focused]:text-moa-green'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                      <span className="min-w-0 self-center" title={a.reason}>
                        <span className="block whitespace-nowrap leading-snug">{a.label}</span>
                        {a.disabled && a.reason && (
                          <span className="mt-0.5 block whitespace-normal text-xs font-normal leading-snug text-ink-muted">{a.reason}</span>
                        )}
                      </span>
                    </MenuItem>
                  );
                })}
              </MenuSection>
            </React.Fragment>
          ))}
        </Menu>
      </Popover>
    </MenuTrigger>
  );
};
