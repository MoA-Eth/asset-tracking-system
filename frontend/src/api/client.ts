import {
  ApiResponse,
  AssetCategory,
  ItemStatus,
  ItemWithRelations,
  TransactionApproval,
  MyAsset,
  ApprovalStatus,
  AuditLogEntry,
  Department,
  Employee,
  EmployeeInput,
  LocationInput,
  Store,
  StoreInput,
  Organization,
  OrganizationInput,
  Program,
  ProgramInput,
  EmployeeImportResult,
  Location,
  CreateStockInRequest,
  UpdateStockInRequest,
  CreateStockOutRequest,
  UpdateStockOutRequest,
  CreateDisposalRequest,
  UpdateDisposalRequest,
  UpdateTransferRequest,
  UpdateReturnRequest,
  CreateReturnRequest,
  CreateTransferRequest,
  ApprovalActionRequest,
  LoginRequest,
  AuthResponse,
  AuthUser,
  UserRole,
  RoleDirectory,
  ApiKey,
} from '../types/asset-management';
import { broadcastApprovalsUpdated } from '../utils/realtime-sync';

const BASE_URL = '/api';
// Generous enough for a 10 MB slip upload on a slow connection
const REQUEST_TIMEOUT_MS = 30000;

/** HTTP status of a failed ATS request, or undefined when the server could not be reached */
export const getErrorStatus = (err: unknown): number | undefined => {
  // Read the field rather than using instanceof: Vite can load this module twice in development
  const status = (err as { status?: unknown } | null)?.status;
  return typeof status === 'number' ? status : undefined;
};

async function request<T>(endpoint: string, options?: RequestInit): Promise<T> {
  const url = `${BASE_URL}${endpoint}`;
  const token = localStorage.getItem('moa_token');

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options?.headers as Record<string, string>),
  };

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const signal = options?.signal || controller.signal;

  try {
    let response: Response;
    try {
      response = await fetch(url, { ...options, headers, signal });
    } catch (error) {
      if (options?.signal?.aborted) throw error;
      throw new Error(
        controller.signal.aborted
          ? 'The ATS server took too long to respond. Check your connection and try again.'
          : 'Cannot reach the ATS server. Check your connection and that the app is running.'
      );
    }

    if (!response.ok) {
      if (token === localStorage.getItem('moa_token')) {
        if (response.status === 401 && endpoint !== '/auth/login' && endpoint !== '/auth/reset-password' && endpoint !== '/auth/sso/exchange') window.dispatchEvent(new Event('moa_session_expired'));
        if (response.status === 403) window.dispatchEvent(new Event('moa_access_changed'));
      }
      let errorMsg = `ATS server returned HTTP ${response.status}.`;
      let errorDetails: unknown;
      try {
        const errorJson = await response.json();
        errorMsg = errorJson.message || errorJson.error?.message || errorMsg;
        errorDetails = errorJson.details ?? undefined;
      } catch {
        // A disconnected development proxy or gateway may return non-JSON errors
      }
      const error = new Error(errorMsg) as any;
      error.status = response.status;
      error.details = errorDetails;
      throw error;
    }

    let json: ApiResponse<T>;
    try {
      json = await response.json();
    } catch {
      throw new Error('The ATS server returned an invalid response. Check that you opened the correct app address.');
    }

    const method = (options?.method || 'GET').toUpperCase();
    if (
      method !== 'GET' &&
      !endpoint.startsWith('/auth/') &&
      !endpoint.startsWith('/uploads/')
    ) {
      broadcastApprovalsUpdated({ endpoint, method });
    }

    return json.data;
  } finally {
    window.clearTimeout(timeout);
  }
}

