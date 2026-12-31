import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, FileUp, Paperclip, RefreshCw } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Department, Employee, ItemWithRelations } from '../types/asset-management';
import { btn } from '../components/ui/theme';
import { useStoreKeepers } from '../hooks/useStoreKeepers';
import { useSystemSettings } from '../utils/system-settings';
import { formatGcToEcText } from '../utils/eth-date';
import { requestIfmisForm } from '../utils/store-action';
import { ImportContext, ImportRequest, ReadVoucher, UnreadFile, markRepeats, readIfmisFile, withFiles } from '../utils/ifmis-import';

/**
 * Import from IFMIS: vouchers already approved in IFMIS are uploaded, read, checked against the register, and sent
 * for approval together. Each one still goes to the Team Leader, then the Department Head, like a voucher typed by
 * hand; one that doesn't match ATS opens its hand form with the file read in.
 */

interface ImportPageProps {
  onNavigate: (tab: string) => void;
}

type Series = Awaited<ReturnType<typeof api.getIfmisSeries>>;
type Sent = { ok: true } | { ok: false; error: string };

const CHIP: Record<ReadVoucher['check'], [string, string]> = {
  ready: ['Ready', 'bg-[#e8f4ed] text-moa-green-deep'],
  look: ['Needs a look', 'bg-[#fff1dc] text-amber-800'],
  dup: ['Already in ATS', 'bg-[#ecf0f4] text-ink-muted'],
};
/** The files last read, and the store chosen for them: still here after Fix it, read again so what was recorded meanwhile shows */
let kept: { files: File[]; storeId: string } | null = null;

const vouchers = (n: number) => `${n} voucher${n === 1 ? '' : 's'}`;

async function send(r: ImportRequest) {
  switch (r.kind) {
    case 'stock-in':
      return api.registerStockIn(r.payload);
    case 'stock-out':
      return api.registerStockOut(r.payload);
    case 'transfer':
      return api.transferItem(r.payload);
    case 'return':
      return api.registerReturn(r.payload);
  }
}

