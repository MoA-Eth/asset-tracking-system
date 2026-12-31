import { describe, expect, it } from 'vitest';
import { personHistory } from './person-history';

const h = (id: string, action: string, fromEntity: string, toEntity: string, dateGc: string, ifmisSlipNumber?: string) =>
  ({ id, action, fromEntity, toEntity, dateGc, dateEc: `EC ${dateGc}`, ifmisSlipNumber, performedBy: 'x', performedByRole: 'DATA_ENCODER' }) as any;
const item = (id: string, name: string, history: any[]) => ({ id, name, itemCode: `MOA-${id}`, history }) as any;

describe("A person's history", () => {
  it('lists what was issued, transferred and returned, newest first', () => {
    const events = personHistory(
      [
        item('1', 'Dell laptop', [
          h('a', 'STOCK_OUT_REQUESTED', 'Store', 'Almaz Ayana (Pending Approval)', '2026-09-01'),
          h('b', 'STOCK_OUT_APPROVED', 'Central Store', 'Almaz Ayana (Agronomist)', '2026-09-02', '0000081'),
          h('c', 'TRANSFER_APPROVED', 'Almaz Ayana', 'Abebe Bikila', '2026-12-18', '0004399'),
        ]),
        item('2', 'HP printer', [
          h('d', 'TRANSFER_APPROVED', 'Kebede Alemu', 'Almaz Ayana', '2026-10-08'),
          h('e', 'RETURN_APPROVED', 'Almaz Ayana (Agronomist)', 'Central Store (AVAILABLE)', '2026-11-30'),
        ]),
        // Someone else whose name starts the same is not her
        item('3', 'Chair', [h('f', 'STOCK_OUT_APPROVED', 'Store', 'Almaz Ayanaw (Driver)', '2026-12-20')]),
      ],
      { fullNameEn: 'Almaz Ayana' },
    );
    expect(events.map((e) => [e.form, e.text, e.slipNumber])).toEqual([
      ['Model 21', 'Dell laptop transferred from Almaz to Abebe Bikila', '0004399'],
      ['Model 21', 'HP printer returned to the store by Almaz', undefined],
      ['Model 21', 'HP printer transferred to Almaz from Kebede Alemu', undefined],
      ['Model 22', 'Dell laptop issued to Almaz', '0000081'],
    ]);
  });

  it('lists a partial issue once, though the batch and the split-off record both record it', () => {
    const issue = (id: string) => h(id, 'STOCK_OUT_APPROVED', 'Store', 'Almaz Ayana (Agronomist)', '2026-09-02', '0000081');
    const events = personHistory([item('1', 'Toner', [issue('a')]), item('2', 'Toner', [issue('b')])], { fullNameEn: 'Almaz Ayana' });
    expect(events).toHaveLength(1);
  });

  it('hides the placeholder number a receipt had before its voucher number was known', () => {
    const [e] = personHistory([item('1', 'Laptop', [h('a', 'STOCK_OUT_APPROVED', 'Store', 'Almaz Ayana', '2026-09-02', 'PENDING-123')])], { fullNameEn: 'Almaz Ayana' });
    expect(e.slipNumber).toBeUndefined();
  });
});
