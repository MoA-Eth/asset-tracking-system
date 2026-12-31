import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, ArrowLeft, FileUp, PackagePlus, RefreshCw } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { Employee, ItemStatus, ItemWithRelations, Location, Model19Voucher, UserRole } from '../types/asset-management';
import { StockInForm } from '../components/assets/ReceiptForm';
import { Model19PrintModal } from '../components/ui/Model19PrintModal';
import { Model19ImportModal } from '../components/assets/Model19ImportModal';
import { btn } from '../components/ui/theme';
import { storeLocationLabel } from '../utils/location';
import { takeIfmisForm } from '../utils/store-action';

/**
 * Receiving goods on a Model 19, as its own screen, started from Operations: the same form as before, so the receipt, its
 * tags and its approval are recorded the same way. Corrections of a receipt are made from its record.
 */

interface ReceivePageProps {
  onNavigate: (tab: string) => void;
}

export const ReceivePage: React.FC<ReceivePageProps> = ({ onNavigate }) => {
  const { user } = useAuth();
  const canReceive = user?.role === UserRole.SUPER_ADMIN || (user?.permissions?.includes('stock-in.write') ?? false);

  const [items, setItems] = useState<ItemWithRelations[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [voucher, setVoucher] = useState<Model19Voucher | null>(null);
  const [sent, setSent] = useState(false);
  // A new form after each receipt
  const [round, setRound] = useState(0);
  const [importing, setImporting] = useState(false);
  // A Model 19 from Import from IFMIS that needed a look: read in when the form opens
  const [ifmisSlip, setIfmisSlip] = useState<File | undefined>(() => takeIfmisForm(['receive'])?.file);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [i, l, e] = await Promise.all([api.getItems(), api.getLocations(), api.getEmployees()]);
      setItems(Array.isArray(i) ? i : []);
      setLocations(Array.isArray(l) ? l : []);
      setEmployees(Array.isArray(e) ? e : []);
    } catch (err) {
      setError((err instanceof Error && err.message) || 'The stores could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const another = () => {
    setIfmisSlip(undefined);
    setSent(false);
    setRound((r) => r + 1);
  };

  if (!canReceive) {
    return <p className="py-16 text-center text-sm text-ink-muted">This account doesn't receive goods.</p>;
  }
  if (loading) {
    return (
      <div role="status" className="py-16 text-center text-sm text-slate-500">
        Loading…
      </div>
    );
  }
  if (error) {
    return (
      <div className="p-8 rounded-[10px] bg-red-50 border border-red-200 text-center space-y-3 max-w-md mx-auto my-12">
        <AlertCircle className="w-8 h-8 text-red-600 mx-auto" />
        <h3 className="text-sm font-bold text-red-900">The receive form could not be opened</h3>
        <p className="text-xs text-red-700">{error}</p>
        <button type="button" onClick={() => { setLoading(true); load(); }} className={btn.secondary}>
          <RefreshCw className="w-3.5 h-3.5" />
          Try again
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3 animate-fadeIn">
      <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs">
        <button type="button" onClick={() => onNavigate('home')} className="inline-flex items-center gap-1 font-medium text-moa-green hover:underline cursor-pointer">
          <ArrowLeft className="h-3.5 w-3.5" />
          Dashboard
        </button>
        <span className="text-slate-400">/</span>
        <span className="text-slate-600">Receive</span>
      </nav>

      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-extrabold text-ink">
            <PackagePlus className="h-5 w-5 text-moa-green" />
            Receive goods
            <span className="text-[13px] font-semibold text-ink-muted">Model 19</span>
          </h1>
          <p className="text-[13px] text-ink-muted">Enter the Model 19 from IFMIS, or read it from its PDF. It goes to the Team Leader for approval.</p>
        </div>
        <button type="button" onClick={() => setImporting(true)} className={btn.secondary}>
          <FileUp className="h-4 w-4" />
          Import several Model 19s
        </button>
      </header>

      {sent ? (
        <section role="status" className="rounded-[10px] border border-emerald-200 bg-emerald-50 p-5 space-y-3">
          <h2 className="text-[15px] font-bold text-emerald-900">Sent for approval</h2>
          <p className="text-[13px] text-emerald-900">The Team Leader endorses it, then the Department Head approves. The items can be issued once it's approved.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={another} className={btn.primary}>
              Receive another delivery
            </button>
            <button type="button" onClick={() => onNavigate('home')} className={btn.secondary}>
              Back to Dashboard
            </button>
          </div>
        </section>
      ) : (
        <section aria-label="Model 19 receipt" className="rounded-[10px] border border-line-soft bg-white px-5 py-5">
          {locations.length > 0 ? (
            <StockInForm
              key={round}
              initialSlip={ifmisSlip}
              locations={locations}
              employees={employees}
              // Lines already received, to warn when a Model 19 line is entered a second time
              registered={items
                .filter((i) => !i.parentItemId && i.status !== ItemStatus.REJECTED)
                .map((i) => ({ slipNumber: i.ifmisSlipNumber, name: i.name, itemCode: i.itemCode, ifmisItemCode: i.ifmisItemCode, unitCostETB: i.unitCostETB }))}
              onCancel={() => onNavigate('home')}
              onSuccess={(_result, v) => {
                if (v) setVoucher(v);
                setSent(true);
                void load();
              }}
            />
          ) : (
            <p className="py-8 text-center text-[13px] text-ink-muted">No store is set up yet. A System Administrator adds stores under Settings → Stores.</p>
          )}
        </section>
      )}

      <Model19PrintModal isOpen={!!voucher} voucher={voucher} onClose={() => setVoucher(null)} />
      <Model19ImportModal
        isOpen={importing}
        onClose={() => setImporting(false)}
        onImported={() => void load()}
        stores={locations.filter((l) => l.isActive !== false).map((l) => ({ id: l.id, label: storeLocationLabel(l) }))}
      />
    </div>
  );
};
