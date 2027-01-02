import React from 'react';
import { ArrowRight, FileUp } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { UserRole } from '../types/asset-management';
import { getNavOperations } from '../components/layout/navigation';
import { STORE_OPS } from '../utils/store-action';

/**
 * Store operations: the operations this account may type in by hand, one card each. A card opens the screen the
 * operation starts on, as the side menu's list did: Receive on the Model 19, Issue, Transfer and Return from the
 * person, Dispose from the items.
 */

interface StoreOperationsPageProps {
  onNavigate: (tab: string) => void;
}

const FORM_NAMES: Record<string, string> = { M19: 'Model 19', M22: 'Model 22', M21: 'Model 21' };

export const StoreOperationsPage: React.FC<StoreOperationsPageProps> = ({ onNavigate }) => {
  const { user, canAccessTab } = useAuth();
  const operations = getNavOperations(user?.role === UserRole.SUPER_ADMIN ? undefined : user?.permissions ?? []);
  const canImport = canAccessTab('import');

  if (operations.length === 0) {
    return (
      <div className="rounded-[10px] border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
        Your account doesn't record store operations.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-label="Store operations">
        {operations.map((o) => {
          const op = STORE_OPS.find((s) => `op-${s.op}` === o.id);
          const Icon = o.icon;
          return (
            <li key={o.id}>
              <button
                type="button"
                onClick={() => onNavigate(o.id)}
                className="group flex h-full w-full items-start gap-3 rounded-[10px] border border-slate-200 bg-white p-4 text-left shadow-[0_1px_3px_rgba(25,33,43,0.08)] transition-colors hover:border-moa-green hover:bg-slate-50 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-700 group-hover:text-moa-green">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="text-base font-semibold text-slate-900">{o.label}</span>
                    {o.formTag && <span className="text-xs font-medium text-slate-500">{FORM_NAMES[o.formTag] ?? o.formTag}</span>}
                  </span>
                  {op && <span className="mt-1 block text-sm text-slate-600">{op.what}</span>}
                  {op && (
                    <span className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-moa-green">
                      {op.start} <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </span>
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      {canImport && (
        <p className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
          <FileUp className="h-4 w-4 text-slate-500" aria-hidden="true" />
          Have the IFMIS file?
          <button type="button" onClick={() => onNavigate('import')} className="font-medium text-moa-green hover:underline cursor-pointer">
            Import from IFMIS
          </button>
          reads it for you.
        </p>
      )}
    </div>
  );
};
