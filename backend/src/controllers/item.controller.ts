import { Request, Response } from 'express';
import { StoreService } from '../services/store.service';
import { discardUnusedSlip } from '../lib/slip-cleanup';
import {
  AssetCategory,
  ItemType,
  ItemStatus,
  ApprovalStatus,
  CreateStockInRequest,
  UpdateStockInRequest,
  UpdateStockOutRequest,
  UpdateTransferRequest,
  UpdateReturnRequest,
  CreateStockOutRequest,
  CreateDisposalRequest,
  UpdateDisposalRequest,
  CreateTransferRequest,
  ApprovalActionRequest,
  SlipApprovalActionRequest,
  UserRole,
} from '../types/asset-management';
import { asyncHandler } from '../middleware/async-handler';
import { sendSuccess } from '../utils/api-response';
import { BadRequestError, NotFoundError, ForbiddenError, UnauthorizedError } from '../errors/app-error';

import { hasPermission, Permission } from '../security/role-policy';

function assertPermission(req: Request, ...permissions: Permission[]) {
  if (!req.user) throw new UnauthorizedError('Authentication is required.');
  if (!permissions.some((p) => hasPermission(req.user!.role, p))) {
    throw new ForbiddenError('Your role does not permit this action.');
  }
}

export class ItemController {
  private store = StoreService.getInstance();

  /**
   * GET /api/items/dashboard/executive
   * Retrieves aggregated KPI cards, valuation, and category distribution for leadership.
   */
  public getExecutiveDashboard = asyncHandler(async (req: Request, res: Response) => {
    const { storeId, category, itemType, from, to } = req.query;
    const data = await this.store.getExecutiveDashboard({ storeId, category, itemType, from, to });
    return sendSuccess(res, data, 'Executive dashboard data retrieved');
  });

  /**
   * GET /api/items
   * Retrieves items with optional status, category, location, and search filters.
   */
  public getItems = asyncHandler(async (req: Request, res: Response) => {
    const { status, category, itemType, departmentId, locationId, programName, search, userId } = req.query;
    const items = await this.store.getItems(
      {
        status: status as ItemStatus,
        category: category as AssetCategory,
        itemType: itemType as ItemType,
        departmentId: departmentId as string,
        locationId: locationId as string,
        programName: programName as string,
        search: search as string,
        userId: userId as string,
      },
      req.user?.id,
    );
    return sendSuccess(res, items, 'Items list retrieved');
  });

  /**
   * GET /api/items/mine
   * The signed-in employee's own assets. The person is always taken from the session, never from the request.
   */
  public getMyAssets = asyncHandler(async (req: Request, res: Response) => {
    assertPermission(req, 'assets.own');
    const assets = await this.store.getMyAssets(req.user!.id);
    return sendSuccess(res, assets, 'Your assets retrieved');
  });

  /**
   * GET /api/items/check-serial?serial=...&exceptItemId=...
   * Pre-flight check if a serial number is already registered.
   */
  public checkSerial = asyncHandler(async (req: Request, res: Response) => {
    assertPermission(req, 'stock-in.write', 'inventory.read');
    const serial = String(req.query.serial ?? '');
    const exceptItemId = req.query.exceptItemId ? String(req.query.exceptItemId) : undefined;
    const result = await this.store.checkSerialNumber(serial, exceptItemId);
    return sendSuccess(res, result, 'Serial check completed');
  });

  /**
   * POST /api/items/ifmis/check  { vouchers: [{ form, number }] }
   * Which IFMIS vouchers (Model 19, 22, 21) are already in ATS, by form and number.
   */
  public checkIfmisVouchers = asyncHandler(async (req: Request, res: Response) => {
    assertPermission(req, 'stock-in.write', 'stock-out.write', 'transfers.write');
    const result = await this.store.checkIfmisVouchers(req.body?.vouchers ?? []);
    return sendSuccess(res, result, 'Vouchers checked');
  });

