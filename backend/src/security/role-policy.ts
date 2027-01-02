import { UserRole } from '../types/asset-management';

export const PERMISSION_GROUPS = [
  { name: 'Store Operations', permissions: [
    { key: 'inventory.read', label: 'View inventory and asset details' },
    { key: 'stock-in.write', label: 'Register and correct stock-in' },
    { key: 'stock-out.write', label: 'Request and correct stock-out' },
    { key: 'transfers.write', label: 'Request transfers and returns' },
    { key: 'disposals.write', label: 'Request disposals' },
    { key: 'slips.upload', label: 'Upload IFMIS slips' },
  ] },
  { name: 'Approvals', permissions: [
    { key: 'approvals.read', label: 'See the status of requests' },
    { key: 'approvals.endorse', label: 'Endorse or reject Stage 1' },
    { key: 'approvals.authorize', label: 'Authorize or reject Stage 2' },
    { key: 'approvals.void', label: 'Void an approved request with reversal' },
  ] },
  { name: 'Reports & Audit', permissions: [
    { key: 'dashboard.read', label: 'View executive dashboard' },
    { key: 'reports.read', label: 'View operational reports' },
    { key: 'audit.read', label: 'View audit log' },
  ] },
  { name: 'My Assets', permissions: [
    { key: 'assets.own', label: 'View the assets assigned to me' },
  ] },
  { name: 'Administration', permissions: [
    { key: 'references.read', label: 'View employees, departments, and locations' },
    { key: 'employees.manage', label: 'Add, edit and deactivate employees' },
    { key: 'references.manage', label: 'Add, edit and deactivate stores and their locations' },
    { key: 'roles.read', label: 'View role permissions and membership' },
    { key: 'roles.assign', label: 'Assign user roles' },
  ] },
] as const;

export type Permission = typeof PERMISSION_GROUPS[number]['permissions'][number]['key'];

const referenceTabs = ['settings-employees', 'settings-stores', 'settings-organizations', 'settings-programs', 'settings-system'];
const readPermissions: Permission[] = ['inventory.read', 'references.read'];
// Roles that read the reference lists (for forms and filters) but don't open the Settings pages
const SETTINGS_HIDDEN_FOR: UserRole[] = [UserRole.MANAGER, UserRole.TEAM_LEADER, UserRole.DEPARTMENT_HEAD];

// Authoritative policy for API guards, the role directory, and session navigation.
export const ROLE_POLICY: Record<UserRole, {
  name: string; description: string; approvalResponsibility: string;
  permissions: Permission[]; allowedTabs: string[]; landingTab: string;
}> = {
  SUPER_ADMIN: {
    name: 'Super Administrator', description: 'Master access across all store operations, dual-stage approvals, executive dashboards, reports, audit log, and system administration.',
    approvalResponsibility: 'Full approval authority (Stage 1 & Stage 2)',
    permissions: PERMISSION_GROUPS.flatMap((g) => g.permissions.map((p) => p.key as Permission)),
    allowedTabs: ['dashboard', 'assets', 'approvals', 'reports', 'audit', ...referenceTabs, 'settings-users', 'settings-roles'],
    landingTab: 'dashboard',
  },
  SYSTEM_ADMIN: {
    name: 'System Administrator', description: 'Administers user access and platform governance.',
    approvalResponsibility: 'No approval authority',
    // Opens on the accounts dashboard (who can sign in, temporary passwords, access changes), not the executive one
    permissions: [...readPermissions, 'approvals.void', 'reports.read', 'audit.read', 'roles.read', 'roles.assign', 'employees.manage', 'references.manage'],
    allowedTabs: ['home', 'reports', 'audit', 'settings-users', 'settings-roles', ...referenceTabs], landingTab: 'home',
  },
  DATA_ENCODER: {
    name: 'Data Encoder', description: 'Records stock-in, requests stock-out, initiates transfers and returns, and requests disposals.',
    approvalResponsibility: 'Submits requests; cannot approve',
    permissions: [...readPermissions, 'stock-in.write', 'stock-out.write', 'transfers.write', 'disposals.write', 'slips.upload', 'approvals.read', 'reports.read'],
    // Opens on Store work: what they come to do is receive, issue, transfer, return or dispose
    allowedTabs: ['home', 'import', 'receive', 'dispose', 'assets', 'people', 'reports', 'settings-employees', 'settings-stores', 'settings-organizations', 'settings-programs'], landingTab: 'home',
  },
  TEAM_LEADER: {
    name: 'Team Leader', description: 'Reviews technical details before final authorization.',
    approvalResponsibility: 'Stage 1 — endorse or reject',
    permissions: [...readPermissions, 'approvals.read', 'approvals.endorse', 'reports.read', 'audit.read'],
    // No Settings menu: the reference lists are still read by the forms and filters
    allowedTabs: ['home', 'approvals', 'assets', 'reports', 'audit'], landingTab: 'home',
  },
  DEPARTMENT_HEAD: {
    name: 'Department Head', description: 'Authorizes endorsed requests and oversees directorate assets.',
    approvalResponsibility: 'Stage 2 — authorize or reject',
    permissions: [...readPermissions, 'approvals.read', 'approvals.authorize', 'approvals.void', 'reports.read', 'audit.read'],
    // No Settings menu: the reference lists are still read by the forms and filters
    allowedTabs: ['home', 'approvals', 'assets', 'reports', 'audit'], landingTab: 'home',
  },
  CHIEF_DIRECTOR: {
    name: 'Chief Director', description: 'Authorizes high-value asset transactions exceeding 10,000,000 ETB and oversees ministry asset portfolio.',
    approvalResponsibility: 'Stage 2 (High-Value > 10M ETB) — authorize or reject',
    permissions: [...readPermissions, 'approvals.read', 'approvals.authorize', 'approvals.void', 'dashboard.read', 'reports.read', 'audit.read'],
    allowedTabs: ['approvals', 'dashboard', 'assets', 'reports', 'audit', ...referenceTabs], landingTab: 'approvals',
  },
  MANAGER: {
    name: 'Manager', description: 'Monitors the asset portfolio through the executive dashboard and reports.',
    approvalResponsibility: 'No approval authority',
    permissions: [...readPermissions, 'dashboard.read', 'reports.read'],
    allowedTabs: ['dashboard', 'reports', 'people'], landingTab: 'dashboard',
  },
  EMPLOYEE: {
    name: 'Employee', description: 'Signs in to see the assets assigned to them. Sees nothing about anyone else.',
    approvalResponsibility: 'No approval authority',
    permissions: ['assets.own'],
    allowedTabs: ['my-assets'], landingTab: 'my-assets',
  },
};