export const ImportPage: React.FC<ImportPageProps> = ({ onNavigate }) => {
  const { user } = useAuth();
  const toast = useToast();
  const keepers = useStoreKeepers();
  const { slipAttachmentPolicy } = useSystemSettings();
  const signedRequired = slipAttachmentPolicy === 'REQUIRED';

  const [items, setItems] = useState<ItemWithRelations[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [series, setSeries] = useState<Series | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [reading, setReading] = useState(false);
  const [filesRead, setFilesRead] = useState(0);
  const [rows, setRows] = useState<ReadVoucher[]>([]);
  const [unread, setUnread] = useState<UnreadFile[]>([]);
  const [off, setOff] = useState<Set<string>>(new Set());
  const [signed, setSigned] = useState<Map<string, File>>(new Map());
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<Map<string, Sent>>(new Map());
  const [dragging, setDragging] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [storeId, setStoreId] = useState(kept?.storeId ?? '');
  const inputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const [i, e, d] = await Promise.all([api.getItems(), api.getEmployees(), api.getDepartments()]);
      setItems(Array.isArray(i) ? i : []);
      setEmployees(Array.isArray(e) ? e.filter((x) => x.isActive !== false) : []);
      setDepartments(Array.isArray(d) ? d : []);
    } catch (err) {
      setLoadError((err instanceof Error && err.message) || 'The register could not be loaded.');
    } finally {
      setLoading(false);
    }
    api.getIfmisSeries().then(setSeries).catch(() => setSeries(null));
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  // Back from Fix it: the same files, read again against the register as it is now
  const restored = useRef(false);
  useEffect(() => {
    if (loading || restored.current || !kept || keepers.locations.length === 0) return;
    restored.current = true;
    void readFiles(kept.files, defaultStore ?? stores.find((s) => s.id === kept?.storeId));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, keepers.locations.length]);

  // Where this store man works: a receipt goes there when the voucher doesn't say (the only store, when there is one)
  const stores = useMemo(() => keepers.locations.map((l) => ({ id: l.id, label: l.label })), [keepers.locations]);
  const defaultStore = useMemo(() => {
    const own = keepers.storeOfKeeper(user?.id);
    const mine = own ? keepers.locations.filter((l) => l.storeId === own) : keepers.locations.length === 1 ? keepers.locations : [];
    return mine.length === 1 ? { id: mine[0].id, label: mine[0].label } : undefined;
  }, [keepers, user?.id]);
  // Someone who works in more than one store (or an administrator) says once which store the receipts go into
  const pickStore = !defaultStore && stores.length > 1;
  const receiveInto = defaultStore ?? stores.find((s) => s.id === storeId);

  const readFiles = async (list: FileList | File[], into = receiveInto) => {
    const files = Array.from(list);
    if (files.length === 0 || !user) return;
    setFiles(files);
    kept = { files, storeId: into?.id ?? '' };
    setReading(true);
    setSent(new Map());
    setOff(new Set());
    setSigned(new Map());
    const ctx: ImportContext = {
      items,
      employees,
      departments,
      stores,
      defaultStore: into,
      keepersOf: (locationId) => keepers.ofLocation(locationId),
      userId: user.id,
    };
    const found: ReadVoucher[] = [];
    const notRead: UnreadFile[] = [];
    for (const f of files) {
      const res = await readIfmisFile(f, ctx);
      if (Array.isArray(res)) found.push(...res);
      else notRead.push(res);
    }
    // What ATS already holds is never recorded twice
    let checked = markRepeats(found);
    const numbered = checked.filter((v) => v.number && v.check !== 'dup');
    if (numbered.length) {
      try {
        const known = await api.checkIfmisVouchers(numbered.map((v) => ({ form: v.form, number: v.number })));
        const inAts = new Map(known.filter((k) => k.exists).map((k) => [`${k.form}|${k.number}`, k.status]));
        checked = checked.map((v) => {
          const status = inAts.get(`${v.form}|${v.number}`);
          if (!status || v.check === 'dup') return v;
          const where = status === 'APPROVED' ? 'approved' : status === 'REJECTED' ? 'sent back for correction' : 'waiting for approval';
          return { ...v, check: 'dup', requests: [], note: `Already recorded (${where}). It will not be added twice.` };
        });
      } catch {
        toast.warning('Not checked against ATS', 'Whether these vouchers are already recorded could not be checked. ATS refuses one recorded before when it is sent.');
      }
    }
    setRows(checked);
    setUnread(notRead);
    setFilesRead(files.length);
    setReading(false);
  };

  const onChoose = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) void readFiles(e.target.files);
    e.target.value = '';
  };

  const sendable = (v: ReadVoucher) => v.check === 'ready' && !sent.get(v.key)?.ok && (!signedRequired || signed.has(v.key));
  const picked = rows.filter((v) => sendable(v) && !off.has(v.key));
  const counts = {
    ready: rows.filter((v) => v.check === 'ready').length,
    look: rows.filter((v) => v.check === 'look').length,
    dup: rows.filter((v) => v.check === 'dup').length,
  };
  const sentCount = [...sent.values()].filter((s) => s.ok).length;

  const sendPicked = async () => {
    if (picked.length === 0) return;
    setSending(true);
    const uploaded = new Map<File, string>();
    const upload = async (f: File) => {
      const known = uploaded.get(f);
      if (known) return known;
      const { url } = await api.uploadSlip(f);
      uploaded.set(f, url);
      return url;
    };
    const results = new Map(sent);
    for (const v of picked) {
      try {
        const source = await upload(v.file);
        const copy = signed.get(v.key);
        const copyUrl = copy ? await upload(copy) : undefined;
        for (const r of v.requests) await send(withFiles(r, source, copyUrl));
        results.set(v.key, { ok: true });
      } catch (err) {
        results.set(v.key, { ok: false, error: (err instanceof Error && err.message) || 'ATS refused it.' });
      }
      setSent(new Map(results));
    }
    setSending(false);
    const ok = picked.filter((v) => results.get(v.key)?.ok).length;
    if (ok) toast.success('Sent for approval', `${vouchers(ok)} went to the Team Leader, then the Department Head.`);
    if (ok < picked.length) toast.warning('Some were not sent', `${vouchers(picked.length - ok)} were refused: the reason is on each row.`);
    void load();
  };

  const fix = (v: ReadVoucher) => {
    requestIfmisForm({ op: v.op, file: v.file, personId: v.personId, itemIds: v.itemIds });
    onNavigate(v.op === 'receive' ? 'receive' : 'people');
  };

  const pickSigned = (key: string) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setSigned((m) => new Map(m).set(key, f));
  };

  const hint = sentCount
    ? `Sent ${vouchers(sentCount)} to the Team Leader, then the Department Head. They count in reports once approved.`
    : counts.look
      ? `${counts.look} need${counts.look === 1 ? 's' : ''} a look first. Fix ${counts.look === 1 ? 'it' : 'them'}, or send the others now and come back.`
      : signedRequired && counts.ready && picked.length < counts.ready
        ? 'The signed copy is required: attach it on each voucher to send it.'
        : '';

  if (loading) {
    return (
      <div role="status" className="py-16 text-center text-sm text-slate-500">
        Loading…
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <header>
        <p className="text-xs font-semibold text-ink-muted min-h-4">{receiveInto?.label ?? ''}</p>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-ink">Import from IFMIS</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Upload vouchers already approved in IFMIS. ATS reads them, you check what it found, and they go to the Team Leader and Department Head, like any voucher.
        </p>
      </header>

      {loadError && (
        <div role="alert" className="flex items-center gap-3 rounded-[10px] border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span className="flex-1">{loadError}</span>
          <button type="button" onClick={() => void load()} className={btn.secondary}>
            <RefreshCw className="h-4 w-4" /> Try again
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-stretch gap-4">
        <label
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => { e.preventDefault(); setDragging(false); void readFiles(e.dataTransfer.files); }}
          className={`relative flex min-w-0 flex-[2_1_420px] cursor-pointer flex-col items-center justify-center gap-2 rounded-[10px] border-2 border-dashed bg-white px-5 py-7 text-center focus-within:outline-2 focus-within:outline-focus-ring ${dragging ? 'border-moa-green bg-emerald-50/40' : 'border-[#8796a5]'}`}
        >
          <input
            ref={inputRef}
            type="file"
            multiple
            accept=".pdf,.xlsx,.csv,image/*"
            aria-label="Choose IFMIS voucher files"
            onChange={onChoose}
            disabled={reading || sending}
            className="sr-only"
          />
          <FileUp aria-hidden="true" className="h-8 w-8 text-moa-green" />
          <strong className="text-[15px] font-bold text-ink">Drop IFMIS voucher PDFs, photos or an IFMIS Excel export</strong>
          <span className="text-[13px] text-ink-muted">Model 19, Model 22 and Model 21 are recognised. Several files at once is fine. A photo is read too, then checked on its form.</span>
          <span className={`${btn.primary} mt-1 pointer-events-none`}>{reading ? 'Reading…' : 'Choose files'}</span>
          <span role="status" className="text-[13px] font-semibold text-moa-green-deep min-h-5">
            {reading ? 'Reading the files…' : filesRead ? `${filesRead} file${filesRead === 1 ? '' : 's'} read` : ''}
          </span>
        </label>

        <section aria-label="Recorded so far" className="min-w-0 flex-[1_1_260px] rounded-[10px] border border-line-soft bg-white px-5 py-4">
          <h2 className="text-[15px] font-bold text-ink">ATS matches IFMIS up to</h2>
          <ul className="mt-2">
            {(series?.series ?? []).map((s) => (
              <li key={s.form} className="flex flex-wrap justify-between gap-x-3 gap-y-0.5 border-t border-line-soft py-2 text-[13px]">
                <strong className="font-semibold text-ink">{s.form} {s.last ?? ''}</strong>
                <span className={`font-semibold ${s.missingCount ? 'text-red-700' : 'text-moa-green-deep'}`}>
                  {!s.last
                    ? 'None recorded yet'
                    : s.missingCount === 0
                      ? 'No gaps'
                      : s.missingCount === 1
                        ? `${s.missing[0]} missing`
                        : `${s.missingCount} missing: ${s.missing.join(', ')}${s.missingCount > s.missing.length ? '…' : ''}`}
                </span>
              </li>
            ))}
            {!series && <li className="border-t border-line-soft py-2 text-[13px] text-ink-muted">Not available right now.</li>}
          </ul>
          {series?.latest && (
            <p className="mt-1 text-xs text-ink-muted">
              Last recorded: {series.latest.form} {series.latest.number}, dated {formatGcToEcText(series.latest.dateGc)}
            </p>
          )}
        </section>
      </div>

      {pickStore && (
        <div className="flex flex-wrap items-center gap-3 rounded-[10px] border border-line-soft bg-white px-5 py-3">
          <label htmlFor="import-store" className="text-sm font-semibold text-ink">Receive Model 19s into</label>
          <select
            id="import-store"
            value={storeId}
            disabled={reading || sending}
            onChange={(e) => {
              const id = e.target.value;
              setStoreId(id);
              if (files.length) void readFiles(files, stores.find((s) => s.id === id));
            }}
            className="min-w-[240px] rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink"
          >
            <option value="">Choose the store…</option>
            {stores.map((s) => (
              <option key={s.id} value={s.id}>{s.label}</option>
            ))}
          </select>
          <span className="text-[13px] text-ink-muted">You work in more than one store: the receipts read here go into this one.</span>
        </div>
      )}

      {(rows.length > 0 || unread.length > 0) && (
        <section aria-label="What was read" className="flex min-w-0 flex-col gap-3 rounded-[10px] border border-line-soft bg-white p-5">
          <div>
            <h2 className="text-base font-bold text-ink">What ATS read</h2>
            <p className="mt-0.5 text-[13px] text-ink-muted">
              {vouchers(rows.length)} in {filesRead} file{filesRead === 1 ? '' : 's'}: {counts.ready} ready, {counts.look} to look at, {counts.dup} already in ATS.
            </p>
          </div>
          {rows.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-sm tabular-nums">
                <thead>
                  <tr className="bg-field text-left text-[13px] text-ink-muted">
                    <th scope="col" className="w-[6%] px-3 py-2 font-semibold">Record</th>
                    <th scope="col" className="w-[18%] px-3 py-2 font-semibold">IFMIS voucher</th>
                    <th scope="col" className="w-[30%] px-3 py-2 font-semibold">What</th>
                    <th scope="col" className="w-[8%] px-3 py-2 text-right font-semibold">Items</th>
                    <th scope="col" className="w-[38%] px-3 py-2 font-semibold">Check</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((v) => {
                    const result = sent.get(v.key);
                    const done = result?.ok === true;
                    const [label, tone] = done ? ['Sent for approval', CHIP.ready[1]] : result ? ['Not sent', 'bg-red-50 text-red-800'] : CHIP[v.check];
                    const canPick = sendable(v) && !sending;
                    return (
                      <tr key={v.key} className="border-t border-line-soft align-top hover:bg-[#f5f8fa]">
                        <td className="px-3 py-2.5">
                          <input
                            type="checkbox"
                            checked={sendable(v) && !off.has(v.key)}
                            disabled={!canPick}
                            onChange={() => setOff((s) => { const n = new Set(s); if (n.has(v.key)) n.delete(v.key); else n.add(v.key); return n; })}
                            aria-label={`Record ${v.form} ${v.number}`}
                            className="mt-0.5 h-[18px] w-[18px] accent-moa-green"
                          />
                        </td>
                        <th scope="row" className="px-3 py-2.5 text-left font-semibold text-ink">
                          {v.form} {v.number || '(no number)'}
                          <span className="block text-xs font-normal text-ink-muted">{v.dateGc ? formatGcToEcText(v.dateGc) : ''}</span>
                          <span className="block truncate text-xs font-normal text-ink-muted" title={v.file.name}>{v.file.name}</span>
                        </th>
                        <td className="px-3 py-2.5 text-ink">
                          {v.what}
                          <span className="block text-xs text-ink-muted">{v.sub}</span>
                        </td>
                        <td className="px-3 py-2.5 text-right">{v.items}</td>
                        <td className="px-3 py-2.5">
                          <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
                            <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${tone}`}>{label}</span>
                            <span className="text-[13px] text-ink-muted">{result && result.ok === false ? result.error : v.note}</span>
                            {(v.check === 'look' || (result && !result.ok)) && (
                              <button type="button" onClick={() => fix(v)} className="text-[13px] font-semibold text-moa-green hover:text-moa-green-deep cursor-pointer">
                                Fix it
                              </button>
                            )}
                            {v.check === 'ready' && !done && (signedRequired || signed.has(v.key)) && (
                              <label className="inline-flex cursor-pointer items-center gap-1 text-[13px] font-semibold text-moa-green hover:text-moa-green-deep">
                                <Paperclip className="h-3.5 w-3.5" />
                                {signed.get(v.key)?.name ?? (signedRequired ? 'Attach the signed copy' : 'Signed copy')}
                                <input type="file" accept=".pdf,image/*" className="sr-only" onChange={pickSigned(v.key)} aria-label={`Signed copy of ${v.form} ${v.number}`} />
                              </label>
                            )}
                            {v.check === 'ready' && !done && !signedRequired && !signed.has(v.key) && (
                              <label className="inline-flex cursor-pointer items-center gap-1 text-[13px] font-semibold text-ink-muted hover:text-moa-green">
                                <Paperclip className="h-3.5 w-3.5" />
                                Add signed copy (optional)
                                <input type="file" accept=".pdf,image/*" className="sr-only" onChange={pickSigned(v.key)} aria-label={`Signed copy of ${v.form} ${v.number}`} />
                              </label>
                            )}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {unread.length > 0 && (
            <ul aria-label="Files not read" className="space-y-1 text-[13px]">
              {unread.map((u, i) => (
                <li key={`${u.file.name}-${i}`} className="text-ink-muted">
                  <strong className="font-semibold text-ink">{u.file.name}</strong>: {u.note}
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-line-soft pt-3.5">
            <span role="status" className={`flex-[1_1_260px] text-[13px] ${sentCount ? 'font-semibold text-moa-green-deep' : 'text-ink-muted'}`}>{hint}</span>
            <button type="button" onClick={() => void sendPicked()} disabled={sending || picked.length === 0} className={btn.primary}>
              {sending ? 'Sending…' : picked.length ? `Send ${vouchers(picked.length)} for approval` : sentCount ? 'Sent' : 'Send for approval'}
            </button>
          </div>
        </section>
      )}
    </div>
  );
};
