import React from 'react';
import { Employee, ItemWithRelations } from '../../types/asset-management';
import { valueOf } from '../../utils/item-cost';
import { displaySerialNumber, printedTag } from '../../utils/asset-tag';
import { getTodayGcAndEc } from '../../utils/eth-date';
import {
  VoucherShell,
  VoucherDetails,
  VoucherTotals,
  VoucherSignatures,
  formatVoucherAmount,
  orDash,
  VOUCHER_TABLE_WRAP,
  VOUCHER_TABLE,
  VOUCHER_HEAD_ROW,
  VOUCHER_TH,
  VOUCHER_BODY,
  VOUCHER_TD,
} from './VoucherLayout';

/**
 * Everything one person holds today, on one sheet they sign: for a handover, a clearance when they leave, or a
 * physical check. It prints the register as it stands; it is not a voucher and changes nothing.
 */

interface CustodyListModalProps {
  isOpen: boolean;
  onClose: () => void;
  person: Employee;
  /** The person's directorate, as named in the register */
  directorate?: string;
  items: ItemWithRelations[];
  /** When each record came to the person, as the page shows it */
  sinceOf: (item: ItemWithRelations) => string;
  printedBy?: string;
}

export const CustodyListModal: React.FC<CustodyListModalProps> = ({ isOpen, onClose, person, directorate, items, sinceOf, printedBy }) => {
  if (!isOpen) return null;
  const today = getTodayGcAndEc();
  const rows = items.map((i) => {
    const units = Number(i.quantity) || 1;
    return { item: i, units, value: valueOf(i, units) };
  });
  const total = rows.reduce((sum, r) => sum + r.value, 0);
  return (
    <VoucherShell
      isOpen={isOpen}
      onClose={onClose}
      model="Custody list"
      toolbarTitle={`Custody list: ${person.fullNameEn}`}
      title="Custody list of assets held"
      number=""
      printedBy={printedBy}
    >
      <VoucherDetails
        fields={[
          { label: 'Name', value: person.fullNameEn },
          { label: 'Employee ID', value: person.payrollId, mono: true },
          { label: 'Job title', value: person.jobTitle },
          { label: 'Directorate', value: directorate },
          { label: 'As of', value: `${today.ecFormattedEn} (${today.gc})` },
          { label: 'Records held', value: `${rows.length}` },
        ]}
      />

      <div className={VOUCHER_TABLE_WRAP}>
        <table className={VOUCHER_TABLE} aria-label={`Assets held by ${person.fullNameEn}`}>
          <thead>
            <tr className={VOUCHER_HEAD_ROW}>
              <th className={VOUCHER_TH}>No.</th>
              <th className={VOUCHER_TH}>Item</th>
              <th className={VOUCHER_TH}>Tag</th>
              <th className={VOUCHER_TH}>Serial number</th>
              <th className={`${VOUCHER_TH} text-right`}>Quantity</th>
              <th className={`${VOUCHER_TH} text-right`}>Value (ETB)</th>
              <th className={VOUCHER_TH}>Since</th>
            </tr>
          </thead>
          <tbody className={VOUCHER_BODY}>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={7} className={`${VOUCHER_TD} text-center`}>
                  Holds no assets.
                </td>
              </tr>
            ) : (
              rows.map((r, n) => (
                <tr key={r.item.id}>
                  <td className={VOUCHER_TD}>{n + 1}</td>
                  <td className={VOUCHER_TD}>{r.item.name}</td>
                  <td className={`${VOUCHER_TD} font-mono`}>{printedTag(r.item)}</td>
                  <td className={`${VOUCHER_TD} font-mono`}>{orDash(displaySerialNumber(r.item.serialNumber))}</td>
                  <td className={`${VOUCHER_TD} text-right`}>
                    {r.units} {r.item.uom || 'EA'}
                  </td>
                  <td className={`${VOUCHER_TD} text-right font-mono`}>{formatVoucherAmount(r.value)}</td>
                  <td className={VOUCHER_TD}>{orDash(sinceOf(r.item))}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <VoucherTotals rows={[{ label: 'Total value', value: total }]} />

      <VoucherSignatures
        columns={2}
        signatories={[
          { label: 'Held by (I confirm I hold the assets above)', name: person.fullNameEn, title: person.jobTitle },
          { label: 'Checked by (storekeeper)' },
        ]}
      />
    </VoucherShell>
  );
};
