import { getEndorserSignatory, getAuthorizerSignatory } from '../../utils/approver-signatures';
import { displaySerialNumber } from '../../utils/asset-tag';
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { FileText, AlertTriangle, Car, Plus, Trash2 } from 'lucide-react';
import { api } from '../../api/client';
import { StoreManField } from './StoreManField';
import { useStoreKeepers } from '../../hooks/useStoreKeepers';
import { FieldGrid, Field, FormError, FormNotice, FileDropField, FormFooter, QuantityInput, inputClass, MoneyInput, useFieldErrors, submitOnCtrlEnter } from '../ui/FormKit';
import { AssetCategory, ProvisionType, ItemType, ItemStatus, ItemCondition, ItemWithRelations, Location, Employee, Model19Voucher, Model19LineItem, TransactionApproval, Model21Accessory } from '../../types/asset-management';
import { CustomAccessoryItem, PRESET_ACCESSORY_NAMES } from './TransferForm';
import { formatETB, formatGcToEc } from '../../utils/eth-date';
import { useSystemSettings } from '../../utils/system-settings';
import { recallForm, rememberForm } from '../../utils/form-memory';
import { validateSlipFile, SLIP_PDF_ACCEPT_ATTR, SLIP_ACCEPT_ATTR, getSlipDisplayName, SCAN_HINT } from '../../utils/slip-upload';
import { readPdfPages, rowsToText, isModel21, isModel22, isModel19, isDisposalForm, parseModel19, PdfRow, Model19SlipFields } from '../../utils/slip-reader';
import { isImageFile, ocrRows } from '../../utils/slip-ocr';
import { TRANSACTION_TYPES, CATEGORY_FROM_IFMIS, COMMON_UOMS, COMMON_CATEGORIES, ITEM_CODE_RULE, itemTypeFromIfmisCode, provisionFromSlip } from './receipt-options';
import { ReceiptItems, SlipLine, lineMissing, blankLine, cellClass, money, ItemTypeTag, rowText } from './SlipLines';
import { slipKey } from './slip-groups';
import { categoryLabel } from './asset-state';
import { UomSelect } from './UomSelect';
import { ProgramSelect } from './ProgramSelect';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { More, Part, SlipPreview } from './FormParts';
import { approvalNoteOf } from '../../utils/approval-note';

/** IFMIS slips are a page or two; a longer one is read this far and the rest flagged */
const MAX_SLIP_PAGES = 30;
/** A scan is read with OCR, a few seconds a page: only its first pages (a Model 19 is rarely longer) */
const MAX_SCAN_PAGES = 3;

// ─── Stock-In Form (Flat Single-Item Format) ────────────────────────────────

export interface StockInFormProps {
  locations: Location[];
  employees: Employee[];
  onCancel: () => void;
  onSuccess: (result?: any, voucher?: Model19Voucher) => void;
  /** When set, the form corrects this registration instead of creating a new one */
  editItem?: ItemWithRelations;
  /** When editing a batch of 2 or more items (e.g. a rejected Model 19) */
  editBatch?: ItemWithRelations[];
  /** A new receipt that starts from an earlier item or slip rather than empty */
  template?: ReceiptTemplate;
  /** A slip chosen with the form's header button: it is attached and read as if picked in the form */
  initialSlip?: File;
  /** Receipt lines already registered, to warn when a Model 19 line is received a second time */
  registered?: { slipNumber?: string; name: string; itemCode: string; ifmisItemCode?: string; unitCostETB?: number }[];
  /** Correcting a rejected receipt: saving it resubmits it to the Team Leader */
  returned?: boolean;
}

/** What a new receipt can start from instead of empty: an earlier item ("Duplicate as new receipt") */
export interface ReceiptTemplate {
  provisionType?: ProvisionType;
  ifmisItemCode?: string;
  transactionType?: string;
  source?: string;
  buyer?: string;
  programName?: string;
  storeLocationId?: string;
  name?: string;
  category?: AssetCategory;
  itemType?: ItemType;
  uom?: string;
  condition?: ItemCondition;
  unitCostETB?: number;
  poNumber?: string;
  subInventory?: string;
  lotBatchNo?: string;
  printedPadFrom?: string;
  printedPadTo?: string;
  vatApplicable?: boolean;
  additionalCharges?: number;
  deliveredBy?: string;
  receivedBy?: string;
  /** Set when a whole Model 19 is duplicated: the first item's quantity, and the receipt's other items */
  quantity?: number;
  lines?: SlipLine[];
  chassisNumber?: string;
  plateNo?: string;
  engineNo?: string;
  accessories?: Model21Accessory[];
  tireNos?: string[];
}

/** What a duplicate keeps from an item: what it is and where it comes from, never its number, serial, quantity or slip */
export const templateFromItem = (item: ItemWithRelations): ReceiptTemplate => ({
  provisionType: item.provisionType,
  ifmisItemCode: item.ifmisItemCode,
  transactionType: item.transactionType,
  source: item.source,
  buyer: item.buyer,
  programName: item.programName,
  storeLocationId: item.storeLocationId,
  name: item.name,
  category: item.category,
  itemType: item.itemType ?? ItemType.FIXED,
  uom: item.uom,
  condition: item.condition,
  unitCostETB: item.unitCostETB,
  poNumber: item.poNumber,
  subInventory: item.subInventory,
  lotBatchNo: item.lotBatchNo,
  printedPadFrom: item.printedPadFrom,
  printedPadTo: item.printedPadTo,
  vatApplicable: item.vatApplicable,
  additionalCharges: item.additionalCharges,
  deliveredBy: item.deliveredBy,
  receivedBy: item.receivedBy,
  chassisNumber: item.chassisNumber,
  plateNo: item.plateNo,
  engineNo: item.engineNo,
  accessories: item.accessories,
  tireNos: item.tireNos,
});

const receivedQuantity = (item: ItemWithRelations) => item.balance?.total || Number(item.quantity) || 1;

/**
 * A whole Model 19 of several items (e.g. a rejected one, to receive again): the first item as templateFromItem
 * keeps it, and every other item as a row of its own, with the quantities the receipt had. Never its number or slip.
 */
export const templateFromSlip = (items: ItemWithRelations[]): ReceiptTemplate => {
  const [first, ...rest] = items;
  return {
    ...templateFromItem(first),
    quantity: receivedQuantity(first),
    lines: rest.map((item, i) => ({
      key: Date.now() + i + Math.random(),
      name: item.name,
      category: item.category ?? '',
      itemType: item.itemType ?? '',
      condition: item.condition ?? '',
      uom: item.uom || 'EA',
      quantity: receivedQuantity(item),
      unitPrice: item.unitCostETB || 0,
      vatApplicable: item.vatApplicable,
      additionalCharges: item.additionalCharges,
      ifmisCode: item.ifmisItemCode,
      subInventory: item.subInventory,
    })),
  };
};

/**
 * Normalizes an item description for comparison:
 * lowercase, stripped of punctuation, and collapsed whitespace.
 * e.g. "Dell  Latitude - 5440" -> "dell latitude 5440"
 */