  /**
   * GET /api/items/ifmis/series
   * The last voucher number per IFMIS form, the numbers missing below it, and the latest voucher recorded.
   */
  public getIfmisSeries = asyncHandler(async (req: Request, res: Response) => {
    assertPermission(req, 'stock-in.write', 'stock-out.write', 'transfers.write', 'inventory.read');
    const result = await this.store.ifmisSeries();
    return sendSuccess(res, result, 'IFMIS series');
  });

  /**
   * GET /api/items/check-slip?slip=...
   * Pre-flight check if a Model 19 slip number is already registered in the system.
   */
  public checkSlip = asyncHandler(async (req: Request, res: Response) => {
    assertPermission(req, 'stock-in.write', 'inventory.read');
    const slip = String(req.query.slip ?? '');
    const result = await this.store.checkSlipNumber(slip);
    return sendSuccess(res, result, 'Slip check completed');
  });

  /**
   * GET /api/items/check-tag?tag=...&exceptItemId=...
   * Pre-flight check if an asset tag number is already in use.
   */
  public checkTag = asyncHandler(async (req: Request, res: Response) => {
    assertPermission(req, 'stock-in.write', 'inventory.read', 'transfers.write', 'disposals.write');
    const tag = String(req.query.tag ?? '');
    const exceptItemId = req.query.exceptItemId ? String(req.query.exceptItemId) : undefined;
    const result = await this.store.checkTagNumber(tag, exceptItemId);
    return sendSuccess(res, result, 'Tag check completed');
  });

  /**
   * GET /api/items/check-po?po=...
   * Pre-flight check if a Purchase Order (PO) has prior receipts in the system.
   */
  public checkPo = asyncHandler(async (req: Request, res: Response) => {
    assertPermission(req, 'stock-in.write', 'inventory.read');
    const po = String(req.query.po ?? '');
    const result = await this.store.checkPoNumber(po);
    return sendSuccess(res, result, 'PO check completed');
  });

  /**
   * GET /api/items/check-description?name=...&storeLocationId=...
   * Pre-flight check for similar existing item descriptions in store.
   */
  public checkDescription = asyncHandler(async (req: Request, res: Response) => {
    assertPermission(req, 'stock-in.write', 'inventory.read');
    const name = String(req.query.name ?? '');
    const storeLocationId = req.query.storeLocationId ? String(req.query.storeLocationId) : undefined;
    const result = await this.store.checkDescription(name, storeLocationId);
    return sendSuccess(res, result, 'Description check completed');
  });

  /**
   * POST /api/items/check-import-duplicates
   * Pre-flight batch duplicate detection for Excel/Model 19 bulk imports:
   * Checks items lacking serial numbers against DISPOSED and AVAILABLE records.
   */
  public checkImportDuplicates = asyncHandler(async (req: Request, res: Response) => {
    assertPermission(req, 'stock-in.write', 'inventory.read');
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    const result = await this.store.checkImportDuplicates(items);
    return sendSuccess(res, result, 'Import duplicate check completed');
  });

