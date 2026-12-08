import React, { useState } from 'react';
import {
  DatabaseZap,
  Play,
  Download,
  GitFork,
  GitBranch,
  AlertCircle,
  CheckCircle2,
  KeyRound,
} from 'lucide-react';
import { runSlrFetch } from '../api/client';
import type { PaperNode, PrismaStats, SlrFetchResponse } from '../types/graph';
import { triggerDownload } from '../utils/compactCodec';

interface SlrFetcherPageProps {
  onSendToGraph: (nodes: PaperNode[], prisma: PrismaStats) => void;
  onSyncToPrisma: (res: SlrFetchResponse) => void;
}

const DEFAULT_SCOPUS_QUERY =
  'TITLE-ABS-KEY(("Sentinel-2" OR "multispectral imagery" OR "optical satellite data" OR "agricultural fields") AND ("cloud removal" OR "cloud reconstruction" OR "gap-filling" OR "deep learning" OR "CNN" OR "GAN" OR "Transformer") AND ("traditional methods" OR "cloud masking" OR "without cloud removal" OR "statistical methods") AND ("classification accuracy" OR "Overall Accuracy" OR "OA" OR "F1-Score" OR "Kappa coefficient" OR "performance improvement") AND ("agricultural land cover classification" OR "crop type mapping" OR "precision agriculture" OR "remote sensing")) AND (DOCTYPE(ar) OR DOCTYPE(cp)) AND LANGUAGE(english)';

const DEFAULT_WOS_QUERY =
  'TS=("Sentinel-2" OR "multispectral imagery" OR "optical satellite data" OR "agricultural fields") AND TS=("cloud removal" OR "cloud reconstruction" OR "gap-filling" OR "deep learning" OR "CNN" OR "GAN" OR "Transformer") AND TS=("traditional methods" OR "cloud masking" OR "without cloud removal" OR "statistical methods") AND TS=("classification accuracy" OR "Overall Accuracy" OR "OA" OR "F1-Score" OR "Kappa coefficient" OR "performance improvement") AND TS=("agricultural land cover classification" OR "crop type mapping" OR "precision agriculture" OR "remote sensing")';

const DEFAULT_OPENALEX_QUERY =
  '("Sentinel-2" OR "multispectral imagery") AND ("cloud removal" OR "deep learning") AND ("crop type mapping" OR "agricultural land cover classification")';

