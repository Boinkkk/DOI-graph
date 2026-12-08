import React, { useMemo, useRef, useState } from 'react';
import {
  Play,
  Square,
  ArrowRightLeft,
  ArrowUpRight,
  ArrowDownLeft,
  Info,
  Search,
  FileSpreadsheet,
  Plus,
  Trash2,
} from 'lucide-react';
import type { ConceptBlock, CrawlConfig, CrawlDirection, CrawlProgress } from '../types/graph';
import { parseSeedDois } from '../utils/doi';

interface CrawlFormProps {
  config: CrawlConfig;
  isCrawling: boolean;
  isSearching: boolean;
  isImporting: boolean;
  progress: CrawlProgress | null;
  errorMsg: string | null;
  onChange: (next: CrawlConfig) => void;
  onStart: () => void;
  onStop: () => void;
  onBooleanSearch: (params: {
    blocks: ConceptBlock[];
    raw_query?: string;
    max_results: number;
    year_from?: number | null;
    year_to?: number | null;
    source: 'openalex' | 'crossref' | 'both';
  }) => void;
  onImportFiles: (files: File[], sourceHint: string) => void;
}

const DEPTH_PRESETS = [1, 2, 3, 5, 10];

const EXAMPLE_SEEDS = [
  {
    label: 'AlphaFold 2 (Nature 2021)',
    doi: 'https://doi.org/10.1038/s41586-021-03819-2',
  },
  {
    label: 'CRISPR-Cas9 (Science 2012)',
    doi: 'https://doi.org/10.1126/science.1225829',
  },
  {
    label: 'Multi-Seed Demo',
    doi: '10.1038/s41586-021-03819-2\n10.1126/science.1225829',
  },
];

