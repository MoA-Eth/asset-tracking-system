import React, { useState, useEffect, useRef } from 'react';
import {
  Calendar,
  PanelLeftClose,
  PanelLeftOpen,
  Bell,
  BellRing,
  Volume2,
  VolumeX,
  Building2,
  Briefcase,
  UserCheck2,
  LogOut,
  Boxes,
  PackageCheck,
  CircleHelp,
  PackagePlus,
  PackageMinus,
  LayoutDashboard,
  FileCheck2,
  ShieldCheck,
  FileSpreadsheet,
  Settings,
  Sliders,
  KeyRound,
  Shield,
  UserCheck,
  MapPin,
  Warehouse,
  ArrowRightLeft,
  X,
  CheckCircle2,
  CheckCheck,
  Clock,
  Users,
  User,
  AlertTriangle,
  Ban,
  ClipboardList,
} from 'lucide-react';
import { getTodayGcAndEc } from '../../utils/eth-date';
import { UserRole, TransactionApproval, TransactionType, ApprovalStatus, Location } from '../../types/asset-management';
import { useAuth } from '../../context/AuthContext';
import { useNotifications } from '../../context/NotificationContext';
import { api } from '../../api/client';
import { GlobalSearch } from './GlobalSearch';
import { MoaLogo } from '../ui/MoaLogo';
import { approvalRows, needsChiefDirector, slipNames } from '../assets/slip-groups';

