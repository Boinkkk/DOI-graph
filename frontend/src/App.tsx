import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildNetwork,
  cancelCrawl,
  deleteHistoryItem,
  enrichCorpus,
  fetchDescriptiveStats,
  fetchHistory,
  importCorpusFiles,
  loadHistoryItem,
  runSensitivityAnalysis,
  searchCorpus,
  startCrawlStream,
} from './api/client';
import { CrawlSidebar, type SidebarTab } from './components/CrawlSidebar';
import { DescriptiveModal } from './components/DescriptiveModal';
import { EdgeInspector } from './components/EdgeInspector';
import { GraphCanvas, type GraphCanvasHandle } from './components/GraphCanvas';
import { GraphToolbar } from './components/GraphToolbar';
import { HeaderBar } from './components/HeaderBar';
import { PaperInspector } from './components/PaperInspector';
import { ReportModal } from './components/ReportModal';
import { PrismaFlowPage } from './pages/PrismaFlowPage';
import { SlrFetcherPage } from './pages/SlrFetcherPage';
import type {
  AppPage,
  CenterMode,
  CoAuthorshipLevel,
  ColorMode,
  ConceptBlock,
  CrawlConfig,
  CrawlProgress,
  DescriptiveStats,
  GraphEdge,
  GraphPayload,
  GraphStats,
  HistorySummary,
  NetworkMode,
  NodeSizeMode,
  PaperNode,
  PrismaStats,
  ScreeningStatus,
  SensitivityStepResult,
  ThresholdConfig,
} from './types/graph';
import {
  exportCompactJson,
  exportCompactJsonGz,
  exportRankingCsv,
  importGraphFile,
} from './utils/compactCodec';
import { parseSeedDois } from './utils/doi';
import { computePageRankAndDegrees } from './utils/pagerank';

function parseThesaurus(raw: string): Record<string, string> {
  const map: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const parts = trimmed.split(/=>|->|:|=/);
    if (parts.length >= 2) {
      const k = parts[0].trim().toLowerCase();
      const v = parts.slice(1).join('=').trim();
      if (k && v) map[k] = v;
    }
  }
  return map;
}

