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
  PackagePlus,
  PackageMinus,
  ArrowRightLeft,
  Undo2,
  Trash2,
  FileUp,
  ClipboardList,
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
  /** Other pages this entry is shown as current on (the dashboard, while an operation is under way) */
  activeOn?: string[];
}

/** An operation on the Store operations page: it opens the page the operation starts on, not a page of its own */
export interface NavOperation {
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

const NAV_OPERATIONS: NavOperation[] = STORE_OPS.map((o) => ({
  id: opTabId(o.op), label: o.label, icon: OP_ICONS[o.op], formTag: o.form, permission: o.permission,
}));

/** The operations Store operations offers: those the permissions given allow (all of them when none are given) */
export function getNavOperations(permissions?: readonly string[]): NavOperation[] {
  return NAV_OPERATIONS.filter((o) => !permissions || permissions.includes(o.permission));
}

export interface NavSection {
  id: string;
  label: string;
  items: NavItem[];
}

export const NAV_SECTIONS: NavSection[] = [
  {
    // The main way vouchers come in: read from IFMIS files; typing one by hand is under Store operations
    id: 'import',
    label: 'Import',
    items: [
      { id: 'import', label: 'Import from IFMIS', icon: FileUp, hint: 'Upload IFMIS vouchers (PDF, photo or Excel) and send them for approval' },
    ],
  },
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
      { id: 'assets', label: 'Inventory', icon: Box, hint: 'Scan a tag or search: who has an item, its condition and history' },
      // One page with the operations typed in by hand; current also while one of them is open
      { id: 'store-operations', label: 'Store operations', icon: ClipboardList, hint: 'Type in a voucher yourself: receive, issue, transfer, return or dispose', activeOn: ['receive', 'dispose'] },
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
  // Store work (later Home): its lists are on the dashboard, its operations under Store operations
  'store-work': 'home',
};

/** UI consumes the session policy returned by the API; no second role matrix. */
export function getValidTab(user: Pick<AuthUser, 'allowedTabs' | 'landingTab'> | null, requested?: string | null): string {
  const allowed = user?.allowedTabs ?? [];
  const candidate = requested ? RETIRED_TABS[requested] ?? requested : requested;
  // Profile and Help are accessible directly
  if (candidate === 'settings-profile' || candidate === 'docs') return candidate;
  if (candidate && allowed.includes(candidate)) return candidate;
  return user?.landingTab && allowed.includes(user.landingTab) ? user.landingTab : (allowed[0] ?? '');
}

/** The side menu for these pages */
export function getNavSections(allowedTabs: readonly string[] = []): NavSection[] {
  return NAV_SECTIONS.map((section) => ({ ...section,
    items: section.items.filter((item) => allowedTabs.includes(item.id)),
  })).filter((section) => section.items.length > 0);
}

export function getSettingsGroups(allowedTabs: readonly string[] = []): SettingsNavGroup[] {
  return SETTINGS_NAV.groups.map((group) => ({ ...group,
    items: group.items.filter((item) => allowedTabs.includes(item.id)),
  })).filter((group) => group.items.length > 0);
}

export function getMobileNavItems(allowedTabs: readonly string[] = []): { id: string; label: string; icon: LucideIcon; showsPendingCount?: boolean; matches: (tab: string) => boolean }[] {
  const main = getNavSections(allowedTabs).flatMap((section) => section.items.map((item) => ({
    id: item.id, label: item.label, icon: item.icon, showsPendingCount: item.showsPendingCount,
    matches: (tab: string) => tab === item.id || (item.activeOn?.includes(tab) ?? false),
  })));
  const firstSettings = getSettingsGroups(allowedTabs)[0]?.items[0];
  return firstSettings ? [...main, { id: firstSettings.id, label: 'Settings', icon: SETTINGS_NAV.icon,
    matches: (tab: string) => tab.startsWith('settings-'),
  }] : main;
}