export const api = {
  getRoles: () => request<RoleDirectory>('/roles'),
  updateRolePermissions: (role: UserRole, permissions: string[]) =>
    request<RoleDirectory>(`/roles/${role}/permissions`, {
      method: 'PUT',
      body: JSON.stringify({ permissions }),
    }),
  resetRolePermissions: (role: UserRole) =>
    request<RoleDirectory>(`/roles/${role}/permissions/reset`, {
      method: 'POST',
    }),
  // Authentication
  login: (payload: LoginRequest) => {
    return request<AuthResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getMe: () => {
    return request<AuthUser>('/auth/me');
  },

  /** Which ways of signing in the server offers: through Keycloak (the MoA account), with a password, or both */
  getSignInOptions: () => request<{ sso: boolean; password: boolean }>('/auth/options'),

  /** Swaps the one-time ticket Keycloak's sign-in brings back for a session */
  ssoExchange: (ticket: string) =>
    request<AuthResponse & { logoutUrl: string | null }>('/auth/sso/exchange', {
      method: 'POST',
      body: JSON.stringify({ ticket }),
    }),

  /** Public self-service password reset or change from login screen */
  resetOrChangePassword: (data: {
    usernameOrEmail?: string;
    currentPassword?: string;
    payrollId?: string;
    email?: string;
    newPassword: string;
  }) => {
    return request<{ message: string; username: string }>('/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  /** Replace your own password (also clears a temporary one). Other sessions end; this one carries on with a new token */
  changePassword: async (currentPassword: string | undefined, newPassword: string): Promise<void> => {
    const res = await request<{ token?: string } | null>('/auth/change-password', { method: 'POST', body: JSON.stringify({ currentPassword, newPassword }) });
    if (res?.token) localStorage.setItem('moa_token', res.token);
  },

  // Executive Dashboard
  /** The dashboard's figures, for one store, category and/or item type when given */
  getExecutiveDashboard: (filter: { storeId?: string; category?: string; itemType?: string; from?: string; to?: string } = {}) => {
    const query = new URLSearchParams(Object.entries(filter).filter(([, v]) => !!v) as [string, string][]).toString();
    return request<any>(`/items/dashboard/executive${query ? `?${query}` : ''}`);
  },

  // Items Inventory
  getItems: (params?: {
    status?: ItemStatus;
    category?: AssetCategory;
    departmentId?: string;
    locationId?: string;
    search?: string;
  }) => {
    const q = new URLSearchParams();
    if (params?.status) q.append('status', params.status);
    if (params?.category) q.append('category', params.category);
    if (params?.departmentId) q.append('departmentId', params.departmentId);
    if (params?.locationId) q.append('locationId', params.locationId);
    if (params?.search) q.append('search', params.search);
    const queryString = q.toString();
    return request<ItemWithRelations[]>(`/items${queryString ? `?${queryString}` : ''}`);
  },

  getItemById: (id: string) => {
    return request<ItemWithRelations>(`/items/${encodeURIComponent(id)}`);
  },

  // Workflows
  // System-wide rules; anyone signed in reads them, the System Administrator changes them
  getSystemSettings: () => request<{ slipAttachmentPolicy: 'REQUIRED' | 'OPTIONAL'; showScannedSlipField?: boolean }>('/settings'),
  updateSystemSettings: (settings: { slipAttachmentPolicy?: 'REQUIRED' | 'OPTIONAL'; showScannedSlipField?: boolean }) =>
    request<{ slipAttachmentPolicy: 'REQUIRED' | 'OPTIONAL'; showScannedSlipField: boolean }>('/settings', { method: 'PUT', body: JSON.stringify(settings) }),

  // Uploads a scanned IFMIS slip; the returned url is saved as ifmisSlipAttachmentUrl
  uploadSlip: (file: File) => {
    return request<{ url: string; fileName: string; contentType: string; size: number }>('/uploads/slips', {
      method: 'POST',
      headers: {
        'Content-Type': file.type,
        'X-File-Name': encodeURIComponent(file.name),
      },
      body: file,
    });
  },

  // Allowed only while the item waits for Stage 1 endorsement
  updateStockIn: (itemId: string, payload: UpdateStockInRequest) => {
    return request<{ item: ItemWithRelations }>(`/items/${encodeURIComponent(itemId)}/stock-in`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  /** Records a fixed asset's IFMIS tag number; an empty tag removes it */
  setIfmisTag: (itemId: string, tag: string) => {
    return request<{ item: ItemWithRelations }>(`/items/${encodeURIComponent(itemId)}/ifmis-tag`, {
      method: 'PATCH',
      body: JSON.stringify({ tag }),
    });
  },

  updateTransfer: (approvalId: string, payload: UpdateTransferRequest) => {
    return request<{ approval: TransactionApproval }>(`/items/transfer/${encodeURIComponent(approvalId)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  updateReturn: (approvalId: string, payload: UpdateReturnRequest) => {
    return request<{ approval: TransactionApproval }>(`/items/return-to-store/${encodeURIComponent(approvalId)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  
  /** Discard a draft item (creator or admin) */
  deleteDraftItem: (id: string) => {
    return request<{ success: boolean; message: string }>(`/items/draft/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  /** Discard an entire draft voucher (creator or admin) */
  deleteDraftSlip: (slipNumber: string) => {
    return request<{ success: boolean; message: string; count: number }>(`/items/draft-slip/${encodeURIComponent(slipNumber)}`, {
      method: 'DELETE',
    });
  },

  /** Super Admin only: permanently delete an asset record */
  deleteItem: (id: string) => {
    return request<{ success: boolean; message: string }>(`/items/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  /** Pre-flight check whether a serial number is already registered */
  checkSerial: (serial: string, exceptItemId?: string) => {
    const q = new URLSearchParams({ serial });
    if (exceptItemId) q.set('exceptItemId', exceptItemId);
    return request<{
      available: boolean;
      conflict?: {
        id: string;
        itemCode: string;
        name: string;
        status: string;
        ifmisSlipNumber: string;
      };
    }>(`/items/check-serial?${q.toString()}`);
  },

  /** Pre-flight check whether a Model 19 slip already exists and what items are on it */
  /** Which IFMIS vouchers are already in ATS, by form ("Model 19", "Model 22", "Model 21") and number */
  checkIfmisVouchers: (vouchers: { form: string; number: string }[]) =>
    request<{ form: string; number: string; exists: boolean; status?: string }[]>('/items/ifmis/check', {
      method: 'POST',
      body: JSON.stringify({ vouchers }),
    }),

  /** The last number ATS holds for each IFMIS form, the numbers missing below it, and the latest voucher recorded */
  getIfmisSeries: () =>
    request<{
      series: { form: string; last: string | null; missing: string[]; missingCount: number }[];
      latest: { form: string; number: string; dateGc: string; dateEc: string } | null;
    }>('/items/ifmis/series'),

  checkSlip: (slip: string) => {
    const q = new URLSearchParams({ slip });
    return request<{
      exists: boolean;
      slipNumber?: string;
      count: number;
      items: Array<{
        id: string;
        itemCode: string;
        name: string;
        status: string;
        unitCostETB?: number;
        ifmisItemCode?: string;
        storeName?: string;
      }>;
    }>(`/items/check-slip?${q.toString()}`);
  },

  /** Pre-flight check whether an IFMIS tag number or asset code is already in use */
  checkTag: (tag: string, exceptItemId?: string) => {
    const q = new URLSearchParams({ tag });
    if (exceptItemId) q.set('exceptItemId', exceptItemId);
    return request<{
      available: boolean;
      conflict?: {
        id: string;
        itemCode: string;
        name: string;
        tag: string;
        status: string;
      };
    }>(`/items/check-tag?${q.toString()}`);
  },

  /** Pre-flight check whether a Purchase Order (PO) has prior Model 19 receipts recorded */
  checkPo: (po: string) => {
    const q = new URLSearchParams({ po });
    return request<{
      exists: boolean;
      poNumber?: string;
      receiptCount: number;
      totalItems: number;
      slips: Array<{
        slipNumber: string;
        itemCount: number;
        storeName?: string;
        sampleItems: string[];
      }>;
    }>(`/items/check-po?${q.toString()}`);
  },

  /** Pre-flight check for existing items with identical or similar descriptions in inventory */
  checkDescription: (name: string, storeLocationId?: string) => {
    const q = new URLSearchParams({ name });
    if (storeLocationId) q.set('storeLocationId', storeLocationId);
    return request<{
      count: number;
      matches: Array<{
        id: string;
        itemCode: string;
        name: string;
        status: string;
        unitCostETB?: number;
        ifmisSlipNumber?: string;
        storeName?: string;
      }>;
    }>(`/items/check-description?${q.toString()}`);
  },

  /** Pre-flight batch duplicate detection for Excel/Model 19 bulk imports */
  checkImportDuplicates: (items: Array<{ row: number; name: string; ifmisItemCode?: string; unitCostETB: number; storeLocationId?: string; model19No?: string }>) => {
    return request<{
      conflicts: Array<{
        row: number;
        itemName: string;
        ifmisItemCode?: string;
        unitCostETB: number;
        matchType: 'DISPOSED' | 'AVAILABLE' | 'VOUCHER_EXISTS';
        existingItemCode: string;
        existingItemName: string;
        existingIfmisCode?: string;
        existingStatus: string;
        storeName?: string;
        disposedDate?: string;
        action: 'AUTO_EXCLUDED' | 'PROMPT_USER';
        message: string;
      }>;
      totalDetected: number;
      disposedCount: number;
      availableCount: number;
      voucherCollisionCount?: number;
    }>('/items/check-import-duplicates', {
      method: 'POST',
      body: JSON.stringify({ items }),
    });
  },

  /** Super Admin only: permanently delete an entire Model 19 / count slip and all its items */
  deleteSlip: (slipNumber: string) => {
    return request<{ success: boolean; message: string; count: number }>(`/items/slip/${encodeURIComponent(slipNumber)}`, {
      method: 'DELETE',
    });
  },

  updateStockOut: (approvalId: string, payload: UpdateStockOutRequest) => {
    return request<{ approval: TransactionApproval }>(`/items/stock-out/${encodeURIComponent(approvalId)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  registerStockIn: (payload: CreateStockInRequest) => {
    return request<{ item: ItemWithRelations; items?: ItemWithRelations[]; approval?: TransactionApproval }>(
      '/items/stock-in',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  registerStockOut: (payload: CreateStockOutRequest) => {
    return request<TransactionApproval>('/items/stock-out', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  registerDisposal: (payload: CreateDisposalRequest) => {
    return request<TransactionApproval>('/items/disposal', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateDisposal: (approvalId: string, payload: UpdateDisposalRequest) => {
    return request<{ approval: TransactionApproval }>(`/items/disposal/${encodeURIComponent(approvalId)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  registerReturn: (payload: CreateReturnRequest) => {
    return request<TransactionApproval>('/items/return-to-store', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // Creates a TRANSFER approval; custody changes only after Stage 2 sign-off
  transferItem: (payload: CreateTransferRequest) => {
    return request<TransactionApproval>('/items/transfer', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // The signed-in employee's own assets (only what is issued to them)
  getMyAssets: () => request<MyAsset[]>('/items/mine'),

  // Approvals Workflow
  getApprovals: (status?: ApprovalStatus, requesterId?: string) => {
    const params = new URLSearchParams();
    if (status) params.set('status', status);
    if (requesterId) params.set('requesterId', requesterId);
    const qs = params.toString();
    return request<TransactionApproval[]>(
      `/items/approvals/pending${qs ? `?${qs}` : ''}`
    );
  },

  handleApproval: (payload: ApprovalActionRequest) => {
    return request<TransactionApproval>('/items/approvals/action', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  /** The requester withdraws a rejected request: every line of its voucher at once; it closes and its records are released */
  cancelApprovals: (approvalIds: string[], reason?: string) => {
    return request<TransactionApproval[]>('/items/approvals/cancel', {
      method: 'POST',
      body: JSON.stringify({ approvalIds, reason }),
    });
  },

  /** Sends a rejected request, corrected, back to the Team Leader: every line of its voucher at once */
  resubmitApprovals: (approvalIds: string[]) => {
    return request<TransactionApproval[]>('/items/approvals/resubmit', {
      method: 'POST',
      body: JSON.stringify({ approvalIds }),
    });
  },

  /** One decision for every line of a Model 19 receipt (same slip and PO): all lines or none */
  handleSlipApproval: (payload: Omit<ApprovalActionRequest, 'approvalId'> & { approvalIds: string[] }) => {
    return request<TransactionApproval[]>('/items/approvals/slip-action', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  /** Formally voids an approved request or voucher and reverses inventory movements */
  voidApprovals: (approvalIds: string[], reason: string) => {
    return request<TransactionApproval[]>('/items/approvals/void', {
      method: 'POST',
      body: JSON.stringify({ approvalIds, reason }),
    });
  },

  // Audit Logs
  getAuditLogs: () => {
    return request<AuditLogEntry[]>('/items/audit/logs');
  },

  // Reference Data
  /** Departments come from employee data (HR's import, or a new name on the employee form) */
  getDepartments: () => {
    return request<Department[]>('/reference/departments');
  },

  /** Stores with their locations; with includeInactive, administrators also get deactivated ones */
  getStores: (opts: { includeInactive?: boolean } = {}) => {
    return request<Store[]>(`/reference/stores${opts.includeInactive ? '?includeInactive=true' : ''}`);
  },

  /** Outside organizations items are issued to; with includeInactive, deactivated ones too (Settings) */
  /** API keys other systems use to read the key figures (administrators) */
  getApiKeys: () => request<ApiKey[]>('/settings/api-keys'),
  /** The full key comes back this once; it can't be shown again */
  createApiKey: (input: { name: string; expiresAt?: string; allowedIps?: string }) =>
    request<{ key: string; apiKey: ApiKey }>('/settings/api-keys', { method: 'POST', body: JSON.stringify(input) }),
  /** The server addresses a key may be used from: one per line or comma-separated; empty for any address */
  setApiKeyAddresses: (id: string, allowedIps: string) =>
    request<ApiKey>(`/settings/api-keys/${encodeURIComponent(id)}/addresses`, { method: 'PUT', body: JSON.stringify({ allowedIps }) }),
  revokeApiKey: (id: string) => request<ApiKey>(`/settings/api-keys/${encodeURIComponent(id)}/revoke`, { method: 'POST' }),

  getOrganizations: (opts: { includeInactive?: boolean } = {}) => {
    return request<Organization[]>(`/reference/organizations${opts.includeInactive ? '?includeInactive=true' : ''}`);
  },

  /** Anyone who issues items can add one (from the issue form); editing is for administrators */
  createOrganization: (input: OrganizationInput) => {
    return request<Organization>('/reference/organizations', { method: 'POST', body: JSON.stringify(input) });
  },

  updateOrganization: (id: string, input: OrganizationInput) => {
    return request<Organization>(`/reference/organizations/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(input) });
  },

  setOrganizationActive: (id: string, active: boolean) => {
    return request<Organization>(`/reference/organizations/${encodeURIComponent(id)}/status`, { method: 'PATCH', body: JSON.stringify({ active }) });
  },

  getPrograms: (opts: { includeInactive?: boolean } = {}) => {
    return request<Program[]>(`/reference/programs${opts.includeInactive ? '?includeInactive=true' : ''}`);
  },

  /** Anyone who records receipts can add one (from the receipt form); editing is for administrators */
  createProgram: (input: ProgramInput) => {
    return request<Program>('/reference/programs', { method: 'POST', body: JSON.stringify(input) });
  },

  updateProgram: (id: string, input: ProgramInput) => {
    return request<Program>(`/reference/programs/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(input) });
  },

  setProgramStatus: (id: string, active: boolean) => {
    return request<Program>(`/reference/programs/${encodeURIComponent(id)}/status`, { method: 'PATCH', body: JSON.stringify({ active }) });
  },

  deleteProgram: (id: string) => {
    return request<null>(`/reference/programs/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },


  createStore: (input: StoreInput) => {
    return request<Store>('/reference/stores', { method: 'POST', body: JSON.stringify(input) });
  },

  updateStore: (id: string, input: StoreInput) => {
    return request<Store>(`/reference/stores/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(input) });
  },

  setStoreActive: (id: string, active: boolean) => {
    return request<Store>(`/reference/stores/${encodeURIComponent(id)}/status`, { method: 'PATCH', body: JSON.stringify({ active }) });
  },

  /** Who keeps the store: replaces the whole list of store men (System Administrator) */
  setStoreKeepers: (id: string, employeeIds: string[]) => {
    return request<Store>(`/reference/stores/${encodeURIComponent(id)}/store-men`, { method: 'PUT', body: JSON.stringify({ employeeIds }) });
  },

  deleteStore: (id: string) => {
    return request<null>(`/reference/stores/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  /** Every active location in an active store, as a flat list for the forms */
  getLocations: () => {
    return request<Location[]>('/reference/locations');
  },

  createLocation: (storeId: string, input: LocationInput) => {
    return request<Location>(`/reference/stores/${encodeURIComponent(storeId)}/locations`, { method: 'POST', body: JSON.stringify(input) });
  },

  updateLocation: (id: string, input: LocationInput) => {
    return request<Location>(`/reference/locations/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(input) });
  },

  setLocationActive: (id: string, active: boolean) => {
    return request<Location>(`/reference/locations/${encodeURIComponent(id)}/status`, { method: 'PATCH', body: JSON.stringify({ active }) });
  },

  deleteLocation: (id: string) => {
    return request<null>(`/reference/locations/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  /** Active staff; with includeInactive, administrators also get deactivated staff */
  getEmployees: (departmentId?: string, opts: { includeInactive?: boolean } = {}) => {
    const params = new URLSearchParams();
    if (departmentId) params.set('departmentId', departmentId);
    if (opts.includeInactive) params.set('includeInactive', 'true');
    const query = params.toString();
    return request<Employee[]>(`/reference/employees${query ? `?${query}` : ''}`);
  },

  createEmployee: (input: EmployeeInput) => {
    return request<Employee>('/reference/employees', { method: 'POST', body: JSON.stringify(input) });
  },

  updateEmployee: (id: string, input: EmployeeInput) => {
    return request<Employee>(`/reference/employees/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(input) });
  },

  /** Checks HR spreadsheet rows; with apply, saves them */
  importEmployees: (rows: object[], apply: boolean) => {
    return request<EmployeeImportResult>('/reference/employees/import', {
      method: 'POST',
      body: JSON.stringify({ rows, apply }),
    });
  },

  setEmployeeActive: (id: string, active: boolean) => {
    return request<Employee>(`/reference/employees/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ active }),
    });
  },

  /** Give an employee sign-in with a role and a temporary password */
  grantAccess: (id: string, role: UserRole, password: string) => {
    return request<Employee>(`/reference/employees/${encodeURIComponent(id)}/access`, { method: 'PUT', body: JSON.stringify({ role, password }) });
  },

  /** Take sign-in away; the employee stays on the staff list */
  removeAccess: (id: string) => {
    return request<Employee>(`/reference/employees/${encodeURIComponent(id)}/access`, { method: 'DELETE' });
  },

  /** Set a new temporary password */
  resetEmployeePassword: (id: string, password: string) => {
    return request<Employee>(`/reference/employees/${encodeURIComponent(id)}/password`, { method: 'POST', body: JSON.stringify({ password }) });
  },

  /** Send an email invitation for account creation */
  inviteUser: (id: string, role: UserRole, email?: string) => {
    return request<{ employee: Employee; invitationLink: string; expiresAt: string }>(
      `/reference/employees/${encodeURIComponent(id)}/invite`,
      { method: 'POST', body: JSON.stringify({ role, email }) },
    );
  },

  /** Verify an invitation token from the email link */
  verifyInvitation: (token: string) => {
    return request<{ valid: boolean; employee: Partial<Employee>; expiresAt: string }>(
      `/auth/verify-invitation?token=${encodeURIComponent(token)}`,
      { method: 'GET' },
    );
  },

  /** Set password and activate account using an invitation token */
  createPasswordWithToken: (token: string, password: string) => {
    return request<{ success: boolean; message: string; employee: Employee }>(
      '/auth/create-password',
      { method: 'POST', body: JSON.stringify({ token, password }) },
    );
  },

  updateEmployeeRole: (id: string, role: UserRole) => {
    return request<Employee>(`/reference/employees/${encodeURIComponent(id)}/role`, {
      method: 'PUT',
      body: JSON.stringify({ role }),
    });
  },
};
