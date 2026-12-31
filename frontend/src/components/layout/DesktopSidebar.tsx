import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { CircleHelp, ChevronDown, ChevronRight, ClipboardList, User, LogOut, Shield, Users } from 'lucide-react';
import { UserRole } from '../../types/asset-management';
import { useAuth } from '../../context/AuthContext';
import { SETTINGS_NAV, getSettingsGroups, getNavOperations, getNavSections, NavItem } from './navigation';
import { MoaLogo } from '../ui/MoaLogo';
import { APP_COMMIT, APP_VERSION } from '../../version';

interface DesktopSidebarProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  currentRole: UserRole;
  pendingApprovalsCount?: number;
  collapsed: boolean;
  onToggleCollapse: () => void;
}

const ROLE_TITLES: Partial<Record<UserRole, string>> = {
  [UserRole.SUPER_ADMIN]: 'Super Administrator',
  [UserRole.MANAGER]: 'Manager',
  [UserRole.EMPLOYEE]: 'Employee',
  [UserRole.DEPARTMENT_HEAD]: 'Directorate Head',
  [UserRole.CHIEF_DIRECTOR]: 'Chief Director',
  [UserRole.TEAM_LEADER]: 'Team Leader',
  [UserRole.DATA_ENCODER]: 'Data Encoder',
  [UserRole.SYSTEM_ADMIN]: 'System Administrator',
};

const getInitials = (name?: string): string => {
  if (!name) return 'MOA';
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return name.slice(0, 2).toUpperCase();
};

/** The current page is marked by its lighter pill alone, as in the tip reporting system */
const ActiveBar: React.FC<{ collapsed: boolean }> = () => null;