  /**
   * GET /api/items/:id
   * Retrieves detailed single item record with relations and movement timeline.
   */
  public getItemById = asyncHandler(async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const item = await this.store.getItemById(id);
    if (!item) {
      throw new NotFoundError(`Asset item with ID "${id}" was not found.`);
    }
    return sendSuccess(res, item, 'Item details retrieved');
  });

  /**
   * POST /api/items/stock-in
   * Scenario 2.1: Inbound goods registration mirrored from IFMIS Model 19.
   */
  public registerStockIn = asyncHandler(async (req: Request, res: Response) => {
    assertPermission(req, 'stock-in.write');
    const payload: CreateStockInRequest = req.body;
    // Authenticated user identity strictly claims the registration activity
    if (req.user) {
      payload.registeredById = req.user.id;
    }
    if (payload.items && payload.items.length > 0) {
      if (!payload.name) payload.name = payload.items[0].name;
      if (!payload.category) payload.category = payload.items[0].category || AssetCategory.IT_EQUIPMENT;
      if (payload.unitCostETB === undefined) payload.unitCostETB = payload.items[0].unitCostETB || 0;
    }
    // Allow partial / unfulfilled data: provide sensible fallbacks for optional fields
    if (!payload.name) payload.name = 'Unspecified Item';
    if (!payload.category) payload.category = AssetCategory.IT_EQUIPMENT;
    if (!payload.ifmisSlipNumber) {
      payload.ifmisSlipNumber = `PENDING-${Date.now()}`;
    }
    if (!payload.registeredById) {
      throw new BadRequestError('User identity is required to register stock-in.');
    }
    const result = await this.store.registerStockIn(payload).catch(async (err) => {
      await discardUnusedSlip(payload.ifmisSlipAttachmentUrl);
      throw err;
    });
    return sendSuccess(res, result, 'Receipt registered', 201);
  });

  /**
   * PUT /api/items/:id/stock-in
   * Corrects a Stock-In registration while it still waits for Stage 1 endorsement.
   */
  public updateStockIn = asyncHandler(async (req: Request, res: Response) => {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const payload: UpdateStockInRequest = req.body;
    const item = await this.store.updateStockIn(id, payload, req.user!.id);
    // Corrected after it was returned: back to the Team Leader, with the rest of its Model 19
    const resubmitted = await this.store.resubmitAfterCorrection({ itemId: id, transactionType: 'STOCK_IN' }, req.user!.id);
    return sendSuccess(res, { item, resubmitted: resubmitted.length }, resubmitted.length ? 'Receipt corrected and resubmitted' : 'Receipt updated');
  });

  /** PATCH /api/items/:id/ifmis-tag  { tag } — a fixed asset's IFMIS tag number (empty clears it) */
  public setIfmisTag = asyncHandler(async (req: Request, res: Response) => {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const item = await this.store.setIfmisTag(id, req.body?.tag, req.user!.id);
    return sendSuccess(res, { item }, item.ifmisTagNumber ? `Tag ${item.ifmisTagNumber} recorded` : 'Tag removed');
  });

  /**
   * POST /api/items/stock-out
   * Scenario 2.2: Outbound store issue mirrored from IFMIS Model 20/22.
   */
  public registerStockOut = asyncHandler(async (req: Request, res: Response) => {
    assertPermission(req, 'stock-out.write');
    const payload: CreateStockOutRequest = req.body;
    // Authenticated user identity strictly claims the requisition activity
    if (req.user) {
      payload.registeredById = req.user.id;
    }
    const external = payload.recipientType === 'EXTERNAL';
    const batch = Array.isArray(payload.lines);
    if (!payload.ifmisSlipNumber) {
      payload.ifmisSlipNumber = `PENDING-ISSUE-${Date.now()}`;
    }
    if (!batch && !payload.itemId) {
      throw new BadRequestError('Asset Item is required.');
    }
    if (!payload.registeredById) {
      throw new BadRequestError('User identity is required to register stock-out.');
    }
    const result = await (batch ? this.store.registerStockOuts(payload) : this.store.registerStockOut(payload)).catch(async (err) => {
      await discardUnusedSlip(payload.ifmisSlipAttachmentUrl);
      throw err;
    });
    return sendSuccess(res, result, batch ? 'Issue requests submitted for approval' : 'Issue request submitted for approval', 201);
  });

  /**
   * PUT /api/items/stock-out/:approvalId
   * Corrects a Stock-Out request while it still waits for Stage 1 endorsement.
   */
  public updateStockOut = asyncHandler(async (req: Request, res: Response) => {
    const approvalId = Array.isArray(req.params.approvalId) ? req.params.approvalId[0] : req.params.approvalId;
    const payload: UpdateStockOutRequest = req.body;
    const approval = await this.store.updateStockOut(approvalId, payload, req.user!.id);
    // Corrected after it was returned: back to the Team Leader
    const resubmitted = await this.store.resubmitAfterCorrection({ approvalId }, req.user!.id);
    return sendSuccess(res, { approval: resubmitted.find((a) => a.id === approvalId) ?? approval, resubmitted: resubmitted.length }, resubmitted.length ? 'Issue request corrected and resubmitted' : 'Issue request updated');
  });

  /**
   * POST /api/items/disposal
   * Requests disposal of units in store; they leave the register after Stage 2 approval.
   */
  public registerDisposal = asyncHandler(async (req: Request, res: Response) => {
    assertPermission(req, 'disposals.write');
    const payload: CreateDisposalRequest = req.body ?? {};
    // The signed-in user is always the requester
    payload.registeredById = req.user!.id;
    if (!payload.itemId || !payload.disposalNo || !payload.reason) {
      throw new BadRequestError('Asset item, disposal reference number and reason are required.');
    }
    const result = await this.store.registerDisposal(payload).catch(async (err) => {
      await discardUnusedSlip(payload.ifmisSlipAttachmentUrl);
      throw err;
    });
    return sendSuccess(res, result, 'Disposal request submitted for approval', 201);
  });

  /**
   * PUT /api/items/disposal/:approvalId
   * Corrects a disposal request while it still waits for Stage 1 endorsement.
   */
  public updateDisposal = asyncHandler(async (req: Request, res: Response) => {
    assertPermission(req, 'disposals.write');
    const approvalId = Array.isArray(req.params.approvalId) ? req.params.approvalId[0] : req.params.approvalId;
    const payload: UpdateDisposalRequest = req.body ?? {};
    const approval = await this.store.updateDisposal(approvalId, payload, req.user!.id);
    // Corrected after it was returned: back to the Team Leader
    const resubmitted = await this.store.resubmitAfterCorrection({ approvalId }, req.user!.id);
    return sendSuccess(res, { approval: resubmitted.find((a) => a.id === approvalId) ?? approval, resubmitted: resubmitted.length }, resubmitted.length ? 'Disposal request corrected and resubmitted' : 'Disposal request updated');
  });

  /**
   * POST /api/items/return-to-store
   * Scenario 2.3: Model 22 Return Slip (Issued item returned to central store).
   */
  public registerReturn = asyncHandler(async (req: Request, res: Response) => {
    assertPermission(req, 'transfers.write');
    const payload = req.body;
    // Authenticated user identity strictly claims the return activity
    if (req.user) {
      payload.registeredById = req.user.id;
    }
    if (!payload.itemId || !payload.ifmisSlipNumber) {
      throw new BadRequestError('Item ID and IFMIS Return Slip Number (Model 22) are mandatory.');
    }
    if (!payload.registeredById) {
      throw new BadRequestError('User identity is required to register return.');
    }
    const result = await this.store.registerReturn(payload).catch(async (err) => {
      await discardUnusedSlip(payload.ifmisSlipAttachmentUrl);
      throw err;
    });
    return sendSuccess(res, result, 'Model 22 Return-to-Store registered and sent for approval', 201);
  });

  /**
   * PUT /api/items/return-to-store/:approvalId
   * Corrects a Model 21 return request while it still waits for Stage 1 endorsement.
   */
  public updateReturn = asyncHandler(async (req: Request, res: Response) => {
    const approvalId = Array.isArray(req.params.approvalId) ? req.params.approvalId[0] : req.params.approvalId;
    const payload: UpdateReturnRequest = req.body;
    const approval = await this.store.updateReturn(approvalId, payload, req.user!.id);
    // Corrected after it was returned: back to the Team Leader
    const resubmitted = await this.store.resubmitAfterCorrection({ approvalId }, req.user!.id);
    return sendSuccess(res, { approval: resubmitted.find((a) => a.id === approvalId) ?? approval, resubmitted: resubmitted.length }, resubmitted.length ? 'Return request corrected and resubmitted' : 'Return request updated');
  });

  /**
   * PUT /api/items/transfer/:approvalId
   * Corrects a Model 21 transfer request while it still waits for Stage 1 endorsement.
   */
  public updateTransfer = asyncHandler(async (req: Request, res: Response) => {
    const approvalId = Array.isArray(req.params.approvalId) ? req.params.approvalId[0] : req.params.approvalId;
    const payload: UpdateTransferRequest = req.body;
    const approval = await this.store.updateTransfer(approvalId, payload, req.user!.id);
    // Corrected after it was returned: back to the Team Leader
    const resubmitted = await this.store.resubmitAfterCorrection({ approvalId }, req.user!.id);
    return sendSuccess(res, { approval: resubmitted.find((a) => a.id === approvalId) ?? approval, resubmitted: resubmitted.length }, resubmitted.length ? 'Transfer request corrected and resubmitted' : 'Transfer request updated');
  });

  /**
   * POST /api/items/transfer
   * Reassignment / transfer between custodians or physical store depots.
   */
  public transferItem = asyncHandler(async (req: Request, res: Response) => {
    assertPermission(req, 'transfers.write');
    const payload: CreateTransferRequest = req.body;
    // Authenticated user identity strictly claims the transfer activity
    if (req.user) {
      payload.performedById = req.user.id;
    }
    if (!payload.itemId) {
      throw new BadRequestError('Item ID is mandatory.');
    }
    if (!payload.performedById) {
      throw new BadRequestError('User identity is required to transfer item.');
    }
    const result = await this.store.transferItem(payload);
    return sendSuccess(res, result, 'Transfer request submitted for approval');
  });

  /**
   * GET /api/items/approvals/pending
   * Retrieves pending or filtered workflow authorization queue.
   */
  public getApprovals = asyncHandler(async (req: Request, res: Response) => {
    const { status, requesterId } = req.query;
    const approvals = await this.store.getApprovals(status as ApprovalStatus, requesterId as string | undefined);
    return sendSuccess(res, approvals, 'Approvals list retrieved');
  });

  /**
   * POST /api/items/approvals/action
   * Department Head review action (APPROVE or REJECT).
   */
  public handleApproval = asyncHandler(async (req: Request, res: Response) => {
    const payload: ApprovalActionRequest = req.body;
    
    if (!['ENDORSE', 'APPROVE', 'REJECT', 'RETURN'].includes(payload.action)) throw new BadRequestError('Invalid approval action.');
    if (!req.user) throw new UnauthorizedError('Authentication is required.');
    if (payload.action === 'ENDORSE') assertPermission(req, 'approvals.endorse');
    else if (payload.action === 'APPROVE') assertPermission(req, 'approvals.authorize');
    else if (!hasPermission(req.user.role, 'approvals.endorse') && !hasPermission(req.user.role, 'approvals.authorize')) {
      throw new ForbiddenError('Your role cannot reject or return requests.');
    }
    payload.reviewedById = req.user.id;

    if (!payload.approvalId || !payload.action || !payload.reviewedById) {
      throw new BadRequestError('Approval ID, Action, and Reviewing Officer are required.');
    }
    const result = await this.store.handleApproval(payload);
    const done = { ENDORSE: 'endorsed', APPROVE: 'approved', REJECT: 'rejected', RETURN: 'returned for correction' }[payload.action];
    return sendSuccess(res, result, `Request ${done}`);
  });

  /**
   * POST /api/items/approvals/slip-action  { approvalIds, action, reviewRemarks }
   * One decision for every line of a Model 19 receipt (same slip and PO); all lines or none.
   */
  public handleSlipApproval = asyncHandler(async (req: Request, res: Response) => {
    const payload: SlipApprovalActionRequest = req.body ?? {};
    if (!['ENDORSE', 'APPROVE', 'REJECT', 'RETURN'].includes(payload.action)) throw new BadRequestError('Invalid approval action.');
    if (!req.user) throw new UnauthorizedError('Authentication is required.');
    if (payload.action === 'ENDORSE') assertPermission(req, 'approvals.endorse');
    else if (payload.action === 'APPROVE') assertPermission(req, 'approvals.authorize');
    else if (!hasPermission(req.user.role, 'approvals.endorse') && !hasPermission(req.user.role, 'approvals.authorize')) {
      throw new ForbiddenError('Your role cannot reject or return requests.');
    }
    payload.reviewedById = req.user.id;
    const result = await this.store.handleSlipApproval(payload);
    const done = { ENDORSE: 'endorsed', APPROVE: 'approved', REJECT: 'rejected', RETURN: 'returned for correction' }[payload.action];
    const voucher = result[0]?.transactionType === 'STOCK_OUT' ? 'Issue' : result[0]?.transactionType === 'DISPOSAL' ? 'Disposal' : 'Receipt';
    return sendSuccess(res, result, `${voucher} ${done} (${result.length} items)`);
  });

  /**
   * POST /api/items/approvals/resubmit  { approvalIds }
   * Sends a voucher returned for correction back to the Team Leader, once it is corrected.
   */
  public resubmitReturned = asyncHandler(async (req: Request, res: Response) => {
    if (!req.user) throw new UnauthorizedError('Authentication is required.');
    const result = await this.store.resubmitReturned(req.body ?? {}, req.user.id);
    return sendSuccess(res, result, result.length > 1 ? `Resubmitted for approval (${result.length} items)` : 'Resubmitted for approval');
  });

  /**
   * POST /api/items/approvals/cancel  { approvalIds, reason? }
   * The requester withdraws a rejected voucher: it closes and its records are put back.
   */
  public cancelRejected = asyncHandler(async (req: Request, res: Response) => {
    if (!req.user) throw new UnauthorizedError('Authentication is required.');
    const result = await this.store.cancelRejected(req.body ?? {}, req.user.id);
    return sendSuccess(res, result, result.length > 1 ? `Request cancelled (${result.length} items)` : 'Request cancelled');
  });

  /**
   * POST /api/items/approvals/void  { approvalIds, reason }
   * Administrator or Authorizing Manager voids an approved request and reverses inventory movements.
   */
  public voidApproved = asyncHandler(async (req: Request, res: Response) => {
    if (!req.user) throw new UnauthorizedError('Authentication is required.');
    const result = await this.store.voidApprovedRequests(req.body ?? {}, req.user.id);
    return sendSuccess(res, result, result.length > 1 ? `Approved voucher voided (${result.length} items)` : 'Approved request voided');
  });

  /**
   * GET /api/items/audit/logs
   * Immutable statutory audit trail of all store operations.
   */
  public getAuditLogs = asyncHandler(async (_req: Request, res: Response) => {
    const logs = await this.store.getAuditLogs();
    return sendSuccess(res, logs, 'Audit logs retrieved');
  });

  /**
   * DELETE /api/items/draft/:id
   * Discards a draft item (creator or admin).
   */
  public deleteDraftItem = asyncHandler(async (req: Request, res: Response) => {
    if (!req.user) throw new UnauthorizedError('Authentication is required.');
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const isAdmin = req.user.role === UserRole.SUPER_ADMIN || req.user.role === UserRole.SYSTEM_ADMIN;
    await this.store.deleteDraftItem(id, req.user.id, isAdmin);
    return sendSuccess(res, null, 'Draft item discarded.');
  });

  /**
   * DELETE /api/items/draft-slip/:slipNumber
   * Discards an entire draft voucher (creator or admin).
   */
  public deleteDraftSlip = asyncHandler(async (req: Request, res: Response) => {
    if (!req.user) throw new UnauthorizedError('Authentication is required.');
    const slipNumber = Array.isArray(req.params.slipNumber) ? req.params.slipNumber[0] : req.params.slipNumber;
    const isAdmin = req.user.role === UserRole.SUPER_ADMIN || req.user.role === UserRole.SYSTEM_ADMIN;
    const count = await this.store.deleteDraftSlip(slipNumber, req.user.id, isAdmin);
    return sendSuccess(res, { count }, `Draft voucher with ${count} item(s) discarded.`);
  });

  /**
   * DELETE /api/items/slip/:slipNumber
   * Super Admin only: permanently delete a Model 19 / count voucher and all its items.
   */
  public deleteSlip = asyncHandler(async (req: Request, res: Response) => {
    if (!req.user) throw new UnauthorizedError('Authentication is required.');
    const slipNumber = String(req.params.slipNumber);
    const count = await this.store.deleteSlip(slipNumber, req.user.id);
    return sendSuccess(res, { count }, `Voucher ${slipNumber} and its ${count} item(s) permanently deleted.`);
  });

  /**
   * DELETE /api/items/:id
   * Super Admin only: permanently delete an item.
   */
  public deleteItem = asyncHandler(async (req: Request, res: Response) => {
    if (!req.user) throw new UnauthorizedError('Authentication is required.');
    const id = String(req.params.id);
    await this.store.deleteItem(id, req.user.id);
    return sendSuccess(res, null, 'Item permanently deleted.');
  });
}
