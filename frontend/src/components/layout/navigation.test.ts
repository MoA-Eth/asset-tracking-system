import { describe, expect, it } from 'vitest';
import { getSettingsGroups, getMobileNavItems, getNavOperations, getNavSections, getValidTab } from './navigation';
import { getRoleAccess } from '../../../../backend/src/security/role-policy';

const allowed = (role: string) => getRoleAccess(role).allowedTabs;
const settings = (role: string) => getSettingsGroups(allowed(role)).flatMap(group => group.items.map(item => item.id));

describe('Navigation consumes the server policy', () => {
  it.each(['SYSTEM_ADMIN', 'DATA_ENCODER', 'TEAM_LEADER', 'DEPARTMENT_HEAD', 'MANAGER', 'EMPLOYEE'])('%s only sees permitted tabs on desktop and mobile', role => {
    const tabs = [...getNavSections(allowed(role)).flatMap(section => section.items), ...getMobileNavItems(allowed(role))];
    for (const tab of tabs) expect(allowed(role)).toContain(tab.id);
  });
  it('restricts Users and Roles to administrators while preserving other Settings access', () => {
    expect(settings('SYSTEM_ADMIN')).toContain('settings-roles');
    expect(settings('SYSTEM_ADMIN')).toContain('settings-users');
    for (const role of ['DATA_ENCODER', 'TEAM_LEADER', 'DEPARTMENT_HEAD']) {
      expect(settings(role)).not.toContain('settings-roles');
      expect(settings(role)).not.toContain('settings-users');
      expect(settings(role)).toContain('settings-employees');
      expect(getMobileNavItems(allowed(role)).find(item => item.label === 'Settings')?.id).toBe('settings-employees');
    }
  });
  it('keeps System Settings away from Data Encoders', () => {
    expect(settings('DATA_ENCODER')).not.toContain('settings-system');
    expect(settings('TEAM_LEADER')).toContain('settings-system');
  });
  it('has no settings for Managers and no navigation without access', () => {
    expect(settings('MANAGER')).toEqual([]);
    expect(getMobileNavItems()).toEqual([]);
  });
  it('sends the retired Receiving, Issuing and Transfers pages to Assets', () => {
    for (const tab of ['stock-in', 'stock-out', 'assign-asset', 'transfer-asset', 'return-asset']) {
      expect(getValidTab(getRoleAccess('DATA_ENCODER'), tab)).toBe('assets');
      expect(getValidTab(getRoleAccess('TEAM_LEADER'), tab)).toBe('assets');
    }
    // A Manager has no Assets page, so an old link lands on the dashboard
    expect(getValidTab(getRoleAccess('MANAGER'), 'stock-in')).toBe('dashboard');
  });
  it('gives an Employee one page, My assets, and nothing from the staff menus', () => {
    const access = getRoleAccess('EMPLOYEE');
    expect(getNavSections(access.allowedTabs).flatMap(section => section.items.map(item => item.id))).toEqual(['my-assets']);
    expect(getMobileNavItems(access.allowedTabs).map(item => item.id)).toEqual(['my-assets']);
    expect(settings('EMPLOYEE')).toEqual([]);
    // Any other tab an old link or a typed address asks for lands on My assets
    for (const tab of ['assets', 'dashboard', 'approvals', 'reports', 'audit', 'settings-users', 'settings-employees']) {
      expect(getValidTab(access, tab)).toBe('my-assets');
    }
    expect(getValidTab(access, 'my-assets')).toBe('my-assets');
  });
  it('keeps My assets away from every other role', () => {
    for (const role of ['SUPER_ADMIN', 'SYSTEM_ADMIN', 'DATA_ENCODER', 'TEAM_LEADER', 'DEPARTMENT_HEAD', 'MANAGER']) {
      expect(getValidTab(getRoleAccess(role), 'my-assets')).not.toBe('my-assets');
    }
  });
  it('opens Help, the user manual, for every role, without it being a page in the menus', () => {
    for (const role of ['SYSTEM_ADMIN', 'DATA_ENCODER', 'TEAM_LEADER', 'DEPARTMENT_HEAD', 'MANAGER', 'EMPLOYEE']) {
      const access = getRoleAccess(role);
      expect(getValidTab(access, 'docs')).toBe('docs');
      expect(getNavSections(access.allowedTabs).flatMap(section => section.items.map(item => item.id))).not.toContain('docs');
      expect(getMobileNavItems(access.allowedTabs).map(item => item.id)).not.toContain('docs');
    }
  });
  it('marks Settings active on its child pages', () => {
    expect(getMobileNavItems(allowed('SYSTEM_ADMIN')).find(item => item.label === 'Settings')?.matches('settings-roles')).toBe(true);
  });
});

describe('Home and New operation in the side menu', () => {
  it("offers the operations the account may record, and all for a Super Admin", () => {
    expect(getNavOperations(['store-work'], ['stock-out.write']).map((o) => o.id)).toEqual(['op-issue']);
    expect(getNavOperations(['store-work']).map((o) => o.id)).toEqual(['op-receive', 'op-issue', 'op-transfer', 'op-return', 'op-dispose']);
  });

  it('offers none to an account without Home (approvers)', () => {
    expect(getNavOperations(['approvals', 'assets'])).toEqual([]);
  });

  it('calls Store work Home and lists it first', () => {
    const items = getNavSections(['dashboard', 'store-work', 'assets']).flatMap((s) => s.items);
    expect(items.map((i) => [i.id, i.label])).toEqual([['store-work', 'Home'], ['dashboard', 'Dashboard'], ['assets', 'Assets']]);
  });

  it('lists no People page: a person is chosen within the operation, which shows as Store work', () => {
    const items = getMobileNavItems(['store-work', 'assets', 'people']);
    expect(items.map((i) => i.id)).toEqual(['store-work', 'assets']);
    expect(items[0].matches('people')).toBe(true);
  });
});