export function isUserRole(value: unknown): value is UserRole {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(ROLE_POLICY, value);
}

// In-memory store for dynamic permission overrides with default fallback
const dynamicPermissions: Partial<Record<UserRole, Permission[]>> = {};

export const PROTECTED_ROLE_PERMISSIONS: Partial<Record<UserRole, Permission[]>> = {
  SUPER_ADMIN: PERMISSION_GROUPS.flatMap((g) => g.permissions.map((p) => p.key as Permission)),
  SYSTEM_ADMIN: ['roles.assign', 'roles.read', 'employees.manage', 'references.manage'],
};

/** Permissions for raising stock requests, and for deciding on them */
export const REQUEST_PERMISSIONS: Permission[] = ['stock-in.write', 'stock-out.write', 'transfers.write', 'disposals.write'];
export const DECISION_PERMISSIONS: Permission[] = ['approvals.endorse', 'approvals.authorize'];

/**
 * Segregation-of-duties rules that hold whatever the matrix says. Returns one message per broken rule.
 * - The System Administrator never operates the store or approves requests.
 * - A role that raises stock requests can't also endorse or authorize them.
 * - Assigning roles or managing employees can't be combined with store or approval work.
 */
export function segregationViolations(role: UserRole, permissions: readonly string[]): string[] {
  if (role === UserRole.SUPER_ADMIN) return [];
  const has = (p: Permission) => permissions.includes(p);
  const violations: string[] = [];
  if (role === UserRole.SYSTEM_ADMIN) {
    const operational = [...REQUEST_PERMISSIONS, 'slips.upload' as Permission, ...DECISION_PERMISSIONS].filter(has);
    if (operational.length > 0) {
      violations.push(`The System Administrator can't hold store or approval permissions (${operational.join(', ')}).`);
    }
  }
  if (REQUEST_PERMISSIONS.some(has) && DECISION_PERMISSIONS.some(has)) {
    violations.push(`${ROLE_POLICY[role]?.name ?? role} can't both raise stock requests and endorse or authorize them.`);
  }
  if (role !== UserRole.SYSTEM_ADMIN && has('roles.assign') && (REQUEST_PERMISSIONS.some(has) || DECISION_PERMISSIONS.some(has))) {
    violations.push(`${ROLE_POLICY[role]?.name ?? role} can't assign roles while also doing store or approval work.`);
  }
  // Whoever adds staff must not also issue items to them or approve the issue
  if (role !== UserRole.SYSTEM_ADMIN && has('employees.manage') && (REQUEST_PERMISSIONS.some(has) || DECISION_PERMISSIONS.some(has))) {
    violations.push(`${ROLE_POLICY[role]?.name ?? role} can't manage employees while also doing store or approval work.`);
  }
  return violations;
}

/** Replace the in-memory overrides with the sets saved in the database; unsafe saved sets are ignored */
export function loadSavedRolePermissions(rows: { role: string; permissions: string[] }[]): void {
  resetAllRolePermissions();
  const known = new Set<string>(PERMISSION_GROUPS.flatMap((g) => g.permissions.map((p) => p.key)));
  for (const row of rows) {
    if (!isUserRole(row.role)) continue;
    const permissions = row.permissions.filter((p) => known.has(p)) as Permission[];
    // Sets saved before a protected permission existed still get it
    for (const p of PROTECTED_ROLE_PERMISSIONS[row.role] ?? []) if (!permissions.includes(p)) permissions.push(p);
    const violations = segregationViolations(row.role, permissions);
    if (violations.length > 0) {
      console.warn(`Ignoring saved permissions for ${row.role}: ${violations.join(' ')}`);
      continue;
    }
    setRolePermissions(row.role, permissions);
  }
}