export function App(): React.ReactElement {
  const graphRef = useRef<GraphCanvasHandle>(null);

  const [currentPage, setCurrentPage] = useState<AppPage>(() => {
    const p = window.location.pathname.toLowerCase();
    if (p.includes('slr')) return 'slr';
    if (p.includes('prisma')) return 'prisma';
    return 'graph';
  });
  const [lastSlrFetch, setLastSlrFetch] = useState<import('./types/graph').SlrFetchResponse | null>(
    null
  );

  const navigatePage = useCallback((page: AppPage) => {
    setCurrentPage(page);
    const path = page === 'slr' ? '/slr-fetcher' : page === 'prisma' ? '/prisma-2020' : '/';
    if (window.location.pathname !== path) {
      window.history.pushState({ page }, '', path);
    }
  }, []);

  useEffect(() => {
    const onPop = () => {
      const p = window.location.pathname.toLowerCase();
      if (p.includes('slr')) setCurrentPage('slr');
      else if (p.includes('prisma')) setCurrentPage('prisma');
      else setCurrentPage('graph');
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('crawl');
  const [config, setConfig] = useState<CrawlConfig>({
    seedsRaw: 'https://doi.org/10.1038/s41586-021-03819-2',
    maxDepth: 2,
    maxPapers: 150,
    direction: 'both',
  });

  // Master corpus & direct citation baseline
  const [corpus, setCorpus] = useState<PaperNode[]>([]);
  const [directEdges, setDirectEdges] = useState<GraphEdge[]>([]);
  const [prisma, setPrisma] = useState<PrismaStats | null>(null);

  // Active visualized graph (can be any of the 5 network modes)
  const [nodes, setNodes] = useState<PaperNode[]>([]);
  const [edges, setEdges] = useState<GraphEdge[]>([]);
  const [stats, setStats] = useState<GraphStats | null>(null);

  // Bibliometric & Clustering config
  const [networkMode, setNetworkMode] = useState<NetworkMode>('direct_citation');
  const [coauthorshipLevel, setCoauthorshipLevel] = useState<CoAuthorshipLevel>('author');
  const [scope, setScope] = useState<'all' | 'included_only'>('all');
  const [thresholds, setThresholds] = useState<ThresholdConfig>({
    min_ref_citations: 1,
    min_cocitation: 1,
    min_coupling: 1,
    min_keyword_freq: 1,
    min_coauthorship: 1,
    louvain_resolution: 1.0,
  });
  const [thesaurusRaw, setThesaurusRaw] = useState('');
  const [clusterNames, setClusterNames] = useState<Record<string, string>>({});
  const [buildingNetwork, setBuildingNetwork] = useState(false);
  const [sensitivityResults, setSensitivityResults] = useState<SensitivityStepResult[]>([]);
  const [sensitivityLoading, setSensitivityLoading] = useState(false);

  // Loading states
  const [isCrawling, setIsCrawling] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [enriching, setEnriching] = useState(false);
  const [progress, setProgress] = useState<CrawlProgress | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusText, setStatusText] = useState(
    'Siap memetakan jaringan sitasi & analisis bibliometrik SLR'
  );

  // Toolbar visualization state
  const [searchQuery, setSearchQuery] = useState('');
  const [depthRange, setDepthRange] = useState<[number, number]>([0, 10]);
  const [nodeSizeMode, setNodeSizeMode] = useState<NodeSizeMode>('pagerank');
  const [colorMode, setColorMode] = useState<ColorMode>('depth');
  const [centerMode, setCenterMode] = useState<CenterMode>('seed');
  const [isPaused, setIsPaused] = useState(false);

  // Selection & Modals
  const [selectedDoi, setSelectedDoi] = useState<string | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<GraphEdge | null>(null);
  const [showDescriptive, setShowDescriptive] = useState(false);
  const [descriptiveStats, setDescriptiveStats] = useState<DescriptiveStats | null>(null);
  const [descriptiveLoading, setDescriptiveLoading] = useState(false);
  const [showReport, setShowReport] = useState(false);

  // History state
  const [historyItems, setHistoryItems] = useState<HistorySummary[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  // Streaming refs
  const abortControllerRef = useRef<AbortController | null>(null);
  const activeCrawlIdRef = useRef<string | null>(null);
  const liveNodesRef = useRef<Map<string, PaperNode>>(new Map());
  const liveEdgesRef = useRef<GraphEdge[]>([]);
  const liveEdgeKeysRef = useRef<Set<string>>(new Set());
  const flushTimerRef = useRef<number | null>(null);

  const refreshHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const items = await fetchHistory();
      setHistoryItems(items);
    } catch {
      // Backend might be offline when inspecting uploaded files client-side
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshHistory();
  }, [refreshHistory]);

  const maxAvailableDepth = useMemo(
    () => nodes.reduce((m, n) => Math.max(m, n.depth), 0),
    [nodes]
  );

  const selectedNode = useMemo(
    () => (selectedDoi ? nodes.find((n) => n.doi === selectedDoi) ?? null : null),
    [nodes, selectedDoi]
  );

  const applyCorpusPayload = useCallback((payload: GraphPayload, label: string) => {
    const hasRanks = payload.nodes.every((n) => n.rank > 0);
    const readyNodes = hasRanks
      ? payload.nodes
      : computePageRankAndDegrees(payload.nodes, payload.edges, 0.85);
    const maxD = readyNodes.reduce((m, n) => Math.max(m, n.depth), 0);

    setCorpus(readyNodes);
    setDirectEdges(payload.edges);
    setPrisma(payload.stats.prisma ?? null);
    setNetworkMode((payload.stats.network_mode as NetworkMode) || 'direct_citation');
    setClusterNames(payload.stats.cluster_names ?? {});
    setSensitivityResults([]);

    setNodes(readyNodes);
    setEdges(payload.edges);
    setStats(payload.stats);
    setDepthRange([0, Math.max(maxD, payload.stats.max_depth_reached)]);
    setSelectedDoi(null);
    setSelectedEdge(null);
    setIsPaused(false);
    setStatusText(label);
    setTimeout(() => graphRef.current?.fitToScreen(), 350);
  }, []);

  const applyNetworkPayload = useCallback((payload: GraphPayload, label: string) => {
    const maxD = payload.nodes.reduce((m, n) => Math.max(m, n.depth), 0);
    setNodes(payload.nodes);
    setEdges(payload.edges);
    setStats(payload.stats);
    setDepthRange([0, Math.max(maxD, payload.stats.max_depth_reached)]);
    setSelectedDoi(null);
    setSelectedEdge(null);
    setIsPaused(false);
    setStatusText(label);
    if ((payload.stats.cluster_count ?? 0) > 1) {
      setColorMode('cluster');
    }
    setTimeout(() => graphRef.current?.fitToScreen(), 350);
  }, []);

  const flushLiveGraph = useCallback(() => {
    flushTimerRef.current = null;
    const rawNodes = Array.from(liveNodesRef.current.values());
    const rawEdges = [...liveEdgesRef.current];
    const ranked = computePageRankAndDegrees(rawNodes, rawEdges, 0.85, 25);
    const maxD = ranked.reduce((m, n) => Math.max(m, n.depth), 0);
    setNodes(ranked);
    setEdges(rawEdges);
    setDepthRange((prev) => [prev[0], Math.max(prev[1], maxD)]);
  }, []);

  const scheduleFlush = useCallback(() => {
    if (flushTimerRef.current !== null) return;
    const count = liveNodesRef.current.size;
    const delay = count > 600 ? 900 : count > 150 ? 450 : 160;
    flushTimerRef.current = window.setTimeout(flushLiveGraph, delay);
  }, [flushLiveGraph]);

  const runCrawlWithConfig = useCallback(
    async (cfg: CrawlConfig) => {
      const seeds = parseSeedDois(cfg.seedsRaw);
      if (seeds.length === 0) {
        setErrorMsg('Masukkan minimal satu DOI atau link https://doi.org/... yang valid.');
        return;
      }

      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;
      activeCrawlIdRef.current = null;

      liveNodesRef.current.clear();
      liveEdgesRef.current = [];
      liveEdgeKeysRef.current.clear();
      if (flushTimerRef.current !== null) {
        clearTimeout(flushTimerRef.current);
        flushTimerRef.current = null;
      }

      setNodes([]);
      setEdges([]);
      setCorpus([]);
      setDirectEdges([]);
      setStats(null);
      setSelectedDoi(null);
      setSelectedEdge(null);
      setIsPaused(false);
      setErrorMsg(null);
      setIsCrawling(true);
      setDepthRange([0, cfg.maxDepth]);
      setProgress({
        nodes: 0,
        edges: 0,
        depth: 0,
        queued: seeds.length,
        message: 'Menghubungkan ke stream crawler...',
      });
      setStatusText(`Memulai crawl dari ${seeds.length} seed DOI...`);

      try {
        await startCrawlStream(
          {
            seeds,
            max_depth: cfg.maxDepth,
            max_papers: cfg.maxPapers,
            direction: cfg.direction,
          },
          {
            onStarted: (crawlId) => {
              activeCrawlIdRef.current = crawlId;
            },
            onStatus: (p) => {
              setProgress(p);
              setStatusText(p.message);
            },
            onNode: (node) => {
              liveNodesRef.current.set(node.doi, node);
              scheduleFlush();
            },
            onEdge: (edge) => {
              const key = `${edge.source}->${edge.target}`;
              if (!liveEdgeKeysRef.current.has(key)) {
                liveEdgeKeysRef.current.add(key);
                liveEdgesRef.current.push(edge);
                scheduleFlush();
              }
            },
            onProgress: (p) => {
              setProgress((prev) => ({
                ...p,
                message: prev?.message ?? `Depth ${p.depth}: ${p.nodes} paper, ${p.edges} sitasi`,
              }));
            },
            onComplete: (payload) => {
              if (flushTimerRef.current !== null) {
                clearTimeout(flushTimerRef.current);
                flushTimerRef.current = null;
              }
              const msg = payload.stats.cancelled
                ? `Crawl dihentikan (${payload.nodes.length} paper, ${payload.edges.length} sitasi tersimpan).`
                : `Crawl selesai: ${payload.nodes.length} paper, ${payload.edges.length} sitasi (${payload.stats.cluster_count ?? 0} klaster Louvain).`;
              applyCorpusPayload(payload, msg);
              setProgress({
                nodes: payload.nodes.length,
                edges: payload.edges.length,
                depth: payload.stats.max_depth_reached,
                queued: 0,
                message: msg,
              });
              setIsCrawling(false);
              void refreshHistory();
            },
            onError: (msg) => {
              setErrorMsg(msg);
              setStatusText(`Error: ${msg}`);
              setIsCrawling(false);
            },
          },
          controller.signal
        );
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          const msg = err instanceof Error ? err.message : 'Gagal menjalankan crawl.';
          setErrorMsg(msg);
          setStatusText(`Error: ${msg}`);
        }
        setIsCrawling(false);
      } finally {
        activeCrawlIdRef.current = null;
      }
    },
    [applyCorpusPayload, refreshHistory, scheduleFlush]
  );

  const handleStopCrawl = useCallback(() => {
    const cid = activeCrawlIdRef.current;
    if (cid) {
      void cancelCrawl(cid);
      setStatusText('Menghentikan crawl & menyimpan hasil parsial...');
      window.setTimeout(() => {
        if (activeCrawlIdRef.current === cid) {
          abortControllerRef.current?.abort();
          setIsCrawling(false);
        }
      }, 2500);
    } else {
      abortControllerRef.current?.abort();
      setIsCrawling(false);
    }
  }, []);

  const handleBooleanSearch = useCallback(
    async (params: {
      blocks: ConceptBlock[];
      raw_query?: string;
      max_results: number;
      year_from?: number | null;
      year_to?: number | null;
      source: 'openalex' | 'crossref' | 'both';
    }) => {
      setIsSearching(true);
      setErrorMsg(null);
      try {
        const payload = await searchCorpus(params);
        applyCorpusPayload(
          payload,
          `Pencarian Boolean selesai: ${payload.nodes.length} studi unik (${payload.stats.prisma?.duplicates_removed ?? 0} duplikat dihapus)`
        );
        setSidebarTab('screening');
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Gagal mencari korpus.');
      } finally {
        setIsSearching(false);
      }
    },
    [applyCorpusPayload]
  );

  const handleImportFiles = useCallback(
    async (files: File[], sourceHint: string) => {
      setIsImporting(true);
      setErrorMsg(null);
      try {
        const payload = await importCorpusFiles(files, sourceHint);
        applyCorpusPayload(
          payload,
          `Import selesai: ${payload.nodes.length} studi unik dari ${files.length} file (${payload.stats.prisma?.duplicates_removed ?? 0} duplikat dihapus)`
        );
        setSidebarTab('screening');
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Gagal mengimpor file bibliometrik.');
      } finally {
        setIsImporting(false);
      }
    },
    [applyCorpusPayload]
  );

  const handleEnrichMissing = useCallback(async () => {
    if (corpus.length === 0) return;
    setEnriching(true);
    setErrorMsg(null);
    try {
      const updated = await enrichCorpus(corpus);
      setCorpus(updated);
      setStatusText('Metadata abstrak, kata kunci & referensi berhasil dilengkapi dari API terbuka.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal melengkapi metadata.');
    } finally {
      setEnriching(false);
    }
  }, [corpus]);

  const handleRebuildNetwork = useCallback(
    async (overrideMode?: NetworkMode, overrideScope?: 'all' | 'included_only') => {
      if (corpus.length === 0) return;
      const activeMode = overrideMode ?? networkMode;
      const activeScope = overrideScope ?? scope;
      setBuildingNetwork(true);
      setErrorMsg(null);
      try {
        const payload = await buildNetwork({
          corpus,
          direct_edges: directEdges,
          mode: activeMode,
          coauthorship_level: coauthorshipLevel,
          scope: activeScope,
          thresholds,
          thesaurus: parseThesaurus(thesaurusRaw),
          cluster_names: clusterNames,
          prisma,
          seeds: stats?.seeds ?? [],
        });
        applyNetworkPayload(
          payload,
          `Graf ${activeMode.replace('_', ' ')}: ${payload.nodes.length} node, ${payload.edges.length} edge (${payload.stats.cluster_count ?? 0} klaster, Q=${payload.stats.modularity?.toFixed(3) ?? '—'})`
        );
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Gagal membangun graf.');
      } finally {
        setBuildingNetwork(false);
      }
    },
    [
      corpus,
      directEdges,
      networkMode,
      coauthorshipLevel,
      scope,
      thresholds,
      thesaurusRaw,
      clusterNames,
      prisma,
      stats?.seeds,
      applyNetworkPayload,
    ]
  );

  const handleRunSensitivity = useCallback(async () => {
    if (corpus.length === 0) return;
    setSensitivityLoading(true);
    try {
      const res = await runSensitivityAnalysis({
        corpus,
        direct_edges: directEdges,
        mode: networkMode,
        coauthorship_level: coauthorshipLevel,
        scope,
        values: [1, 2, 3, 5],
        thesaurus: parseThesaurus(thesaurusRaw),
      });
      setSensitivityResults(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menjalankan uji ambang.');
    } finally {
      setSensitivityLoading(false);
    }
  }, [corpus, directEdges, networkMode, coauthorshipLevel, scope, thesaurusRaw]);

  const handleUpdateScreeningStatus = useCallback(
    (doi: string, status: ScreeningStatus) => {
      setCorpus((prev) => {
        const next = prev.map((p) => (p.doi === doi ? { ...p, screening_status: status } : p));
        const inc = next.filter((p) => p.screening_status === 'included').length;
        const exc = next.filter((p) => p.screening_status === 'excluded').length;
        setPrisma((pr) =>
          pr
            ? { ...pr, records_included: inc, records_excluded: exc, records_screened: next.length }
            : pr
        );
        return next;
      });
      setNodes((prev) => prev.map((p) => (p.doi === doi ? { ...p, screening_status: status } : p)));
    },
    []
  );

  const handleBulkIncludeAll = useCallback(() => {
    setCorpus((prev) => {
      const next = prev.map((p) => ({ ...p, screening_status: 'included' as const }));
      setPrisma((pr) =>
        pr
          ? {
              ...pr,
              records_included: next.length,
              records_excluded: 0,
              records_screened: next.length,
            }
          : pr
      );
      return next;
    });
  }, []);

  const handleRenameCluster = useCallback((clusterId: number, name: string) => {
    setClusterNames((prev) => ({ ...prev, [String(clusterId)]: name }));
  }, []);

  const handleUploadOrDropFile = useCallback(
    async (file: File) => {
      try {
        setErrorMsg(null);
        const payload = await importGraphFile(file);
        applyCorpusPayload(
          payload,
          `Dimuat instan dari ${file.name} (${payload.nodes.length} node, ${payload.edges.length} edge)`
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal membaca file graph.';
        setErrorMsg(msg);
        setStatusText(`Gagal memuat file: ${msg}`);
      }
    },
    [applyCorpusPayload]
  );

  const handleLoadHistory = useCallback(
    async (id: string) => {
      try {
        setErrorMsg(null);
        const payload = await loadHistoryItem(id);
        applyCorpusPayload(
          payload,
          `Dimuat dari riwayat (${payload.nodes.length} node, ${payload.edges.length} edge)`
        );
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat riwayat.');
      }
    },
    [applyCorpusPayload]
  );

  const handleDeleteHistory = useCallback(async (id: string) => {
    try {
      await deleteHistoryItem(id);
      setHistoryItems((prev) => prev.filter((item) => item.id !== id));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus riwayat.');
    }
  }, []);

  const handleSelectNode = useCallback((node: PaperNode | null) => {
    setSelectedEdge(null);
    setSelectedDoi(node ? node.doi : null);
    if (node) {
      graphRef.current?.focusNode(node.doi);
    }
  }, []);

  const handleFocusNodeDoi = useCallback(
    (doi: string) => {
      const target = nodes.find((n) => n.doi === doi);
      if (target) {
        handleSelectNode(target);
      }
    },
    [nodes, handleSelectNode]
  );

  const handleReseedAndCrawl = useCallback(
    (doi: string) => {
      const nextConfig: CrawlConfig = {
        ...config,
        seedsRaw: `https://doi.org/${doi}`,
      };
      setConfig(nextConfig);
      setSidebarTab('crawl');
      void runCrawlWithConfig(nextConfig);
    },
    [config, runCrawlWithConfig]
  );

  const currentPayload: GraphPayload = useMemo(
    () => ({
      nodes,
      edges,
      stats: {
        ...(stats ?? {
          total_nodes: nodes.length,
          total_edges: edges.length,
          max_depth_reached: maxAvailableDepth,
          direction: config.direction,
          seeds: parseSeedDois(config.seedsRaw),
          cancelled: false,
        }),
        cluster_names: clusterNames,
        prisma,
      },
    }),
    [nodes, edges, stats, maxAvailableDepth, config.direction, config.seedsRaw, clusterNames, prisma]
  );

  const handleOpenDescriptive = useCallback(async () => {
    setShowDescriptive(true);
    setDescriptiveLoading(true);
    try {
      const ds = await fetchDescriptiveStats({
        nodes: corpus.length > 0 ? corpus : nodes,
        edges: directEdges.length > 0 ? directEdges : edges,
        stats: currentPayload.stats,
      });
      setDescriptiveStats(ds);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghitung statistik deskriptif.');
    } finally {
      setDescriptiveLoading(false);
    }
  }, [corpus, nodes, directEdges, edges, currentPayload.stats]);

  return (
    <div className="h-screen w-screen flex flex-col bg-slate-950 text-slate-100 overflow-hidden">
      <HeaderBar
        currentPage={currentPage}
        onNavigatePage={navigatePage}
        nodeCount={nodes.length}
        edgeCount={edges.length}
        maxDepthReached={maxAvailableDepth}
        isCrawling={isCrawling}
        statusText={statusText}
        hasData={nodes.length > 0 || corpus.length > 0}
        onUploadFile={(file) => void handleUploadOrDropFile(file)}
        onOpenDescriptive={() => void handleOpenDescriptive()}
        onOpenReport={() => setShowReport(true)}
      />

      {currentPage === 'slr' ? (
        <SlrFetcherPage
          onSendToGraph={(fetchedNodes, fetchedPrisma) => {
            const ranked = computePageRankAndDegrees(fetchedNodes, [], 0.85);
            applyCorpusPayload(
              {
                nodes: ranked,
                edges: [],
                stats: {
                  total_nodes: ranked.length,
                  total_edges: 0,
                  max_depth_reached: 0,
                  direction: 'references',
                  seeds: [],
                  cancelled: false,
                  network_mode: 'direct_citation',
                  directed: true,
                  prisma: fetchedPrisma,
                },
              },
              `SLR Fetcher dimuat ke korpus (${ranked.length} studi). Pilih tipe jaringan di tab Klaster atau saring di tab Saring.`
            );
            setSidebarTab('screening');
            navigatePage('graph');
          }}
          onSyncToPrisma={(res) => {
            setLastSlrFetch(res);
            navigatePage('prisma');
          }}
        />
      ) : currentPage === 'prisma' ? (
        <PrismaFlowPage activePrismaStats={prisma} lastSlrFetch={lastSlrFetch} />
      ) : (
        <div className="flex-1 min-h-0 flex overflow-hidden">
        <CrawlSidebar
          activeTab={sidebarTab}
          onTabChange={setSidebarTab}
          config={config}
          isCrawling={isCrawling}
          isSearching={isSearching}
          isImporting={isImporting}
          progress={progress}
          errorMsg={errorMsg}
          onConfigChange={setConfig}
          onStartCrawl={() => void runCrawlWithConfig(config)}
          onStopCrawl={handleStopCrawl}
          onBooleanSearch={(p) => void handleBooleanSearch(p)}
          onImportFiles={(files, hint) => void handleImportFiles(files, hint)}
          corpus={corpus}
          prisma={prisma}
          scope={scope}
          enriching={enriching}
          onScopeChange={(s) => {
            setScope(s);
            void handleRebuildNetwork(networkMode, s);
          }}
          onUpdateScreeningStatus={handleUpdateScreeningStatus}
          onBulkIncludeAll={handleBulkIncludeAll}
          onEnrichMissing={() => void handleEnrichMissing()}
          networkMode={networkMode}
          coauthorshipLevel={coauthorshipLevel}
          thresholds={thresholds}
          thesaurusRaw={thesaurusRaw}
          clusters={stats?.clusters ?? []}
          clusterNames={clusterNames}
          modularity={stats?.modularity}
          density={stats?.density}
          buildingNetwork={buildingNetwork}
          sensitivityResults={sensitivityResults}
          sensitivityLoading={sensitivityLoading}
          onNetworkModeChange={(m) => setNetworkMode(m)}
          onCoauthorshipLevelChange={(lvl) => setCoauthorshipLevel(lvl)}
          onThresholdsChange={setThresholds}
          onThesaurusChange={setThesaurusRaw}
          onRebuildNetwork={() => void handleRebuildNetwork()}
          onRunSensitivity={() => void handleRunSensitivity()}
          onRenameCluster={handleRenameCluster}
          onFocusNodeDoi={handleFocusNodeDoi}
          nodes={nodes}
          selectedDoi={selectedDoi}
          onSelectNode={handleSelectNode}
          historyItems={historyItems}
          historyLoading={historyLoading}
          onRefreshHistory={() => void refreshHistory()}
          onLoadHistory={(id) => void handleLoadHistory(id)}
          onDeleteHistory={(id) => void handleDeleteHistory(id)}
        />

        <main className="flex-1 min-w-0 flex flex-col relative overflow-hidden">
          <GraphToolbar
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            maxAvailableDepth={maxAvailableDepth}
            depthRange={depthRange}
            onDepthRangeChange={setDepthRange}
            nodeSizeMode={nodeSizeMode}
            onNodeSizeModeChange={setNodeSizeMode}
            colorMode={colorMode}
            onColorModeChange={setColorMode}
            centerMode={centerMode}
            onCenterModeChange={setCenterMode}
            isPaused={isPaused}
            onTogglePause={() => setIsPaused((p) => !p)}
            onFitScreen={() => graphRef.current?.fitToScreen()}
            onExportJsonGz={() => void exportCompactJsonGz(currentPayload)}
            onExportJson={() => exportCompactJson(currentPayload)}
            onExportCsv={() => exportRankingCsv(nodes)}
            onExportPng={() => graphRef.current?.exportPng()}
            hasData={nodes.length > 0}
          />

          <div className="flex-1 min-h-0 relative flex overflow-hidden">
            <GraphCanvas
              ref={graphRef}
              nodes={nodes}
              edges={edges}
              directed={stats?.directed ?? true}
              clusterNames={clusterNames}
              searchQuery={searchQuery}
              depthRange={depthRange}
              nodeSizeMode={nodeSizeMode}
              colorMode={colorMode}
              centerMode={centerMode}
              isPaused={isPaused}
              selectedDoi={selectedDoi}
              selectedEdge={selectedEdge}
              onSelectNode={(n) => {
                setSelectedEdge(null);
                setSelectedDoi(n ? n.doi : null);
              }}
              onSelectEdge={setSelectedEdge}
              onDropFile={(file) => void handleUploadOrDropFile(file)}
            />

            {selectedEdge && (
              <EdgeInspector
                edge={selectedEdge}
                directed={stats?.directed ?? true}
                nodes={nodes}
                onClose={() => setSelectedEdge(null)}
                onSelectNode={handleSelectNode}
              />
            )}
          </div>
        </main>

        {selectedNode && (
          <PaperInspector
            node={selectedNode}
            allNodes={nodes}
            edges={edges}
            clusterNames={clusterNames}
            onClose={() => setSelectedDoi(null)}
            onSelectNode={handleSelectNode}
            onReseedAndCrawl={handleReseedAndCrawl}
            onUpdateScreeningStatus={handleUpdateScreeningStatus}
          />
        )}
        </div>
      )}

      {showDescriptive && (
        <DescriptiveModal
          stats={descriptiveStats}
          loading={descriptiveLoading}
          onClose={() => setShowDescriptive(false)}
        />
      )}

      {showReport && (
        <ReportModal
          payload={currentPayload}
          thresholds={thresholds}
          clusterNames={clusterNames}
          onClose={() => setShowReport(false)}
        />
      )}
    </div>
  );
}

export default App;
