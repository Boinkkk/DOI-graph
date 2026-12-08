import React, { useMemo, useState } from 'react';
import { Check, X, Filter, Sparkles, Search, CheckCheck, AlertCircle } from 'lucide-react';
import type { PaperNode, PrismaStats, ScreeningStatus } from '../types/graph';

interface ScreeningPanelProps {
  corpus: PaperNode[];
  prisma: PrismaStats | null;
  scope: 'all' | 'included_only';
  enriching: boolean;
  onScopeChange: (scope: 'all' | 'included_only') => void;
  onUpdateStatus: (doi: string, status: ScreeningStatus) => void;
  onBulkIncludeAll: () => void;
  onEnrichMissing: () => void;
  onSelectPaper: (node: PaperNode) => void;
}

const PAGE_SIZE = 50;

export const ScreeningPanel: React.FC<ScreeningPanelProps> = ({
  corpus,
  prisma,
  scope,
  enriching,
  onScopeChange,
  onUpdateStatus,
  onBulkIncludeAll,
  onEnrichMissing,
  onSelectPaper,
}) => {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [page, setPage] = useState(1);

  const counts = useMemo(() => {
    let included = 0;
    let excluded = 0;
    let unscreened = 0;
    let missingRefs = 0;
    let snowballed = 0;
    for (const p of corpus) {
      if (p.screening_status === 'included') included++;
      else if (p.screening_status === 'excluded') excluded++;
      else unscreened++;
      if (!p.reference_dois || p.reference_dois.length === 0) missingRefs++;
      if (p.discovery_source === 'snowball' && !p.is_seed) snowballed++;
    }
    return { included, excluded, unscreened, missingRefs, snowballed };
  }, [corpus]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return corpus.filter((p) => {
      const st = p.screening_status ?? 'unscreened';
      if (statusFilter !== 'all' && st !== statusFilter) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.doi.toLowerCase().includes(q) ||
        (p.abstract ?? '').toLowerCase().includes(q)
      );
    });
  }, [corpus, query, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const items = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  return (
    <div className="flex flex-col h-full">
      {/* PRISMA Summary Card */}
      <div className="p-3 border-b border-slate-800 space-y-2.5 shrink-0 bg-slate-950/50">
        <div className="grid grid-cols-4 gap-1.5 text-center text-[10px]">
          <div className="rounded bg-slate-900 border border-slate-800 p-1.5">
            <div className="text-slate-500">Korpus</div>
            <div className="font-mono font-bold text-slate-200 text-xs">{corpus.length}</div>
          </div>
          <div className="rounded bg-slate-900 border border-slate-800 p-1.5">
            <div className="text-slate-500">Duplikat</div>
            <div className="font-mono font-bold text-amber-300 text-xs">
              {prisma?.duplicates_removed ?? 0}
            </div>
          </div>
          <div className="rounded bg-slate-900 border border-emerald-500/30 p-1.5">
            <div className="text-emerald-400">Inklusi</div>
            <div className="font-mono font-bold text-emerald-300 text-xs">{counts.included}</div>
          </div>
          <div className="rounded bg-slate-900 border border-rose-500/30 p-1.5">
            <div className="text-rose-400">Eksklusi</div>
            <div className="font-mono font-bold text-rose-300 text-xs">{counts.excluded}</div>
          </div>
        </div>

        {/* Graph Scope Switch */}
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="text-slate-400 flex items-center gap-1">
            <Filter className="w-3 h-3 text-sky-400" /> Cakupan Graf:
          </span>
          <div className="flex rounded-md overflow-hidden border border-slate-700">
            <button
              type="button"
              onClick={() => onScopeChange('all')}
              className={`px-2 py-0.5 text-[11px] ${
                scope === 'all' ? 'bg-sky-600 text-white' : 'bg-slate-900 text-slate-400'
              }`}
            >
              Semua ({corpus.length - counts.excluded})
            </button>
            <button
              type="button"
              onClick={() => onScopeChange('included_only')}
              className={`px-2 py-0.5 text-[11px] ${
                scope === 'included_only'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-900 text-slate-400'
              }`}
            >
              Terinklusi ({counts.included})
            </button>
          </div>
        </div>

        {/* Quick actions */}
        <div className="flex gap-1.5">
          <button
            type="button"
            disabled={corpus.length === 0}
            onClick={onBulkIncludeAll}
            className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-[11px] text-emerald-300 border border-slate-700"
          >
            <CheckCheck className="w-3 h-3" />
            <span>Inklusi Semua</span>
          </button>
          <button
            type="button"
            disabled={corpus.length === 0 || enriching}
            onClick={onEnrichMissing}
            className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-[11px] text-sky-300 border border-slate-700"
            title="Lengkapi abstrak, kata kunci & referensi yang kosong via OpenAlex/Crossref"
          >
            <Sparkles className={`w-3 h-3 ${enriching ? 'animate-spin' : ''}`} />
            <span>{enriching ? 'Melengkapi...' : 'Lengkapi Metadata'}</span>
          </button>
        </div>

        {counts.missingRefs > 0 && (
          <div className="flex items-center gap-1.5 text-[10px] text-amber-300/90 bg-amber-500/10 border border-amber-500/20 rounded px-2 py-1">
            <AlertCircle className="w-3 h-3 shrink-0" />
            <span>
              {counts.missingRefs} studi belum memiliki daftar referensi (periksa kelengkapan).
            </span>
          </div>
        )}

        <div className="flex gap-1.5">
          <div className="relative flex-1">
            <Search className="w-3 h-3 text-slate-500 absolute left-2 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Saring judul / abstrak..."
              className="w-full pl-6 pr-2 py-1 rounded bg-slate-950 border border-slate-700 text-[11px] text-slate-100 outline-none"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="rounded bg-slate-950 border border-slate-700 px-1.5 py-1 text-[11px] text-slate-200 outline-none"
          >
            <option value="all">Semua</option>
            <option value="unscreened">Belum Disaring</option>
            <option value="included">Inklusi</option>
            <option value="excluded">Eksklusi</option>
          </select>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-slate-800/70">
        {items.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            Belum ada studi di korpus. Jalankan crawl DOI, pencarian Boolean, atau import Scopus/WoS.
          </div>
        ) : (
          items.map((p) => {
            const st = p.screening_status ?? 'unscreened';
            return (
              <div key={p.doi} className="p-2.5 space-y-1.5 hover:bg-slate-900/50">
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectPaper(p)}
                    className="text-left text-xs font-medium text-slate-100 hover:text-sky-300 line-clamp-2 leading-snug"
                  >
                    {p.title}
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateStatus(p.doi, st === 'included' ? 'unscreened' : 'included')
                      }
                      className={`p-1 rounded border text-[10px] ${
                        st === 'included'
                          ? 'bg-emerald-500/20 border-emerald-500 text-emerald-300'
                          : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-emerald-300'
                      }`}
                      title="Tandai Inklusi"
                    >
                      <Check className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateStatus(p.doi, st === 'excluded' ? 'unscreened' : 'excluded')
                      }
                      className={`p-1 rounded border text-[10px] ${
                        st === 'excluded'
                          ? 'bg-rose-500/20 border-rose-500 text-rose-300'
                          : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-rose-300'
                      }`}
                      title="Tandai Eksklusi"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                  <span className="truncate max-w-[170px]">{p.doi}</span>
                  <span>
                    {p.year ?? '—'} · refs:{p.reference_dois?.length ?? 0} ·{' '}
                    {p.discovery_source ?? 'snowball'}
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>

      {filtered.length > PAGE_SIZE && (
        <div className="p-2 border-t border-slate-800 flex items-center justify-between text-[11px] text-slate-400">
          <span>
            Halaman {safePage}/{totalPages}
          </span>
          <div className="flex gap-1">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((x) => Math.max(1, x - 1))}
              className="px-2 py-0.5 rounded bg-slate-800 disabled:opacity-40"
            >
              Prev
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((x) => Math.min(totalPages, x + 1))}
              className="px-2 py-0.5 rounded bg-slate-800 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