export const DesktopSidebar: React.FC<DesktopSidebarProps> = ({
  activeTab,
  setActiveTab,
  pendingApprovalsCount = 0,
  collapsed,
  onToggleCollapse,
}) => {
  const { user, role, logout, canAccessTab } = useAuth();
  const isSettingsActive = activeTab.startsWith('settings');
  // The Settings group stays as it was left between visits; storage can be unavailable
  const [settingsOpen, setSettingsOpenState] = useState<boolean>(() => {
    if (isSettingsActive) return true;
    try {
      return localStorage.getItem('moa_settings_open') === '1';
    } catch {
      return false;
    }
  });
  const setSettingsOpen = (next: boolean | ((open: boolean) => boolean)) => {
    setSettingsOpenState((open) => {
      const value = typeof next === 'function' ? next(open) : next;
      try {
        localStorage.setItem('moa_settings_open', value ? '1' : '0');
      } catch {
        // The choice just isn't remembered
      }
      return value;
    });
  };
  // A fast label beside the rail when it is collapsed (the browser's own tooltip is slow)
  const [tip, setTip] = useState<{ label: string; hint?: string; top: number; left: number } | null>(null);
  const showTip = (el: HTMLElement, label: string, hint?: string) => {
    if (!collapsed) return;
    const r = el.getBoundingClientRect();
    setTip({ label, hint, top: r.top + r.height / 2, left: r.right + 10 });
  };
  const hideTip = () => setTip(null);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);
  // Store operations: the store's operations typed in by hand (importing from IFMIS is the main way in). A group that
  // opens like Settings, closed until opened, and stays as it was left
  const OPERATION_PAGES: Record<string, string> = { receive: 'op-receive', dispose: 'op-dispose' };
  const isOperationActive = activeTab in OPERATION_PAGES;
  const [opsOpen, setOpsOpenState] = useState<boolean>(() => {
    if (isOperationActive) return true;
    try {
      return localStorage.getItem('moa_record_by_hand_open') === '1';
    } catch {
      return false;
    }
  });
  const setOpsOpen = (next: boolean | ((open: boolean) => boolean)) => {
    setOpsOpenState((open) => {
      const value = typeof next === 'function' ? next(open) : next;
      try {
        localStorage.setItem('moa_record_by_hand_open', value ? '1' : '0');
      } catch {
        // The choice just isn't remembered
      }
      return value;
    });
  };
  useEffect(() => {
    if (isOperationActive) setOpsOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOperationActive]);

  React.useEffect(() => {
    if (isSettingsActive) setSettingsOpen(true);
  }, [isSettingsActive]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(event.target as Node)) {
        setShowUserMenu(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowUserMenu(false);
      }
    };
    if (showUserMenu) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showUserMenu]);

  const sections = getNavSections(user?.allowedTabs);
  const operations = getNavOperations(user?.role === UserRole.SUPER_ADMIN ? undefined : user?.permissions ?? []);
  const settingsGroups = getSettingsGroups(user?.allowedTabs);

  const itemClass = (isActive: boolean) =>
    `group relative w-full flex items-center ${
      collapsed ? 'justify-center px-0 h-10' : 'gap-3 px-3 py-2.5'
    } rounded-[5px] text-[13px] transition-colors duration-150 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FCDD09]/60 ${
      isActive
        ? 'bg-nav-active border border-transparent text-white font-semibold'
        : 'text-nav-text hover:bg-nav-hover hover:text-white font-medium border border-transparent'
    }`;

  const iconClass = (isActive: boolean) =>
    `w-5 h-5 shrink-0 transition-colors ${
      isActive ? 'text-white' : 'text-nav-muted group-hover:text-white'
    }`;

  // Import from IFMIS stands out as the one green button: it is how vouchers usually come in
  const importClass = (isActive: boolean) =>
    `group relative w-full flex items-center ${
      collapsed ? 'justify-center px-0 h-10' : 'gap-3 px-3 py-2.5'
    } mb-2 rounded-[5px] text-[13px] font-bold transition-colors duration-150 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FCDD09]/60 text-white ${
      isActive ? 'bg-moa-green-hover' : 'bg-moa-green hover:bg-moa-green-hover'
    }`;

  const renderItem = (item: NavItem) => {
    const isActive = activeTab === item.id || (item.activeOn?.includes(activeTab) ?? false);
    const Icon = item.icon;
    const showCount = item.showsPendingCount && pendingApprovalsCount > 0;
    if (item.id === 'import') {
      return (
        <button
          key={item.id}
          onClick={() => setActiveTab(item.id)}
          className={importClass(isActive)}
          title={collapsed ? undefined : item.hint}
          aria-label={collapsed ? item.label : undefined}
          onMouseEnter={(e) => showTip(e.currentTarget, item.label, item.hint)}
          onMouseLeave={hideTip}
          onFocus={(e) => showTip(e.currentTarget, item.label, item.hint)}
          onBlur={hideTip}
          aria-current={isActive ? 'page' : undefined}
        >
          <Icon className="w-5 h-5 shrink-0" />
          {!collapsed && <span className="flex-1 text-left truncate">{item.label}</span>}
        </button>
      );
    }

    return (
      <button
        key={item.id}
        onClick={() => setActiveTab(item.id)}
        className={itemClass(isActive)}
        title={collapsed ? undefined : item.hint}
        aria-label={collapsed ? item.label : undefined}
        onMouseEnter={(e) => showTip(e.currentTarget, item.label, item.hint)}
        onMouseLeave={hideTip}
        onFocus={(e) => showTip(e.currentTarget, item.label, item.hint)}
        onBlur={hideTip}
        aria-current={isActive ? 'page' : undefined}
      >
        {isActive && <ActiveBar collapsed={collapsed} />}
        <Icon className={iconClass(isActive)} />
        {!collapsed && <span className="flex-1 text-left truncate">{item.label}</span>}
        {!collapsed && item.formTag && !showCount && (
          <span className="text-[10px] font-mono font-medium text-nav-muted">
            {item.formTag}
          </span>
        )}
        {showCount && (
          <span
            className={`${
              collapsed ? 'absolute top-1 right-1' : ''
            } size-5 min-w-[20px] h-5 rounded-full bg-white text-nav font-bold text-xs flex items-center justify-center shrink-0 leading-none`}
          >
            {pendingApprovalsCount}
          </span>
        )}
        {!collapsed && isActive && (
          <ChevronRight className="w-4 h-4 text-white/80 shrink-0" />
        )}
      </button>
    );
  };

  // Store operations: each opens the screen it starts on (Issue, Transfer and Return start from the person)
  const renderOperations = () => {
    if (operations.length === 0) return null;
    const label = 'Store operations';
    const hint = 'Type in a voucher yourself: receive, issue, transfer, return or dispose';
    return (
      <div key="record-by-hand" className="pt-1">
        <button
          type="button"
          onClick={() => {
            // On the collapsed rail the list needs room: open the menu out, with the operations showing
            if (collapsed) {
              onToggleCollapse();
              setOpsOpen(true);
            } else setOpsOpen((o) => !o);
          }}
          className={itemClass(isOperationActive && (collapsed || !opsOpen))}
          aria-label={collapsed ? label : undefined}
          aria-expanded={collapsed ? undefined : opsOpen}
          title={collapsed ? undefined : hint}
          onMouseEnter={(e) => showTip(e.currentTarget, label, hint)}
          onMouseLeave={hideTip}
          onFocus={(e) => showTip(e.currentTarget, label, hint)}
          onBlur={hideTip}
        >
          {isOperationActive && (collapsed || !opsOpen) && <ActiveBar collapsed={collapsed} />}
          <ClipboardList className={iconClass(isOperationActive)} />
          {!collapsed && (
            <>
              <span className="flex-1 text-left">{label}</span>
              <ChevronRight className={`w-4 h-4 shrink-0 text-nav-muted transition-transform ${opsOpen ? 'rotate-90 text-white' : ''}`} />
            </>
          )}
        </button>
        {!collapsed && opsOpen && (
          <div className="mt-1 ml-4 pl-2.5 border-l border-nav-rule space-y-0.5 pb-1">
            {operations.map((o) => {
              const isActive = OPERATION_PAGES[activeTab] === o.id;
              const OpIcon = o.icon;
              return (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => setActiveTab(o.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`group w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13px] transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FCDD09]/60 ${
                    isActive ? 'bg-nav-active text-white font-semibold' : 'text-nav-text hover:bg-nav-hover hover:text-white font-medium'
                  }`}
                >
                  <OpIcon className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-nav-muted group-hover:text-white'}`} />
                  <span className="flex-1 text-left truncate">{o.label}</span>
                  {o.formTag && <span className="text-[10px] font-mono font-medium text-nav-muted">{o.formTag}</span>}
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <aside
      className={`no-print hidden lg:flex flex-col border-r border-nav-rule text-white transition-all duration-300 select-none z-30 shrink-0 h-full overflow-hidden relative bg-nav ${
        collapsed ? 'w-14' : 'w-64'
      }`}
    >
      {/* Brand Header */}
      <div className={`h-[61px] px-3 border-b border-nav-rule flex items-center shrink-0 relative z-10 ${collapsed ? 'justify-center px-0' : ''}`}>
        <div className="flex items-center gap-2 min-w-0">
          <button
            onClick={collapsed ? onToggleCollapse : undefined}
            className={`w-9 h-9 flex items-center justify-center shrink-0 transition-transform ${
              collapsed ? 'hover:scale-110 cursor-pointer' : 'cursor-default'
            }`}
            title={collapsed ? 'Expand sidebar' : undefined}
            aria-label={collapsed ? 'Expand sidebar' : 'MoA ATS'}
          >
            <MoaLogo className="w-8 h-8" alt="MoA ATS" />
          </button>

          {!collapsed && (
            <div className="min-w-0" title={APP_COMMIT ? `v${APP_VERSION} (${APP_COMMIT})` : `v${APP_VERSION}`}>
              <span className="block font-bold text-sm text-white tracking-tight">
                MoA ATS
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto px-2 py-2.5 relative z-10 [scrollbar-color:var(--color-nav-active)_transparent]" aria-label="Main navigation">
        <div className="space-y-1">
          {sections.map((section) => (
            <div key={section.id} className="space-y-1">
              {!collapsed && section.id === 'insights' && (
                <div className="flex items-center gap-2 px-3 pt-2 pb-1 select-none">
                  <span className="text-[11px] font-medium text-nav-muted">{section.label}</span>
                  <div className="flex-1 border-t border-nav-rule" />
                </div>
              )}
              {section.items.map(renderItem)}
              {/* The store's operations, right after Inventory */}
              {section.id === 'operations' && renderOperations()}
            </div>
          ))}
          {!sections.some((x) => x.id === 'operations') && renderOperations()}
        </div>

        {settingsGroups.length > 0 && (
          <div className="mt-2">
            <div aria-hidden="true" className="mx-2 mb-2 border-t border-nav-rule" />

            <button
              onClick={() => (collapsed ? setActiveTab(settingsGroups[0].items[0].id) : setSettingsOpen((o) => !o))}
              className={itemClass(isSettingsActive && (collapsed || !settingsOpen))}
              aria-label={collapsed ? SETTINGS_NAV.label : undefined}
              onMouseEnter={(e) => showTip(e.currentTarget, SETTINGS_NAV.label)}
              onMouseLeave={hideTip}
              onFocus={(e) => showTip(e.currentTarget, SETTINGS_NAV.label)}
              onBlur={hideTip}
              aria-expanded={collapsed ? undefined : settingsOpen}
            >
              {isSettingsActive && (collapsed || !settingsOpen) && <ActiveBar collapsed={collapsed} />}
              <SETTINGS_NAV.icon className={iconClass(isSettingsActive)} />
              {!collapsed && (
                <>
                  <span className="flex-1 text-left">{SETTINGS_NAV.label}</span>
                  <ChevronRight
                    className={`w-4 h-4 shrink-0 text-nav-muted transition-transform ${settingsOpen ? 'rotate-90 text-white' : ''}`}
                  />
                </>
              )}
            </button>

            {!collapsed && settingsOpen && (
              <div className="mt-1 ml-4 pl-2.5 border-l border-nav-rule space-y-1.5 pb-1">
                {settingsGroups.map((group) => (
                  <div key={group.label}>
                    <p className="px-2 pt-1 pb-1 text-[11px] font-medium text-nav-muted">{group.label}</p>
                    <div className="space-y-0.5">
                      {group.items.map((sub) => {
                        const isActive = activeTab === sub.id;
                        const SubIcon = sub.icon;
                        return (
                          <button
                            key={sub.id}
                            onClick={() => setActiveTab(sub.id)}
                            aria-current={isActive ? 'page' : undefined}
                            className={`group w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13px] transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FCDD09]/60 ${
                              isActive
                                ? 'bg-nav-active text-white font-semibold'
                                : 'text-nav-text hover:bg-nav-hover hover:text-white font-medium'
                            }`}
                          >
                            <SubIcon
                              className={`w-4 h-4 shrink-0 ${
                                isActive ? 'text-white' : 'text-nav-muted group-hover:text-white'
                              }`}
                            />
                            <span className="truncate">{sub.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </nav>

      {/* Pinned Bottom User Profile Card */}
      {user && (
        <div className="px-2.5 pb-2.5 pt-1 relative shrink-0 z-10" ref={userMenuRef}>
          {/* Menu Trigger Button */}
          <button
            type="button"
            onClick={() => setShowUserMenu((v) => !v)}
            aria-haspopup="true"
            aria-expanded={showUserMenu}
            aria-label={`Account menu for ${user.fullNameEn || ROLE_TITLES[role] || role}`}
            title={collapsed ? `${user.fullNameEn || 'Account'} (${ROLE_TITLES[role] || role})` : undefined}
            className={`group w-full flex items-center ${
              collapsed ? 'justify-center p-2' : 'gap-3 p-2.5'
            } rounded-[5px] transition-colors duration-150 cursor-pointer select-none text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FCDD09]/60 ${
              showUserMenu
                ? 'bg-nav-active border border-transparent'
                : 'hover:bg-nav-hover border border-transparent'
            }`}
          >
            {/* Avatar Circle with Status Indicator */}
            <div className="relative shrink-0">
              <div className="size-9 rounded-full bg-nav-active text-white flex items-center justify-center font-semibold text-xs">
                {getInitials(user.fullNameEn || user.email)}
              </div>
              
            </div>

            {!collapsed && (
              <>
                <div className="min-w-0 flex-1 leading-tight">
                  <span className="block font-semibold text-xs text-white truncate">
                    {user.fullNameEn || ROLE_TITLES[role] || role}
                  </span>
                  <span className="block text-[11px] text-nav-muted truncate mt-0.5">
                    {ROLE_TITLES[role] || role}
                  </span>
                </div>
                <ChevronDown className="w-4 h-4 text-nav-muted group-hover:text-white shrink-0 transition-colors" />
              </>
            )}
          </button>

          {/* Upward-popping Account Dropdown Menu */}
          {showUserMenu && (
            <div
              role="menu"
              aria-label="User Account Menu"
              className={`absolute bottom-full mb-2 ${
                collapsed ? 'left-1 w-64' : 'left-2 right-2'
              } bg-nav border border-nav-rule rounded-[10px] z-50 overflow-hidden text-white animate-fadeIn`}
              style={{ boxShadow: '0 12px 32px rgba(0, 0, 0, 0.35)' }}
            >
              {/* Header Info */}
              <div className="p-3.5 border-b border-nav-rule flex items-center gap-3">
                <div className="relative shrink-0">
                  <div className="size-10 rounded-full bg-nav-active text-white flex items-center justify-center font-semibold text-xs">
                    {getInitials(user.fullNameEn || user.email)}
                  </div>
                  
                </div>
                <div className="min-w-0 flex-1 leading-tight">
                  <span className="block font-bold text-xs text-white truncate">
                    {user.fullNameEn || ROLE_TITLES[role] || role}
                  </span>
                  {user.email && (
                    <span className="block text-[10px] text-nav-muted font-mono truncate mt-0.5">
                      {user.email}
                    </span>
                  )}
                  <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-nav-active text-white border border-transparent">
                      <Shield className="w-2.5 h-2.5" />
                      {ROLE_TITLES[role] || role}
                    </span>
                    {user.payrollId && (
                      <span className="text-[10px] text-nav-muted font-mono">
                        ID: {user.payrollId}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Menu Actions */}
              <div className="p-1.5 space-y-0.5 text-xs">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setShowUserMenu(false);
                    setActiveTab('settings-profile');
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-left font-medium text-nav-text hover:text-white hover:bg-nav-hover rounded-[3px] transition-colors cursor-pointer"
                >
                  <User className="w-4 h-4 text-nav-muted shrink-0" />
                  <span>Profile</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setShowUserMenu(false);
                    setActiveTab('docs');
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-left font-medium text-nav-text hover:text-white hover:bg-nav-hover rounded-[3px] transition-colors cursor-pointer"
                >
                  <CircleHelp className="w-4 h-4 text-nav-muted shrink-0" />
                  <span>Help</span>
                </button>

                {Boolean(canAccessTab ? canAccessTab('settings-users') : user?.allowedTabs?.includes('settings-users')) && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowUserMenu(false);
                      setActiveTab('settings-users');
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-left font-medium text-nav-text hover:text-white hover:bg-nav-hover rounded-[3px] transition-colors cursor-pointer"
                  >
                    <Users className="w-4 h-4 text-nav-muted shrink-0" />
                    <span>Users & Permissions</span>
                  </button>
                )}
              </div>

              {/* Sign out */}
              <div className="p-1.5 border-t border-nav-rule">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setShowUserMenu(false);
                    logout();
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-left font-semibold text-rose-300 hover:text-rose-200 hover:bg-rose-500/15 rounded-[3px] transition-colors cursor-pointer"
                >
                  <LogOut className="w-4 h-4 text-rose-400 shrink-0" />
                  <span>Sign out</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {tip &&
        createPortal(
          <div
            role="tooltip"
            style={{ top: tip.top, left: tip.left }}
            className="pointer-events-none fixed z-[70] -translate-y-1/2 rounded-[3px] bg-slate-900 px-2.5 py-1.5 text-white shadow-lg animate-fadeIn"
          >
            <span className="block text-xs font-semibold">{tip.label}</span>
            {tip.hint && <span className="block text-[10px] text-slate-300">{tip.hint}</span>}
          </div>,
          document.body,
        )}
    </aside>
  );
};
