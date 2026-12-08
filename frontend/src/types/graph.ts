export type AppPage = 'graph' | 'slr' | 'prisma';

export type CrawlDirection = 'references' | 'citations' | 'both';

export type NetworkMode =
  | 'direct_citation'
  | 'co_citation'
  | 'bibliographic_coupling'
  | 'keyword_cooccurrence'
  | 'co_authorship';

export type CoAuthorshipLevel = 'author' | 'institution' | 'country';

export type NodeSizeMode =
  | 'pagerank'
  | 'in_degree'
  | 'weighted_degree'
  | 'betweenness'
  | 'uniform';

export type ColorMode = 'depth' | 'year' | 'journal' | 'oa' | 'cluster';
export type CenterMode = 'seed' | 'top_pagerank';
export type ScreeningStatus = 'unscreened' | 'included' | 'excluded';

export interface AffiliationInfo {
  name?: string | null;
  institution?: string | null;
  country?: string | null;
}

export interface ThresholdConfig {
  min_ref_citations: number;
  min_cocitation: number;
  min_coupling: number;
  min_keyword_freq: number;
  min_coauthorship: number;
  louvain_resolution: number;
}

export interface ClusterSummary {
  cluster_id: number;
  name: string;
  size: number;
  top_nodes: string[];
  top_titles: string[];
  bridge_node?: string | null;
  bridge_title?: string | null;
  avg_year?: number | null;
}

export interface PrismaStats {
  records_identified: number;
  duplicates_removed: number;
  records_screened: number;
  records_excluded: number;
  records_included: number;
  snowball_added: number;
  missing_references_count: number;
  sources: string[];
  query_string?: string | null;
  search_date?: string | null;
}

export interface PaperNode {
  doi: string;
  title: string;
  authors: string[];
  year: number | null;
  journal: string | null;
  citation_count: number;
  is_oa: boolean;
  oa_url: string | null;
  depth: number;
  is_seed: boolean;
  source_api: string;
  abstract?: string | null;
  keywords?: string[];
  affiliations?: AffiliationInfo[];
  reference_dois?: string[];
  screening_status?: ScreeningStatus;
  discovery_source?: 'query' | 'import' | 'snowball';
  reference_completeness?: 'complete' | 'partial' | 'missing';
  pagerank: number;
  rank: number;
  in_degree: number;
  out_degree: number;
  weighted_degree?: number;
  betweenness?: number;
  cluster_id?: number | null;
  node_type?: string;
  avg_year?: number | null;
}

export interface GraphEdge {
  source: string;
  target: string;
  weight?: number;
  shared_items?: string[];
}

export interface GraphStats {
  total_nodes: number;
  total_edges: number;
  max_depth_reached: number;
  direction: string;
  seeds: string[];
  cancelled: boolean;
  network_mode?: string;
  directed?: boolean;
  modularity?: number | null;
  density?: number;
  cluster_count?: number;
  clusters?: ClusterSummary[];
  cluster_names?: Record<string, string>;
  prisma?: PrismaStats | null;
  query_metadata?: Record<string, unknown>;
}

export interface GraphPayload {
  nodes: PaperNode[];
  edges: GraphEdge[];
  stats: GraphStats;
}

export interface HistorySummary {
  id: string;
  title: string;
  seeds: string[];
  direction: string;
  max_depth: number;
  max_papers: number;
  node_count: number;
  edge_count: number;
  cancelled: boolean;
  compressed_bytes: number;
  created_at: string;
}

export interface CrawlConfig {
  seedsRaw: string;
  maxDepth: number;
  maxPapers: number;
  direction: CrawlDirection;
}

export interface ConceptBlock {
  terms: string[];
}

export interface SensitivityStepResult {
  label: string;
  threshold_value: number;
  nodes: number;
  edges: number;
  cluster_count: number;
  modularity: number | null;
  density: number;
}

export interface YearlyCount {
  year: number;
  count: number;
}

export interface NamedCount {
  name: string;
  count: number;
}

export interface BurstItem {
  term: string;
  total_count: number;
  peak_year: number | null;
  burst_score: number;
}

export interface DescriptiveStats {
  total_papers: number;
  included_papers: number;
  excluded_papers: number;
  missing_references: number;
  papers_per_year: YearlyCount[];
  reference_years: YearlyCount[];
  top_journals: NamedCount[];
  top_authors: NamedCount[];
  top_institutions: NamedCount[];
  top_countries: NamedCount[];
  top_cited_references: NamedCount[];
  keyword_bursts: BurstItem[];
}

export interface CompactV2Node {
  d: string;
  t: string;
  a: string[];
  y: number | null;
  j: string | null;
  c: number;
  oa: number;
  u: string | null;
  dp: number;
  s: number;
  src: string;
  pr: number;
  r: number;
  in: number;
  out: number;
  abs?: string | null;
  kw?: string[];
  aff?: AffiliationInfo[];
  refs?: string[];
  scr?: ScreeningStatus;
  dsrc?: 'query' | 'import' | 'snowball';
  rcomp?: 'complete' | 'partial' | 'missing';
  wd?: number;
  bw?: number;
  cl?: number | null;
  nt?: string;
  ay?: number | null;
}

export interface CompactV2Payload {
  v: number;
  meta: {
    seeds: string[];
    direction: string;
    max_depth: number;
    cancelled: boolean;
    network_mode?: string;
    directed?: boolean;
    modularity?: number | null;
    density?: number;
    cluster_count?: number;
    clusters?: ClusterSummary[];
    cluster_names?: Record<string, string>;
    prisma?: PrismaStats | null;
    query_metadata?: Record<string, unknown>;
  };
  nodes: CompactV2Node[];
  edges: (number[] | [number, number] | [number, number, number] | [number, number, number, string[]])[];
}

export interface CrawlProgress {
  nodes: number;
  edges: number;
  depth: number;
  queued: number;
  message: string;
}

export interface SlrRecord {
  source: string;
  title: string;
  abstract: string;
  abstract_source: string;
  authors: string;
  year: string;
  journal: string;
  doi: string;
  issn: string;
  eissn: string;
  doc_type: string;
  keywords: string;
  source_id: string;
}

export interface SlrSearchLogRow {
  database: string;
  date: string;
  query: string;
  year_range: string;
  total_results: number;
  per_year: Record<string, number>;
  notes: string;
}

export interface SlrFetchResponse {
  records: SlrRecord[];
  search_log: SlrSearchLogRow[];
  total_identified: number;
  duplicates_removed: number;
  missing_abstracts: number;
  ris_text: string;
  csv_text: string;
  missing_csv_text: string;
  corpus_nodes: PaperNode[];
}
