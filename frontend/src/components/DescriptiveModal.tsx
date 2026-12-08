import React, { useState } from 'react';
import { X, BarChart3, Flame, AlertTriangle, Tag } from 'lucide-react';
import type { DescriptiveStats } from '../types/graph';

interface DescriptiveModalProps {
  stats: DescriptiveStats | null;
  loading: boolean;
  onClose: () => void;
}

export const DescriptiveModal: React.FC<DescriptiveModalProps> = ({
  stats,
  loading,
  onClose,
}) => {
  const [refRoles, setRefRoles] = useState<Record<string, 'topical' | 'methodological'>>({});

  const toggleRefRole = (name: string) => {
    setRefRoles((prev) => ({
      ...prev,
      [name]: prev[name] === 'methodological' ? 'topical' : 'methodological',
    }));
  };

  const maxPub = stats
    ? Math.max(1, ...stats.papers_per_year.map((y) => y.count))
    : 1;
  const maxRefYear = stats
    ? Math.max(1, ...stats.reference_years.map((y) => y.count))
    : 1;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-5xl max-h-[88vh] rounded-2xl bg-slate-900 border border-slate-700 shadow-2xl flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-sky-400" />
            <h2 className="text-base font-bold text-white">
              Analisis Deskriptif & Temporal Korpus
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {loading || !stats ? (
            <div className="py-16 text-center text-sm text-slate-400">
              {loading ? 'Menghitung statistik deskriptif korpus...' : 'Belum ada data korpus.'}
            </div>
          ) : (
            <>
              {/* Overview cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-xl bg-slate-950 border border-slate-800 p-3">
                  <div className="text-xs text-slate-400">Total Paper Korpus</div>
                  <div className="text-xl font-mono font-bold text-white mt-0.5">
                    {stats.total_papers}
                  </div>
                </div>
                <div className="rounded-xl bg-slate-950 border border-slate-800 p-3">
                  <div className="text-xs text-slate-400">Terinklusi / Eksklusi</div>
                  <div className="text-xl font-mono font-bold text-emerald-400 mt-0.5">
                    {stats.included_papers}{' '}
                    <span className="text-sm text-rose-400">/ {stats.excluded_papers}</span>
                  </div>
                </div>
                <div className="rounded-xl bg-slate-950 border border-slate-800 p-3">
                  <div className="text-xs text-slate-400">Referensi Kosong</div>
                  <div className="text-xl font-mono font-bold text-amber-300 mt-0.5">
                    {stats.missing_references}
                  </div>
                </div>
                <div className="rounded-xl bg-slate-950 border border-slate-800 p-3">
                  <div className="text-xs text-slate-400">Burst Kata Kunci</div>
                  <div className="text-xl font-mono font-bold text-sky-300 mt-0.5">
                    {stats.keyword_bursts.length}
                  </div>
                </div>
              </div>

              {/* Yearly Charts */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded-xl bg-slate-950 border border-slate-800 p-4 space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                    Tren Publikasi per Tahun
                  </h3>
                  {stats.papers_per_year.length === 0 ? (
                    <p className="text-xs text-slate-500">Data tahun terbit tidak tersedia.</p>
                  ) : (
                    <div className="h-36 flex items-end gap-1 pt-2 overflow-x-auto">
                      {stats.papers_per_year.map((pt) => (
                        <div
                          key={pt.year}
                          className="flex-1 min-w-[20px] flex flex-col items-center gap-1 group"
                          title={`${pt.year}: ${pt.count} paper`}
                        >
                          <span className="text-[9px] font-mono text-slate-400 opacity-0 group-hover:opacity-100">
                            {pt.count}
                          </span>
                          <div
                            className="w-full rounded-t bg-sky-500/80 group-hover:bg-sky-400 transition-all"
                            style={{
                              height: `${Math.max(4, Math.round((pt.count / maxPub) * 96))}px`,
                            }}
                          />
                          <span className="text-[9px] font-mono text-slate-500 -rotate-45 origin-top-left mt-1">
                            {pt.year}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="flex items-center gap-1.5 text-[10px] text-amber-300/80 pt-3">
                    <AlertTriangle className="w-3 h-3 shrink-0" />
                    <span>
                      Penurunan jumlah kutipan di tahun terbaru merupakan efek bias waktu publikasi,
                      bukan tanda topik meredup.
                    </span>
                  </div>
                </div>

                <div className="rounded-xl bg-slate-950 border border-slate-800 p-4 space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                    Sebaran Tahun Referensi (Usia Fondasi)
                  </h3>
                  {stats.reference_years.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      Tahun referensi di dalam korpus belum mencukupi.
                    </p>
                  ) : (
                    <div className="h-36 flex items-end gap-1 pt-2 overflow-x-auto">
                      {stats.reference_years.slice(-20).map((pt) => (
                        <div
                          key={pt.year}
                          className="flex-1 min-w-[20px] flex flex-col items-center gap-1 group"
                          title={`${pt.year}: ${pt.count} referensi`}
                        >
                          <div
                            className="w-full rounded-t bg-indigo-500/80 group-hover:bg-indigo-400"
                            style={{
                              height: `${Math.max(4, Math.round((pt.count / maxRefYear) * 96))}px`,
                            }}
                          />
                          <span className="text-[9px] font-mono text-slate-500 -rotate-45 origin-top-left mt-1">
                            {pt.year}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Ranked Lists */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                <div className="rounded-xl bg-slate-950 border border-slate-800 p-3.5 space-y-2">
                  <h4 className="font-semibold text-slate-200">Jurnal / Prosiding Utama</h4>
                  {stats.top_journals.map((j) => (
                    <div key={j.name} className="flex justify-between gap-2 text-slate-300">
                      <span className="truncate">{j.name}</span>
                      <span className="font-mono text-sky-400">{j.count}</span>
                    </div>
                  ))}
                </div>
                <div className="rounded-xl bg-slate-950 border border-slate-800 p-3.5 space-y-2">
                  <h4 className="font-semibold text-slate-200">Penulis Paling Produktif</h4>
                  {stats.top_authors.map((a) => (
                    <div key={a.name} className="flex justify-between gap-2 text-slate-300">
                      <span className="truncate">{a.name}</span>
                      <span className="font-mono text-emerald-400">{a.count}</span>
                    </div>
                  ))}
                </div>
                <div className="rounded-xl bg-slate-950 border border-slate-800 p-3.5 space-y-2">
                  <h4 className="font-semibold text-slate-200">Institusi & Negara</h4>
                  {stats.top_institutions.slice(0, 6).map((inst) => (
                    <div key={inst.name} className="flex justify-between gap-2 text-slate-300">
                      <span className="truncate">{inst.name}</span>
                      <span className="font-mono text-purple-400">{inst.count}</span>
                    </div>
                  ))}
                  {stats.top_countries.length > 0 && (
                    <div className="pt-2 border-t border-slate-800 flex flex-wrap gap-1.5">
                      {stats.top_countries.slice(0, 8).map((c) => (
                        <span
                          key={c.name}
                          className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-[10px] font-mono text-slate-300"
                        >
                          {c.name}: {c.count}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Top Cited References + Bursts */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div className="rounded-xl bg-slate-950 border border-slate-800 p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <h4 className="font-semibold text-slate-200">
                      Referensi Paling Dikutip (Klik untuk Tag)
                    </h4>
                    <span className="text-[10px] text-slate-500">Topikal vs Metodologis</span>
                  </div>
                  {stats.top_cited_references.slice(0, 10).map((r) => {
                    const role = refRoles[r.name] ?? 'topical';
                    return (
                      <div
                        key={r.name}
                        className="flex items-center justify-between gap-2 py-0.5"
                      >
                        <span className="truncate text-slate-300">{r.name}</span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => toggleRefRole(r.name)}
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] border ${
                              role === 'methodological'
                                ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                                : 'bg-sky-500/15 border-sky-500/40 text-sky-300'
                            }`}
                          >
                            <Tag className="w-2.5 h-2.5" />
                            {role === 'methodological' ? 'Metodologis' : 'Topikal'}
                          </button>
                          <span className="font-mono text-slate-300">{r.count}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="rounded-xl bg-slate-950 border border-slate-800 p-3.5 space-y-2">
                  <h4 className="font-semibold text-slate-200 flex items-center gap-1.5">
                    <Flame className="w-3.5 h-3.5 text-orange-400" />
                    <span>Deteksi Lonjakan Kata Kunci (Temporal Burst)</span>
                  </h4>
                  {stats.keyword_bursts.length === 0 ? (
                    <p className="text-slate-500">
                      Belum ada burst terdeteksi (butuh rentang beberapa tahun & kata kunci).
                    </p>
                  ) : (
                    stats.keyword_bursts.map((b) => (
                      <div key={b.term} className="flex items-center justify-between text-slate-300">
                        <span className="truncate">{b.term}</span>
                        <span className="font-mono text-[11px] text-orange-300">
                          Peak {b.peak_year ?? '—'} · z={b.burst_score} ({b.total_count}x)
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