export const SlrFetcherPage: React.FC<SlrFetcherPageProps> = ({
  onSendToGraph,
  onSyncToPrisma,
}) => {
  const [sources, setSources] = useState<string[]>(['openalex']);
  const [yearStart, setYearStart] = useState(2016);
  const [yearEnd, setYearEnd] = useState(2026);
  const [maxPerSource, setMaxPerSource] = useState(100);
  const [email, setEmail] = useState('');
  const [scopusKey, setScopusKey] = useState('');
  const [wosKey, setWosKey] = useState('');
  const [openalexQuery, setOpenalexQuery] = useState(DEFAULT_OPENALEX_QUERY);
  const [scopusQuery, setScopusQuery] = useState(DEFAULT_SCOPUS_QUERY);
  const [wosQuery, setWosQuery] = useState(DEFAULT_WOS_QUERY);
  const [enrichAbstracts, setEnrichAbstracts] = useState(true);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SlrFetchResponse | null>(null);
  const [page, setPage] = useState(1);

  const toggleSource = (src: string) => {
    setSources((prev) =>
      prev.includes(src) ? prev.filter((s) => s !== src) : [...prev, src]
    );
  };

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sources.length === 0) {
      setError('Pilih minimal satu sumber database.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await runSlrFetch({
        sources,
        year_start: yearStart,
        year_end: yearEnd,
        max_per_source: maxPerSource,
        email: email.trim() || undefined,
        scopus_api_key: scopusKey.trim() || undefined,
        wos_api_key: wosKey.trim() || undefined,
        openalex_query: openalexQuery,
        scopus_query: scopusQuery,
        wos_query: wosQuery,
        enrich_abstracts: enrichAbstracts,
      });
      setResult(res);
      setPage(1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menjalankan SLR Fetcher.');
    } finally {
      setLoading(false);
    }
  };

  const downloadText = (text: string, filename: string, mime: string, withBom = false) => {
    const content = withBom ? `\uFEFF${text}` : text;
    triggerDownload(new Blob([content], { type: mime }), filename);
  };

  const downloadSearchLogCsv = () => {
    if (!result) return;
    const headers = ['database', 'tanggal', 'kueri', 'tahun', 'jumlah_hasil', 'per_tahun', 'catatan'];
    const escape = (v: string | number) => {
      const s = String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const rows = result.search_log.map((row) =>
      [
        row.database,
        row.date,
        row.query,
        row.year_range,
        row.total_results,
        JSON.stringify(row.per_year),
        row.notes,
      ]
        .map(escape)
        .join(',')
    );
    downloadText([headers.join(','), ...rows].join('\n'), 'log_pencarian.csv', 'text/csv;charset=utf-8', true);
  };

  const pageSize = 50;
  const totalPages = result ? Math.max(1, Math.ceil(result.records.length / pageSize)) : 1;
  const pageRecords = result
    ? result.records.slice((page - 1) * pageSize, page * pageSize)
    : [];

  return (
    <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden bg-slate-950">
      {/* Left Config Form */}
      <form
        onSubmit={handleRun}
        className="w-full lg:w-[420px] shrink-0 border-b lg:border-b-0 lg:border-r border-slate-800 bg-slate-900/75 p-4 space-y-4 overflow-y-auto"
      >
        <div className="flex items-center gap-2">
          <DatabaseZap className="w-5 h-5 text-sky-400" />
          <div>
            <h2 className="text-sm font-bold text-white">SLR Multi-Database Fetcher</h2>
            <p className="text-[11px] text-slate-400">
              Adaptasi web dari <code>network_paper_graph/1_skrip_python</code>
            </p>
          </div>
        </div>

        {/* Databases */}
        <div className="space-y-1.5">
          <label className="text-xs font-semibold uppercase tracking-wider text-slate-300">
            Database Pencarian
          </label>
          <div className="grid grid-cols-2 gap-1.5 text-xs">
            {[
              { id: 'openalex', label: 'OpenAlex (Gratis)' },
              { id: 'scopus', label: 'Scopus API' },
              { id: 'wos', label: 'Web of Science' },
              { id: 'sciencedirect', label: 'ScienceDirect' },
            ].map((db) => {
              const active = sources.includes(db.id);
              return (
                <button
                  key={db.id}
                  type="button"
                  onClick={() => toggleSource(db.id)}
                  className={`py-2 px-2.5 rounded-lg border text-left font-medium transition-colors ${
                    active
                      ? 'bg-sky-500/15 border-sky-500 text-sky-200'
                      : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700'
                  }`}
                >
                  {db.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 text-xs">
          <label className="space-y-1">
            <span className="text-slate-400">Tahun Mulai</span>
            <input
              type="number"
              value={yearStart}
              onChange={(e) => setYearStart(Number(e.target.value) || 2016)}
              className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-slate-100"
            />
          </label>
          <label className="space-y-1">
            <span className="text-slate-400">Tahun Akhir</span>
            <input
              type="number"
              value={yearEnd}
              onChange={(e) => setYearEnd(Number(e.target.value) || 2026)}
              className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-slate-100"
            />
          </label>
          <label className="space-y-1">
            <span className="text-slate-400">Maks / Sumber</span>
            <input
              type="number"
              min={1}
              max={2000}
              value={maxPerSource}
              onChange={(e) => setMaxPerSource(Math.max(1, Number(e.target.value) || 100))}
              className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-slate-100"
            />
          </label>
        </div>

        {/* Optional Keys & Email */}
        <div className="rounded-lg bg-slate-950/70 border border-slate-800 p-3 space-y-2 text-xs">
          <div className="flex items-center gap-1.5 text-slate-300 font-semibold text-[11px]">
            <KeyRound className="w-3.5 h-3.5 text-amber-400" />
            <span>Kredensial API (Opsional — tidak disimpan ke repo)</span>
          </div>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Email OpenAlex polite pool (opsional)"
            className="w-full rounded bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-slate-100 placeholder:text-slate-500"
          />
          {(sources.includes('scopus') || sources.includes('sciencedirect')) && (
            <input
              type="password"
              value={scopusKey}
              onChange={(e) => setScopusKey(e.target.value)}
              placeholder="SCOPUS_API_KEY (Elsevier) — atau set via ENV"
              className="w-full rounded bg-slate-900 border border-slate-700 px-2.5 py-1.5 font-mono text-slate-100 placeholder:text-slate-500"
            />
          )}
          {sources.includes('wos') && (
            <input
              type="password"
              value={wosKey}
              onChange={(e) => setWosKey(e.target.value)}
              placeholder="WOS_API_KEY (Clarivate) — atau set via ENV"
              className="w-full rounded bg-slate-900 border border-slate-700 px-2.5 py-1.5 font-mono text-slate-100 placeholder:text-slate-500"
            />
          )}
        </div>

        {/* Query Editors */}
        {sources.includes('openalex') && (
          <div className="space-y-1 text-xs">
            <label className="text-slate-300 font-semibold">Kueri OpenAlex</label>
            <textarea
              rows={3}
              value={openalexQuery}
              onChange={(e) => setOpenalexQuery(e.target.value)}
              className="w-full rounded-lg bg-slate-950 border border-slate-700 p-2 font-mono text-[11px] text-slate-100"
            />
          </div>
        )}
        {sources.includes('scopus') && (
          <div className="space-y-1 text-xs">
            <label className="text-slate-300 font-semibold">Kueri Scopus (TITLE-ABS-KEY)</label>
            <textarea
              rows={4}
              value={scopusQuery}
              onChange={(e) => setScopusQuery(e.target.value)}
              className="w-full rounded-lg bg-slate-950 border border-slate-700 p-2 font-mono text-[11px] text-slate-100"
            />
          </div>
        )}
        {sources.includes('wos') && (
          <div className="space-y-1 text-xs">
            <label className="text-slate-300 font-semibold">Kueri Web of Science (TS=)</label>
            <textarea
              rows={4}
              value={wosQuery}
              onChange={(e) => setWosQuery(e.target.value)}
              className="w-full rounded-lg bg-slate-950 border border-slate-700 p-2 font-mono text-[11px] text-slate-100"
            />
          </div>
        )}

        <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={enrichAbstracts}
            onChange={(e) => setEnrichAbstracts(e.target.checked)}
            className="rounded border-slate-600 bg-slate-900 text-sky-500"
          />
          <span>Lengkapi abstrak kosong via OpenAlex & Semantic Scholar</span>
        </label>

        {error && (
          <div className="rounded-lg bg-rose-950/60 border border-rose-500/40 p-2.5 text-xs text-rose-200 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-gradient-to-r from-sky-500 to-indigo-600 hover:from-sky-400 hover:to-indigo-500 disabled:opacity-40 text-white font-semibold text-sm shadow-lg"
        >
          <Play className="w-4 h-4 fill-current" />
          <span>{loading ? 'Mengambil & Menggabungkan Data...' : 'Jalankan SLR Fetcher'}</span>
        </button>
      </form>

      {/* Right Results Workspace */}
      <div className="flex-1 min-w-0 flex flex-col overflow-hidden p-4 space-y-4">
        {!result ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center p-6 text-slate-400">
            <DatabaseZap className="w-12 h-12 text-sky-400/70 mb-3" />
            <h3 className="text-base font-semibold text-slate-200">
              Pengumpulan Literatur SLR Multi-Database
            </h3>
            <p className="text-xs max-w-md mt-2 leading-relaxed">
              Jalankan pencarian di sisi kiri untuk menggabungkan hasil, menghapus duplikat
              otomatis, melengkapi abstrak via OpenAlex/Semantic Scholar, lalu ekspor ke{' '}
              <code>hasil_rayyan.ris</code>, <code>hasil_gabungan.csv</code>, atau kirim langsung
              ke halaman <strong>DOI-Graph</strong> & <strong>PRISMA 2020</strong>.
            </p>
          </div>
        ) : (
          <>
            {/* Summary + Integration Actions */}
            <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-900/80 border border-slate-800 rounded-xl p-3.5 shrink-0">
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <div>
                  <span className="text-slate-400">Total Diambil: </span>
                  <strong className="font-mono text-white">{result.total_identified}</strong>
                </div>
                <div>
                  <span className="text-slate-400">Duplikat Dihapus: </span>
                  <strong className="font-mono text-amber-300">{result.duplicates_removed}</strong>
                </div>
                <div>
                  <span className="text-slate-400">Studi Unik: </span>
                  <strong className="font-mono text-emerald-400">{result.records.length}</strong>
                </div>
                <div>
                  <span className="text-slate-400">Tanpa Abstrak: </span>
                  <strong className="font-mono text-rose-300">{result.missing_abstracts}</strong>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onSendToGraph(result.corpus_nodes, {
                      records_identified: result.total_identified,
                      duplicates_removed: result.duplicates_removed,
                      records_screened: result.records.length,
                      records_excluded: 0,
                      records_included: 0,
                      snowball_added: 0,
                      missing_references_count: result.records.length,
                      sources: result.search_log
                        .filter((l) => l.database !== 'Gabungan')
                        .map((l) => l.database),
                      query_string: result.search_log[0]?.query,
                      search_date: result.search_log[0]?.date,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold"
                >
                  <GitFork className="w-3.5 h-3.5" />
                  <span>Kirim ke DOI-Graph</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSyncToPrisma(result)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
                >
                  <GitBranch className="w-3.5 h-3.5" />
                  <span>Isi ke PRISMA 2020</span>
                </button>
              </div>
            </div>

            {/* Download Buttons (matching network_paper_graph outputs) */}
            <div className="flex flex-wrap items-center gap-2 text-xs shrink-0">
              <button
                type="button"
                onClick={() =>
                  downloadText(result.ris_text, 'hasil_rayyan.ris', 'application/x-research-info-systems')
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-emerald-300"
              >
                <Download className="w-3.5 h-3.5" />
                <span>hasil_rayyan.ris</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadText(result.csv_text, 'hasil_gabungan.csv', 'text/csv;charset=utf-8', true)
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sky-300"
              >
                <Download className="w-3.5 h-3.5" />
                <span>hasil_gabungan.csv</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadText(
                    result.missing_csv_text,
                    'abstrak_kosong.csv',
                    'text/csv;charset=utf-8',
                    true
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-amber-300"
              >
                <Download className="w-3.5 h-3.5" />
                <span>abstrak_kosong.csv</span>
              </button>
              <button
                type="button"
                onClick={downloadSearchLogCsv}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200"
              >
                <Download className="w-3.5 h-3.5" />
                <span>log_pencarian.csv</span>
              </button>
            </div>

            {/* Search Log Table */}
            <div className="rounded-xl bg-slate-900/70 border border-slate-800 overflow-hidden shrink-0">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-950/70 text-slate-400">
                  <tr>
                    <th className="px-3 py-2">Database</th>
                    <th className="px-3 py-2">Tanggal</th>
                    <th className="px-3 py-2">Tahun</th>
                    <th className="px-3 py-2 text-right">Jumlah</th>
                    <th className="px-3 py-2">Catatan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80 text-slate-200">
                  {result.search_log.map((log, i) => (
                    <tr key={`${log.database}-${i}`}>
                      <td className="px-3 py-2 font-semibold">{log.database}</td>
                      <td className="px-3 py-2 font-mono">{log.date}</td>
                      <td className="px-3 py-2 font-mono">{log.year_range}</td>
                      <td className="px-3 py-2 font-mono text-right text-sky-300">
                        {log.total_results}
                      </td>
                      <td className="px-3 py-2 text-slate-400">{log.notes || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Records Table */}
            <div className="flex-1 min-h-0 rounded-xl bg-slate-900/70 border border-slate-800 flex flex-col overflow-hidden">
              <div className="flex-1 overflow-auto">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-slate-950 text-slate-400 z-10">
                    <tr>
                      <th className="px-3 py-2">Judul & Penulis</th>
                      <th className="px-3 py-2">Tahun</th>
                      <th className="px-3 py-2">Jurnal</th>
                      <th className="px-3 py-2">DOI</th>
                      <th className="px-3 py-2">Abstrak</th>
                      <th className="px-3 py-2">Sumber</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {pageRecords.map((rec, idx) => (
                      <tr key={`${rec.doi}-${idx}`} className="hover:bg-slate-800/40">
                        <td className="px-3 py-2 max-w-md">
                          <div className="font-medium text-slate-100 line-clamp-2">{rec.title}</div>
                          <div className="text-[11px] text-slate-400 truncate">{rec.authors}</div>
                        </td>
                        <td className="px-3 py-2 font-mono text-slate-300">{rec.year || '—'}</td>
                        <td className="px-3 py-2 text-slate-300 max-w-[160px] truncate">
                          {rec.journal || '—'}
                        </td>
                        <td className="px-3 py-2 font-mono text-[11px] text-sky-400 max-w-[160px] truncate">
                          {rec.doi || '—'}
                        </td>
                        <td className="px-3 py-2">
                          {rec.abstract ? (
                            <span className="inline-flex items-center gap-1 text-emerald-400 text-[11px]">
                              <CheckCircle2 className="w-3 h-3" />
                              {rec.abstract_source || 'Ada'}
                            </span>
                          ) : (
                            <span className="text-rose-400 text-[11px]">Kosong</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-[11px] text-slate-300">{rec.source}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="px-3 py-2 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400">
                <span>
                  Halaman {page}/{totalPages} ({result.records.length} studi)
                </span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="px-2.5 py-1 rounded bg-slate-800 disabled:opacity-40"
                  >
                    Prev
                  </button>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="px-2.5 py-1 rounded bg-slate-800 disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
