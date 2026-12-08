import React, { useMemo, useState } from 'react';
import { X, FileText, Copy, Check, Download, CheckSquare, Square } from 'lucide-react';
import type { GraphPayload, ThresholdConfig } from '../types/graph';
import { exportGexfFile, exportVosviewerFile } from '../api/client';

interface ReportModalProps {
  payload: GraphPayload;
  thresholds: ThresholdConfig;
  clusterNames: Record<string, string>;
  onClose: () => void;
}

const CHECKLIST_ITEMS = [
  'Kueri, database, dan tanggal pencarian terdokumentasi',
  'Duplikat dihapus dan dicatat di flow diagram PRISMA',
  'Cakupan analisis ditentukan: semua hasil atau studi terinklusi',
  'Kelengkapan daftar referensi diperiksa per studi',
  'Kata kunci dan nama penulis/institusi sudah dibersihkan (tesaurus)',
  'Ambang dipilih, dilaporkan, dan diuji ketahanannya',
  'Setiap klaster diberi nama berdasarkan 5–10 anggota teratasnya',
  'Temuan graf dikaitkan dengan sintesis SLR di bagian Diskusi',
  'Hasil snowballing disaring dan masuk jalur "metode lain" PRISMA',
];

export const ReportModal: React.FC<ReportModalProps> = ({
  payload,
  thresholds,
  clusterNames,
  onClose,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [checked, setChecked] = useState<Record<number, boolean>>({});

  const clusters = payload.stats.clusters ?? [];
  const prisma = payload.stats.prisma;

  const methodsDraft = useMemo(() => {
    const sources = prisma?.sources?.length ? prisma.sources.join(', ') : 'OpenAlex, Semantic Scholar, dan Crossref';
    const dateStr = prisma?.search_date ?? new Date().toISOString().slice(0, 10);
    const queryPart = prisma?.query_string ? ` menggunakan kueri "${prisma.query_string}"` : '';
    const mod =
      payload.stats.modularity !== null && payload.stats.modularity !== undefined
        ? payload.stats.modularity.toFixed(3)
        : 'N/A';

    return (
      `Metadata dan daftar referensi diambil dari ${sources} pada ${dateStr}${queryPart}. ` +
      `Dari ${prisma?.records_identified ?? payload.nodes.length} rekaman yang teridentifikasi, ` +
      `${prisma?.duplicates_removed ?? 0} duplikat dihapus berdasarkan DOI dan judul yang dinormalisasi. ` +
      `Analisis graf (${payload.stats.network_mode ?? 'direct_citation'}) mencakup ${payload.nodes.length} node ` +
      `dan ${payload.edges.length} edge (density = ${(payload.stats.density ?? 0).toFixed(4)}) dengan ambang ` +
      `k=${thresholds.min_ref_citations}, w=${thresholds.min_cocitation}, s=${thresholds.min_coupling}. ` +
      `Deteksi klaster dilakukan dengan algoritma Louvain (resolusi=${thresholds.louvain_resolution}) yang menghasilkan ` +
      `${clusters.length} klaster dengan modularity Q=${mod}, lalu diberi nama tema berdasarkan karya paling berpengaruh serta betweenness centrality.`
    );
  }, [payload, prisma, thresholds, clusters.length]);

  const figureCaption = useMemo(() => {
    return (
      `Gambar: Peta jaringan ${payload.stats.network_mode ?? 'sitasi'} (${payload.nodes.length} node, ${payload.edges.length} edge). ` +
      `Ukuran node merepresentasikan PageRank/derajat kepentingan, warna menandakan klaster Louvain (Q=${payload.stats.modularity?.toFixed(3) ?? '—'}), ` +
      `dan ketebalan garis menunjukkan kekuatan relasi.`
    );
  }, [payload]);

  const clusterMarkdownTable = useMemo(() => {
    const header = '| No | Nama Tema | Anggota | Karya Kunci (Top 3) | Node Jembatan (Betweenness) |\n|---:|---|---:|---|---|';
    const rows = clusters.map((c) => {
      const name = clusterNames[String(c.cluster_id)] || c.name;
      const top3 = c.top_titles.slice(0, 3).join('; ');
      const bridge = c.bridge_title ?? '—';
      return `| ${c.cluster_id} | ${name} | ${c.size} | ${top3} | ${bridge} |`;
    });
    return [header, ...rows].join('\n');
  }, [clusters, clusterNames]);

  const handleCopy = async (id: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-4xl max-h-[88vh] rounded-2xl bg-slate-900 border border-slate-700 shadow-2xl flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FileText className="w-5 h-5 text-emerald-400" />
            <h2 className="text-base font-bold text-white">
              Pelaporan Naskah, PRISMA & Ekspor Interoperabel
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

        <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
          {/* Interoperable Exports */}
          <div className="flex flex-wrap items-center gap-2 bg-slate-950 border border-slate-800 rounded-xl p-3">
            <span className="text-slate-300 font-semibold mr-2">Ekspor Graf Standar:</span>
            <button
              type="button"
              onClick={() => void exportGexfFile(payload)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-medium"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Gephi (.gexf)</span>
            </button>
            <button
              type="button"
              onClick={() => void exportVosviewerFile(payload)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium"
            >
              <Download className="w-3.5 h-3.5" />
              <span>VOSviewer (.json)</span>
            </button>
          </div>

          {/* Methods Draft */}
          <div className="rounded-xl bg-slate-950 border border-slate-800 p-4 space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-slate-200">Draf Paragraf Metode & Keterangan Gambar</h3>
              <button
                type="button"
                onClick={() => void handleCopy('methods', `${methodsDraft}\n\n${figureCaption}`)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
              >
                {copiedId === 'methods' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedId === 'methods' ? 'Tersalin' : 'Salin'}</span>
              </button>
            </div>
            <p className="text-slate-300 leading-relaxed">{methodsDraft}</p>
            <p className="text-slate-400 italic border-t border-slate-800 pt-2">{figureCaption}</p>
          </div>

          {/* Cluster Markdown Table */}
          <div className="rounded-xl bg-slate-950 border border-slate-800 p-4 space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-slate-200">
                Tabel Klaster Siap-Publikasi ({clusters.length} klaster)
              </h3>
              <button
                type="button"
                onClick={() => void handleCopy('table', clusterMarkdownTable)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
              >
                {copiedId === 'table' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedId === 'table' ? 'Tersalin' : 'Salin Markdown'}</span>
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400">
                    <th className="py-1.5 pr-3">No</th>
                    <th className="py-1.5 pr-3">Nama Tema</th>
                    <th className="py-1.5 pr-3">Anggota</th>
                    <th className="py-1.5 pr-3">Karya Kunci (Top 3)</th>
                    <th className="py-1.5">Jembatan (Betweenness)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-900 text-slate-300">
                  {clusters.map((c) => (
                    <tr key={c.cluster_id}>
                      <td className="py-2 pr-3 font-mono">{c.cluster_id}</td>
                      <td className="py-2 pr-3 font-semibold text-purple-300">
                        {clusterNames[String(c.cluster_id)] || c.name}
                      </td>
                      <td className="py-2 pr-3 font-mono">{c.size}</td>
                      <td className="py-2 pr-3 max-w-xs truncate">
                        {c.top_titles.slice(0, 3).join('; ')}
                      </td>
                      <td className="py-2 max-w-xs truncate text-amber-300">
                        {c.bridge_title ?? '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Pre-submission Checklist (Slide 26) */}
          <div className="rounded-xl bg-slate-950 border border-slate-800 p-4 space-y-2">
            <h3 className="font-semibold text-slate-200">
              Daftar Periksa Pra-Submisi (SLR & Bibliometrik)
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {CHECKLIST_ITEMS.map((item, idx) => {
                const isDone = Boolean(checked[idx]);
                return (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setChecked((prev) => ({ ...prev, [idx]: !prev[idx] }))}
                    className={`flex items-start gap-2 text-left p-2 rounded-lg border transition-colors ${
                      isDone
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                        : 'bg-slate-900/60 border-slate-800 text-slate-300'
                    }`}
                  >
                    {isDone ? (
                      <CheckSquare className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <Square className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                    )}
                    <span>{item}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
