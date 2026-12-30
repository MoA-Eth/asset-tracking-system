import {
  LayoutDashboard,
  LayoutGrid,
  FileCheck2,
  Box,
  Boxes,
  PackageCheck,
  FileSpreadsheet,
  BarChart3,
  ShieldCheck,
  Settings,
  Users,
  Shield,
  UserCheck,
  Building2,
  Briefcase,
  MapPin,
  Warehouse,
  Sliders,
  KeyRound,
  LucideIcon,
  User,
  ClipboardList,
  PackagePlus,
  PackageMinus,
  ArrowRightLeft,
  Undo2,
  Trash2,
} from 'lucide-react';
import { STORE_OPS, StoreOp, opTabId } from '../../utils/store-action';
import { AuthUser } from '../../types/asset-management';

export interface NavItem {
  id: string;
  label: string;
  icon: LucideIcon;
  /** Short statutory form tag shown beside the label, e.g. "M19" */
  formTag?: string;
  /** Hover text with the full form name */
  hint?: string;
  showsPendingCount?: boolean;
  /** Entries listed under this one in the side menu (Store work's operations) */
  children?: NavChild[];
}

/** An operation under Store work: it opens the page the operation starts on, not a page of its own */
export interface NavChild {
  id: string;
  label: string;
  icon: LucideIcon;
  formTag?: string;
  permission: string;
}

const OP_ICONS: Record<StoreOp, LucideIcon> = {
  receive: PackagePlus,
  issue: PackageMinus,
  transfer: ArrowRightLeft,
  return: Undo2,
  dispose: Trash2,
};

const STORE_WORK_CHILDREN: NavChild[] = STORE_OPS.map((o) => ({
  id: opTabId(o.op), label: o.label, icon: OP_ICONS[o.op], formTag: o.form, permission: o.permission,
}));

export interface NavSection {
  id: string;
  label: string;
  items: NavItem[];
}

export const NAV_SECTIONS: NavSection[] = [
  {
    id: 'overview',
    label: 'Overview',
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutGrid },
      // The work dashboard of a Team Leader, Department Head or Data Encoder (they don't see the executive one)
      { id: 'home', label: 'Dashboard', icon: LayoutGrid },
    ],
  },
  {
    id: 'operations',
    label: 'Inventory',
    items: [
      { id: 'store-work', label: 'Store work', icon: ClipboardList, hint: 'Receive, issue, transfer, return or dispose', children: STORE_WORK_CHILDREN },
      { id: 'assets', label: 'Assets', icon: Box, hint: 'Every asset record: receive (Model 19), issue (Model 22), transfer or return (Model 21)' },
      { id: 'people', label: 'People', icon: Users, hint: 'Who holds what: issue to a person, or transfer or return what they hold' },
    ],
  },
  {
    id: 'review',
    label: 'Review',
    items: [
      { id: 'approvals', label: 'Approvals', icon: FileCheck2, showsPendingCount: true },
    ],
  },
  {
    id: 'insights',
    label: 'Reports',
    items: [
      { id: 'reports', label: 'Reports', icon: BarChart3 },
      { id: 'audit', label: 'Audit Log', icon: ShieldCheck },
    ],
  },
  {
    id: 'mine',
    label: 'My assets',
    items: [
      { id: 'my-assets', label: 'My assets', icon: PackageCheck, hint: 'The assets assigned to you' },
    ],
  },
];

export interface SettingsNavGroup {
  label: string;
  items: { id: string; label: string; icon: LucideIcon }[];
}

export const SETTINGS_NAV: { label: string; icon: LucideIcon; groups: SettingsNavGroup[] } = {
  label: 'Settings',
  icon: Settings,
  groups: [
    {
      label: 'Account',
      items: [
        { id: 'settings-profile', label: 'Profile', icon: User },
      ],
    },
    {
      label: 'People',
      items: [
        { id: 'settings-users', label: 'Users', icon: Users },
        { id: 'settings-roles', label: 'Roles', icon: Shield },
        { id: 'settings-employees', label: 'Employees', icon: UserCheck },
      ],
    },
    {
      label: 'Organization',
      items: [
        { id: 'settings-stores', label: 'Stores', icon: Warehouse },
        { id: 'settings-organizations', label: 'Organizations', icon: Building2 },
        { id: 'settings-programs', label: 'Programs & Projects', icon: Briefcase },
      ],
    },
    {
      label: 'System',
      items: [
        { id: 'settings-system', label: 'System Settings', icon: Sliders },
        { id: 'settings-api-keys', label: 'API keys', icon: KeyRound },
      ],
    },
  ],
};

/** Pages merged into Assets; saved tabs and old links still land there */
const RETIRED_TABS: Record<string, string> = {
  'stock-in': 'assets',
  'stock-out': 'assets',
  'assign-asset': 'assets',
  'transfer-asset': 'assets',
  'return-asset': 'assets',
};

/** UI consumes the session policy returned by the API; no second role matrix. */
export function getValidTab(user: Pick<AuthUser, 'allowedTabs' | 'landingTab'> | null, requested?: string | null): string {
  const allowed = user?.allowedTabs ?? [];
  const candidate = requested ? RETIRED_TABS[requested] ?? requested : requested;
  // Profile, Help, and temporary Duplicate Audit are accessible directly
  if (candidate === 'settings-profile' || candidate === 'docs' || candidate === 'duplicate-audit') return candidate;
  if (candidate && allowed.includes(candidate)) return candidate;
  return user?.landingTab && allowed.includes(user.landingTab) ? user.landingTab : (allowed[0] ?? '');
}

/**
 * The side menu for these pages. Store work's operations are listed for the permissions given (all of them when
 * none are given, as for a Super Admin).
 */
export function getNavSections(allowedTabs: readonly string[] = [], permissions?: readonly string[]): NavSection[] {
  return NAV_SECTIONS.map((section) => ({ ...section,
    items: section.items
      .filter((item) => allowedTabs.includes(item.id))
      .map((item) => (item.children ? { ...item, children: item.children.filter((c) => !permissions || permissions.includes(c.permission)) } : item)),
  })).filter((section) => section.items.length > 0);
}

export function getSettingsGroups(allowedTabs: readonly string[] = []): SettingsNavGroup[] {
  return SETTINGS_NAV.groups.map((group) => ({ ...group,
    items: group.items.filter((item) => allowedTabs.includes(item.id)),
  })).filter((group) => group.items.length > 0);
}

export function getMobileNavItems(allowedTabs: readonly string[] = []): { id: string; label: string; icon: LucideIcon; showsPendingCount?: boolean; matches: (tab: string) => boolean }[] {
  // Store work's operations are a menu of their own; on a phone the pages they open are in the bar already
  const main = getNavSections(allowedTabs).flatMap((section) => section.items.filter((item) => !item.children).map((item) => ({
    id: item.id, label: item.label, icon: item.icon, showsPendingCount: item.showsPendingCount,
    matches: (tab: string) => tab === item.id,
  })));
  const firstSettings = getSettingsGroups(allowedTabs)[0]?.items[0];
  return firstSettings ? [...main, { id: firstSettings.id, label: 'Settings', icon: SETTINGS_NAV.icon,
    matches: (tab: string) => tab.startsWith('settings-'),
  }] : main;
}