interface TopHeaderProps {
  activeTab: string;
  sidebarCollapsed: boolean;
  onToggleSidebar: () => void;
  currentRole?: UserRole;
  setCurrentRole?: (role: UserRole) => void;
  onNavigate: (tab: string) => void;
  selectedCenter: string;
  setSelectedCenter: (center: string) => void;
  pendingApprovalsCount?: number;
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

export const TopHeader: React.FC<TopHeaderProps> = ({
  activeTab,
  sidebarCollapsed,
  onToggleSidebar,
  onNavigate,
  selectedCenter,
  setSelectedCenter,
  pendingApprovalsCount = 0,
}) => {
  const { user, role, logout, canAccessTab } = useAuth();
  const [showAmDate, setShowAmDate] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const {
    notifications,
    unreadCount,
    loading: loadingNotifications,
    hasNewArrival,
    clearNewArrival,
    soundEnabled,
    toggleSound,
    desktopPermission,
    desktopEnabled,
    requestDesktopPermission,
    toggleDesktop,
    markAsRead,
    markAllAsRead,
    readIds,
  } = useNotifications();

  const [locations, setLocations] = useState<Location[]>([]);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!user?.permissions?.includes('references.read')) return;
    api.getLocations()
      .then((locs) => {
        if (locs && locs.length > 0) {
          setLocations(locs);
        }
      })
      .catch(() => { });
  }, []);

  const dateInfo = getTodayGcAndEc();
  const isManager = role === UserRole.MANAGER || role === UserRole.CHIEF_DIRECTOR;
  // A shared or system account ("Super Administrator", "Data Encoder") has no first name to greet
  const fullName = user?.fullNameEn?.trim() || '';
  const isRoleName = /\b(admin|administrator|system|encoder|manager|officer|director|leader|user|test|demo)\b/i.test(fullName);
  const firstName = !isRoleName && fullName ? fullName.split(/\s+/)[0] : '';
  const greeting = (() => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 17) return 'Good afternoon';
    return 'Good evening';
  })();

  const canEndorse = user?.permissions?.includes('approvals.endorse') ?? (role === UserRole.TEAM_LEADER);
  const canAuthorize = user?.permissions?.includes('approvals.authorize') ?? (role === UserRole.DEPARTMENT_HEAD || role === UserRole.CHIEF_DIRECTOR);
  const isApprover = canEndorse || canAuthorize;
  const isRequester = user?.permissions?.some((p) =>
    ['stock-in.write', 'stock-out.write', 'transfers.write', 'disposals.write'].includes(p)
  ) ?? (role === UserRole.DATA_ENCODER || role === UserRole.SUPER_ADMIN);
  // Notifications bell is visible for all users across the system (managers, approvers, encoders, admins)
  const showBell = true;

  const displayBadgeCount = notifications.length > 0 ? unreadCount : pendingApprovalsCount;

  // Click outside and escape key listener for dropdowns
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setShowNotifications(false);
      }
      if (userMenuRef.current && !userMenuRef.current.contains(event.target as Node)) {
        setShowUserMenu(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowNotifications(false);
        setShowUserMenu(false);
      }
    };

    if (showNotifications || showUserMenu) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showNotifications, showUserMenu]);

  const getPageInfo = () => {
    switch (activeTab) {
      case 'dashboard':
        return {
          title: 'Dashboard',
          am: 'የንብረትና የመጋዘን ክምችት',
          subtitle: 'Executive valuation, store inventory health & status distribution',
          icon: LayoutDashboard,
          iconColor: 'text-emerald-700',
        };
      case 'home':
        return {
          title: 'Operations Hub',
          am: 'የሥራ ማጠቃለያ',
          subtitle: 'Daily operational workflows, pending tasks & quick actions',
          icon: LayoutDashboard,
          iconColor: 'text-emerald-700',
        };
      case 'assets':
        return {
          title: 'Assets & Inventory Registry',
          am: 'ንብረቶች',
          subtitle: 'Fixed assets, consumable supplies & catalog item records',
          icon: Boxes,
          iconColor: 'text-emerald-700',
        };
      case 'store-work':
        return {
          title: 'Store work',
          am: '',
          subtitle: 'Receive, issue, transfer, return or dispose of items',
          icon: ClipboardList,
          iconColor: 'text-emerald-700',
        };
      case 'dispose':
        return {
          title: 'Dispose of items',
          am: '',
          subtitle: 'Choose items in store to write off, sell or donate',
          icon: ClipboardList,
          iconColor: 'text-emerald-700',
        };
      case 'receive':
        return {
          title: 'Receive goods',
          am: '',
          subtitle: 'Enter the Model 19 from IFMIS',
          icon: ClipboardList,
          iconColor: 'text-emerald-700',
        };
      case 'people':
        return {
          title: 'Who holds what',
          am: '',
          subtitle: 'Items and value held by each person',
          icon: Users,
          iconColor: 'text-emerald-700',
        };
      case 'docs':
        return {
          title: 'Help & Knowledge Base',
          am: 'የተጠቃሚ መመሪያ',
          subtitle: 'ATS standard operating guides, voucher rules & user documentation',
          icon: CircleHelp,
          iconColor: 'text-emerald-700',
        };
      case 'my-assets':
        return {
          title: 'My Custody Assets',
          am: 'የእኔ ንብረቶች',
          subtitle: 'Fixed assets and equipment currently assigned under your personal custody',
          icon: PackageCheck,
          iconColor: 'text-emerald-700',
        };
      case 'approvals':
        return {
          title: 'Voucher Approvals & Authorizations',
          am: 'የማረጋገጫና ፈቃድ መስጫ',
          subtitle: 'Endorsement & authorization queue for Model 19, 20, 21 & 22 slips',
          icon: FileCheck2,
          iconColor: 'text-emerald-700',
        };
      case 'audit':
        return {
          title: 'System Audit Trail',
          am: 'የኦዲት መዝገብ',
          subtitle: 'Security, compliance & immutable activity tracking log',
          icon: ShieldCheck,
          iconColor: 'text-emerald-700',
        };
      case 'reports':
        return {
          title: 'Reports & Analytics',
          am: 'የሪፖርት መዝገብ',
          subtitle: 'Official asset registers, store balance sheets & exportable summaries',
          icon: FileSpreadsheet,
          iconColor: 'text-emerald-700',
        };
      case 'settings-profile':
        return {
          title: 'User Account Profile',
          am: 'የተጠቃሚ መገለጫ',
          subtitle: 'Manage your credentials, contact information & preferences',
          icon: User,
          iconColor: 'text-emerald-700',
        };
      case 'settings-users':
        return {
          title: 'User Access & Accounts',
          am: 'ተጠቃሚዎች እና ፈቃዶች',
          subtitle: 'Employee sign-in accounts, password resets & role assignments',
          icon: Settings,
          iconColor: 'text-emerald-700',
        };
      case 'settings-roles':
        return {
          title: 'Roles & Permissions',
          am: 'ሚናዎች',
          subtitle: 'Access control matrices, segregation of duties & privilege policies',
          icon: Shield,
          iconColor: 'text-emerald-700',
        };
      case 'settings-employees':
        return {
          title: 'Staff & Personnel Directory',
          am: 'ሰራተኞች',
          subtitle: 'Ministry employee records, directorates & job designations',
          icon: UserCheck,
          iconColor: 'text-emerald-700',
        };
      case 'settings-stores':
        return {
          title: 'Stores & Warehouses',
          am: 'መጋዘኖች',
          subtitle: 'Central & regional warehouse locations and designated storekeepers',
          icon: Warehouse,
          iconColor: 'text-emerald-700',
        };
      case 'settings-organizations':
        return {
          title: 'External Partner Organizations',
          am: 'ድርጅቶች',
          subtitle: 'Inter-governmental agencies, donors & partner institutions',
          icon: Building2,
          iconColor: 'text-emerald-700',
        };
      case 'settings-programs':
        return {
          title: 'Programs & Development Projects',
          am: 'ፕሮግራሞች እና ፕሮጀክቶች',
          subtitle: 'Agricultural programs & donor-funded project registry',
          icon: Briefcase,
          iconColor: 'text-emerald-700',
        };
      case 'settings-system':
        return {
          title: 'System Configurations',
          am: 'የስርዓት ቅንብሮች',
          subtitle: 'Operational thresholds, voucher numbering sequences & global settings',
          icon: Sliders,
          iconColor: 'text-emerald-700',
        };
      case 'settings-api-keys':
        return {
          title: 'API Integration Keys',
          am: 'የኤፒአይ ቁልፎች',
          subtitle: 'External data integration credentials & sync tokens',
          icon: KeyRound,
          iconColor: 'text-emerald-700',
        };
      default:
        return {
          title: 'Fixed Asset Tracking',
          am: 'የግብርና ሚኒስቴር',
          subtitle: 'Fixed assets & store inventory portfolio management',
          icon: LayoutDashboard,
          iconColor: 'text-emerald-700',
        };
    }
  };

  const pageInfo = getPageInfo();
  const PageIcon = pageInfo.icon;

  return (
    <header className="no-print bg-white border-b border-slate-200/90 sticky top-0 z-20 px-3.5 sm:px-4 lg:px-3.5 py-2.5 flex items-center justify-between gap-3">
      {/* Left: Sidebar Toggle & Page Title */}
      <div className="flex items-center gap-3 min-w-0 md:shrink-0 flex-1 md:flex-none">
        <button
          onClick={onToggleSidebar}
          className="hidden lg:flex items-center justify-center p-2 shrink-0 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-[3px] transition cursor-pointer"
          title={sidebarCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
        >
          {sidebarCollapsed ? (
            <PanelLeftOpen className="w-5 h-5 text-emerald-800 shrink-0" />
          ) : (
            <PanelLeftClose className="w-5 h-5 shrink-0" />
          )}
        </button>

        {/* Vertical Separator line between minimizer and page title */}
        <div className="hidden lg:block w-px h-5 bg-slate-200 shrink-0" />

        {/* Mobile Mini Emblem */}
        <div className="lg:hidden flex items-center shrink-0">
          <MoaLogo className="w-8 h-8 drop-shadow-sm" alt="Ministry of Agriculture" />
        </div>

        <div className="flex flex-col min-w-0">
          <h1 className="text-base sm:text-lg font-extrabold text-slate-900 tracking-tight whitespace-nowrap truncate flex items-center gap-1.5">
            <span>{greeting}{firstName && <>, <span className="text-emerald-700">{firstName}</span></>}</span>
          </h1>
          <p className="text-[11px] text-slate-500 truncate hidden sm:block">
            {pageInfo.subtitle}
          </p>
        </div>
      </div>

      {/* Centre: search items and pages from anywhere (hidden on executive dashboard) */}
      {activeTab !== 'dashboard' && (
        <div className="hidden md:flex flex-1 justify-center min-w-0">
          <GlobalSearch onNavigate={onNavigate} />
        </div>
      )}

      {/* Right: today's date and notifications */}
      <div className="flex items-center gap-2.5 text-xs shrink-0">
        {/* A page's own controls (the dashboard's filters), placed here by the page */}
        <div id="page-header-actions" className="flex min-w-0 items-center gap-2" />
        {/* Today in the Ethiopian calendar, as the vouchers use it; click to switch to Gregorian. The dashboard
            uses this place for its filters. */}
        {activeTab !== 'dashboard' && (
          <button
            type="button"
            onClick={() => setShowAmDate((v) => !v)}
            title={showAmDate ? 'Showing the Gregorian date. Click for the Ethiopian calendar.' : 'Showing the Ethiopian calendar. Click for the Gregorian date.'}
            className="hidden xl:flex items-center gap-1.5 rounded-[3px] border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-medium text-slate-600 transition hover:border-emerald-300 hover:text-emerald-800 cursor-pointer"
          >
            <Calendar className="h-3.5 w-3.5 text-emerald-700" />
            <span className="tabular-nums">{showAmDate ? dateInfo.gc + ' G.C.' : dateInfo.ecFormattedEn || dateInfo.ec + ' E.C.'}</span>
          </button>
        )}

        {/* Store scope selector: hidden until pages filter by the selected store. Its options come from Settings → Stores. */}
        {/* <div className="hidden md:flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-slate-50 border border-slate-200">
          <Building2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
          <select
            value={selectedCenter}
            onChange={(e) => setSelectedCenter(e.target.value)}
            className="bg-transparent text-xs font-semibold text-slate-700 focus:outline-none cursor-pointer pr-1"
          >
            <option value="ALL">All Stores</option>
            {[...new Map(locations.map((loc) => [loc.storeId, loc.storeName])).entries()].map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </div> */}

        {/* Approvals & Activity Notifications Bell & Interactive Popover */}
        {showBell && (
          <div className="relative" ref={dropdownRef}>
            <button
              onClick={() => {
                setShowNotifications((prev) => {
                  const next = !prev;
                  if (next) clearNewArrival();
                  return next;
                });
              }}
              className={`relative p-2 rounded-[3px] transition cursor-pointer select-none ${showNotifications
                  ? 'bg-amber-100/70 text-slate-900 border border-amber-300 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800 hover:bg-slate-100'
                }`}
              title="Approvals & Activity Notifications"
              aria-label="Approvals & Activity Notifications"
            >
              <Bell className={`w-4 h-4 ${hasNewArrival ? 'text-amber-700 animate-bounce' : ''}`} />
              {displayBadgeCount > 0 && (
                <span
                  className={`absolute top-0.5 right-0.5 w-4 h-4 rounded-full font-extrabold text-[10px] flex items-center justify-center shadow-xs ${hasNewArrival
                      ? 'bg-red-600 text-white animate-pulse ring-2 ring-red-300'
                      : 'bg-amber-400 text-slate-950'
                    }`}
                >
                  {displayBadgeCount > 99 ? '99+' : displayBadgeCount}
                </span>
              )}
            </button>

            {/* Floating Notification Popover (Responsive mobile-friendly popover) */}
            {showNotifications && (
              <div className="fixed sm:absolute top-14 sm:top-full left-2 right-2 sm:left-auto sm:right-0 mt-0 sm:mt-2 sm:w-96 max-w-sm sm:max-w-none bg-white rounded-md border border-slate-200/90 shadow-2xl z-50 overflow-hidden animate-fadeIn text-slate-800">
                {/* Header */}
                <div className="px-4 py-3 bg-slate-50/80 border-b border-slate-200 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-sm text-slate-900">Notifications</span>
                    {unreadCount > 0 ? (
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200/80">
                        {unreadCount} unread
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-500">
                        All read
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {/* Sound Alert Toggle */}
                    <button
                      type="button"
                      onClick={toggleSound}
                      className={`p-1.5 rounded-[3px] transition cursor-pointer ${soundEnabled ? 'text-emerald-800 hover:bg-slate-200/60' : 'text-slate-400 hover:bg-slate-200/60'
                        }`}
                      title={soundEnabled ? 'Sound alerts on (click to mute)' : 'Sound alerts muted (click to unmute)'}
                      aria-label={soundEnabled ? 'Mute sound' : 'Unmute sound'}
                    >
                      {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                    </button>

                    {/* Desktop Push Alert Toggle / Request */}
                    {desktopPermission !== 'unsupported' && (
                      <button
                        type="button"
                        onClick={desktopPermission === 'granted' ? toggleDesktop : requestDesktopPermission}
                        className={`p-1.5 rounded-[3px] transition cursor-pointer ${desktopPermission === 'granted' && desktopEnabled
                            ? 'text-emerald-800 hover:bg-slate-200/60'
                            : 'text-slate-400 hover:bg-slate-200/60'
                          }`}
                        title={
                          desktopPermission === 'granted'
                            ? desktopEnabled
                              ? 'Desktop push notifications enabled (click to disable)'
                              : 'Desktop push notifications disabled (click to enable)'
                            : 'Click to enable desktop alerts'
                        }
                        aria-label="Desktop notifications"
                      >
                        <BellRing className="w-3.5 h-3.5" />
                      </button>
                    )}

                    {unreadCount > 0 && (
                      <button
                        onClick={markAllAsRead}
                        className="px-2 py-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-200/60 rounded-[3px] transition cursor-pointer flex items-center gap-1"
                        title="Mark all notifications as read"
                      >
                        <CheckCheck className="w-3.5 h-3.5 text-slate-500" />
                        <span className="hidden sm:inline">Mark read</span>
                      </button>
                    )}
                    <button
                      onClick={() => setShowNotifications(false)}
                      className="p-1 text-slate-400 hover:text-slate-600 rounded-[3px] hover:bg-slate-100 transition cursor-pointer"
                      title="Close"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Optional Desktop Alert Promo Banner when permission is default */}
                {desktopPermission === 'default' && (
                  <div className="bg-slate-50 px-4 py-2 border-b border-slate-200 flex items-center justify-between text-xs text-slate-700">
                    <div className="flex items-center gap-2">
                      <BellRing className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                      <span className="text-[11px]">Enable desktop alerts for new vouchers?</span>
                    </div>
                    <button
                      onClick={requestDesktopPermission}
                      className="px-2.5 py-1 bg-emerald-800 hover:bg-emerald-700 text-white rounded-[3px] text-[11px] font-medium cursor-pointer shrink-0 ml-2 shadow-2xs"
                    >
                      Enable
                    </button>
                  </div>
                )}

                {/* Notification Items List */}
                <div className="max-h-[380px] overflow-y-auto divide-y divide-slate-100">
                  {loadingNotifications ? (
                    <div className="py-12 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
                      <Clock className="w-4 h-4 animate-spin text-slate-400" />
                      Loading notifications...
                    </div>
                  ) : notifications.length === 0 ? (
                    <div className="py-12 px-6 text-center space-y-2">
                      <div className="w-12 h-12 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                        <Bell className="w-6 h-6 stroke-[1.5]" />
                      </div>
                      <h4 className="text-sm font-medium text-slate-800">Your notifications live here</h4>
                      <p className="text-xs text-slate-500 max-w-xs mx-auto">
                        No notifications right now.
                      </p>
                    </div>
                  ) : (
                    notifications.map((item) => {
                      const isStockIn = item.transactionType === TransactionType.STOCK_IN;
                      const isStockOut = item.transactionType === TransactionType.STOCK_OUT;
                      const stage = item.currentStage ?? 1;
                      const typeLabel = isStockIn
                        ? 'Receipt'
                        : isStockOut
                          ? 'Issue'
                          : item.transactionType === TransactionType.RETURN
                            ? 'Return'
                            : item.transactionType === TransactionType.DISPOSAL
                              ? 'Disposal'
                              : 'Transfer';
                      const stageText = stage === 1 ? 'Endorsement' : 'Authorization';
                      const isRead = readIds.includes(item.id);

                      const isApproved = item.status === ApprovalStatus.APPROVED;
                      const isRejected = item.status === ApprovalStatus.REJECTED;
                      const isVoided = item.status === ApprovalStatus.VOIDED;

                      let statusBadge = (
                        <span className="px-1.5 py-0.2 rounded text-[10px] font-medium bg-amber-50 text-amber-700 border border-amber-200">
                          Pending
                        </span>
                      );
                      let messageText = `${item.itemName} awaits ${stageText.toLowerCase()}`;
                      let iconEl = (
                        <div
                          className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${isStockIn
                              ? 'bg-emerald-50 text-emerald-600'
                              : isStockOut
                                ? 'bg-blue-50 text-blue-600'
                                : 'bg-purple-50 text-purple-600'
                            }`}
                        >
                          {isStockIn && <PackagePlus className="w-4 h-4" />}
                          {isStockOut && <PackageMinus className="w-4 h-4" />}
                          {!isStockIn && !isStockOut && <ArrowRightLeft className="w-4 h-4" />}
                        </div>
                      );

                      if (isApproved) {
                        messageText = `${item.itemName} approved by Department Head`;
                        statusBadge = (
                          <span className="px-1.5 py-0.2 rounded text-[10px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                            Approved
                          </span>
                        );
                        iconEl = (
                          <div className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 mt-0.5 bg-emerald-50 text-emerald-600">
                            <CheckCircle2 className="w-4 h-4" />
                          </div>
                        );
                      } else if (isRejected) {
                        const reason = item.returnRemarks || item.reviewRemarks || 'Returned for correction';
                        messageText = `${item.itemName} returned: "${reason}"`;
                        statusBadge = (
                          <span className="px-1.5 py-0.2 rounded text-[10px] font-medium bg-red-50 text-red-700 border border-red-200">
                            Rejected
                          </span>
                        );
                        iconEl = (
                          <div className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 mt-0.5 bg-red-50 text-red-600">
                            <AlertTriangle className="w-4 h-4" />
                          </div>
                        );
                      } else if (isVoided) {
                        const reason = item.voidDetails?.voidReason || 'Reversed';
                        messageText = `${item.itemName} voided: "${reason}"`;
                        statusBadge = (
                          <span className="px-1.5 py-0.2 rounded text-[10px] font-medium bg-slate-100 text-slate-700 border border-slate-200">
                            Voided
                          </span>
                        );
                        iconEl = (
                          <div className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 mt-0.5 bg-slate-100 text-slate-600">
                            <Ban className="w-4 h-4" />
                          </div>
                        );
                      }

                      return (
                        <div
                          key={item.id}
                          onClick={() => {
                            markAsRead(item.id);
                            setShowNotifications(false);
                            if (isApproved || isRejected || isVoided || !isApprover) {
                              window.dispatchEvent(new CustomEvent('moa_navigate_tab', { detail: 'assets' }));
                              onNavigate('assets');
                            } else {
                              window.dispatchEvent(new CustomEvent('moa_navigate_tab', { detail: 'approvals' }));
                              onNavigate('approvals');
                            }
                          }}
                          className={`px-4 py-3 transition cursor-pointer flex items-start gap-3 select-none ${isRead
                              ? 'bg-white opacity-75 hover:bg-slate-50'
                              : 'bg-emerald-50/25 hover:bg-emerald-50'
                            }`}
                        >
                          {iconEl}

                          <div className="flex-1 min-w-0 pr-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-semibold text-slate-900 text-xs">{typeLabel}</span>
                              {statusBadge}
                            </div>
                            <p className={`text-xs leading-snug line-clamp-2 mt-0.5 ${isRead ? 'text-slate-600 font-normal' : 'text-slate-900 font-medium'}`}>
                              {messageText}
                            </p>
                            <div className="flex items-center gap-1.5 mt-1 text-[11px] text-slate-400">
                              <span>Slip #{item.ifmisSlipNumber}</span>
                              <span>•</span>
                              <span>{item.ifmisSlipDateEc} E.C.</span>
                            </div>
                          </div>

                          <div className="shrink-0 flex items-center gap-1.5 self-center">
                            {!isRead ? (
                              <button
                                onClick={(e) => markAsRead(item.id, e)}
                                title="Mark as read"
                                className="p-1 rounded-full text-blue-600 hover:bg-blue-50 transition cursor-pointer"
                              >
                                <span className="block w-2.5 h-2.5 rounded-full bg-blue-600" />
                              </button>
                            ) : (
                              <span title="Marked as read" className="text-slate-300">
                                <CheckCheck className="w-3.5 h-3.5 text-slate-400" />
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* User Profile Avatar & Dropdown Menu (Mobile Only - on Desktop it lives at the bottom of the sidebar) */}
        {user && (
          <div className="relative lg:hidden" ref={userMenuRef}>
            <button
              type="button"
              onClick={() => setShowUserMenu((prev) => !prev)}
              aria-haspopup="true"
              aria-expanded={showUserMenu}
              aria-label={`Account menu for ${user.fullNameEn || ROLE_TITLES[role] || role}`}
              title={`Account menu (${user.fullNameEn || ROLE_TITLES[role] || role})`}
              className={`inline-flex size-8 items-center justify-center overflow-hidden rounded-full font-bold text-xs transition cursor-pointer select-none ${showUserMenu
                  ? 'ring-2 ring-emerald-600 bg-moa-green text-white shadow-xs'
                  : 'bg-moa-green hover:bg-moa-green-hover text-white hover:ring-2 hover:ring-emerald-600/40 shadow-2xs'
                }`}
            >
              <span>{getInitials(user.fullNameEn || user.email)}</span>
            </button>

            {/* Floating Account Dropdown */}
            {showUserMenu && (
              <div
                role="menu"
                aria-label="User Account Menu"
                className="absolute right-0 mt-2 w-64 bg-white rounded-md border border-slate-200/90 shadow-2xl z-50 overflow-hidden animate-fadeIn text-slate-800"
              >
                {/* Identity Header Card */}
                <div className="p-3.5 bg-slate-50/80 border-b border-slate-100 flex items-start gap-2.5">
                  <div className="size-9 rounded-full bg-emerald-700 text-white flex items-center justify-center font-bold text-xs shrink-0 ring-1 ring-emerald-600/30">
                    {getInitials(user.fullNameEn || user.email)}
                  </div>
                  <div className="min-w-0 flex-1 leading-tight">
                    <span className="block font-bold text-xs text-slate-900 truncate">
                      {user.fullNameEn || ROLE_TITLES[role] || role}
                    </span>
                    {user.email && (
                      <span className="block text-[11px] text-slate-500 font-mono truncate mt-0.5">
                        {user.email}
                      </span>
                    )}
                    <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200">
                        <Shield className="w-2.5 h-2.5 text-emerald-700" />
                        {ROLE_TITLES[role] || role}
                      </span>
                      {user.payrollId && (
                        <span className="text-[10px] text-slate-400 font-mono">
                          ID: {user.payrollId}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Menu Items */}
                <div className="p-1 space-y-0.5 text-xs">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowUserMenu(false);
                      onNavigate('settings-profile');
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-left font-medium text-slate-700 hover:bg-emerald-50 hover:text-emerald-900 focus:bg-emerald-50 focus:text-emerald-900 focus:outline-none rounded-[3px] transition cursor-pointer"
                  >
                    <User className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span>Profile</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowUserMenu(false);
                      onNavigate('docs');
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-left font-medium text-slate-700 hover:bg-emerald-50 hover:text-emerald-900 focus:bg-emerald-50 focus:text-emerald-900 focus:outline-none rounded-[3px] transition cursor-pointer"
                  >
                    <CircleHelp className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span>Help</span>
                  </button>

                  {Boolean(canAccessTab ? canAccessTab('settings-users') : user?.allowedTabs?.includes('settings-users')) && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setShowUserMenu(false);
                        onNavigate('settings-users');
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-left font-medium text-slate-700 hover:bg-emerald-50 hover:text-emerald-900 focus:bg-emerald-50 focus:text-emerald-900 focus:outline-none rounded-[3px] transition cursor-pointer"
                    >
                      <Users className="w-4 h-4 text-emerald-700 shrink-0" />
                      <span>Users</span>
                    </button>
                  )}
                </div>

                {/* Sign out */}
                <div className="p-1 border-t border-slate-100">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowUserMenu(false);
                      logout();
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-left font-semibold text-rose-700 hover:bg-rose-50 rounded-[3px] transition cursor-pointer"
                  >
                    <LogOut className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>Sign out</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </header>
  );
};

