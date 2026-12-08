import React from 'react';
import { Compass, Trophy, History, Filter, Network } from 'lucide-react';
import type {
  ClusterSummary,
  CoAuthorshipLevel,
  ConceptBlock,
  CrawlConfig,
  CrawlProgress,
  HistorySummary,
  NetworkMode,
  PaperNode,
  PrismaStats,
  ScreeningStatus,
  SensitivityStepResult,
  ThresholdConfig,
} from '../types/graph';
import { CrawlForm } from './CrawlForm';
import { RankingPanel } from './RankingPanel';
import { HistoryPanel } from './HistoryPanel';
import { ScreeningPanel } from './ScreeningPanel';
import { ClusterPanel } from './ClusterPanel';

export type SidebarTab = 'crawl' | 'screening' | 'clusters' | 'ranking' | 'history';

interface CrawlSidebarProps {
  activeTab: SidebarTab;
  onTabChange: (tab: SidebarTab) => void;
  config: CrawlConfig;
  isCrawling: boolean;
  isSearching: boolean;
  isImporting: boolean;
  progress: CrawlProgress | null;
  errorMsg: string | null;
  onConfigChange: (next: CrawlConfig) => void;
  onStartCrawl: () => void;
  onStopCrawl: () => void;
  onBooleanSearch: (params: {
    blocks: ConceptBlock[];
    raw_query?: string;
    max_results: number;
    year_from?: number | null;
    year_to?: number | null;
    source: 'openalex' | 'crossref' | 'both';
  }) => void;
  onImportFiles: (files: File[], sourceHint: string) => void;
  // Corpus & Screening
  corpus: PaperNode[];
  prisma: PrismaStats | null;
  scope: 'all' | 'included_only';
  enriching: boolean;
  onScopeChange: (s: 'all' | 'included_only') => void;
  onUpdateScreeningStatus: (doi: string, status: ScreeningStatus) => void;
  onBulkIncludeAll: () => void;
  onEnrichMissing: () => void;
  // Network & Clusters
  networkMode: NetworkMode;
  coauthorshipLevel: CoAuthorshipLevel;
  thresholds: ThresholdConfig;
  thesaurusRaw: string;
  clusters: ClusterSummary[];
  clusterNames: Record<string, string>;
  modularity: number | null | undefined;
  density: number | undefined;
  buildingNetwork: boolean;
  sensitivityResults: SensitivityStepResult[];
  sensitivityLoading: boolean;
  onNetworkModeChange: (mode: NetworkMode) => void;
  onCoauthorshipLevelChange: (lvl: CoAuthorshipLevel) => void;
  onThresholdsChange: (next: ThresholdConfig) => void;
  onThesaurusChange: (raw: string) => void;
  onRebuildNetwork: () => void;
  onRunSensitivity: () => void;
  onRenameCluster: (clusterId: number, name: string) => void;
  onFocusNodeDoi: (doi: string) => void;
  // Ranking & History
  nodes: PaperNode[];
  selectedDoi: string | null;
  onSelectNode: (node: PaperNode) => void;
  historyItems: HistorySummary[];
  historyLoading: boolean;
  onRefreshHistory: () => void;
  onLoadHistory: (id: string) => void;
  onDeleteHistory: (id: string) => void;
}