export function normalizeItemDescription(name?: string | null): string {
  if (!name) return '';
  return String(name)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const StockInForm: React.FC<StockInFormProps> = ({ locations, employees, onCancel, onSuccess, editItem: rawEditItem, editBatch, template, initialSlip, registered, returned }) => {
  const { user } = useAuth();
  const toast = useToast();
  const [submitting, setSubmitting] = useState(false);
  const isSubmittingRef = useRef(false);
  const setSubmittingLock = (val: boolean) => {
    isSubmittingRef.current = val;
    setSubmitting(val);
  };
  const editItem = rawEditItem ?? (editBatch && editBatch.length > 0 ? editBatch[0] : undefined);
  const isEdit = !!editItem;
  // A new receipt starts from the last one this person made: the same store, transaction type and the number to continue from
  const memory = isEdit ? {} : recallForm(user?.id, 'receipt');
  const start = isEdit ? undefined : template;
  const rememberedLocation = locations.find((l) => l.id === (start?.storeLocationId ?? memory.storeLocationId));

  // Section 1: Document Voucher Header Metadata
  const [ifmisSlipNumber, setIfmisSlipNumber] = useState(editItem?.ifmisSlipNumber ?? '');
  const [poNumber, setPoNumber] = useState(editItem?.poNumber ?? start?.poNumber ?? '');
  const [ifmisSlipDateGc, setIfmisSlipDateGc] = useState(editItem?.ifmisSlipDateGc || new Date().toISOString().split('T')[0]);
  const [transactionType, setTransactionType] = useState(editItem?.transactionType || start?.transactionType || memory.transactionType || '');
  // PO number is optional: purchases and receipts display pricing and item columns without requiring a PO number.
  // A receipt is recorded as a donation only if explicitly selected as 'Donation / Grant Receipt' or existing donation.
  const isDonationTransaction = transactionType === 'Donation / Grant Receipt';
  const provisionType: ProvisionType = editItem?.provisionType === 'DONATION' || isDonationTransaction ? 'DONATION' : 'PURCHASE';
  const donation = provisionType === 'DONATION';
  const [source, setSource] = useState(editItem?.source ?? start?.source ?? '');
  const [buyer, setBuyer] = useState(editItem?.buyer ?? start?.buyer ?? '');
  const [programName, setProgramName] = useState(editItem?.programName ?? start?.programName ?? '');
  const [storeLocationId, setStoreLocationId] = useState(editItem?.storeLocationId ?? rememberedLocation?.id ?? '');
  // Only the store is chosen; the goods are recorded at its first location (a correction keeps the one it has)
  const [storeId, setStoreId] = useState(() => locations.find((l) => l.id === editItem?.storeLocationId)?.storeId ?? rememberedLocation?.storeId ?? '');
  const stores = [...new Map(locations.map((l) => [l.storeId, l.storeName])).entries()];
  const chooseStore = (id: string) => {
    setStoreId(id);
    const kept = locations.find((l) => l.id === editItem?.storeLocationId && l.storeId === id);
    setStoreLocationId((kept ?? locations.find((l) => l.storeId === id))?.id ?? '');
  };

  // Section 2: Single-Item Particulars
  const [name, setName] = useState(editItem?.name ?? start?.name ?? '');
  const [category, setCategory] = useState<AssetCategory | ''>(editItem?.category ?? start?.category ?? '');
  // Fixed asset or consumable: chosen on every receipt and kept with the item
  const [itemType, setItemType] = useState<ItemType | ''>(editItem?.itemType ?? (editItem ? ItemType.FIXED : start?.itemType ?? ''));
  // The record code the system gave the item, shown when correcting it; every item is known by its IFMIS item code
  const itemCode = editItem?.itemCode ?? '';
  const [ifmisItemCode, setIfmisItemCode] = useState(editItem?.ifmisItemCode ?? start?.ifmisItemCode ?? '');
  const [uom, setUom] = useState(editItem?.uom || start?.uom || 'EA');
  const [subInventory, setSubInventory] = useState(editItem?.subInventory ?? start?.subInventory ?? '');
  const [lotBatchNo, setLotBatchNo] = useState(editItem?.lotBatchNo ?? start?.lotBatchNo ?? '');
  // Serial number is no longer asked on receipt; a correction keeps what an older record has
  const serialNumber = editItem?.serialNumber ?? '';
  const [printedPadFrom, setPrintedPadFrom] = useState(editItem?.printedPadFrom ?? start?.printedPadFrom ?? '');
  const [printedPadTo, setPrintedPadTo] = useState(editItem?.printedPadTo ?? start?.printedPadTo ?? '');
  // Qty always defaults to 1 and is always editable
  const [quantity, setQuantity] = useState<number>(editItem ? Number(editItem.quantity) || 1 : start?.quantity || 1);
  const [unitCostETB, setUnitCostETB] = useState<number>(editItem?.unitCostETB ?? start?.unitCostETB ?? 0);
  const [vatApplicable, setVatApplicable] = useState<boolean>(editItem?.vatApplicable ?? start?.vatApplicable ?? false);
  const [additionalCharges, setAdditionalCharges] = useState<number>(editItem?.additionalCharges ?? start?.additionalCharges ?? 0);
  const [condition, setCondition] = useState<ItemCondition | ''>(editItem?.condition ?? start?.condition ?? ItemCondition.NEW);
  // The store's note on the whole receipt (e.g. why there is no proper Model 19): kept on every item of it
  const [remark, setRemark] = useState(editItem?.remark ?? '');
  // Line 1 asset specifications or full description for donations
  const [item1Remark, setItem1Remark] = useState(editItem?.remark ?? '');

  // Section 2b: Vehicle and Machinery Details & Spare Parts
  const [chassisNumber, setChassisNumber] = useState(editItem?.chassisNumber ?? editItem?.serialNumber ?? start?.chassisNumber ?? '');
  const [plateNo, setPlateNo] = useState(editItem?.plateNo ?? start?.plateNo ?? '');
  const [engineNo, setEngineNo] = useState(editItem?.engineNo ?? start?.engineNo ?? '');
  const [jackQty, setJackQty] = useState(() => (editItem?.accessories ?? start?.accessories)?.find((a) => a.name.toLowerCase().trim() === 'jack with handle')?.quantity ?? 0);
  const [tireWrenchQty, setTireWrenchQty] = useState(() => (editItem?.accessories ?? start?.accessories)?.find((a) => a.name.toLowerCase().trim() === 'tire wrench')?.quantity ?? 0);
  const [keyQty, setKeyQty] = useState(() => (editItem?.accessories ?? start?.accessories)?.find((a) => a.name.toLowerCase().trim() === 'key')?.quantity ?? 0);
  const [reserveTyreQty, setReserveTyreQty] = useState(() => (editItem?.accessories ?? start?.accessories)?.find((a) => a.name.toLowerCase().trim() === 'reserve tyre')?.quantity ?? 0);
  const [customAccessories, setCustomAccessories] = useState<CustomAccessoryItem[]>(() => {
    const rawAccs = editItem?.accessories ?? start?.accessories;
    if (!rawAccs || !Array.isArray(rawAccs)) return [];
    return rawAccs
      .filter((a) => !PRESET_ACCESSORY_NAMES.has(a.name.toLowerCase().trim()))
      .map((a, idx) => ({ id: `init-${idx}`, name: a.name, quantity: a.quantity || 1 }));
  });
  const [tireSerials, setTireSerials] = useState(() => (editItem?.tireNos ?? start?.tireNos)?.join(', ') ?? '');
  const [showVehicle, setShowVehicle] = useState(false);

  const handleAddCustomAccessory = () => {
    setCustomAccessories((prev) => [
      ...prev,
      { id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name: '', quantity: 1 },
    ]);
  };

  const handleUpdateCustomAccessory = (id: string, patch: Partial<CustomAccessoryItem>) => {
    setCustomAccessories((prev) =>
      prev.map((c) => (c.id === id ? { ...c, ...patch } : c))
    );
  };

  const handleRemoveCustomAccessory = (id: string) => {
    setCustomAccessories((prev) => prev.filter((c) => c.id !== id));
  };

  // Section 3: Signatures & Document Scan
  const [deliveredBy, setDeliveredBy] = useState(editItem?.deliveredBy ?? start?.deliveredBy ?? '');
  // Delivered by follows the buyer until someone types a different name; clearing it makes it follow again
  const [deliveredByOwn, setDeliveredByOwn] = useState(
    (() => {
      const from = editItem ?? start;
      return !!from?.deliveredBy && from.deliveredBy !== (from.buyer ?? '');
    })()
  );
  // The IFMIS item code decides fixed asset or consumable (3… fixed; 0… and 1… consumable); nobody picks it by hand
  const changeIfmisCode = (value: string) => {
    setIfmisItemCode(value);
    const derived = itemTypeFromIfmisCode(value);
    setItemType(derived ?? '');
    // Always default to 1 if no quantity set; Qty is always editable regardless of code
    if (!quantity || quantity === 0) {
      setQuantity(1);
    }
  };
  const changeBuyer = (value: string) => {
    setBuyer(value);
    if (!deliveredByOwn) setDeliveredBy(value);
  };
  const changeDeliveredBy = (value: string) => {
    setDeliveredBy(value);
    setDeliveredByOwn(value.trim() !== '' && value !== buyer);
  };
  // Left empty: the person who signs for the delivery isn't necessarily the one entering it
  const [receivedBy, setReceivedBy] = useState(editItem?.receivedBy ?? start?.receivedBy ?? '');
  // Who received the goods: a store man of the receiving store (a correction keeps the name it has until another is chosen)
  const [receivedById, setReceivedById] = useState('');
  const keepers = useStoreKeepers();
  // A new receipt with no store yet goes to the store this person keeps, when they are store man of exactly one
  const ownStore = keepers.storeOfKeeper(user?.id);
  useEffect(() => {
    if (!isEdit && !storeId && ownStore) chooseStore(ownStore);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ownStore]);
  const storeMen = keepers.ofStore(storeId);
  // A duplicated receipt keeps its store man, found by name among the store's store men
  useEffect(() => {
    if (isEdit || receivedById || !start?.receivedBy) return;
    const same = storeMen.find((k) => k.fullNameEn === start.receivedBy);
    if (same) {
      setReceivedById(same.employeeId);
      // Came with the duplicate, like the rest: a slip naming another store man replaces it
      if (fromStart.current) fromStart.current.receivedById = same.employeeId;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeMen]);
  const receiverId = receivedById || (storeMen.length === 1 ? storeMen[0].employeeId : '');
  const receiverName = storeMen.find((k) => k.employeeId === receiverId)?.fullNameEn ?? receivedBy;
  // Two files. The IFMIS Model 19 PDF is read to fill in the form. The signed copy is that printout signed and
  // scanned: it is never read, and it is kept as the receipt's copy (the IFMIS PDF is kept until one is added).
  const [ifmisFile, setIfmisFile] = useState<File | null>(null);
  // In edit mode the copy already saved counts as the signed copy, unless a new file is chosen
  const [signedFileName, setSignedFileName] = useState(
    editItem?.ifmisSlipAttachmentUrl ? getSlipDisplayName(editItem.ifmisSlipAttachmentUrl) : ''
  );
  const [signedFile, setSignedFile] = useState<File | null>(null);
  const copyFile = signedFile ?? ifmisFile;
  const [formError, setFormError] = useState<string | null>(null);

  /** Set when the server returns a POSSIBLE_DUPLICATE warning; cleared on dismiss or confirm */
  const [duplicateWarning, setDuplicateWarning] = useState<{
    message: string;
    conflicts: Array<{
      newItemName: string;
      existingItemCode: string;
      existingItemName: string;
      existingSlipNumber: string;
      existingStatus: string;
    }>;
    /** The full payload to retry with allowDuplicate=true once the user confirms */
    retryPayload: Parameters<typeof api.registerStockIn>[0];
  } | null>(null);

  // Pre-flight check for Model 19 slip existence in the database
  const [dbSlipInfo, setDbSlipInfo] = useState<{
    checkedSlip?: string;
    exists: boolean;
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
  }>({ exists: false, count: 0, items: [] });
  const [checkingSlip, setCheckingSlip] = useState(false);

  useEffect(() => {
    const s = ifmisSlipNumber.trim();
    if (!s || s.toUpperCase().startsWith('PENDING-') || isEdit) {
      setDbSlipInfo({ exists: false, count: 0, items: [] });
      return;
    }
    const timer = setTimeout(async () => {
      setCheckingSlip(true);
      try {
        const res = await api.checkSlip(s);
        setDbSlipInfo({
          checkedSlip: s,
          exists: res.exists,
          count: res.count || (res.items?.length ?? 0),
          items: res.items || [],
        });
      } catch {
        // network or auth error on check is ignored
      } finally {
        setCheckingSlip(false);
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [ifmisSlipNumber, isEdit]);

  // Pre-flight check for PO Number history and prior receipts
  const [dbPoInfo, setDbPoInfo] = useState<{
    checkedPo?: string;
    exists: boolean;
    receiptCount: number;
    totalItems: number;
    slips: Array<{
      slipNumber: string;
      itemCount: number;
      storeName?: string;
      sampleItems: string[];
    }>;
  }>({ exists: false, receiptCount: 0, totalItems: 0, slips: [] });
  const [checkingPo, setCheckingPo] = useState(false);

  useEffect(() => {
    const p = poNumber.trim();
    if (!p || isEdit) {
      setDbPoInfo({ exists: false, receiptCount: 0, totalItems: 0, slips: [] });
      return;
    }
    const timer = setTimeout(async () => {
      setCheckingPo(true);
      try {
        const res = await api.checkPo(p);
        setDbPoInfo({
          checkedPo: p,
          exists: res.exists,
          receiptCount: res.receiptCount || 0,
          totalItems: res.totalItems || 0,
          slips: res.slips || [],
        });
      } catch {
        // network or auth error on check is ignored
      } finally {
        setCheckingPo(false);
      }
    }, 450);
    return () => clearTimeout(timer);
  }, [poNumber, isEdit]);

  const isExactDuplicateVoucher = useMemo(() => {
    if (isEdit || !dbPoInfo.exists || !ifmisSlipNumber.trim()) return false;
    const slip = ifmisSlipNumber.trim().toLowerCase();
    return dbPoInfo.slips.some((s) => s.slipNumber.trim().toLowerCase() === slip);
  }, [isEdit, dbPoInfo, ifmisSlipNumber]);

  // Pre-flight check for existing inventory with similar item description
  const [descInfo, setDescInfo] = useState<{
    checkedName?: string;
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
  }>({ count: 0, matches: [] });
  const [checkingDesc, setCheckingDesc] = useState(false);

  useEffect(() => {
    const n = name.trim();
    if (!n || n.length < 3 || isEdit) {
      setDescInfo({ count: 0, matches: [] });
      return;
    }
    const timer = setTimeout(async () => {
      setCheckingDesc(true);
      try {
        const res = await api.checkDescription(n, storeLocationId || undefined);
        setDescInfo({
          checkedName: n,
          count: res.count || 0,
          matches: res.matches || [],
        });
      } catch {
        // network or auth error on check is ignored
      } finally {
        setCheckingDesc(false);
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [name, storeLocationId, isEdit]);

  const { slipAttachmentPolicy, showScannedSlipField } = useSystemSettings();
  const isAttachmentRequired = slipAttachmentPolicy === 'REQUIRED';

  // Qty is always editable; isFixed is kept only to show the slip-quantity warning, not to lock the field
  const isFixed = ifmisItemCode.trim() ? itemTypeFromIfmisCode(ifmisItemCode) === ItemType.FIXED : (isEdit && editItem?.itemType === ItemType.FIXED && !editItem?.ifmisItemCode);
  const fixedOne = false; // Qty is never locked; kept as a const so downstream JSX that reads it still compiles
  // What the slip's first line said, to warn when it lists several of a fixed asset
  const [slipQuantity, setSlipQuantity] = useState(0);
  const base1 = (Number(quantity) || 0) * (Number(unitCostETB) || 0);
  const vat1 = vatApplicable ? Math.round(base1 * 0.15 * 100) / 100 : 0;
  const totalAmount = base1 + (vatApplicable ? vat1 : (Number(additionalCharges) || 0));
  // The other item lines of a Model 19: when adjusting a multi-item batch, pre-populated with existing items
  const [extraLines, setExtraLines] = useState<SlipLine[]>(() => {
    if (editBatch && editBatch.length > 1) {
      return editBatch.slice(1).map((item, i) => ({
        key: Date.now() + i + Math.random(),
        id: item.id,
        itemCode: item.itemCode,
        name: item.name,
        category: (item.category as AssetCategory) ?? '',
        itemType: (item.itemType as ItemType) ?? '',
        condition: (item.condition as ItemCondition) ?? ItemCondition.NEW,
        uom: item.uom || 'EA',
        quantity: item.balance?.total || Number(item.quantity) || 1,
        unitPrice: item.unitCostETB || 0,
        vatApplicable: item.vatApplicable,
        additionalCharges: item.additionalCharges || 0,
        ifmisCode: item.ifmisItemCode,
        subInventory: item.subInventory,
        remark: item.remark,
      }));
    }
    return start?.lines ?? [];
  });
  const extraTotal = extraLines.reduce((sum, l) => {
    const base = (l.quantity || 0) * (l.unitPrice || 0);
    const vat = vatApplicable ? Math.round(base * 0.15 * 100) / 100 : 0;
    return sum + base + (vatApplicable ? vat : (Number(l.additionalCharges) || 0));
  }, 0);
  const vatTotal = vatApplicable
    ? vat1 + extraLines.reduce((sum, l) => sum + Math.round((l.quantity || 0) * (l.unitPrice || 0) * 0.15 * 100) / 100, 0)
    : 0;

  // Required fields still empty; the receipt can only be submitted once this is empty
  const missingFields = [
    !ifmisSlipNumber.trim() && 'Model 19 No.',
    !ifmisSlipDateGc && 'received date',
    !transactionType && 'transaction type',
    !donation && !source.trim() && 'source',
    !storeId && 'receiving store',
    !isEdit && storeMen.length > 1 && !receiverId && 'received by (store man)',
    !name.trim() && 'item description',
    !ifmisItemCode.trim() && !(isEdit && itemType) && 'IFMIS item code',
    !category && 'category',
    !itemType && 'item type',
    !(quantity > 0) && 'quantity',
    !uom.trim() && 'unit of measure',
    !donation && !(unitCostETB > 0) && 'unit price',
    isAttachmentRequired && (showScannedSlipField ? !signedFileName : !(ifmisFile || signedFileName || editItem?.ifmisSlipAttachmentUrl)) && (showScannedSlipField ? 'signed copy' : 'IFMIS Model 19 PDF'),
    // A line needing one thing says what; a line needing more is just named, its empty cells are marked in the table
    ...extraLines.map((l, i) => {
      const missing = lineMissing(l, donation);
      return missing.length === 1 ? `item ${i + 2} (${missing[0]})` : missing.length > 1 && `item ${i + 2}`;
    }),
  ].filter(Boolean) as string[];

  // A receipt comes first in an item's life: the same slip line received twice would count the goods twice
  // (as the server checks it: the same description, or the same IFMIS item code at the same unit price)
  const findDuplicateRegistered = (slipNo?: string, itemName?: string, code?: string, price?: number) => {
    const s = slipNo?.trim().toLowerCase();
    const n = normalizeItemDescription(itemName);
    const c = code?.trim().toLowerCase();
    if (!s || (!n && !c)) return undefined;

    // Check in-memory registered list
    const memMatch = registered?.find(
      (r) =>
        r.slipNumber?.trim().toLowerCase() === s &&
        ((!!n && normalizeItemDescription(r.name) === n) ||
          (!!c && r.ifmisItemCode?.trim().toLowerCase() === c && Number(price) > 0 && Math.abs(Number(r.unitCostETB) - Number(price)) < 0.005)),
    )?.itemCode;
    if (memMatch) return memMatch;

    // Check pre-flight server check for this slip
    if (dbSlipInfo.exists && dbSlipInfo.checkedSlip?.toLowerCase() === s) {
      const dbMatch = dbSlipInfo.items.find(
        (it) =>
          (!!n && normalizeItemDescription(it.name) === n) ||
          (!!c && it.ifmisItemCode?.trim().toLowerCase() === c && Number(price) > 0 && Math.abs(Number(it.unitCostETB) - Number(price)) < 0.005),
      )?.itemCode;
      if (dbMatch) return dbMatch;
    }

    return undefined;
  };

  // Intra-form duplicate check: detect when two rows on the same new receipt have the same description or code/price
  const intraFormDuplicates = useMemo(() => {
    if (isEdit) return new Map<number, number>();
    const allRows = [
      { rowNum: 1, name: normalizeItemDescription(name), code: ifmisItemCode.trim().toLowerCase(), price: Number(unitCostETB) || 0 },
      ...extraLines.map((l, idx) => ({
        rowNum: idx + 2,
        name: normalizeItemDescription(l.name),
        code: (l.ifmisCode || '').trim().toLowerCase(),
        price: Number(l.unitPrice) || 0,
      })),
    ];

    const dupMap = new Map<number, number>();
    for (let i = 1; i < allRows.length; i++) {
      const cur = allRows[i];
      if (!cur.name && !cur.code) continue;
      for (let j = 0; j < i; j++) {
        const prev = allRows[j];
        const sameName = Boolean(cur.name && prev.name && cur.name === prev.name);
        const sameCodeAndPrice = Boolean(
          cur.code && prev.code && cur.code === prev.code &&
          cur.price > 0 && Math.abs(cur.price - prev.price) < 0.005
        );
        if (sameName || sameCodeAndPrice) {
          dupMap.set(i - 1, prev.rowNum);
          break;
        }
      }
    }
    return dupMap;
  }, [name, ifmisItemCode, unitCostETB, extraLines, isEdit]);

  const hasIntraFormDuplicates = intraFormDuplicates.size > 0;
  const intraFormDuplicateMessage = useMemo(() => {
    if (!hasIntraFormDuplicates) return undefined;
    const firstDupEntry = Array.from(intraFormDuplicates.entries())[0];
    const extraLineIdx = firstDupEntry[0];
    const targetRow = firstDupEntry[1];
    const lineName = extraLines[extraLineIdx]?.name?.trim() || `Item ${extraLineIdx + 2}`;
    return `Row ${extraLineIdx + 2} ("${lineName}") duplicates Row ${targetRow}. If you are receiving more quantity, please increase the quantity in Row ${targetRow} instead of adding a duplicate row.`;
  }, [hasIntraFormDuplicates, intraFormDuplicates, extraLines]);

  const primaryDuplicateAs = isEdit ? undefined : findDuplicateRegistered(ifmisSlipNumber, name, ifmisItemCode, unitCostETB);
  const linesWithDuplicates = useMemo(() => extraLines.map((l, idx) => ({
    ...l,
    alreadyAs: l.id ? undefined : (l.alreadyAs || findDuplicateRegistered(ifmisSlipNumber, l.name, l.ifmisCode, l.unitPrice)),
    duplicateOfRow: l.id ? undefined : intraFormDuplicates.get(idx),
  })), [extraLines, ifmisSlipNumber, registered, intraFormDuplicates, dbSlipInfo]);

  const duplicateLines = linesWithDuplicates.filter((l) => Boolean(l.alreadyAs));
  const hasDuplicates = Boolean(primaryDuplicateAs || duplicateLines.length > 0);
  const duplicateMessage = primaryDuplicateAs
    ? `Item "${name.trim()}" was already received as ${primaryDuplicateAs} (Model 19 No. ${ifmisSlipNumber.trim()}). Duplicate entrance is not permitted.`
    : duplicateLines.length > 0
      ? `${duplicateLines.length === 1 ? `Item "${duplicateLines[0].name.trim()}" was` : `${duplicateLines.length} items were`} already received on Model 19 No. ${ifmisSlipNumber.trim()}. Duplicate entrance is not permitted.`
      : undefined;

  const handleToggleVat = (checked: boolean) => {
    setVatApplicable(checked);
    if (checked) {
      setAdditionalCharges(0);
      setExtraLines((lines) => lines.map((l) => ({ ...l, additionalCharges: 0 })));
    }
  };

  // A field shows what is wrong with it once the user has been in it
  const fieldErrors = useFieldErrors({});

  // What each item still needs before the receipt can be submitted, kept up to date as the form is filled
  const itemsMissing = [
    [
      !name.trim() && 'description',
      !donation && !ifmisItemCode.trim() && !(isEdit && itemType) && 'item code',
      !category && 'category',
      // The type follows from the code; it is only asked when a typed code doesn't tell it
      !donation && ifmisItemCode.trim() && !itemType && 'item type',
      !(Number(quantity) > 0) && 'quantity',
    ].filter(Boolean) as string[],
    ...extraLines.map((l) => lineMissing(l, donation)),
  ];
  const stillNeeded = itemsMissing.map((m, i) => (m.length ? `item ${i + 1} (${m.join(', ')})` : '')).filter(Boolean);
  // Shown after a Submit that couldn't go through, until everything is there
  const [showMissing, setShowMissing] = useState(false);
  const focusMissing = () => {
    const i = itemsMissing.findIndex((m) => m.length > 0);
    if (i < 0) return;
    const what = itemsMissing[i][0];
    const firstRowIds: Record<string, string> = {
      description: 'stock-in-item-name',
      'item code': 'stock-in-ifmis-code',
      'item type': 'stock-in-ifmis-code',
      category: 'stock-in-category',
      quantity: 'receipt-quantity',
      unit: 'stock-in-uom',
    };
    const lineLabel = what === 'item type' ? 'item code' : what;
    const el =
      i === 0
        ? document.getElementById(firstRowIds[what] ?? 'stock-in-item-name')
        : document.querySelector<HTMLElement>(`#stock-in-form [aria-label="Item ${i + 1} ${lineLabel}"]`);
    el?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    el?.focus({ preventScroll: true });
  };

  const handleReset = () => {
    setIfmisSlipNumber('');
    setRemark('');
    setPoNumber('');
    setIfmisSlipDateGc(new Date().toISOString().split('T')[0]);
    // The transaction type and store this person used last stay, as when the form opens
    setTransactionType(memory.transactionType || '');
    setSource('');
    setBuyer('');
    setStoreLocationId(rememberedLocation?.id ?? '');
    setStoreId(rememberedLocation?.storeId ?? '');
    setName('');
    setCategory('');
    setItemType('');
    setUom('EA');
    setSubInventory('');
    setLotBatchNo('');
    setPrintedPadFrom('');
    setPrintedPadTo('');
    setQuantity(1);
    setUnitCostETB(0);
    setVatApplicable(false);
    setAdditionalCharges(0);
    setCondition(ItemCondition.NEW);
    setIfmisItemCode('');
    setExtraLines([]);
    setDeliveredBy('');
    setDeliveredByOwn(false);
    setReceivedBy('');
    setReceivedById('');
    setIfmisFile(null);
    setSignedFileName('');
    setSignedFile(null);
    setFormError(null);
    setShowMissing(false);
    setConfirming(null);
  };

  // Reset and Cancel ask first when something has been entered, so one mis-click can't lose a receipt
  const [confirming, setConfirming] = useState<'reset' | 'cancel' | null>(null);
  const hasInput =
    !isEdit &&
    Boolean(
      ifmisFile || signedFile || ifmisSlipNumber.trim() || poNumber.trim() || source.trim() || buyer.trim() || name.trim() ||
        ifmisItemCode.trim() || unitCostETB > 0 || remark.trim() || extraLines.length > 0,
    );
  const askReset = () => (hasInput ? setConfirming('reset') : handleReset());
  const askCancel = () => (hasInput ? setConfirming('cancel') : onCancel());

  // What reading the attached slip found, shown under it
  const [slipNote, setSlipNote] = useState<{ tone: 'info' | 'warn'; text: string } | null>(null);
  // Whether the slip being read is a scan or photo (read with OCR), which can be misread
  const fromScan = useRef(false);
  const filledNote = (filled: string[], more: string) =>
    setSlipNote({
      tone: fromScan.current && /Not read from the scan|could not be read/.test(more) ? 'warn' : 'info',
      text: fromScan.current
        ? `Filled in from the scan: ${filled.join(', ')}. A scan can be misread, so check every value against the paper before submitting.${more}`
        : `Filled in from the slip: ${filled.join(', ')}. Check them against the paper before submitting.${more}`,
    });

  /**
   * A Model 19 PDF from IFMIS fills in what is still empty: the header and the first item line. Only what the person
   * has not typed is filled, and they check it against the paper before submitting.
   */
  /**
   * The fields a slip can fill. `free` also counts a starting value as empty (today's date, the EA unit).
   * `fromSlip` remembers the value each one last took from a slip: a field still holding it belongs to that slip,
   * not to the person, so another slip may replace or clear it.
   */
  const fromSlip = useRef<Record<string, string | number>>({});
  // What the form started with, from a duplicated receipt or the person's last receipt: not typed now, so a slip's
  // value replaces it (unlike fromSlip, a value the slip doesn't give is kept rather than cleared)
  const fromStart = useRef<Record<string, string | number> | null>(null);
  // The slip file chosen last, so an earlier, slower read can't overwrite it
  const latestSlip = useRef<File | null>(null);
  const today = new Date().toISOString().split('T')[0];
  const slipFields = () => [
    { key: 'model19No', label: 'Model 19 No.', current: ifmisSlipNumber, set: setIfmisSlipNumber, empty: '' },
    { key: 'poNumber', label: 'PO number', current: poNumber, set: setPoNumber, empty: '' },
    { key: 'receivedDate', label: 'received date', current: ifmisSlipDateGc, set: setIfmisSlipDateGc, empty: today, free: ifmisSlipDateGc === today },
    { key: 'transactionType', label: 'transaction type', current: transactionType, set: setTransactionType, empty: '' },
    { key: 'source', label: 'source', current: source, set: setSource, empty: '' },
    { key: 'buyer', label: 'buyer', current: buyer, set: changeBuyer, empty: '' },
    { key: 'programName', label: 'program', current: programName, set: setProgramName, empty: '' },
    { key: 'name', label: 'item description', current: name, set: setName, empty: '' },
    { key: 'category', label: 'category', current: category, set: setCategory, empty: '' },
    { key: 'itemType', label: 'item type', current: itemType, set: setItemType, empty: '' },
    { key: 'condition', label: 'condition', current: condition, set: setCondition, empty: '' },
    { key: 'uom', label: 'unit of measure', current: uom, set: setUom, empty: 'EA', free: uom === 'EA' },
    { key: 'quantity', label: 'quantity', current: quantity, set: setQuantity, empty: 1, free: quantity === 1 },
    { key: 'unitPrice', label: 'unit price', current: unitCostETB, set: setUnitCostETB, empty: 0 },
    // The IFMIS item code every item is known by; its first digit says fixed asset or consumable
    { key: 'subInventory', label: 'sub inventory', current: subInventory, set: setSubInventory, empty: '' },
    { key: 'ifmisItemCode', label: 'item code', current: ifmisItemCode, set: setIfmisItemCode, empty: '' },
    // After the buyer, so a deliverer named on the slip replaces the one copied from the buyer
    { key: 'deliveredBy', label: 'delivered by', current: deliveredBy, set: changeDeliveredBy, empty: '' },
    // The store man who signed for the goods, and with him the store they went to
    { key: 'storeId', label: 'receiving store', current: storeId, set: chooseStore, empty: '' },
    { key: 'receivedById', label: 'received by', current: receivedById, set: setReceivedById, empty: '' },
  ] as { key: string; label: string; current: string | number; set: (v: any) => void; empty: string | number; free?: boolean }[];
  // Taken once, from the first render: everything filled in then came from a duplicate or memory, none of it typed.
  // A correction starts from the saved receipt, which the person chose to correct: nothing of it is free.
  if (fromStart.current === null) {
    fromStart.current = isEdit
      ? {}
      : Object.fromEntries(
          slipFields()
            .filter((f) => f.current !== f.empty && !(typeof f.current === 'string' && !f.current.trim()))
            .map((f) => [f.key, f.current]),
        );
  }

  /** Clears what an earlier slip filled in and the person hasn't changed, along with its other item lines */
  const forgetSlip = () => {
    for (const f of slipFields()) if (fromSlip.current[f.key] !== undefined && fromSlip.current[f.key] === f.current) f.set(f.empty);
    fromSlip.current = {};
    setExtraLines([]);
    setSlipQuantity(0);
  };

  const fillFromModel19 = (read: Model19SlipFields) => {
    const filled: string[] = [];
    // From a downloaded PDF every line is exact. From a scan, only a line that holds together is used: a real unit,
    // and a quantity and unit price whose product is the line total; any other line may be misread, so it is left out
    const holdsTogether = (l: Model19SlipFields['lines'][number]) =>
      !!l.description &&
      // a unit code: IFMIS also prints ones the app doesn't list, such as RM for a ream
      !!l.uom && /^[A-Z]{1,8}$/.test(l.uom.toUpperCase()) &&
      !!l.quantity && !!l.unitPrice && !!l.totalAmount &&
      Math.abs(l.quantity * l.unitPrice - l.totalAmount) <= Math.max(1, l.totalAmount * 0.01);
    const unreadable = fromScan.current ? read.lines.map((l, i) => (holdsTogether(l) ? 0 : i + 1)).filter(Boolean) : [];
    // The names by the signatures are handwritten on a scan, which OCR can't read: they are left to be filled in
    const slip = fromScan.current ? { ...read, receivedBy: undefined, deliveredBy: undefined, lines: read.lines.filter(holdsTogether) } : read;
    const line = slip.lines[0];
    // The store man only goes with his own store: not when the person already picked another store
    const found = keepers.findByName(slip.receivedBy);
    const storeIsFree = !storeId || fromSlip.current.storeId === storeId || fromStart.current?.storeId === storeId;
    const receiver = found && (storeIsFree || storeId === found.storeId) ? found : undefined;
    const unknownReceiver =
      slip.receivedBy && !found ? ` The slip says received by ${slip.receivedBy}, who is not a store man of any store; pick the store man.` : '';
    const slipType = TRANSACTION_TYPES.find((t) => t.toLowerCase() === slip.transactionType?.toLowerCase());
    const values: Record<string, string | number | undefined> = {
      model19No: slip.model19No,
      poNumber: slip.poNumber,
      receivedDate: slip.receivedDate,
      // A donation slip with no transaction type of its own is received as a donation. Not from a scan: there a type or
      // PO number that was not read would make a petty cash or PO receipt a donation
      transactionType: slipType ?? (!fromScan.current && provisionFromSlip(slip.poNumber) === 'DONATION' ? 'Donation / Grant Receipt' : undefined),
      source: slip.source,
      buyer: slip.buyer,
      programName: slip.programName,
      name: line?.description,
      category: CATEGORY_FROM_IFMIS.find(([pattern]) => pattern.test(line?.category ?? ''))?.[1],
      itemType: itemTypeFromIfmisCode(line?.itemCode),
      // Goods on a receipt have just arrived from the supplier; the person changes it if something came damaged
      condition: line ? ItemCondition.NEW : undefined,
      uom: line?.uom?.toUpperCase(),
      quantity: line?.quantity || 1,
      unitPrice: line?.unitPrice || undefined,
      ifmisItemCode: line?.itemCode,
      subInventory: line?.subInventory,
      deliveredBy: slip.deliveredBy,
      storeId: receiver?.storeId,
      receivedById: receiver?.keeper.employeeId,
    };
    const taken: Record<string, string | number> = {};
    for (const f of slipFields()) {
      const value = values[f.key];
      const fromEarlierSlip = fromSlip.current[f.key] !== undefined && fromSlip.current[f.key] === f.current;
      const asStarted = !!fromStart.current && fromStart.current[f.key] !== undefined && fromStart.current[f.key] === f.current;
      const free = fromEarlierSlip || asStarted || !!f.free || f.current === f.empty || (typeof f.current === 'string' && !f.current.trim());
      if (value !== undefined && value !== '' && free) {
        taken[f.key] = value;
        if (value !== f.current) {
          f.set(value);
          // The sub inventory has no field of its own; it goes on the printed voucher
          if (f.key !== 'subInventory') filled.push(f.label);
        }
      } else if (fromEarlierSlip) {
        // The earlier slip's value, which this slip doesn't give: cleared rather than mixed in
        f.set(f.empty);
      }
    }
    fromSlip.current = taken;
    setSlipQuantity(line?.quantity ?? 0);
    // A receipt comes first in an item's life: the same slip line received twice would count the goods twice
    const alreadyCode = findDuplicateRegistered(slip.model19No, line?.description);
    const already = alreadyCode ? { itemCode: alreadyCode } : undefined;
    // Every other line of the slip is listed under the first, to be registered as its own record
    const others = isEdit ? [] : slip.lines.slice(1);
    // Always replaced: lines of an earlier slip must not stay behind to be registered with this one
    setExtraLines(
      others.map((l, i) => {
        return {
          key: Date.now() + i,
          slipQuantity: l.quantity,
          name: l.description ?? '',
          category: CATEGORY_FROM_IFMIS.find(([pattern]) => pattern.test(l.category ?? ''))?.[1] ?? '',
          itemType: itemTypeFromIfmisCode(l.itemCode) ?? '',
          condition: ItemCondition.NEW,
          uom: (l.uom ?? 'EA').toUpperCase(),
          quantity: l.quantity || 1,
          unitPrice: l.unitPrice ?? 0,
          ifmisCode: l.itemCode,
          subInventory: l.subInventory,
          alreadyAs: findDuplicateRegistered(slip.model19No, l.description),
        };
      }),
    );
    if (others.length > 0) filled.push(others.length === 1 ? '1 more item (row 2)' : `${others.length} more items (rows 2–${others.length + 1})`);
    if (already) {
      setSlipNote({
        tone: 'warn',
        text: `This slip's item was already received as ${already.itemCode} (Model 19 No. ${slip.model19No}). Duplicate entrance is not permitted.${filled.length ? ` Filled in: ${filled.join(', ')}.` : ''}`,
      });
      return;
    }
    if (filled.length === 0) {
      setSlipNote(
        fromScan.current && !slip.model19No && slip.lines.length === 0
          ? { tone: 'warn', text: `Nothing could be read reliably from this scan. It is attached as the copy; type the Model 19 from the paper. ${SCAN_HINT}` }
          : { tone: 'info', text: 'The slip was read, but every field it covers is already filled in.' },
      );
      return;
    }
    const more =
      others.length > 0
        ? ` This slip lists ${slip.lines.length} items, one row each. Check every row; each is registered as its own record.`
        : '';
    // Lines of the scan that couldn't be read reliably: named, to be typed in
    const missing =
      fromScan.current && read.lines.length === 0
        ? ' The item lines on this scan could not be read: add the items yourself.'
        : unreadable.length === 0
        ? ''
        : unreadable.length === read.lines.length
          ? ' The item lines on this scan could not be read reliably: add the items yourself.'
          : ` Line${unreadable.length === 1 ? '' : 's'} ${unreadable.join(', ')} of the scan could not be read reliably and ${unreadable.length === 1 ? 'was' : 'were'} left out: add ${unreadable.length === 1 ? 'it' : 'them'} with Add item.`;
    // What a scan did not give is said, so a date left at today or a type left as it was is not taken for the slip's
    const notRead = fromScan.current
      ? [!slip.model19No && 'Model 19 No.', !slip.receivedDate && 'received date (still today)', !slipType && 'transaction type'].filter(Boolean)
      : [];
    const unreadHeader = notRead.length ? ` Not read from the scan: ${notRead.join(', ')}. Type ${notRead.length === 1 ? 'it' : 'them'} from the paper.` : '';
    filledNote(filled, more + missing + unreadHeader + unknownReceiver);
  };

  /** Only a Model 19 is read here; another IFMIS form is named, so it can be taken to its own form */
  /** Which other IFMIS form a PDF is, if it is one: the receive form takes only a Model 19 */
  const otherForm = (text: string) =>
    isModel19(text)
      ? undefined
      : isModel21(text)
        ? 'a Model 21 transfer form. Read it on the transfer form of the asset'
        : isDisposalForm(text)
          ? 'a Fixed Asset Disposal Form (Model 22/B). Read it on the disposal form of the asset'
          : isModel22(text)
            ? 'a Model 22 issue voucher (Receipt For Articles Or Property Issued). It belongs with the issue of the asset, not its receipt'
            : undefined;

  /** The signed copy: attached as the receipt's copy, never read */
  const takeSigned = (file: File) => {
    const error = validateSlipFile(file);
    if (error) {
      setFormError(error);
      toast.warning('Invalid Slip File', error);
      return;
    }
    setFormError(null);
    setSignedFile(file);
    setSignedFileName(file.name);
  };
  const handleSignedSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) takeSigned(file);
  };
  /** A scan or photo is the receipt's copy: under Signed copy when that field is shown, else in the slip field itself */
  const attachScan = (file: File) => {
    if (showScannedSlipField) return takeSigned(file);
    setIfmisFile(file);
  };
  /** A scan or photo that couldn't be read: it becomes the signed copy, and what was filled in stays */
  const scanGiven = (file: File, what: string) => {
    attachScan(file);
    setSlipNote({
      tone: 'info',
      text: `${what} It is attached ${showScannedSlipField ? 'below as the signed copy' : 'to the request as its copy'}. Nothing was read from it; what was filled in stays. ${SCAN_HINT}`,
    });
  };

  // A slip chosen with the header button is read like one picked in the form; fields already filled are kept
  useEffect(() => {
    if (initialSlip) takeSlip(initialSlip);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSlip]);

  const handleSlipSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) takeSlip(file);
  };

  const takeSlip = (file: File) => {
    const error = validateSlipFile(file);
    if (error) {
      setFormError(error);
      toast.warning('Invalid Slip File', error);
      return;
    }
    setFormError(null);
    // Reading takes a moment: if another file is chosen meanwhile, only the last one counts
    latestSlip.current = file;
    fromScan.current = false;
    // A picture is a scan: read with OCR
    if (!(file.type === 'application/pdf' || /\.pdf$/i.test(file.name))) return void readScan(file);
    // The PDF is read before it is attached: another IFMIS form is refused, not kept as this receipt's copy
    setSlipNote({ tone: 'info', text: 'Reading the slip…' });
    readPdfPages(file, MAX_SLIP_PAGES)
      .then(({ rows, pages, pagesRead }) => {
        if (latestSlip.current !== file) return;
        const other = otherForm(rowsToText(rows));
        if (other) {
          const message = `This is ${other}. The receive form takes only a Model 19, so it was not attached and nothing was filled in.`;
          setSlipNote({ tone: 'warn', text: message });
          toast.warning('Not a Model 19', message);
          return;
        }
        const text = rowsToText(rows);
        // A scanned PDF has no text, or only minimal scanner/page metadata (< 200 chars): read with OCR
        if (!text.trim() || (!isModel19(text) && text.trim().length < 200)) return void readScan(file);
        if (!isModel19(text)) {
          const parsed = parseModel19(rows);
          if (parsed.model19No || parsed.lines.length > 0) {
            setIfmisFile(file);
            fillFromModel19(parsed);
            return;
          }
          setIfmisFile(file);
          setSlipNote({
            tone: 'warn',
            text: 'Could not automatically read Model 19 fields from this PDF. The PDF has been attached to this receipt — please fill in the fields manually.',
          });
          toast.warning('Slip attached', 'Could not autofill from this PDF. It has been attached to the receipt so you can enter the details manually.');
          return;
        }
        setIfmisFile(file);
        fillFromModel19(parseModel19(rows));
        if (pages > pagesRead) {
          toast.warning(
            'Slip only partly read',
            `This slip has ${pages} pages; only the first ${pagesRead} were read. Add the items from the other pages by hand.`
          );
        }
      })
      .catch(() => {
        if (latestSlip.current !== file) return;
        setIfmisFile(file);
        setSlipNote({
          tone: 'warn',
          text: "The PDF couldn't be read for autofill, but has been attached to this receipt. Please fill in the fields manually.",
        });
      });
  };

  /**
   * A scanned PDF or a photo of a Model 19, read with OCR in the browser: it fills the form like the IFMIS PDF, and is
   * kept as the signed copy (it is the signed paper). One that can't be read as a Model 19 is only attached.
   */
  const readScan = async (file: File) => {
    if (!isImageFile(file) && !(file.type === 'application/pdf' || /\.pdf$/i.test(file.name))) return scanGiven(file, 'This file is not a PDF or photo.');
    setSlipNote({ tone: 'info', text: 'Reading the scan… this can take up to a minute on an older computer.' });
    let rows: PdfRow[] = [];
    try {
      rows = await ocrRows(file, MAX_SCAN_PAGES);
    } catch {
      rows = [];
    }
    if (latestSlip.current !== file) return;
    const text = rowsToText(rows);
    const other = text.trim() ? otherForm(text) : undefined;
    if (other) {
      const message = `This scan is ${other}. The receive form takes only a Model 19, so it was not attached and nothing was filled in.`;
      setSlipNote({ tone: 'warn', text: message });
      toast.warning('Not a Model 19', message);
      return;
    }
    if (!text.trim() || !isModel19(text)) return scanGiven(file, "This scan or photo couldn't be read as a Model 19.");
    attachScan(file);
    fromScan.current = true;
    fillFromModel19(parseModel19(rows));
  };

  const isVehicleName = (n?: string) => /vehicle|car\b|truck|pickup|hilux|toyota|isuzu|land\s*cruiser|motor\s*cycle|motor\s*bike|tractor|station\s*wagon|automobile/i.test(n ?? '');
  const isVehicleLike = category === AssetCategory.VEHICLE || category === AssetCategory.AGRI_MACHINERY || isVehicleName(name) || extraLines.some((l) => l.category === AssetCategory.VEHICLE || l.category === AssetCategory.AGRI_MACHINERY || isVehicleName(l.name));

  const vehicleAccessories: Model21Accessory[] = [
    { name: 'jack with handle', quantity: jackQty },
    { name: 'tire wrench', quantity: tireWrenchQty },
    { name: 'key', quantity: keyQty },
    { name: 'reserve tyre', quantity: reserveTyreQty },
    ...customAccessories
      .filter((c) => c.name.trim() && c.quantity > 0)
      .map((c) => ({ name: c.name.trim(), quantity: c.quantity })),
  ].filter((a) => a.quantity > 0);
  const tireList = tireSerials.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);

  // The lines added under the first one, as the server receives them
  const extraPayload = () => extraLines.map((l) => ({
    ifmisItemCode: l.ifmisCode?.trim() || undefined,
    name: l.name.trim(),
    category: l.category as AssetCategory,
    itemType: l.itemType as ItemType,
    unitCostETB: Number(l.unitPrice) || 0,
    condition: (l.condition as ItemCondition) || ItemCondition.NEW,
    uom: l.uom.trim(),
    itemCategoryDisplay: COMMON_CATEGORIES.find((c) => c.value === l.category)?.label,
    subInventory: l.subInventory?.trim() || undefined,
    quantity: l.quantity,
    totalAmount: (() => {
      const base = l.quantity * (Number(l.unitPrice) || 0);
      const vat = vatApplicable ? Math.round(base * 0.15 * 100) / 100 : 0;
      return base + (vatApplicable ? vat : Number(l.additionalCharges) || 0);
    })(),
    vatApplicable,
    additionalCharges: vatApplicable ? 0 : Number(l.additionalCharges) || 0,
    remark: l.remark?.trim() || remark.trim() || undefined,
  }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current || submitting) return;
    setFormError(null);

    // Each item needs what makes it a true record; nothing is made up for it. The unit price and the voucher's own
    // details (Model 19 No., source, store…) may still be completed later, as before.
    if (stillNeeded.length > 0) {
      // Said once, next to the button, and the first empty field is opened
      setShowMissing(true);
      focusMissing();
      return;
    }

    // Provide sensible fallbacks for unfulfilled / optional fields
    const effectiveCategory = (category || AssetCategory.IT_EQUIPMENT) as AssetCategory;
    const effectiveType = (itemType || ItemType.FIXED) as ItemType;
    const effectiveTransactionType = transactionType || "PO Receipt";
    const effectiveStoreLocId = storeLocationId || locations[0]?.id || "";
    const slipNo = ifmisSlipNumber.trim() || `PENDING-${Date.now()}`;
    const effectiveName = name.trim() || "Unspecified Item";
    const effectiveQty = Number(quantity) > 0 ? Number(quantity) : 1;
    const effectiveUom = uom.trim() || "EA";
    const effectiveUnitCost = Number(unitCostETB) >= 0 ? Number(unitCostETB) : 0;
    if (hasDuplicates) {
      const msg = duplicateMessage || 'Duplicate entrance is not permitted.';
      setFormError(msg);
      toast.error('Duplicate entrance not permitted', msg);
      return;
    }

    if (hasIntraFormDuplicates) {
      const msg = intraFormDuplicateMessage || 'Duplicate lines found in this voucher.';
      setFormError(msg);
      toast.error('Duplicate line in voucher', msg);
      return;
    }

    setSubmittingLock(true);
    const registeredById = user?.id || '';

    if (editItem) {
      if (editItem.status === ItemStatus.REJECTED) {
        toast.error('Rejected batch cannot be edited', 'This record was rejected and is archived. It cannot be modified.');
        setSubmittingLock(false);
        return;
      }
      try {
        const selectedCat = COMMON_CATEGORIES.find((c) => c.value === category);
        const slipUrl = copyFile ? (await api.uploadSlip(copyFile)).url : undefined;
        const isDraftRecord = editItem.status === ItemStatus.DRAFT;
        const res = await api.updateStockIn(editItem.id, {
          action: isDraftRecord ? 'SUBMIT_FOR_APPROVAL' : undefined,
          isDraft: false,
          name: effectiveName,
          category: effectiveCategory,
          itemType: effectiveType,
          serialNumber: serialNumber.trim() || undefined,
          unitCostETB: effectiveUnitCost,
          condition: (condition as ItemCondition) || editItem.condition || ItemCondition.NEW,
          storeLocationId: effectiveStoreLocId || editItem.storeLocationId,
          ifmisSlipNumber: slipNo,
          ifmisSlipDateGc,
          ifmisSlipAttachmentUrl: slipUrl,
          provisionType,
          ifmisItemCode: ifmisItemCode.trim() || undefined,
          poNumber: donation ? undefined : poNumber.trim() || undefined,
          transactionType: effectiveTransactionType,
          source: source.trim() || undefined,
          donor: donation ? source.trim() || undefined : undefined,
          buyer: donation ? undefined : buyer.trim() || undefined,
          programName: programName.trim() || undefined,
          uom: effectiveUom,
          subInventory: subInventory.trim() || undefined,
          itemCategoryDisplay: selectedCat?.label,
          lotBatchNo: lotBatchNo.trim() || undefined,
          printedPadFrom: printedPadFrom.trim() || undefined,
          printedPadTo: printedPadTo.trim() || undefined,
          quantity: effectiveQty,
          deliveredBy: deliveredBy.trim() || undefined,
          receivedByEmployeeId: receivedById || undefined,
          remark: item1Remark.trim() || remark.trim() || undefined,
          chassisNumber: chassisNumber.trim() || undefined,
          plateNo: plateNo.trim() || undefined,
          engineNo: engineNo.trim() || undefined,
          accessories: vehicleAccessories.length > 0 ? vehicleAccessories : undefined,
          tireNos: tireList.length > 0 ? tireList : undefined,
        });
        // Existing sibling items in the batch are updated too
        const existingLines = extraLines.filter((l) => !!l.id);
        const newLines = extraLines.filter((l) => !l.id);

        for (const line of existingLines) {
          const lineCat = COMMON_CATEGORIES.find((c) => c.value === line.category);
          await api.updateStockIn(line.id!, {
            action: isDraftRecord ? 'SUBMIT_FOR_APPROVAL' : undefined,
            isDraft: false,
            storeLocationId: effectiveStoreLocId || editItem.storeLocationId,
            ifmisSlipNumber: slipNo,
            ifmisSlipDateGc,
            ifmisSlipAttachmentUrl: slipUrl ?? editItem.ifmisSlipAttachmentUrl ?? undefined,
            name: line.name.trim(),
            category: (line.category || effectiveCategory) as AssetCategory,
            itemType: (line.itemType || effectiveType) as ItemType,
            condition: (line.condition as ItemCondition) || (condition as ItemCondition) || editItem.condition || ItemCondition.NEW,
            unitCostETB: Number(line.unitPrice) || 0,
            vatApplicable,
            additionalCharges: vatApplicable ? 0 : Number(line.additionalCharges) || 0,
            ifmisItemCode: line.ifmisCode?.trim() || undefined,
            provisionType,
            poNumber: donation ? undefined : poNumber.trim() || undefined,
            transactionType: effectiveTransactionType,
            source: source.trim() || undefined,
            donor: donation ? source.trim() || undefined : undefined,
            buyer: donation ? undefined : buyer.trim() || undefined,
            programName: programName.trim() || undefined,
            uom: line.uom || effectiveUom,
            subInventory: line.subInventory?.trim() || undefined,
            itemCategoryDisplay: lineCat?.label || selectedCat?.label,
            quantity: Number(line.quantity) || 1,
            deliveredBy: deliveredBy.trim() || undefined,
            receivedByEmployeeId: receivedById || undefined,
            remark: line.remark?.trim() || undefined,
          });
        }

        // Items added while correcting go on the same Model 19 slip, each as its own record waiting for approval
        if (newLines.length > 0) {
          try {
            const added = newLines.map((l) => ({
              ifmisItemCode: l.ifmisCode?.trim() || undefined,
              name: l.name.trim(),
              category: (l.category || effectiveCategory) as AssetCategory,
              itemType: (l.itemType || effectiveType) as ItemType,
              unitCostETB: Number(l.unitPrice) || 0,
              condition: (l.condition as ItemCondition) || ItemCondition.NEW,
              uom: (l.uom || effectiveUom).trim(),
              itemCategoryDisplay: COMMON_CATEGORIES.find((c) => c.value === l.category)?.label,
              subInventory: l.subInventory?.trim() || undefined,
              quantity: Number(l.quantity) || 1,
              totalAmount: (() => {
                const base = Number(l.quantity || 1) * Number(l.unitPrice || 0);
                const vat = vatApplicable ? Math.round(base * 0.15 * 100) / 100 : 0;
                return base + (vatApplicable ? vat : Number(l.additionalCharges) || 0);
              })(),
              vatApplicable,
              additionalCharges: vatApplicable ? 0 : Number(l.additionalCharges) || 0,
              remark: l.remark?.trim() || remark.trim() || undefined,
            }));
            await api.registerStockIn({
              ...added[0],
              action: isDraftRecord ? 'SUBMIT_FOR_APPROVAL' : undefined,
              isDraft: false,
              serialNumber: '',
              storeLocationId: effectiveStoreLocId || editItem.storeLocationId,
              ifmisSlipNumber: slipNo,
              ifmisSlipDateGc,
              ifmisSlipAttachmentUrl: slipUrl ?? editItem.ifmisSlipAttachmentUrl ?? undefined,
              isHistoricalData: false,
              registeredById,
              provisionType,
              poNumber: donation ? undefined : poNumber.trim() || undefined,
              transactionType: effectiveTransactionType,
              source: source.trim() || undefined,
              donor: donation ? source.trim() || undefined : undefined,
              buyer: donation ? undefined : buyer.trim() || undefined,
              programName: programName.trim() || undefined,
              deliveredBy: deliveredBy.trim() || undefined,
              receivedByEmployeeId: receivedById || undefined,
              items: added,
            });
          } catch (err: any) {
            // The correction is saved; the form stays open so the new items can be sent again
            const errMsg = err.message || 'Server error';
            setFormError(`${editItem.itemCode} was corrected, but the added items were not saved: ${errMsg}`);
            toast.error("Added items couldn't be saved", errMsg);
            return;
          }
        }
        const isMultiBatch = Boolean(editBatch && editBatch.length > 1);
        const totalItemsCount = 1 + extraLines.length;
        toast.success(
          isDraftRecord ? 'Submitted for approval' : 'Receipt updated',
          isDraftRecord
            ? `Model 19 #${slipNo} was submitted for Team Leader endorsement.`
            : isMultiBatch
              ? `Model 19 #${slipNo} (${totalItemsCount} items) was adjusted and resubmitted for Team Leader endorsement.`
              : extraLines.length > 0
                ? `${editItem.itemCode} was corrected and ${extraLines.length} item${extraLines.length === 1 ? '' : 's'} added to Model 19 #${slipNo}. All wait for Team Leader endorsement.`
                : `${editItem.itemCode} was corrected. ${returned ? 'It went back to the Team Leader for approval.' : 'It is still waiting for Team Leader endorsement.'}`
        );
        onSuccess(res);
      } catch (err: any) {
        const errMsg = err.message || 'Server error';
        setFormError(`Update failed: ${errMsg}`);
        toast.error("Receipt couldn't be updated", errMsg);
      } finally {
        setSubmittingLock(false);
      }
      return;
    }

    let stockInPayload: Parameters<typeof api.registerStockIn>[0] | undefined;

    try {
      const selectedCat = COMMON_CATEGORIES.find((c) => c.value === category);
      const itemsPayload = [{
        ifmisItemCode: ifmisItemCode.trim() || undefined,
        name: effectiveName,
        category: effectiveCategory,
        itemType: effectiveType,
        serialNumber: serialNumber.trim() || chassisNumber.trim() || undefined,
        unitCostETB: Number(unitCostETB) || 0,
        condition: (condition as ItemCondition) || ItemCondition.NEW,
        uom: effectiveUom,
        subInventory: subInventory.trim() || undefined,
        itemCategoryDisplay: selectedCat?.label,
        lotBatchNo: lotBatchNo.trim() || undefined,
        printedPadFrom: printedPadFrom.trim() || undefined,
        printedPadTo: printedPadTo.trim() || undefined,
        quantity: effectiveQty,
        totalAmount: (() => {
          const base = effectiveQty * effectiveUnitCost;
          const vat = vatApplicable ? Math.round(base * 0.15 * 100) / 100 : 0;
          return base + (vatApplicable ? vat : Number(additionalCharges) || 0);
        })(),
        vatApplicable,
        additionalCharges: vatApplicable ? 0 : Number(additionalCharges) || 0,
        remark: remark.trim() || undefined,
        chassisNumber: chassisNumber.trim() || undefined,
        plateNo: plateNo.trim() || undefined,
        engineNo: engineNo.trim() || undefined,
        accessories: vehicleAccessories.length > 0 ? vehicleAccessories : undefined,
        tireNos: tireList.length > 0 ? tireList : undefined,
      }, ...extraPayload()];

      const sourceUrl = ifmisFile ? (await api.uploadSlip(ifmisFile)).url : undefined;
      const slipUrl = signedFile ? (await api.uploadSlip(signedFile)).url : sourceUrl;

      stockInPayload = {
        name: name.trim(),
        category: category as AssetCategory,
        itemType: (itemType || effectiveType) as ItemType,
        ifmisItemCode: ifmisItemCode.trim() || undefined,
        serialNumber: serialNumber.trim() || chassisNumber.trim() || '',
        unitCostETB: Number(unitCostETB) || 0,
        condition: (condition as ItemCondition) || ItemCondition.NEW,
        storeLocationId: effectiveStoreLocId,
        ifmisSlipNumber: slipNo,
        ifmisSlipDateGc,
        ifmisSlipAttachmentUrl: slipUrl,
        ifmisSourceFileUrl: sourceUrl,
        isHistoricalData: false,
        registeredById,
        notes: item1Remark.trim() || remark.trim() || undefined,
        remark: item1Remark.trim() || remark.trim() || undefined,
        provisionType,
        poNumber: donation ? undefined : poNumber.trim() || undefined,
        transactionType: effectiveTransactionType,
        source: source.trim() || undefined,
        donor: donation ? source.trim() || undefined : undefined,
        buyer: donation ? undefined : buyer.trim() || undefined,
        programName: programName.trim() || undefined,
        deliveredBy: deliveredBy.trim() || undefined,
        receivedByEmployeeId: receiverId || undefined,
        chassisNumber: chassisNumber.trim() || undefined,
        plateNo: plateNo.trim() || undefined,
        engineNo: engineNo.trim() || undefined,
        accessories: vehicleAccessories.length > 0 ? vehicleAccessories : undefined,
        tireNos: tireList.length > 0 ? tireList : undefined,
        items: itemsPayload,
      };

      const res = await api.registerStockIn(stockInPayload);

      // Construct printable Model 19 voucher
      const targetStore = locations.find((l) => l.id === storeLocationId);
      const voucherItems: Model19LineItem[] = [{
        sNo: 1,
        itemCode: (itemType === ItemType.CONSUMABLE ? ifmisItemCode.trim() : '') || res.items?.[0]?.itemCode || res.item?.itemCode || '—',
        itemDescription: name.trim(),
        uom: uom.trim(),
        subInventory: subInventory.trim() || targetStore?.name || '',
        itemCategory: selectedCat?.label || category.replace(/_/g, ' '),
        itemType: itemType as ItemType,
        lotBatchNo: lotBatchNo.trim() || '',
        serialNo: serialNumber.trim() || '',
        printedPadFrom: printedPadFrom.trim() || '',
        printedPadTo: printedPadTo.trim() || '',
        quantity: Number(quantity) || 1,
        unitPrice: Number(unitCostETB) || 0,
        vatApplicable,
        additionalCharges: vatApplicable ? 0 : Number(additionalCharges) || 0,
        totalAmount,
        remark: item1Remark.trim() || remark.trim() || '',
      }, ...extraLines.map((l, i): Model19LineItem => ({
        sNo: i + 2,
        itemCode: (l.itemType === ItemType.CONSUMABLE ? l.ifmisCode : '') || res.items?.[i + 1]?.itemCode || '—',
        itemDescription: l.name.trim(),
        uom: l.uom.trim(),
        subInventory: l.subInventory?.trim() || targetStore?.name || '',
        itemCategory: COMMON_CATEGORIES.find((c) => c.value === l.category)?.label || String(l.category).replace(/_/g, ' '),
        itemType: l.itemType as ItemType,
        lotBatchNo: '',
        serialNo: '',
        printedPadFrom: '',
        printedPadTo: '',
        quantity: l.quantity,
        unitPrice: Number(l.unitPrice) || 0,
        totalAmount: (() => {
          const base = l.quantity * (Number(l.unitPrice) || 0);
          const vat = vatApplicable ? Math.round(base * 0.15 * 100) / 100 : 0;
          return base + (vatApplicable ? vat : Number(l.additionalCharges) || 0);
        })(),
        vatApplicable,
        additionalCharges: vatApplicable ? 0 : Number(l.additionalCharges) || 0,
        remark: l.remark?.trim() || remark.trim() || '',
      }))];

      const generatedVoucher: Model19Voucher = {
        approvalState: 'PENDING',
        invModel19No: slipNo,
        provisionType,
        poNumber: donation ? '—' : poNumber.trim() || '—',
        receivedDateGc: ifmisSlipDateGc,
        receivedDateEc: formatGcToEc(ifmisSlipDateGc),
        transactionType: transactionType || '—',
        source: source.trim() || '—',
        buyer: donation ? '—' : buyer.trim() || '—',
        programName: programName.trim(),
        storeLocationId,
        storeLocationName: targetStore?.siteName,
        deliveredByName: deliveredBy.trim(),
        receivedByName: receiverName,
        printedBy: user?.fullNameEn,
        items: voucherItems,
        grandTotal: totalAmount + extraTotal,
      };

      toast.success(
        'Receipt registered',
        extraLines.length > 0
          ? `${extraLines.length + 1} items (Model 19 #${slipNo}, Total ${formatETB(totalAmount + extraTotal)}) registered, each as its own record, and submitted for Team Leader verification.`
          : `Item "${name.trim()}" (Model 19 #${slipNo}, Total ${formatETB(totalAmount)}) registered and submitted for Team Leader verification.`
      );

      rememberForm(user?.id, 'receipt', { transactionType, storeLocationId });
      onSuccess(res, generatedVoucher);
    } catch (err: any) {
      const errMsg = err.message || 'Server error';
      // Soft duplicate warning: show a confirmation dialog instead of a hard error
      if (err.status === 409 && err.details?.code === 'POSSIBLE_DUPLICATE' && stockInPayload) {
        setDuplicateWarning({
          message: errMsg,
          conflicts: err.details.conflicts ?? [],
          retryPayload: stockInPayload,
        });
        setSubmittingLock(false);
        return;
      }
      setFormError(`The receipt could not be saved: ${errMsg}`);
    } finally {
      setSubmittingLock(false);
    }
  };

  const handleSaveDraft = async () => {
    if (isSubmittingRef.current || submitting) return;
    setFormError(null);

    const hasName = Boolean(name.trim() || extraLines.some((l) => l.name.trim()));
    const hasSlip = Boolean(ifmisSlipNumber.trim());

    if (!hasName && !hasSlip) {
      const msg = 'Please enter at least an item description or Model 19 number to save as draft.';
      setFormError(msg);
      toast.error('Cannot save empty draft', msg);
      return;
    }

    const effectiveCategory = (category || AssetCategory.IT_EQUIPMENT) as AssetCategory;
    const effectiveType = (itemType || ItemType.FIXED) as ItemType;
    const effectiveTransactionType = transactionType || "PO Receipt";
    const effectiveStoreLocId = storeLocationId || locations[0]?.id || "";
    const slipNo = ifmisSlipNumber.trim() || `DRAFT-${Date.now()}`;
    const effectiveName = name.trim() || extraLines[0]?.name?.trim() || "Draft Item";
    const effectiveQty = Number(quantity) > 0 ? Number(quantity) : 1;
    const effectiveUom = uom.trim() || "EA";
    const effectiveUnitCost = Number(unitCostETB) >= 0 ? Number(unitCostETB) : 0;

    setSubmittingLock(true);
    try {
      const selectedCat = COMMON_CATEGORIES.find((c) => c.value === category);
      const slipUrl = copyFile ? (await api.uploadSlip(copyFile).catch(() => ({ url: undefined }))).url : undefined;

      if (editItem) {
        await api.updateStockIn(editItem.id, {
          action: 'SAVE_AS_DRAFT',
          isDraft: true,
          name: effectiveName,
          category: effectiveCategory,
          itemType: effectiveType,
          serialNumber: serialNumber.trim() || undefined,
          unitCostETB: effectiveUnitCost,
          condition: (condition as ItemCondition) || editItem.condition || ItemCondition.NEW,
          storeLocationId: effectiveStoreLocId || editItem.storeLocationId,
          ifmisSlipNumber: slipNo,
          ifmisSlipDateGc,
          ifmisSlipAttachmentUrl: slipUrl || editItem.ifmisSlipAttachmentUrl || undefined,
          provisionType,
          ifmisItemCode: ifmisItemCode.trim() || undefined,
          poNumber: donation ? undefined : poNumber.trim() || undefined,
          transactionType: effectiveTransactionType,
          source: source.trim() || undefined,
          donor: donation ? source.trim() || undefined : undefined,
          buyer: donation ? undefined : buyer.trim() || undefined,
          programName: programName.trim() || undefined,
          uom: effectiveUom,
          subInventory: subInventory.trim() || undefined,
          itemCategoryDisplay: selectedCat?.label,
          lotBatchNo: lotBatchNo.trim() || undefined,
          printedPadFrom: printedPadFrom.trim() || undefined,
          printedPadTo: printedPadTo.trim() || undefined,
          quantity: effectiveQty,
          deliveredBy: deliveredBy.trim() || undefined,
          receivedByEmployeeId: receivedById || undefined,
          remark: item1Remark.trim() || remark.trim() || undefined,
          chassisNumber: chassisNumber.trim() || undefined,
          plateNo: plateNo.trim() || undefined,
          engineNo: engineNo.trim() || undefined,
          accessories: vehicleAccessories.length > 0 ? vehicleAccessories : undefined,
          tireNos: tireList.length > 0 ? tireList : undefined,
        });

        // Existing sibling lines
        const existingLines = extraLines.filter((l) => !!l.id);
        for (const line of existingLines) {
          const lineCat = COMMON_CATEGORIES.find((c) => c.value === line.category);
          await api.updateStockIn(line.id!, {
            action: 'SAVE_AS_DRAFT',
            isDraft: true,
            storeLocationId: effectiveStoreLocId || editItem.storeLocationId,
            ifmisSlipNumber: slipNo,
            ifmisSlipDateGc,
            ifmisSlipAttachmentUrl: slipUrl ?? editItem.ifmisSlipAttachmentUrl ?? undefined,
            name: line.name.trim() || 'Draft Item',
            category: (line.category || effectiveCategory) as AssetCategory,
            itemType: (line.itemType || effectiveType) as ItemType,
            condition: (line.condition as ItemCondition) || (condition as ItemCondition) || editItem.condition || ItemCondition.NEW,
            unitCostETB: Number(line.unitPrice) || 0,
            vatApplicable,
            additionalCharges: vatApplicable ? 0 : Number(line.additionalCharges) || 0,
            ifmisItemCode: line.ifmisCode?.trim() || undefined,
            provisionType,
            poNumber: donation ? undefined : poNumber.trim() || undefined,
            transactionType: effectiveTransactionType,
            source: source.trim() || undefined,
            donor: donation ? source.trim() || undefined : undefined,
            buyer: donation ? undefined : buyer.trim() || undefined,
            programName: programName.trim() || undefined,
            uom: line.uom || effectiveUom,
            subInventory: line.subInventory?.trim() || undefined,
            itemCategoryDisplay: lineCat?.label || selectedCat?.label,
            quantity: Number(line.quantity) || 1,
            deliveredBy: deliveredBy.trim() || undefined,
            receivedByEmployeeId: receivedById || undefined,
            remark: line.remark?.trim() || undefined,
          });
        }

        // Newly added lines to this draft batch
        const newLines = extraLines.filter((l) => !l.id);
        if (newLines.length > 0) {
          const added = newLines.map((l) => {
            const base = (Number(l.quantity) || 1) * (Number(l.unitPrice) || 0);
            const lineVat = vatApplicable ? Math.round(base * 0.15 * 100) / 100 : 0;
            const lineTotal = base + (vatApplicable ? lineVat : (Number(l.additionalCharges) || 0));
            return {
              ifmisItemCode: l.ifmisCode?.trim() || undefined,
              name: l.name.trim() || 'Draft Item',
              category: (l.category || effectiveCategory) as AssetCategory,
              itemType: (l.itemType || effectiveType) as ItemType,
              condition: (l.condition as ItemCondition) || (condition as ItemCondition) || editItem.condition || ItemCondition.NEW,
              serialNumber: '',
              unitCostETB: Number(l.unitPrice) || 0,
              uom: l.uom || effectiveUom,
              subInventory: l.subInventory?.trim() || undefined,
              itemCategoryDisplay: COMMON_CATEGORIES.find((c) => c.value === l.category)?.label || selectedCat?.label,
              quantity: Number(l.quantity) || 1,
              totalAmount: lineTotal,
              vatApplicable,
              additionalCharges: vatApplicable ? 0 : Number(l.additionalCharges) || 0,
              remark: l.remark?.trim() || undefined,
            };
          });
          await api.registerStockIn({
            action: 'SAVE_AS_DRAFT',
            isDraft: true,
            name: added[0].name,
            category: added[0].category,
            itemType: added[0].itemType,
            serialNumber: added[0].serialNumber,
            unitCostETB: added[0].unitCostETB,
            storeLocationId: effectiveStoreLocId || editItem.storeLocationId,
            ifmisSlipNumber: slipNo,
            ifmisSlipDateGc,
            ifmisSlipAttachmentUrl: slipUrl ?? editItem.ifmisSlipAttachmentUrl ?? undefined,
            isHistoricalData: false,
            registeredById: user?.id || '',
            provisionType,
            poNumber: donation ? undefined : poNumber.trim() || undefined,
            transactionType: effectiveTransactionType,
            source: source.trim() || undefined,
            donor: donation ? source.trim() || undefined : undefined,
            buyer: donation ? undefined : buyer.trim() || undefined,
            programName: programName.trim() || undefined,
            deliveredBy: deliveredBy.trim() || undefined,
            receivedByEmployeeId: receivedById || undefined,
            items: added,
          });
        }
        toast.success('Draft saved', `Draft for Model 19 #${slipNo} saved.`);
        onSuccess({ success: true, isDraft: true });
      } else {
        const allItems = [
          {
            ifmisItemCode: ifmisItemCode.trim() || undefined,
            name: effectiveName,
            category: effectiveCategory,
            itemType: effectiveType,
            serialNumber: serialNumber.trim() || chassisNumber.trim() || '',
            unitCostETB: effectiveUnitCost,
            condition: (condition as ItemCondition) || ItemCondition.NEW,
            uom: effectiveUom,
            subInventory: subInventory.trim() || undefined,
            itemCategoryDisplay: selectedCat?.label,
            lotBatchNo: lotBatchNo.trim() || undefined,
            printedPadFrom: printedPadFrom.trim() || undefined,
            printedPadTo: printedPadTo.trim() || undefined,
            quantity: effectiveQty,
            totalAmount,
            vatApplicable,
            additionalCharges: vatApplicable ? 0 : Number(additionalCharges) || 0,
            remark: item1Remark.trim() || remark.trim() || undefined,
            chassisNumber: chassisNumber.trim() || undefined,
            plateNo: plateNo.trim() || undefined,
            engineNo: engineNo.trim() || undefined,
            accessories: vehicleAccessories.length > 0 ? vehicleAccessories : undefined,
            tireNos: tireList.length > 0 ? tireList : undefined,
          },
          ...extraLines.map((l) => {
            const base = (Number(l.quantity) || 1) * (Number(l.unitPrice) || 0);
            const lineVat = vatApplicable ? Math.round(base * 0.15 * 100) / 100 : 0;
            const lineTotal = base + (vatApplicable ? lineVat : (Number(l.additionalCharges) || 0));
            return {
              ifmisItemCode: l.ifmisCode?.trim() || undefined,
              name: l.name.trim() || 'Draft Item',
              category: (l.category || effectiveCategory) as AssetCategory,
              itemType: (l.itemType || effectiveType) as ItemType,
              serialNumber: '',
              unitCostETB: Number(l.unitPrice) || 0,
              condition: (l.condition as ItemCondition) || ItemCondition.NEW,
              uom: l.uom || effectiveUom,
              subInventory: l.subInventory?.trim() || undefined,
              itemCategoryDisplay: COMMON_CATEGORIES.find((c) => c.value === l.category)?.label || selectedCat?.label,
              quantity: Number(l.quantity) || 1,
              totalAmount: lineTotal,
              vatApplicable,
              additionalCharges: vatApplicable ? 0 : Number(l.additionalCharges) || 0,
              remark: l.remark?.trim() || undefined,
            };
          }),
        ];

        const res = await api.registerStockIn({
          action: 'SAVE_AS_DRAFT',
          isDraft: true,
          name: effectiveName,
          category: effectiveCategory,
          itemType: effectiveType,
          serialNumber: serialNumber.trim() || chassisNumber.trim() || '',
          unitCostETB: effectiveUnitCost,
          storeLocationId: effectiveStoreLocId,
          ifmisSlipNumber: slipNo,
          ifmisSlipDateGc,
          ifmisSlipAttachmentUrl: slipUrl,
          isHistoricalData: false,
          registeredById: user?.id || '',
          provisionType,
          poNumber: donation ? undefined : poNumber.trim() || undefined,
          transactionType: effectiveTransactionType,
          source: source.trim() || undefined,
          donor: donation ? source.trim() || undefined : undefined,
          buyer: donation ? undefined : buyer.trim() || undefined,
          programName: programName.trim() || undefined,
          deliveredBy: deliveredBy.trim() || undefined,
          receivedByEmployeeId: receivedById || undefined,
          chassisNumber: chassisNumber.trim() || undefined,
          plateNo: plateNo.trim() || undefined,
          engineNo: engineNo.trim() || undefined,
          accessories: vehicleAccessories.length > 0 ? vehicleAccessories : undefined,
          tireNos: tireList.length > 0 ? tireList : undefined,
          items: allItems,
        });
        toast.success('Draft saved', `Draft for Model 19 #${slipNo} saved.`);
        onSuccess(res || { success: true, isDraft: true });
      }
    } catch (err: any) {
      const msg = err.message || 'Failed to save draft.';
      setFormError(msg);
      toast.error('Draft could not be saved', msg);
    } finally {
      setSubmittingLock(false);
    }
  };

  const input = (opts?: { mono?: boolean; align?: 'left' | 'right' | 'center'; invalid?: boolean }) => inputClass('emerald', opts);

  // Item 1 is a row of the items table like every other line
  const firstRow = (
    <tr className="align-top hover:bg-slate-50/50 transition-colors">
      <td className={`px-2 py-2.5 font-mono text-slate-400 text-center text-xs ${rowText}`}>1</td>
      <td className="px-2.5 py-2.5">
        {/* The hidden labels sit outside the spaced stack, so item 1 is as tall as every other row */}
        <label htmlFor="stock-in-item-name" className="sr-only">Item description</label>
        <div className="space-y-1.5">
          <input
            id="stock-in-item-name"
            type="text"
            placeholder="Item description (e.g. Dell Latitude 5440 Laptop)"
            value={name}
            // A long description is cut off in the cell; pointing at it shows all of it
            title={name || undefined}
            onChange={(e) => setName(e.target.value)}
            onBlur={fieldErrors.touch('itemName')}
            className={cellClass({ invalid: !!fieldErrors.error('itemName') || !!primaryDuplicateAs })}
          />
          {primaryDuplicateAs && (
            <p role="status" className="mt-0.5 text-[10px] font-semibold text-rose-600">
              Already received as {primaryDuplicateAs} (Model 19 No. {ifmisSlipNumber.trim()}). Duplicate entrance is not permitted.
            </p>
          )}
          {!primaryDuplicateAs && descInfo.count > 0 && (
            <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-sky-700 dark:text-sky-400 bg-sky-50 dark:bg-sky-950/40 px-2 py-0.5 rounded border border-sky-200 dark:border-sky-800">
              <span className="font-medium">
                Inventory note: {descInfo.count} item{descInfo.count > 1 ? 's' : ''} with similar description already in store
              </span>
              {descInfo.matches[0]?.storeName && (
                <span className="text-gray-500 dark:text-gray-400">
                  ({descInfo.matches[0].storeName})
                </span>
              )}
            </div>
          )}
        </div>
      </td>
      <td className="px-2 py-2.5">
        <label htmlFor="stock-in-ifmis-code" className="sr-only">IFMIS item code</label>
        <div className="space-y-1">
          <input
            id="stock-in-ifmis-code"
            type="text"
            required={false}
            placeholder={donation ? 'Optional' : 'e.g. 108101101.0021'}
            value={ifmisItemCode}
            onChange={(e) => changeIfmisCode(e.target.value)}
            onBlur={fieldErrors.touch('itemType')}
            className={cellClass({ mono: true, invalid: !donation && !!fieldErrors.error('itemType') })}
          />
          {!donation && (itemType || ifmisItemCode.trim()) ? (
            <ItemTypeTag
              type={itemType}
              code={ifmisItemCode}
              label="Item type"
              onToggle={() =>
                setItemType(
                  (itemType || itemTypeFromIfmisCode(ifmisItemCode) || ItemType.FIXED) === ItemType.CONSUMABLE ? ItemType.FIXED : ItemType.CONSUMABLE,
                )
              }
            />
          ) : (
            <span aria-label="Item type" className="sr-only">
              {itemType === ItemType.CONSUMABLE ? 'Consumable' : 'Fixed asset'}
            </span>
          )}
        </div>
      </td>
      <td className="px-2 py-2.5">
        <label htmlFor="stock-in-category" className="sr-only">Category</label>
        <select
          id="stock-in-category"
          value={category}
          onChange={(e) => setCategory(e.target.value as AssetCategory)}
          onBlur={fieldErrors.touch('category')}
          className={cellClass({ invalid: !!fieldErrors.error('category') })}
        >
          <option value="" disabled>Select…</option>
          {COMMON_CATEGORIES.map((c) => (
            <option key={c.value} value={c.value}>{c.label}</option>
          ))}
        </select>
      </td>
      <td className="px-1.5 py-2.5">
        <label htmlFor="stock-in-uom" className="sr-only">Unit of measure</label>
        <UomSelect
          id="stock-in-uom"
          ariaLabel="Unit of measure"
          value={uom}
          onChange={setUom}
          onBlur={fieldErrors.touch('uom')}
          invalid={!!fieldErrors.error('uom')}
        />
      </td>
      <td className="px-1.5 py-2.5">
        <label htmlFor="receipt-quantity" className="sr-only">Quantity</label>
        <QuantityInput
          id="receipt-quantity"
          min={0.0001}
          value={quantity}
          onChange={setQuantity}
          disabled={fixedOne}
          title={fixedOne ? 'A fixed asset is one item' : undefined}
          className={cellClass({ align: 'center', mono: true })}
        />
      </td>
      <td className="px-2 py-2.5">
        <label htmlFor="stock-in-unit-cost" className="sr-only">Unit price (ETB)</label>
        <MoneyInput
          id="stock-in-unit-cost"
          suffix=""
          value={unitCostETB}
          onChange={setUnitCostETB}
          onBlur={fieldErrors.touch('unitCost')}
          invalid={!!fieldErrors.error('unitCost')}
          placeholder="0.00"
          inputClassName="!h-9 !px-2.5 !text-xs font-medium !rounded-md"
        />
      </td>
      <td className="px-2 py-2.5">
        <label htmlFor="stock-in-addl-charges" className="sr-only">Additional charges (ETB)</label>
        <MoneyInput
          id="stock-in-addl-charges"
          aria-label="Item 1 additional charges"
          suffix=""
          disabled={vatApplicable}
          value={vatApplicable ? 0 : additionalCharges}
          onChange={setAdditionalCharges}
          placeholder="0.00"
          title={vatApplicable ? 'Additional charges not allowed when price includes VAT' : undefined}
          inputClassName={`!h-9 !px-2.5 !text-xs !rounded-md ${vatApplicable ? 'bg-slate-100 text-slate-400 cursor-not-allowed opacity-60' : ''}`}
        />
      </td>
      <td className={`px-2.5 py-2.5 text-right font-mono tabular-nums text-slate-800 font-semibold text-xs whitespace-nowrap ${rowText}`}>
        {money(totalAmount)} <span className="text-[10px] text-slate-400 font-normal">ETB</span>
        {vatApplicable && vat1 > 0 && <span className="block text-[10px] font-normal text-emerald-700">incl. VAT {money(vat1)}</span>}
      </td>
      <td className="px-1 py-2.5 text-center" />
    </tr>
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) {
        e.preventDefault();
        e.stopPropagation();
        handleSaveDraft();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleSaveDraft]);

  return (
    <form
      id="stock-in-form"
      onSubmit={handleSubmit}
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) {
          e.preventDefault();
          e.stopPropagation();
          handleSaveDraft();
        } else {
          submitOnCtrlEnter(!submitting)(e);
        }
      }}
      className="space-y-6"
    >
      <FormError message={formError} />

      {/* Cross-voucher duplicate warning confirmation dialog */}
      {duplicateWarning && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 space-y-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="flex-1">
              <h3 className="text-sm font-bold text-amber-900">Possible Duplicate Item</h3>
              <p className="text-xs text-amber-800 mt-1 leading-relaxed">{duplicateWarning.message}</p>
            </div>
          </div>
          <div className="space-y-2">
            {duplicateWarning.conflicts.map((c, i) => (
              <div key={i} className="rounded border border-amber-200 bg-white px-3 py-2 text-xs">
                <div className="font-semibold text-slate-800">{c.newItemName}</div>
                <div className="text-slate-500 mt-0.5">
                  Already registered as{' '}
                  <span className="font-mono font-bold text-slate-700">{c.existingItemCode}</span>{' '}
                  ({c.existingItemName}) on Model 19{' '}
                  <span className="font-mono font-bold text-slate-700">#{c.existingSlipNumber}</span>{' '}
                  <span className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-semibold ${c.existingStatus === 'AVAILABLE' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                    {c.existingStatus.replace(/_/g, ' ')}
                  </span>
                </div>
              </div>
            ))}
          </div>
          <div className="flex gap-2 justify-end pt-1">
            <button
              type="button"
              onClick={() => setDuplicateWarning(null)}
              className="rounded px-3 py-1.5 text-xs font-semibold border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
            >
              Cancel — go back and review
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={async () => {
                if (isSubmittingRef.current || submitting) return;
                setSubmittingLock(true);
                try {
                  const res = await api.registerStockIn({ ...duplicateWarning.retryPayload, allowDuplicate: true });
                  setDuplicateWarning(null);
                  toast.success('Receipt registered', `Item registered despite existing similar asset.`);
                  onSuccess(res);
                } catch (err: any) {
                  setDuplicateWarning(null);
                  setFormError(`The receipt could not be saved: ${err.message || 'Server error'}`);
                } finally {
                  setSubmittingLock(false);
                }
              }}
              className="rounded px-3 py-1.5 text-xs font-semibold bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-50"
            >
              {submitting ? 'Registering…' : 'Register anyway — this is a different physical asset'}
            </button>
          </div>
        </div>
      )}

      {/* The Model 19 PDF first: it fills in most of what follows */}
      <div className="space-y-2">
        <FileDropField
          label="Read IFMIS PDF or photo (Model 19)"
          accent="emerald"
          required={false}
          fileName={ifmisFile?.name ?? ''}
          accept={SLIP_ACCEPT_ATTR}
          onChange={handleSlipSelected}
          file={ifmisFile}
          emptyText="Click to choose the Model 19 PDF saved from IFMIS, or a photo"
          hint="The form fills itself in from it. The signed, scanned copy goes under Store and signatures."
        />
        {slipNote && (
          <FormNotice icon={FileText} tone={slipNote.tone}>
            <span role="status">{slipNote.text}</span>
          </FormNotice>
        )}
      </div>

      <Part title="Voucher">
        <FieldGrid cols={4}>
          <Field label="Model 19 No." optional htmlFor="stock-in-model19" error={fieldErrors.error('model19No')}>
            <input
              id="stock-in-model19"
              type="text"
                            placeholder="e.g. 0000044"
              value={ifmisSlipNumber}
              onChange={(e) => setIfmisSlipNumber(e.target.value)}
              onBlur={fieldErrors.touch('model19No')}
              className={`${input({ mono: true, invalid: !!fieldErrors.error('model19No') })} font-semibold`}
            />
            {checkingSlip && (
              <span className="block mt-0.5 text-[10px] text-slate-500 font-normal">Checking voucher…</span>
            )}
            {dbSlipInfo.exists && !isEdit && (
              <p className="mt-1 text-[10px] text-amber-800 bg-amber-50 rounded px-1.5 py-0.5 border border-amber-200">
                Notice: Model 19 No. {dbSlipInfo.checkedSlip} already has {dbSlipInfo.count} item{dbSlipInfo.count === 1 ? '' : 's'} registered{dbSlipInfo.items[0]?.storeName ? ` (${dbSlipInfo.items[0].storeName})` : ''}.
              </p>
            )}
          </Field>

          <Field label="PO number" optional htmlFor="stock-in-po" hint="As printed on the Model 19">
            <input id="stock-in-po" type="text" placeholder="e.g. PO-2024-001" value={poNumber} onChange={(e) => setPoNumber(e.target.value)} className={input({ mono: true })} />
            {checkingPo && (
              <span className="block mt-0.5 text-[10px] text-slate-500 font-normal">Checking PO history…</span>
            )}
            {dbPoInfo.exists && !isEdit && !isExactDuplicateVoucher && (
              <p className="mt-1 text-[10px] text-blue-700 bg-blue-50 rounded px-1.5 py-0.5 border border-blue-200">
                PO delivery history: {dbPoInfo.receiptCount} prior receipt{dbPoInfo.receiptCount === 1 ? '' : 's'} recorded ({dbPoInfo.totalItems} items total).
              </p>
            )}
            {isExactDuplicateVoucher && (
              <p className="mt-1 text-[10px] font-semibold text-rose-700 bg-rose-50 rounded px-1.5 py-0.5 border border-rose-200">
                Warning: Model 19 #{ifmisSlipNumber.trim()} under PO #{poNumber.trim()} has already been registered in the system.
              </p>
            )}
          </Field>

          <Field label="Received date (G.C.)" optional hint={`${formatGcToEc(ifmisSlipDateGc)} E.C.`} htmlFor="stock-in-slip-date">
            <input id="stock-in-slip-date" type="date" value={ifmisSlipDateGc} onChange={(e) => setIfmisSlipDateGc(e.target.value)} className={input()} />
          </Field>

          <Field label="Transaction type" optional htmlFor="stock-in-transaction-type" error={fieldErrors.error('transactionType')}>
            <select id="stock-in-transaction-type" value={transactionType} onChange={(e) => setTransactionType(e.target.value)} onBlur={fieldErrors.touch('transactionType')} className={input({ invalid: !!fieldErrors.error('transactionType') })}>
              <option value="" disabled>Select…</option>
              {TRANSACTION_TYPES.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </Field>

          {donation ? (
            <Field label="Donor / Sponsoring organization" optional htmlFor="stock-in-source" hint="Organization or agency providing this donation (e.g. FAO, World Bank, GIZ, USAID)">
              <input
                id="stock-in-source"
                type="text"
                placeholder="e.g. FAO, World Bank, GIZ, Embassy of..."
                value={source}
                onChange={(e) => setSource(e.target.value)}
                className={input()}
              />
            </Field>
          ) : (
            <>
              <Field label="Source (supplier / vendor)" optional htmlFor="stock-in-source" error={fieldErrors.error('source')}>
                <input
                  id="stock-in-source"
                  type="text"
                  placeholder="Supplier or vendor name"
                  value={source}
                  onChange={(e) => setSource(e.target.value)}
                  onBlur={fieldErrors.touch('source')}
                  className={input({ invalid: !!fieldErrors.error('source') })}
                />
              </Field>

              <Field label="Buyer" optional htmlFor="stock-in-buyer">
                <input id="stock-in-buyer" type="text" placeholder="Procurement officer" value={buyer} onChange={(e) => changeBuyer(e.target.value)} className={input()} />
              </Field>
            </>
          )}

          <Field label="Program / project" optional htmlFor="stock-in-program">
            <ProgramSelect id="stock-in-program" value={programName} onChange={setProgramName} className={input()} />
          </Field>
        </FieldGrid>
      </Part>

      <Part title={`Items (${extraLines.length + 1})`}>
        <p className="-mt-1 mb-2 text-[11px] text-slate-500">
          {!donation
            ? `${ITEM_CODE_RULE} Click the badge under a code to change the type.`
            : 'IFMIS inventory item codes are optional for donation receipts.'}
        </p>
        <ReceiptItems
          first={firstRow}
          lines={linesWithDuplicates}
          donation={donation}
          vatApplicable={vatApplicable}
          onChange={setExtraLines}
          onAdd={() => setExtraLines((lines) => [...lines, blankLine()])}
          total={totalAmount + extraTotal}
          vatTotal={vatApplicable ? vatTotal : 0}
          vatControl={
            donation ? undefined : (
              <label
                htmlFor="stock-in-vat-master"
                className="inline-flex items-center gap-1.5 cursor-pointer select-none rounded border border-emerald-200 bg-emerald-50/80 px-2 py-1 transition-colors hover:bg-emerald-100/80"
                title="15% VAT is added to every item; other charges can't be added with it"
              >
                <input
                  id="stock-in-vat-master"
                  aria-label="VAT applicable (15% for all items)"
                  type="checkbox"
                  checked={vatApplicable}
                  onChange={(e) => handleToggleVat(e.target.checked)}
                  className="h-3.5 w-3.5 cursor-pointer rounded border-slate-300 accent-emerald-600"
                />
                <span className="text-xs font-semibold text-emerald-800">15% VAT (all items)</span>
              </label>
            )
          }
        />
      </Part>

      <Part title="Store and signatures">
        <FieldGrid>
          <Field label="Receiving store" optional htmlFor="stock-in-store">
            <select id="stock-in-store" value={storeId} onChange={(e) => chooseStore(e.target.value)} className={input()}>
              <option value="" disabled>Select…</option>
              {stores.map(([id, name]) => (
                <option key={id} value={id}>{name}</option>
              ))}
            </select>
          </Field>

          <StoreManField
            id="stock-in-received-by"
            label="Received by (store man)"
            keepers={storeMen}
            ready={keepers.ready}
            storeName={keepers.storeName(storeId)}
            hasStore={!!storeId}
            value={receivedById}
            onChange={setReceivedById}
            current={isEdit ? receivedBy || undefined : undefined}
            required={false}
          />

          <Field label="Delivered by" optional htmlFor="stock-in-delivered-by">
            <input
              id="stock-in-delivered-by"
              type="text"
              placeholder="Same as the buyer, unless typed here"
              value={deliveredBy}
              onChange={(e) => changeDeliveredBy(e.target.value)}
              className={input()}
            />
          </Field>
        </FieldGrid>
        {showScannedSlipField && (

          <FileDropField
            label="Signed copy"
            accent="emerald"
            required={false}
            fileName={signedFileName}
            accept={SLIP_ACCEPT_ATTR}
            onChange={handleSignedSelected}
            file={signedFile}
            savedUrl={editItem?.ifmisSlipAttachmentUrl}
            emptyText="Click to attach the signed Model 19, scanned"
            hint={`The IFMIS printout with its signatures, as a scan or photo (PDF, PNG, JPEG or WEBP, up to 10 MB).${isAttachmentRequired ? '' : ' Until it is added, the IFMIS PDF is kept as the copy.'}`}
          />

        )}
      </Part>

      {/* Optional: vehicle details and remarks, folded until wanted */}
      <More summary="vehicle details, remarks" filled={Boolean(remark.trim() || showVehicle || isVehicleLike || chassisNumber.trim() || plateNo.trim() || engineNo.trim() || tireSerials.trim() || customAccessories.length > 0)}>
        {/* ── Vehicle and machinery details: chassis, plate, engine, accessories & spare parts ── */}
        {!(showVehicle || isVehicleLike || !!(chassisNumber.trim() || plateNo.trim() || engineNo.trim() || tireSerials.trim() || customAccessories.length > 0)) ? (
          <div className="rounded-lg border border-dashed border-emerald-300 bg-emerald-50/50 p-3 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="p-2 bg-emerald-100 rounded-md text-emerald-800">
                <Car className="h-4 w-4" />
              </div>
              <div>
                <p className="text-xs font-semibold text-slate-800">Vehicle & Machinery Details</p>
                <p className="text-[11px] text-slate-500">Record chassis number, plate, engine, accessories checklist, and spare parts.</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowVehicle(true)}
              className="inline-flex items-center gap-1.5 rounded-[3px] px-2.5 py-1 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 transition cursor-pointer shadow-sm select-none"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add vehicle details</span>
            </button>
          </div>
        ) : (
          <Part
            title="Vehicle details"
            aside={
              !isVehicleLike ? (
                <button
                  type="button"
                  onClick={() => {
                    setShowVehicle(false);
                    setChassisNumber('');
                    setPlateNo('');
                    setEngineNo('');
                    setJackQty(0);
                    setTireWrenchQty(0);
                    setKeyQty(0);
                    setReserveTyreQty(0);
                    setCustomAccessories([]);
                    setTireSerials('');
                  }}
                  className="text-xs text-slate-400 hover:text-rose-600 transition cursor-pointer"
                >
                  Remove vehicle details
                </button>
              ) : undefined
            }
          >
            <div className="space-y-3.5">
              <FieldGrid>
                <Field label="Chassis number" optional htmlFor="stock-in-chassis">
                  <input
                    id="stock-in-chassis"
                    type="text"
                    placeholder="e.g. JTEBB71JX07008920"
                    value={chassisNumber}
                    onChange={(e) => setChassisNumber(e.target.value)}
                    className={input({ mono: true })}
                  />
                </Field>
                <Field label="Plate number" optional htmlFor="stock-in-plate">
                  <input
                    id="stock-in-plate"
                    type="text"
                    placeholder="e.g. 4-23794"
                    value={plateNo}
                    onChange={(e) => setPlateNo(e.target.value)}
                    className={input({ mono: true })}
                  />
                </Field>
                <Field label="Engine number" optional htmlFor="stock-in-engine">
                  <input
                    id="stock-in-engine"
                    type="text"
                    placeholder="e.g. 1HZ-0641864"
                    value={engineNo}
                    onChange={(e) => setEngineNo(e.target.value)}
                    className={input({ mono: true })}
                  />
                </Field>
              </FieldGrid>

              <FieldGrid cols={4}>
                <Field label="Jack with handle (qty)" htmlFor="stock-in-jack">
                  <QuantityInput id="stock-in-jack" value={jackQty} onChange={setJackQty} />
                </Field>
                <Field label="Tyre wrench (qty)" htmlFor="stock-in-wrench">
                  <QuantityInput id="stock-in-wrench" value={tireWrenchQty} onChange={setTireWrenchQty} />
                </Field>
                <Field label="Keys (qty)" htmlFor="stock-in-keys">
                  <QuantityInput id="stock-in-keys" value={keyQty} onChange={setKeyQty} />
                </Field>
                <Field label="Reserve tyre (qty)" htmlFor="stock-in-reserve">
                  <QuantityInput id="stock-in-reserve" value={reserveTyreQty} onChange={setReserveTyreQty} />
                </Field>
              </FieldGrid>

              {/* Custom spare parts & accessories */}
              <div className="space-y-2 pt-1 border-t border-slate-100">
                <div className="flex items-center justify-between">
                  <div className="space-y-0.5">
                    <span className="text-xs font-semibold text-slate-700">Other spare parts & accessories</span>
                    <p className="text-[11px] text-slate-500">Add any additional vehicle spare parts, tools, or items not listed above.</p>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddCustomAccessory}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[3px] border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-xs font-semibold text-emerald-800 transition cursor-pointer select-none"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add custom spare part</span>
                  </button>
                </div>

                {customAccessories.length > 0 && (
                  <div className="space-y-2 pt-1">
                    {customAccessories.map((part, index) => (
                      <div
                        key={part.id}
                        className="flex items-center gap-2.5 p-2 bg-slate-50/80 border border-slate-200 rounded-md"
                      >
                        <div className="flex-1">
                          <label htmlFor={`stock-in-custom-part-${part.id}`} className="sr-only">Spare part name</label>
                          <input
                            id={`stock-in-custom-part-${part.id}`}
                            type="text"
                            placeholder="e.g. Fire extinguisher, First aid kit, Jumper cables, Tool kit..."
                            value={part.name}
                            onChange={(e) => handleUpdateCustomAccessory(part.id, { name: e.target.value })}
                            className={input({ mono: false })}
                            aria-label={`Spare part name ${index + 1}`}
                          />
                        </div>
                        <div className="w-28 shrink-0">
                          <QuantityInput
                            id={`stock-in-custom-qty-${part.id}`}
                            value={part.quantity}
                            onChange={(val) => handleUpdateCustomAccessory(part.id, { quantity: val })}
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveCustomAccessory(part.id)}
                          title="Remove spare part"
                          aria-label={`Remove spare part ${part.name || index + 1}`}
                          className="p-1.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <Field label="Tyre serial numbers" optional htmlFor="stock-in-tires" hint="Separate with commas or new lines">
                <input
                  id="stock-in-tires"
                  type="text"
                  placeholder="e.g. R240514711, R240504703, R240504594"
                  value={tireSerials}
                  onChange={(e) => setTireSerials(e.target.value)}
                  className={input({ mono: true })}
                />
              </Field>
            </div>
          </Part>
        )}

        <Field label="Remarks" optional htmlFor="stock-in-remarks" hint="Anything the approvers should know, e.g. why there is no proper Model 19. Kept on every item and printed on the voucher.">
          <textarea
            id="stock-in-remarks"
            rows={2}
            maxLength={500}
            placeholder={donation ? "e.g. Received under project grant agreement, diplomatic delivery…" : "e.g. Received without a proper Model 19: …"}
            value={remark}
            onChange={(e) => setRemark(e.target.value)}
            className={`${input()} h-auto resize-y py-2`}
          />
        </Field>
      </More>

      {/* The slip itself, open under the form, to check what was filled in against it */}
      <SlipPreview ifmisFile={ifmisFile} signedFile={signedFile} savedUrl={editItem?.ifmisSlipAttachmentUrl} />


      <FormFooter
        accent="emerald"
        submitting={submitting}
        onSaveDraft={handleSaveDraft}
        saveDraftLabel="Save as Draft"
        saveDraftDisabled={submitting}
        submitLabel={
          isEdit && editItem?.status !== ItemStatus.DRAFT
            ? editBatch && editBatch.length > 1
              ? returned
                ? `Save and resubmit ${extraLines.length + 1} items`
                : `Save changes (${extraLines.length + 1} items)`
              : extraLines.length > 0
                ? `Save changes and add ${extraLines.length} item${extraLines.length === 1 ? '' : 's'}`
                : returned
                  ? 'Save and resubmit'
                  : 'Save changes'
            : extraLines.length > 0
              ? `Submit ${extraLines.length + 1} items for approval`
              : 'Submit for approval'
        }
        allowIncomplete={true}
        submitDisabled={hasDuplicates || hasIntraFormDuplicates || confirming !== null}
        note={
          confirming ? (
            <span role="alertdialog" aria-label="Discard what you've entered?" className="inline-flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-800">
              {confirming === 'reset' ? 'Clear the form? What you entered will be lost.' : "Close the form? What you entered won't be saved."}
              <button
                type="button"
                onClick={() => {
                  const what = confirming;
                  setConfirming(null);
                  if (what === 'reset') handleReset();
                  else onCancel();
                }}
                className="rounded-[3px] border border-rose-300 bg-white px-2 py-1 text-rose-700 hover:bg-rose-50 cursor-pointer"
              >
                {confirming === 'reset' ? 'Clear' : 'Discard'}
              </button>
              <button
                type="button"
                autoFocus
                onClick={() => setConfirming(null)}
                className="rounded-[3px] border border-slate-300 bg-white px-2 py-1 text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Keep editing
              </button>
            </span>
          ) : hasDuplicates ? (
            <span className="font-semibold text-rose-600">
              {duplicateMessage}
            </span>
          ) : hasIntraFormDuplicates ? (
            <span className="font-semibold text-amber-700">
              {intraFormDuplicateMessage}
            </span>
          ) : showMissing && stillNeeded.length > 0 ? (
            <span role="alert" className="font-semibold text-amber-800">
              {`Still needed before submitting: ${stillNeeded.join('; ')}.`}
            </span>
          ) : undefined
        }
        onCancel={askCancel}
        onReset={isEdit ? undefined : askReset}
      />
    </form>
  );
};


/**
 * Model 19 voucher for a registration. Records received on the same slip print together;
 * units issued off a registration print under their registration.
 */
export const buildModel19Voucher = (record: ItemWithRelations, allItems: ItemWithRelations[], printedBy?: string, approval?: TransactionApproval): Model19Voucher => {
  const item = (record.parentItemId && allItems.find((i) => i.id === record.parentItemId)) || record;
  const registrations = allItems.filter((i) => !i.parentItemId);
  // The lines of this receipt: the same Model 19 No. and PO, in the order they were entered. A rejected attempt on
  // the same number is another receipt, so it prints only with other rejected lines (as on its own voucher).
  const key = slipKey(item.ifmisSlipNumber, item.poNumber);
  const rejectedItem = item.status === ItemStatus.REJECTED;
  const siblingItems = key
    ? registrations
        .filter((i) => slipKey(i.ifmisSlipNumber, i.poNumber) === key && (i.status === ItemStatus.REJECTED) === rejectedItem)
        .sort((a, b) => String(a.createdAt ?? a.createdAtGc ?? '').localeCompare(String(b.createdAt ?? b.createdAtGc ?? '')) || a.itemCode.localeCompare(b.itemCode, undefined, { numeric: true }))
    : [];
  const targetItems = siblingItems.length > 0 ? siblingItems : [item];

  const isDonation = item.provisionType === 'DONATION';
  const voucherItems: Model19LineItem[] = targetItems.map((it, idx) => {
    const qty = it.balance?.total || Number(it.quantity) || 1;
    const base = (Number(it.unitCostETB) || 0) * qty;
    const lineTotal = (it.totalAmount !== undefined && it.totalAmount !== null && Number(it.totalAmount) > 0
      ? Number(it.totalAmount)
      : (() => {
          const vat = it.vatApplicable ? Math.round(base * 0.15 * 100) / 100 : 0;
          return base + (it.vatApplicable ? vat : Number(it.additionalCharges) || 0);
        })());

    return {
      id: it.id,
      sNo: idx + 1,
      // The IFMIS item code, as IFMIS prints it on the Model 19; the record code only for an older record without one
      itemCode: it.ifmisItemCode || it.itemCode,
      itemDescription: it.name,
      uom: it.uom || 'EA',
      subInventory: it.subInventory || item.storeLocation?.roomNumber || '—',
      itemCategory: categoryLabel(it),
      itemType: it.itemType,
      lotBatchNo: it.lotBatchNo || '',
      serialNo: displaySerialNumber(it.serialNumber) === '—' ? '' : it.serialNumber,
      printedPadFrom: it.printedPadFrom || '',
      printedPadTo: it.printedPadTo || '',
      quantity: qty,
      unitPrice: Number(it.unitCostETB) || 0,
      vatApplicable: it.vatApplicable,
      additionalCharges: it.additionalCharges,
      totalAmount: lineTotal,
      // Notes hold the saved form data for newer items: only plain-text notes belong on the slip
      remark: it.remark || (it.notes && !it.notes.trim().startsWith('{') && !it.notes.trim().startsWith('Program:') ? it.notes : ''),
    };
  });

  const grandTotal = voucherItems.reduce((acc, curr) => acc + curr.totalAmount, 0);
  // The Team Leader's and the Department Head's (or CEO's) signature and stamp go on once they have signed off;
  // without the request at hand, a record that left "pending" was approved
  const pending = item.status === ItemStatus.PENDING_STOCK_IN;
  const rejected = item.status === ItemStatus.REJECTED || approval?.status === 'REJECTED';
  const approved = approval ? approval.status === 'APPROVED' : !pending && !rejected;
  const endorsed = approved || (!!approval && !rejected && approval.currentStage >= 2);

  return {
    approvalState: approval?.status === 'CANCELLED' ? 'CANCELLED' : approval?.status === 'REJECTED' || rejected ? 'REJECTED' : pending ? 'PENDING' : undefined,
    approvalNote: approvalNoteOf(approval),
    invModel19No: item.ifmisSlipNumber,
    provisionType: item.provisionType,
    poNumber: item.poNumber || '—',
    receivedDateGc: item.ifmisSlipDateGc,
    receivedDateEc: item.ifmisSlipDateEc || formatGcToEc(item.ifmisSlipDateGc),
    transactionType: item.transactionType || '—',
    source: item.source || '—',
    buyer: item.buyer || '—',
    programName: item.programName || '',
    storeLocationId: item.storeLocationId,
    storeLocationName: item.storeLocation?.siteName,
    deliveredByName: item.deliveredBy,
    receivedByName: item.receivedBy,
    printedBy,
    items: voucherItems,
    grandTotal,
    signatories: [
      { label: 'Delivered By', name: item.deliveredBy },
      { label: 'Received By', name: item.receivedBy },
      getEndorserSignatory(approval, { isEndorsed: endorsed }),
      // The Chief Director signs when the receipt's grand total is above 10 million birr, as the approval goes
      getAuthorizerSignatory(approval, { isApproved: approved, totalAmount: grandTotal }),
    ],
  };
};
