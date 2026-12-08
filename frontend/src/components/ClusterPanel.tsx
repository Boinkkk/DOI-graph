import React, { useState } from 'react';
import {
  Network,
  Sliders,
  Play,
  Activity,
  Tag,
  GitMerge,
  BookOpen,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import type {
  ClusterSummary,
  CoAuthorshipLevel,
  NetworkMode,
  SensitivityStepResult,
  ThresholdConfig,
} from '../types/graph';

interface ClusterPanelProps {
  networkMode: NetworkMode;
  coauthorshipLevel: CoAuthorshipLevel;
  thresholds: ThresholdConfig;
  thesaurusRaw: string;
  clusters: ClusterSummary[];
  clusterNames: Record<string, string>;
  modularity: number | null | undefined;
  density: number | undefined;
  building: boolean;
  sensitivityResults: SensitivityStepResult[];
  sensitivityLoading: boolean;
  hasCorpus: boolean;
  onNetworkModeChange: (mode: NetworkMode) => void;
  onCoauthorshipLevelChange: (lvl: CoAuthorshipLevel) => void;
  onThresholdsChange: (next: ThresholdConfig) => void;
  onThesaurusChange: (raw: string) => void;
  onRebuildNetwork: () => void;
  onRunSensitivity: () => void;
  onRenameCluster: (clusterId: number, name: string) => void;
  onFocusNodeDoi: (doi: string) => void;
}

const NETWORK_OPTIONS: { value: NetworkMode; label: string; desc: string }[] = [
  { value: 'direct_citation', label: '1. Sitasi Langsung', desc: 'Karya paling berpengaruh' },
  { value: 'co_citation', label: '2. Ko-Sitasi', desc: 'Fondasi intelektual (masa lalu)' },
  {
    value: 'bibliographic_coupling',
    label: '3. Kopling Bibliografis',
    desc: 'Tema riset terkini (masa kini)',
  },
  {
    value: 'keyword_cooccurrence',
    label: '4. Ko-Kata Kunci',
    desc: 'Struktur konseptual topik',
  },
  { value: 'co_authorship', label: '5. Ko-Penulisan', desc: 'Jaringan kolaborasi riset' },
];

export const ClusterPanel: React.FC<ClusterPanelProps> = ({
  networkMode,
  coauthorshipLevel,
  thresholds,
  thesaurusRaw,
  clusters,
  clusterNames,
  modularity,
  density,
  building,
  sensitivityResults,
  sensitivityLoading,
  hasCorpus,
  onNetworkModeChange,
  onCoauthorshipLevelChange,
  onThresholdsChange,
  onThesaurusChange,
  onRebuildNetwork,
  onRunSensitivity,
  onRenameCluster,
  onFocusNodeDoi,
}) => {
  const [showThesaurus, setShowThesaurus] = useState(false);
  const [expandedCluster, setExpandedCluster] = useState<number | null>(null);

  return (
    <div className="flex flex-col h-full overflow-y-auto p-3 space-y-3.5">
      {/* 5 Network Types Switcher */}
      <div className="space-y-1.5">
        <label className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-300">
          <Network className="w-3.5 h-3.5 text-sky-400" />
          <span>Jenis Relasi Graf (5 Mode)</span>
        </label>
        <div className="space-y-1">
          {NETWORK_OPTIONS.map((opt) => {
            const active = networkMode === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => onNetworkModeChange(opt.value)}
                className={`w-full text-left px-2.5 py-1.5 rounded-lg border transition-colors ${
                  active
                    ? 'bg-sky-500/15 border-sky-500 text-sky-200'
                    : 'bg-slate-950/70 border-slate-800 text-slate-300 hover:border-slate-700'
                }`}
              >
                <div className="text-xs font-semibold">{opt.label}</div>
                <div className="text-[10px] text-slate-400">{opt.desc}</div>
              </button>
            );
          })}
        </div>

        {networkMode === 'co_authorship' && (
          <div className="grid grid-cols-3 gap-1 pt-1">
            {(['author', 'institution', 'country'] as CoAuthorshipLevel[]).map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => onCoauthorshipLevelChange(lvl)}
                className={`py-1 rounded text-[11px] capitalize border ${
                  coauthorshipLevel === lvl
                    ? 'bg-indigo-500/20 border-indigo-400 text-indigo-200'
                    : 'bg-slate-950 border-slate-800 text-slate-400'
                }`}
              >
                {lvl === 'author' ? 'Penulis' : lvl === 'institution' ? 'Institusi' : 'Negara'}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Threshold Controls */}
      <div className="rounded-lg bg-slate-950/70 border border-slate-800 p-2.5 space-y-2">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-300">
          <Sliders className="w-3.5 h-3.5 text-amber-400" />
          <span>Ambang Batas & Louvain</span>
        </div>

        <div className="grid grid-cols-2 gap-2 text-[11px]">
          {(networkMode === 'direct_citation' || networkMode === 'co_citation') && (
            <label className="space-y-0.5">
              <span className="text-slate-400">Min kutipan ref (k)</span>
              <input
                type="number"
                min={1}
                value={thresholds.min_ref_citations}
                onChange={(e) =>
                  onThresholdsChange({
                    ...thresholds,
                    min_ref_citations: Math.max(1, Number(e.target.value) || 1),
                  })
                }
                className="w-full rounded bg-slate-900 border border-slate-700 px-2 py-1 font-mono text-slate-100"
              />
            </label>
          )}

          {networkMode === 'co_citation' && (
            <label className="space-y-0.5">
              <span className="text-slate-400">Min ko-sitasi (w)</span>
              <input
                type="number"
                min={1}
                value={thresholds.min_cocitation}
                onChange={(e) =>
                  onThresholdsChange({
                    ...thresholds,
                    min_cocitation: Math.max(1, Number(e.target.value) || 1),
                  })
                }
                className="w-full rounded bg-slate-900 border border-slate-700 px-2 py-1 font-mono text-slate-100"
              />
            </label>
          )}

          {networkMode === 'bibliographic_coupling' && (
            <label className="space-y-0.5">
              <span className="text-slate-400">Min ref bersama (s)</span>
              <input
                type="number"
                min={1}
                value={thresholds.min_coupling}
                onChange={(e) =>
                  onThresholdsChange({
                    ...thresholds,
                    min_coupling: Math.max(1, Number(e.target.value) || 1),
                  })
                }
                className="w-full rounded bg-slate-900 border border-slate-700 px-2 py-1 font-mono text-slate-100"
              />
            </label>
          )}

          {networkMode === 'keyword_cooccurrence' && (
            <label className="space-y-0.5">
              <span className="text-slate-400">Min kemunculan</span>
              <input
                type="number"
                min={1}
                value={thresholds.min_keyword_freq}
                onChange={(e) =>
                  onThresholdsChange({
                    ...thresholds,
                    min_keyword_freq: Math.max(1, Number(e.target.value) || 1),
                  })
                }
                className="w-full rounded bg-slate-900 border border-slate-700 px-2 py-1 font-mono text-slate-100"
              />
            </label>
          )}

          {networkMode === 'co_authorship' && (
            <label className="space-y-0.5">
              <span className="text-slate-400">Min kolaborasi</span>
              <input
                type="number"
                min={1}
                value={thresholds.min_coauthorship}
                onChange={(e) =>
                  onThresholdsChange({
                    ...thresholds,
                    min_coauthorship: Math.max(1, Number(e.target.value) || 1),
                  })
                }
                className="w-full rounded bg-slate-900 border border-slate-700 px-2 py-1 font-mono text-slate-100"
              />
            </label>
          )}

          <label className="space-y-0.5">
            <span className="text-slate-400">Resolusi Louvain</span>
            <input
              type="number"
              min={0.2}
              max={3.0}
              step={0.1}
              value={thresholds.louvain_resolution}
              onChange={(e) =>
                onThresholdsChange({
                  ...thresholds,
                  louvain_resolution: Math.min(5, Math.max(0.1, Number(e.target.value) || 1.0)),
                })
              }
              className="w-full rounded bg-slate-900 border border-slate-700 px-2 py-1 font-mono text-slate-100"
            />
          </label>
        </div>

        {/* Thesaurus Toggle */}
        <button
          type="button"
          onClick={() => setShowThesaurus((s) => !s)}
          className="w-full flex items-center justify-between text-[11px] text-slate-400 hover:text-slate-200 pt-1"
        >
          <span className="flex items-center gap-1">
            <BookOpen className="w-3 h-3" /> Tesaurus Sinonim / Penyatuan Nama
          </span>
          {showThesaurus ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
        </button>
        {showThesaurus && (
          <textarea
            rows={3}
            value={thesaurusRaw}
            onChange={(e) => onThesaurusChange(e.target.value)}
            placeholder={'cnn => convolutional neural network\nrice => padi'}
            className="w-full rounded bg-slate-900 border border-slate-700 p-1.5 text-[11px] font-mono text-slate-200 outline-none"
          />
        )}

        <div className="flex gap-1.5 pt-1">
          <button
            type="button"
            disabled={!hasCorpus || building}
            onClick={onRebuildNetwork}
            className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white text-xs font-semibold"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>{building ? 'Membangun...' : 'Bangun Graf'}</span>
          </button>
          <button
            type="button"
            disabled={!hasCorpus || sensitivityLoading}
            onClick={onRunSensitivity}
            className="inline-flex items-center justify-center gap-1 py-1.5 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-amber-300 border border-slate-700 text-xs"
            title="Uji sensitivitas ambang (1, 2, 3, 5)"
          >
            <Activity className="w-3.5 h-3.5" />
            <span>Uji Ambang</span>
          </button>
        </div>
      </div>

      {/* Sensitivity Results */}
      {sensitivityResults.length > 0 && (
        <div className="rounded-lg bg-slate-950/70 border border-slate-800 p-2 space-y-1.5">
          <div className="text-[11px] font-semibold text-amber-300">
            Uji Ketahanan Ambang (Robustness)
          </div>
          <table className="w-full text-[10px] font-mono text-slate-300">
            <thead>
              <tr className="text-slate-500 border-b border-slate-800">
                <th className="text-left py-1">Ambang</th>
                <th className="text-right">Node</th>
                <th className="text-right">Edge</th>
                <th className="text-right">Klaster</th>
                <th className="text-right">Q</th>
              </tr>
            </thead>
            <tbody>
              {sensitivityResults.map((r) => (
                <tr key={r.threshold_value} className="border-b border-slate-900">
                  <td className="py-1">{r.threshold_value}</td>
                  <td className="text-right">{r.nodes}</td>
                  <td className="text-right">{r.edges}</td>
                  <td className="text-right">{r.cluster_count}</td>
                  <td className="text-right text-emerald-300">
                    {r.modularity !== null ? r.modularity.toFixed(2) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Global Metrics: Modularity & Density */}
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-lg bg-slate-950/80 border border-slate-800 p-2">
          <div className="text-[10px] text-slate-400">Modularity (Louvain)</div>
          <div className="flex items-baseline justify-between mt-0.5">
            <span className="text-sm font-mono font-bold text-emerald-300">
              {modularity !== null && modularity !== undefined ? modularity.toFixed(3) : '—'}
            </span>
            {modularity !== null && modularity !== undefined && (
              <span
                className={`text-[10px] ${
                  modularity >= 0.3 ? 'text-emerald-400' : 'text-amber-400'
                }`}
              >
                {modularity >= 0.3 ? 'Klaster Jelas' : 'Lemah'}
              </span>
            )}
          </div>
        </div>
        <div className="rounded-lg bg-slate-950/80 border border-slate-800 p-2">
          <div className="text-[10px] text-slate-400">Graph Density</div>
          <div className="text-sm font-mono font-bold text-sky-300 mt-0.5">
            {density !== undefined ? density.toFixed(4) : '—'}
          </div>
        </div>
      </div>

      {/* Clusters & Theme Naming */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-[11px] font-semibold text-slate-300">
          <span className="flex items-center gap-1">
            <Tag className="w-3.5 h-3.5 text-purple-400" />
            <span>Klaster Terdeteksi ({clusters.length})</span>
          </span>
        </div>

        {clusters.length === 0 ? (
          <p className="text-xs text-slate-500">
            Belum ada klaster. Bangun graf atau jalankan crawl terlebih dahulu.
          </p>
        ) : (
          clusters.map((cl) => {
            const isOpen = expandedCluster === cl.cluster_id;
            const currentName = clusterNames[String(cl.cluster_id)] ?? cl.name;
            return (
              <div
                key={cl.cluster_id}
                className="rounded-lg bg-slate-950/70 border border-slate-800 p-2.5 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-mono font-bold text-purple-300">
                    #{cl.cluster_id} ({cl.size} node)
                  </span>
                  <button
                    type="button"
                    onClick={() => setExpandedCluster(isOpen ? null : cl.cluster_id)}
                    className="text-[10px] text-sky-400 hover:underline"
                  >
                    {isOpen ? 'Tutup Top-10' : 'Lihat Top-10'}
                  </button>
                </div>

                <input
                  type="text"
                  value={currentName}
                  onChange={(e) => onRenameCluster(cl.cluster_id, e.target.value)}
                  placeholder={`Beri nama tema Klaster ${cl.cluster_id}...`}
                  className="w-full rounded bg-slate-900 border border-slate-700 focus:border-purple-400 px-2 py-1 text-xs text-slate-100 outline-none"
                />

                {cl.bridge_title && cl.bridge_node && (
                  <button
                    type="button"
                    onClick={() => onFocusNodeDoi(cl.bridge_node!)}
                    className="w-full text-left text-[10px] text-amber-300 hover:underline flex items-center gap-1 truncate"
                    title="Karya jembatan (Betweenness tertinggi di klaster ini)"
                  >
                    <GitMerge className="w-3 h-3 shrink-0" />
                    <span className="truncate">Jembatan: {cl.bridge_title}</span>
                  </button>
                )}

                {isOpen && (
                  <div className="pt-1 border-t border-slate-800 space-y-1">
                    {cl.top_titles.map((title, idx) => {
                      const doi = cl.top_nodes[idx];
                      return (
                        <button
                          key={doi || idx}
                          type="button"
                          onClick={() => doi && onFocusNodeDoi(doi)}
                          className="block w-full text-left text-[11px] text-slate-300 hover:text-sky-300 line-clamp-1"
                        >
                          {idx + 1}. {title}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