export function getEffectiveRolePermissions(role: UserRole): Permission[] {
  if (dynamicPermissions[role]) {
    return [...dynamicPermissions[role]!];
  }
  return [...(ROLE_POLICY[role]?.permissions ?? [])];
}

export function setRolePermissions(role: UserRole, permissions: Permission[]): void {
  dynamicPermissions[role] = [...permissions];
}

export function resetRolePermissions(role: UserRole): Permission[] {
  delete dynamicPermissions[role];
  return [...(ROLE_POLICY[role]?.permissions ?? [])];
}

export function resetAllRolePermissions(): void {
  for (const key of Object.keys(dynamicPermissions)) {
    delete dynamicPermissions[key as UserRole];
  }
}

export function hasPermission(role: unknown, permission: Permission): boolean {
  if (role === UserRole.SUPER_ADMIN) return true;
  return isUserRole(role) && getEffectiveRolePermissions(role).includes(permission);
}

export function computeAllowedTabs(role: UserRole, permissions: Permission[]): { allowedTabs: string[]; landingTab: string } {
  if (role === UserRole.SUPER_ADMIN) {
    return {
      allowedTabs: ['import', 'dashboard', 'store-operations', 'receive', 'dispose', 'assets', 'people', 'approvals', 'reports', 'audit', ...referenceTabs, 'settings-users', 'settings-roles', 'settings-api-keys'],
      landingTab: 'dashboard',
    };
  }
  const policy = ROLE_POLICY[role];
  if (!policy) return { allowedTabs: [], landingTab: '' };

  const tabs = new Set<string>();

  if (permissions.includes('assets.own')) tabs.add('my-assets');
  if (permissions.includes('dashboard.read')) tabs.add('dashboard');
  // Those who do the work (and don't see the executive dashboard) get their own: their queue, their requests,
  // or for whoever assigns roles, the accounts
  else if ([...DECISION_PERMISSIONS, ...REQUEST_PERMISSIONS, 'roles.assign' as Permission].some((p) => permissions.includes(p))) tabs.add('home');
  // One register for every asset: those who record store work act on it, approvers follow it read-only
  if (REQUEST_PERMISSIONS.some((p) => permissions.includes(p)) || permissions.includes('approvals.read')) {
    tabs.add('assets');
    // Choosing the person an issue, transfer or return is for: the register's records, from the person's side (not in the menu)
    tabs.add('people');
  }
  // Store operations: one page listing the operations this account may record by hand, each opening where it starts
  if (REQUEST_PERMISSIONS.some((p) => permissions.includes(p))) tabs.add('store-operations');
  // Receiving a Model 19 has its own screen
  if (permissions.includes('stock-in.write')) tabs.add('receive');
  // So does choosing what to dispose of
  if (permissions.includes('disposals.write')) tabs.add('dispose');
  // Import from IFMIS: vouchers read from IFMIS files and sent for approval, for whoever records store work
  if (['stock-in.write', 'stock-out.write', 'transfers.write'].some((p) => permissions.includes(p as Permission))) tabs.add('import');
  if (permissions.includes('approvals.endorse') || permissions.includes('approvals.authorize')) {
    tabs.add('approvals');
  }
  if (permissions.includes('reports.read')) {
    tabs.add('reports');
    // Who holds what: a report of the register by person, read-only for those who don't record store work
    if (permissions.includes('inventory.read')) tabs.add('people');
  }
  if (permissions.includes('audit.read')) tabs.add('audit');
  if (permissions.includes('roles.assign')) {
    tabs.add('settings-users');
    // Keys for other systems are access too: managed by whoever manages people's access
    tabs.add('settings-api-keys');
  }
  if (permissions.includes('roles.read')) tabs.add('settings-roles');
  if (permissions.includes('references.read')) {
    // Managers, Team Leaders and Department Heads don't get the Settings menu: approvers work from Approvals and
    // the register. The reference lists still load for their forms and filters. Granted the right to manage them,
    // they get the pages back
    const manages = permissions.includes('references.manage') || permissions.includes('employees.manage');
    if (!SETTINGS_HIDDEN_FOR.includes(role) || manages) {
      referenceTabs.forEach((t) => tabs.add(t));
    }
    // System-wide rules are not the Data Encoder's concern; the forms still read them
    if (role === UserRole.DATA_ENCODER) tabs.delete('settings-system');
  }

  const allowedTabs = Array.from(tabs);
  const landingTab = allowedTabs.includes(policy.landingTab)
    ? policy.landingTab
    : (allowedTabs[0] ?? '');

  return { allowedTabs, landingTab };
}

export function getRoleAccess(role: unknown) {
  if (!isUserRole(role)) {
    return {
      permissions: [],
      allowedTabs: [],
      landingTab: '',
    };
  }
  const permissions = getEffectiveRolePermissions(role);
  const { allowedTabs, landingTab } = computeAllowedTabs(role, permissions);
  return {
    permissions,
    allowedTabs,
    landingTab,
  };
}

