import React, { useRef } from 'react';
import {
  GitFork,
  Upload,
  Activity,
  BarChart3,
  FileText,
  DatabaseZap,
  GitBranch,
} from 'lucide-react';
import type { AppPage } from '../types/graph';

interface HeaderBarProps {
  currentPage: AppPage;
  onNavigatePage: (page: AppPage) => void;
  nodeCount: number;
  edgeCount: number;
  maxDepthReached: number;
  isCrawling: boolean;
  statusText: string;
  hasData: boolean;
  onUploadFile: (file: File) => void;
  onOpenDescriptive: () => void;
  onOpenReport: () => void;
}

export const HeaderBar: React.FC<HeaderBarProps> = ({
  currentPage,
  onNavigatePage,
  nodeCount,
  edgeCount,
  maxDepthReached,
  isCrawling,
  statusText,
  hasData,
  onUploadFile,
  onOpenDescriptive,
  onOpenReport,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onUploadFile(file);
      e.target.value = '';
    }
  };

  const navItems: { id: AppPage; label: string; icon: React.ReactNode }[] = [
    { id: 'graph', label: 'DOI-Graph', icon: <GitFork className="w-3.5 h-3.5" /> },
    { id: 'slr', label: 'SLR Fetcher', icon: <DatabaseZap className="w-3.5 h-3.5" /> },
    { id: 'prisma', label: 'PRISMA 2020', icon: <GitBranch className="w-3.5 h-3.5" /> },
  ];

  return (
    <header className="h-14 shrink-0 border-b border-slate-800 bg-slate-900/90 backdrop-blur px-4 flex items-center justify-between gap-3 z-20">
      <div className="flex items-center gap-3 min-w-0">
        <div className="h-9 w-9 rounded-lg bg-gradient-to-br from-sky-500 to-indigo-600 flex items-center justify-center shadow-lg shadow-sky-500/20 shrink-0">
          <GitFork className="w-5 h-5 text-white" />
        </div>
        <div className="min-w-0 hidden sm:block">
          <h1 className="font-bold text-sm tracking-tight text-white leading-tight">DOI-Graph</h1>
          <p className="text-[11px] text-slate-400 truncate max-w-[230px] lg:max-w-xs">
            {statusText}
          </p>
        </div>

        {/* Multi-Page Navigation */}
        <nav className="flex items-center bg-slate-950/90 border border-slate-800 rounded-lg p-0.5 gap-0.5 ml-1">
          {navItems.map((item) => {
            const active = currentPage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigatePage(item.id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                  active
                    ? 'bg-sky-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/70'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {isCrawling && (
          <div className="hidden lg:flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 text-xs font-medium animate-pulse">
            <Activity className="w-3.5 h-3.5" />
            Live Crawling
          </div>
        )}

        {currentPage === 'graph' && (
          <>
            <div className="hidden xl:flex items-center gap-2 text-xs bg-slate-800/80 border border-slate-700/80 rounded-lg px-3 py-1.5">
              <span className="text-slate-400">
                Node: <strong className="text-slate-100 font-semibold">{nodeCount}</strong>
              </span>
              <span className="text-slate-600">|</span>
              <span className="text-slate-400">
                Edge: <strong className="text-slate-100 font-semibold">{edgeCount}</strong>
              </span>
              <span className="text-slate-600">|</span>
              <span className="text-slate-400">
                Depth: <strong className="text-slate-100 font-semibold">{maxDepthReached}</strong>
              </span>
            </div>

            <button
              type="button"
              disabled={!hasData}
              onClick={onOpenDescriptive}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-100 border border-slate-700 transition-colors"
              title="Analisis Deskriptif & Temporal Korpus"
            >
              <BarChart3 className="w-3.5 h-3.5 text-amber-400" />
              <span className="hidden md:inline">Deskriptif</span>
            </button>

            <button
              type="button"
              disabled={!hasData}
              onClick={onOpenReport}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-100 border border-slate-700 transition-colors"
              title="Pelaporan Naskah, PRISMA & Ekspor Gephi/VOSviewer"
            >
              <FileText className="w-3.5 h-3.5 text-emerald-400" />
              <span className="hidden md:inline">Laporan</span>
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.gz,.json.gz,application/json,application/gzip"
              className="hidden"
              onChange={handleFileChange}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 transition-colors"
              title="Upload file .json atau .json.gz untuk visualisasi instan di browser"
            >
              <Upload className="w-3.5 h-3.5 text-sky-400" />
              <span className="hidden lg:inline">Upload .json / .gz</span>
            </button>
          </>
        )}
      </div>
    </header>
  );
};