export const CrawlForm: React.FC<CrawlFormProps> = ({
  config,
  isCrawling,
  isSearching,
  isImporting,
  progress,
  errorMsg,
  onChange,
  onStart,
  onStop,
  onBooleanSearch,
  onImportFiles,
}) => {
  const [inputMode, setInputMode] = useState<'doi' | 'boolean' | 'import'>('doi');
  const [blocks, setBlocks] = useState<string[]>([
    'machine learning, deep learning',
    'citation network, bibliometric',
  ]);
  const [searchMax, setSearchMax] = useState(50);
  const [yearFrom, setYearFrom] = useState('');
  const [yearTo, setYearTo] = useState('');
  const [searchSource, setSearchSource] = useState<'openalex' | 'crossref' | 'both'>('openalex');
  const [importSourceHint, setImportSourceHint] = useState('auto');
  const importRef = useRef<HTMLInputElement>(null);

  const parsedSeeds = useMemo(() => parseSeedDois(config.seedsRaw), [config.seedsRaw]);

  const booleanPreview = useMemo(() => {
    return blocks
      .map((b) =>
        b
          .split(/[,;]+/)
          .map((t) => t.trim())
          .filter(Boolean)
      )
      .filter((terms) => terms.length > 0)
      .map((terms) =>
        terms.length === 1
          ? terms[0]
          : `(${terms.map((t) => (t.includes(' ') ? `"${t}"` : t)).join(' OR ')})`
      )
      .join(' AND ');
  }, [blocks]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isCrawling && parsedSeeds.length > 0) {
      onStart();
    }
  };

  const handleRunBooleanSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const conceptBlocks: ConceptBlock[] = blocks
      .map((b) => ({
        terms: b
          .split(/[,;]+/)
          .map((t) => t.trim())
          .filter(Boolean),
      }))
      .filter((blk) => blk.terms.length > 0);
    if (conceptBlocks.length === 0) return;

    onBooleanSearch({
      blocks: conceptBlocks,
      max_results: searchMax,
      year_from: yearFrom ? Number(yearFrom) : null,
      year_to: yearTo ? Number(yearTo) : null,
      source: searchSource,
    });
  };

  const directions: { value: CrawlDirection; label: string; desc: string; icon: React.ReactNode }[] =
    [
      {
        value: 'references',
        label: 'References',
        desc: 'Paper yang dikutip',
        icon: <ArrowUpRight className="w-3.5 h-3.5" />,
      },
      {
        value: 'citations',
        label: 'Citations',
        desc: 'Paper yang mengutip',
        icon: <ArrowDownLeft className="w-3.5 h-3.5" />,
      },
      {
        value: 'both',
        label: 'Both',
        desc: 'Dua arah',
        icon: <ArrowRightLeft className="w-3.5 h-3.5" />,
      },
    ];

  return (
    <div className="p-3.5 space-y-3.5 overflow-y-auto h-full">
      {/* Input Mode Switch */}
      <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-950 border border-slate-800 text-[11px] font-medium">
        <button
          type="button"
          onClick={() => setInputMode('doi')}
          className={`py-1.5 rounded-md transition-colors ${
            inputMode === 'doi' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          DOI Snowball
        </button>
        <button
          type="button"
          onClick={() => setInputMode('boolean')}
          className={`py-1.5 rounded-md transition-colors ${
            inputMode === 'boolean'
              ? 'bg-sky-600 text-white'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Kueri Boolean
        </button>
        <button
          type="button"
          onClick={() => setInputMode('import')}
          className={`py-1.5 rounded-md transition-colors ${
            inputMode === 'import'
              ? 'bg-sky-600 text-white'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Import File
        </button>
      </div>

      {inputMode === 'doi' && (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                Seed DOI (Single / Multi)
              </label>
              <span className="text-[11px] font-mono text-sky-400">
                {parsedSeeds.length} valid DOI
              </span>
            </div>
            <textarea
              rows={4}
              value={config.seedsRaw}
              onChange={(e) => onChange({ ...config, seedsRaw: e.target.value })}
              placeholder={'https://doi.org/10.1038/s41586-021-03819-2\n10.1126/science.1225829'}
              className="w-full rounded-lg bg-slate-950 border border-slate-700 focus:border-sky-500 focus:ring-1 focus:ring-sky-500 px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600 resize-y outline-none"
            />
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {EXAMPLE_SEEDS.map((ex) => (
                <button
                  key={ex.label}
                  type="button"
                  onClick={() => onChange({ ...config, seedsRaw: ex.doi })}
                  className="text-[11px] px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700/80 transition-colors"
                >
                  {ex.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                Max Depth (n)
              </label>
              <input
                type="number"
                min={0}
                step={1}
                value={config.maxDepth}
                onChange={(e) => {
                  const val = Number.parseInt(e.target.value, 10);
                  onChange({ ...config, maxDepth: Number.isNaN(val) ? 0 : Math.max(0, val) });
                }}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 focus:border-sky-500 px-3 py-1.5 text-sm font-mono text-slate-100 outline-none"
              />
              <div className="mt-1.5 flex flex-wrap gap-1">
                {DEPTH_PRESETS.map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => onChange({ ...config, maxDepth: d })}
                    className={`px-2 py-0.5 rounded text-[11px] font-mono border transition-colors ${
                      config.maxDepth === d
                        ? 'bg-sky-500/20 border-sky-500 text-sky-300'
                        : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    d={d}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                Max Papers
              </label>
              <input
                type="number"
                min={1}
                max={10000}
                step={10}
                value={config.maxPapers}
                onChange={(e) => {
                  const val = Number.parseInt(e.target.value, 10);
                  onChange({
                    ...config,
                    maxPapers: Number.isNaN(val) ? 50 : Math.min(10000, Math.max(1, val)),
                  });
                }}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 focus:border-sky-500 px-3 py-1.5 text-sm font-mono text-slate-100 outline-none"
              />
              <div className="mt-1.5 flex flex-wrap gap-1">
                {[50, 150, 300, 500].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => onChange({ ...config, maxPapers: m })}
                    className={`px-2 py-0.5 rounded text-[11px] font-mono border transition-colors ${
                      config.maxPapers === m
                        ? 'bg-sky-500/20 border-sky-500 text-sky-300'
                        : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
              Arah Penelusuran Relasi
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {directions.map((dir) => {
                const active = config.direction === dir.value;
                return (
                  <button
                    key={dir.value}
                    type="button"
                    onClick={() => onChange({ ...config, direction: dir.value })}
                    className={`flex flex-col items-start p-2 rounded-lg border text-left transition-colors ${
                      active
                        ? 'bg-sky-500/15 border-sky-500 text-sky-200'
                        : 'bg-slate-950/70 border-slate-800 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                    }`}
                  >
                    <div className="flex items-center gap-1 text-xs font-semibold">
                      {dir.icon}
                      <span>{dir.label}</span>
                    </div>
                    <span className="text-[10px] opacity-80 mt-0.5">{dir.desc}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex gap-2 pt-1">
            {!isCrawling ? (
              <button
                type="submit"
                disabled={parsedSeeds.length === 0}
                className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-gradient-to-r from-sky-500 to-indigo-600 hover:from-sky-400 hover:to-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-semibold text-sm shadow-lg shadow-sky-500/20 transition-all"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Mulai Crawl BFS</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onStop}
                className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold text-sm shadow-lg shadow-rose-600/25 transition-all"
              >
                <Square className="w-4 h-4 fill-current" />
                <span>Stop / Cancel</span>
              </button>
            )}
          </div>
        </form>
      )}

      {inputMode === 'boolean' && (
        <form onSubmit={handleRunBooleanSearch} className="space-y-3">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                Blok Konsep (OR dalam blok, AND antar-blok)
              </label>
              <button
                type="button"
                onClick={() => setBlocks((b) => [...b, ''])}
                className="inline-flex items-center gap-1 text-[11px] text-sky-400 hover:underline"
              >
                <Plus className="w-3 h-3" /> Tambah Blok
              </button>
            </div>
            {blocks.map((blk, idx) => (
              <div key={idx} className="flex gap-1.5 items-center">
                <input
                  type="text"
                  value={blk}
                  onChange={(e) =>
                    setBlocks((prev) => prev.map((v, i) => (i === idx ? e.target.value : v)))
                  }
                  placeholder={`Blok ${idx + 1}: pisahkan sinonim dengan koma`}
                  className="flex-1 rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100 outline-none"
                />
                {blocks.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setBlocks((prev) => prev.filter((_, i) => i !== idx))}
                    className="p-1.5 rounded bg-slate-800 text-slate-400 hover:text-rose-300"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>

          {booleanPreview && (
            <div className="rounded bg-slate-950 border border-slate-800 p-2 text-[11px] font-mono text-sky-300 break-words">
              {booleanPreview}
            </div>
          )}

          <div className="grid grid-cols-3 gap-2 text-xs">
            <label className="space-y-1">
              <span className="text-[11px] text-slate-400">Sumber API</span>
              <select
                value={searchSource}
                onChange={(e) =>
                  setSearchSource(e.target.value as 'openalex' | 'crossref' | 'both')
                }
                className="w-full rounded bg-slate-950 border border-slate-700 px-2 py-1.5 text-slate-100"
              >
                <option value="openalex">OpenAlex</option>
                <option value="crossref">Crossref</option>
                <option value="both">Keduanya</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-slate-400">Tahun Dari</span>
              <input
                type="number"
                placeholder="2018"
                value={yearFrom}
                onChange={(e) => setYearFrom(e.target.value)}
                className="w-full rounded bg-slate-950 border border-slate-700 px-2 py-1.5 font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-slate-400">Sampai</span>
              <input
                type="number"
                placeholder="2026"
                value={yearTo}
                onChange={(e) => setYearTo(e.target.value)}
                className="w-full rounded bg-slate-950 border border-slate-700 px-2 py-1.5 font-mono text-slate-100"
              />
            </label>
          </div>

          <label className="block space-y-1 text-xs">
            <span className="text-[11px] text-slate-400">Maksimal Hasil</span>
            <input
              type="number"
              min={5}
              max={500}
              value={searchMax}
              onChange={(e) => setSearchMax(Math.min(500, Math.max(5, Number(e.target.value) || 50)))}
              className="w-full rounded bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-slate-100"
            />
          </label>

          <button
            type="submit"
            disabled={!booleanPreview || isSearching}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-gradient-to-r from-sky-500 to-indigo-600 hover:from-sky-400 hover:to-indigo-500 disabled:opacity-40 text-white font-semibold text-xs"
          >
            <Search className="w-4 h-4" />
            <span>{isSearching ? 'Mencari di API Terbuka...' : 'Cari Korpus SLR'}</span>
          </button>
        </form>
      )}

      {inputMode === 'import' && (
        <div className="space-y-3">
          <div className="rounded-xl bg-slate-950 border border-dashed border-slate-700 p-4 text-center space-y-2.5">
            <FileSpreadsheet className="w-8 h-8 text-emerald-400 mx-auto" />
            <div>
              <h4 className="text-xs font-semibold text-slate-200">
                Import Ekspor Database Bibliometrik
              </h4>
              <p className="text-[11px] text-slate-400 mt-1">
                Mendukung multi-file: <strong>Scopus (.csv)</strong>,{' '}
                <strong>Web of Science (.txt/.tsv)</strong>, <strong>Lens.org (.csv/.json)</strong>
                , <strong>RIS (.ris)</strong>, dan <strong>BibTeX (.bib)</strong>. Duplikat
                otomatis dihapus via DOI & judul.
              </p>
            </div>

            <select
              value={importSourceHint}
              onChange={(e) => setImportSourceHint(e.target.value)}
              className="w-full rounded bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-200"
            >
              <option value="auto">Deteksi Otomatis Format</option>
              <option value="scopus">Scopus CSV</option>
              <option value="wos">Web of Science (Tab / CSV)</option>
              <option value="lens">Lens.org (CSV / JSON)</option>
            </select>

            <input
              ref={importRef}
              type="file"
              multiple
              accept=".csv,.tsv,.txt,.ris,.bib,.json"
              className="hidden"
              onChange={(e) => {
                const list = e.target.files ? Array.from(e.target.files) : [];
                if (list.length > 0) {
                  onImportFiles(list, importSourceHint);
                  e.target.value = '';
                }
              }}
            />
            <button
              type="button"
              disabled={isImporting}
              onClick={() => importRef.current?.click()}
              className="w-full py-2 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-semibold"
            >
              {isImporting ? 'Mengimpor & Menghapus Duplikat...' : 'Pilih File Scopus / WoS / RIS'}
            </button>
          </div>
        </div>
      )}

      {progress && (
        <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-sky-300 font-medium">
              {isCrawling ? `Depth ${progress.depth} · BFS Aktif` : 'Status Terakhir'}
            </span>
            <span className="font-mono text-slate-400">
              {progress.nodes} node · {progress.edges} edge
            </span>
          </div>
          <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-sky-500 to-indigo-500 transition-all duration-300"
              style={{
                width: `${Math.min(100, Math.round((progress.nodes / Math.max(1, config.maxPapers)) * 100))}%`,
              }}
            />
          </div>
          <p className="text-[11px] text-slate-400 leading-relaxed">{progress.message}</p>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-lg bg-rose-950/60 border border-rose-500/40 p-3 text-xs text-rose-200">
          {errorMsg}
        </div>
      )}

      <div className="rounded-lg bg-slate-900/70 border border-slate-800/90 p-3 text-[11px] text-slate-400 space-y-1">
        <div className="flex items-center gap-1.5 text-slate-300 font-medium">
          <Info className="w-3.5 h-3.5 text-sky-400" />
          <span>Alur SLR & Bibliometrik</span>
        </div>
        <p>
          1) Kumpulkan studi via <strong>DOI / Kueri / Import</strong> → 2) Saring di tab{' '}
          <strong>Saring</strong> → 3) Bangun 5 graf & klaster Louvain di tab{' '}
          <strong>Klaster</strong>.
        </p>
      </div>
    </div>
  );
};
