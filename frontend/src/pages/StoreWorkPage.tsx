import React from 'react';
import { ArrowRight, ArrowRightLeft, ClipboardList, LucideIcon, PackageMinus, PackagePlus, Trash2, Undo2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { UserRole } from '../types/asset-management';
import { STORE_OPS, StoreOp, opTabId } from '../utils/store-action';

/** The store's operations in one place: each opens the page it starts on, asked to begin it */

const ICONS: Record<StoreOp, LucideIcon> = {
  receive: PackagePlus,
  issue: PackageMinus,
  transfer: ArrowRightLeft,
  return: Undo2,
  dispose: Trash2,
};

interface StoreWorkPageProps {
  onNavigate: (tab: string) => void;
}

export const StoreWorkPage: React.FC<StoreWorkPageProps> = ({ onNavigate }) => {
  const { user } = useAuth();
  const ops = STORE_OPS.filter((o) => user?.role === UserRole.SUPER_ADMIN || user?.permissions?.includes(o.permission));

  return (
    <div className="space-y-3 animate-fadeIn">
      <header>
        <h1 className="flex items-center gap-2 text-lg font-extrabold text-ink">
          <ClipboardList className="h-5 w-5 text-moa-green" />
          Store work
        </h1>
        <p className="text-[13px] text-ink-muted">What are you recording? Each one opens where it starts, and keeps the same records and vouchers as before.</p>
      </header>

      {ops.length === 0 ? (
        <p className="rounded-[10px] border border-line-soft bg-white px-4 py-8 text-center text-[13px] text-ink-muted">
          This account doesn't record store work.
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {ops.map((o) => {
            const Icon = ICONS[o.op];
            return (
              <button
                key={o.op}
                type="button"
                onClick={() => onNavigate(opTabId(o.op))}
                className="group flex flex-col gap-2 rounded-[10px] border border-line-soft bg-white p-4 text-left transition-colors hover:border-moa-green cursor-pointer focus-visible:outline-focus-ring"
              >
                <span className="flex items-center gap-2.5">
                  <span aria-hidden="true" className="flex h-9 w-9 items-center justify-center rounded-[5px] bg-emerald-50 text-moa-green">
                    <Icon className="h-[18px] w-[18px]" />
                  </span>
                  <span className="text-[15px] font-bold text-ink">{o.label}</span>
                  {o.form && <span className="ml-auto text-[11px] font-mono font-semibold text-ink-muted">{o.form}</span>}
                </span>
                <span className="text-[13px] text-ink-muted">{o.what}</span>
                <span className="mt-auto inline-flex items-center gap-1 text-xs font-semibold text-moa-green">
                  {o.start}
                  <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