export const CrawlSidebar: React.FC<CrawlSidebarProps> = ({
  activeTab,
  onTabChange,
  config,
  isCrawling,
  isSearching,
  isImporting,
  progress,
  errorMsg,
  onConfigChange,
  onStartCrawl,
  onStopCrawl,
  onBooleanSearch,
  onImportFiles,
  corpus,
  prisma,
  scope,
  enriching,
  onScopeChange,
  onUpdateScreeningStatus,
  onBulkIncludeAll,
  onEnrichMissing,
  networkMode,
  coauthorshipLevel,
  thresholds,
  thesaurusRaw,
  clusters,
  clusterNames,
  modularity,
  density,
  buildingNetwork,
  sensitivityResults,
  sensitivityLoading,
  onNetworkModeChange,
  onCoauthorshipLevelChange,
  onThresholdsChange,
  onThesaurusChange,
  onRebuildNetwork,
  onRunSensitivity,
  onRenameCluster,
  onFocusNodeDoi,
  nodes,
  selectedDoi,
  onSelectNode,
  historyItems,
  historyLoading,
  onRefreshHistory,
  onLoadHistory,
  onDeleteHistory,
}) => {
  const tabs: { id: SidebarTab; label: string; icon: React.ReactNode; badge?: number }[] = [
    { id: 'crawl', label: 'Data', icon: <Compass className="w-3.5 h-3.5" /> },
    {
      id: 'screening',
      label: 'Saring',
      icon: <Filter className="w-3.5 h-3.5" />,
      badge: corpus.length || undefined,
    },
    {
      id: 'clusters',
      label: 'Klaster',
      icon: <Network className="w-3.5 h-3.5" />,
      badge: clusters.length || undefined,
    },
    {
      id: 'ranking',
      label: 'Rank',
      icon: <Trophy className="w-3.5 h-3.5" />,
      badge: nodes.length || undefined,
    },
    {
      id: 'history',
      label: 'Riwayat',
      icon: <History className="w-3.5 h-3.5" />,
      badge: historyItems.length || undefined,
    },
  ];

  return (
    <aside className="w-80 lg:w-96 shrink-0 border-r border-slate-800 bg-slate-900/75 flex flex-col h-full overflow-hidden">
      <div className="grid grid-cols-5 border-b border-slate-800 bg-slate-950/60 p-1 gap-0.5 shrink-0">
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onTabChange(tab.id)}
              className={`flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-md text-[10px] font-medium transition-colors ${
                active
                  ? 'bg-slate-800 text-white shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
              }`}
            >
              <div className="flex items-center gap-1">
                {tab.icon}
                {tab.badge !== undefined && (
                  <span className="px-1 rounded-full text-[9px] font-mono bg-slate-700/90 text-slate-200">
                    {tab.badge}
                  </span>
                )}
              </div>
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      <div className="flex-1 min-h-0 overflow-hidden">
        {activeTab === 'crawl' && (
          <CrawlForm
            config={config}
            isCrawling={isCrawling}
            isSearching={isSearching}
            isImporting={isImporting}
            progress={progress}
            errorMsg={errorMsg}
            onChange={onConfigChange}
            onStart={onStartCrawl}
            onStop={onStopCrawl}
            onBooleanSearch={onBooleanSearch}
            onImportFiles={onImportFiles}
          />
        )}
        {activeTab === 'screening' && (
          <ScreeningPanel
            corpus={corpus}
            prisma={prisma}
            scope={scope}
            enriching={enriching}
            onScopeChange={onScopeChange}
            onUpdateStatus={onUpdateScreeningStatus}
            onBulkIncludeAll={onBulkIncludeAll}
            onEnrichMissing={onEnrichMissing}
            onSelectPaper={onSelectNode}
          />
        )}
        {activeTab === 'clusters' && (
          <ClusterPanel
            networkMode={networkMode}
            coauthorshipLevel={coauthorshipLevel}
            thresholds={thresholds}
            thesaurusRaw={thesaurusRaw}
            clusters={clusters}
            clusterNames={clusterNames}
            modularity={modularity}
            density={density}
            building={buildingNetwork}
            sensitivityResults={sensitivityResults}
            sensitivityLoading={sensitivityLoading}
            hasCorpus={corpus.length > 0}
            onNetworkModeChange={onNetworkModeChange}
            onCoauthorshipLevelChange={onCoauthorshipLevelChange}
            onThresholdsChange={onThresholdsChange}
            onThesaurusChange={onThesaurusChange}
            onRebuildNetwork={onRebuildNetwork}
            onRunSensitivity={onRunSensitivity}
            onRenameCluster={onRenameCluster}
            onFocusNodeDoi={onFocusNodeDoi}
          />
        )}
        {activeTab === 'ranking' && (
          <RankingPanel nodes={nodes} selectedDoi={selectedDoi} onSelectNode={onSelectNode} />
        )}
        {activeTab === 'history' && (
          <HistoryPanel
            items={historyItems}
            loading={historyLoading}
            onRefresh={onRefreshHistory}
            onLoadItem={onLoadHistory}
            onDeleteItem={onDeleteHistory}
          />
        )}
      </div>
    </aside>
  );
};
