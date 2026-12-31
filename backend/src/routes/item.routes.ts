import { Router } from 'express';
import { ItemController } from '../controllers/item.controller';
import { requireAuth, requireAuthOrApiKey, requirePermission, requireRole } from '../middleware/auth.middleware';
import { UserRole } from '../types/asset-management';

const router = Router();
const controller = new ItemController();

// Dual auth: accepts either an executive user Bearer token or a valid X-API-Key for dashboard metrics
router.get('/dashboard/executive', requireAuthOrApiKey('dashboard.read'), controller.getExecutiveDashboard);

router.use(requireAuth);
router.get(
  '/approvals/pending',
  requirePermission('approvals.read', 'stock-in.write', 'stock-out.write', 'transfers.write', 'disposals.write'),
  controller.getApprovals
);
router.get('/audit/logs', requirePermission('audit.read'), controller.getAuditLogs);
router.get('/', requirePermission('inventory.read'), controller.getItems);
// Before '/:id', so "mine", "check-serial", "check-slip", "check-tag", "check-po", and "check-description" aren't read as an item id
router.get('/mine', requirePermission('assets.own'), controller.getMyAssets);
router.get('/check-serial', requirePermission('stock-in.write', 'inventory.read'), controller.checkSerial);
router.post('/ifmis/check', requirePermission('stock-in.write', 'stock-out.write', 'transfers.write'), controller.checkIfmisVouchers);
router.get('/ifmis/series', requirePermission('stock-in.write', 'stock-out.write', 'transfers.write', 'inventory.read'), controller.getIfmisSeries);
router.get('/check-slip',requirePermission('stock-in.write', 'inventory.read'), controller.checkSlip);
router.get('/check-tag', requirePermission('stock-in.write', 'inventory.read', 'transfers.write', 'disposals.write'), controller.checkTag);
router.get('/check-po', requirePermission('stock-in.write', 'inventory.read'), controller.checkPo);
router.get('/check-description', requirePermission('stock-in.write', 'inventory.read'), controller.checkDescription);
router.post('/check-import-duplicates', requirePermission('stock-in.write', 'inventory.read'), controller.checkImportDuplicates);
router.get('/:id', requirePermission('inventory.read'), controller.getItemById);

router.post('/stock-in', requirePermission('stock-in.write'), controller.registerStockIn);
// Approvers may also correct a request waiting for them (the service checks it is theirs to decide)
router.put('/:id/stock-in', requirePermission('stock-in.write', 'approvals.endorse', 'approvals.authorize'), controller.updateStockIn);
// Whoever records receipts, transfers or disposals may record the IFMIS tag those forms name the asset by
router.patch('/:id/ifmis-tag', requirePermission('stock-in.write', 'transfers.write', 'disposals.write'), controller.setIfmisTag);
router.post('/stock-out', requirePermission('stock-out.write'), controller.registerStockOut);
router.put('/stock-out/:approvalId', requirePermission('stock-out.write', 'approvals.endorse', 'approvals.authorize'), controller.updateStockOut);
router.post('/disposal', requirePermission('disposals.write'), controller.registerDisposal);
router.put('/disposal/:approvalId', requirePermission('disposals.write', 'approvals.endorse', 'approvals.authorize'), controller.updateDisposal);
router.post('/return-to-store', requirePermission('transfers.write'), controller.registerReturn);
router.put('/return-to-store/:approvalId', requirePermission('transfers.write', 'approvals.endorse', 'approvals.authorize'), controller.updateReturn);
router.post('/transfer', requirePermission('transfers.write'), controller.transferItem);
router.put('/transfer/:approvalId', requirePermission('transfers.write', 'approvals.endorse', 'approvals.authorize'), controller.updateTransfer);

router.post('/approvals/action', requirePermission('approvals.endorse', 'approvals.authorize'), controller.handleApproval);
router.post('/approvals/slip-action', requirePermission('approvals.endorse', 'approvals.authorize'), controller.handleSlipApproval);
router.post('/approvals/resubmit', requirePermission('stock-in.write', 'stock-out.write', 'transfers.write', 'disposals.write'), controller.resubmitReturned);
router.post('/approvals/cancel', requirePermission('stock-in.write', 'stock-out.write', 'transfers.write', 'disposals.write'), controller.cancelRejected);
router.post('/approvals/void', requirePermission('approvals.void'), controller.voidApproved);


// Discard drafts (creator or admin)
router.delete('/draft-slip/:slipNumber', requirePermission('stock-in.write'), controller.deleteDraftSlip);
router.delete('/draft/:id', requirePermission('stock-in.write'), controller.deleteDraftItem);

// Super Admin only: administrative deletions
router.delete('/slip/:slipNumber', requireRole(UserRole.SUPER_ADMIN), controller.deleteSlip);
router.delete('/:id', requireRole(UserRole.SUPER_ADMIN), controller.deleteItem);

export default router;
