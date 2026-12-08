import type {
  CompactV2Node,
  CompactV2Payload,
  GraphEdge,
  GraphPayload,
  PaperNode,
} from '../types/graph';
import { normalizeDoi } from './doi';
import { computePageRankAndDegrees } from './pagerank';

export function toCompactV2(payload: GraphPayload): CompactV2Payload {
  const doiToIdx = new Map<string, number>();
  const nodes: CompactV2Node[] = payload.nodes.map((n, idx) => {
    doiToIdx.set(n.doi, idx);
    const entry: CompactV2Node = {
      d: n.doi,
      t: n.title,
      a: n.authors,
      y: n.year,
      j: n.journal,
      c: n.citation_count,
      oa: n.is_oa ? 1 : 0,
      u: n.oa_url,
      dp: n.depth,
      s: n.is_seed ? 1 : 0,
      src: n.source_api,
      pr: Number(n.pagerank.toFixed(10)),
      r: n.rank,
      in: n.in_degree,
      out: n.out_degree,
    };
    if (n.abstract) entry.abs = n.abstract;
    if (n.keywords && n.keywords.length > 0) entry.kw = n.keywords;
    if (n.affiliations && n.affiliations.length > 0) entry.aff = n.affiliations;
    if (n.reference_dois && n.reference_dois.length > 0) entry.refs = n.reference_dois;
    if (n.screening_status && n.screening_status !== 'unscreened') entry.scr = n.screening_status;
    if (n.discovery_source && n.discovery_source !== 'snowball') entry.dsrc = n.discovery_source;
    if (n.reference_completeness && n.reference_completeness !== 'missing')
      entry.rcomp = n.reference_completeness;
    if (n.weighted_degree) entry.wd = Number(n.weighted_degree.toFixed(4));
    if (n.betweenness) entry.bw = Number(n.betweenness.toFixed(8));
    if (n.cluster_id !== undefined && n.cluster_id !== null) entry.cl = n.cluster_id;
    if (n.node_type && n.node_type !== 'paper') entry.nt = n.node_type;
    if (n.avg_year !== undefined && n.avg_year !== null) entry.ay = n.avg_year;
    return entry;
  });

  const edges: CompactV2Payload['edges'] = [];
  const seen = new Set<string>();
  for (const edge of payload.edges) {
    const sIdx = doiToIdx.get(edge.source);
    const tIdx = doiToIdx.get(edge.target);
    if (sIdx === undefined || tIdx === undefined || sIdx === tIdx) continue;
    const key = `${sIdx}:${tIdx}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const w = edge.weight ?? 1;
    if (w !== 1 || (edge.shared_items && edge.shared_items.length > 0)) {
      if (edge.shared_items && edge.shared_items.length > 0) {
        edges.push([sIdx, tIdx, w, edge.shared_items]);
      } else {
        edges.push([sIdx, tIdx, w]);
      }
    } else {
      edges.push([sIdx, tIdx]);
    }
  }

  return {
    v: 2,
    meta: {
      seeds: payload.stats.seeds,
      direction: payload.stats.direction,
      max_depth: payload.stats.max_depth_reached,
      cancelled: payload.stats.cancelled,
      network_mode: payload.stats.network_mode,
      directed: payload.stats.directed,
      modularity: payload.stats.modularity,
      density: payload.stats.density,
      cluster_count: payload.stats.cluster_count,
      clusters: payload.stats.clusters,
      cluster_names: payload.stats.cluster_names,
      prisma: payload.stats.prisma,
      query_metadata: payload.stats.query_metadata,
    },
    nodes,
    edges,
  };
}

export function fromCompactOrLegacyJson(raw: unknown): GraphPayload {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Format JSON tidak valid.');
  }

  const obj = raw as Record<string, unknown>;

  if ((obj.v === 2 || obj.v === 3) && Array.isArray(obj.nodes) && Array.isArray(obj.edges)) {
    const v2 = obj as unknown as CompactV2Payload;
    const nodes: PaperNode[] = v2.nodes.map((item) => ({
      doi: normalizeDoi(item.d) ?? String(item.d).toLowerCase(),
      title: item.t || 'Untitled Paper',
      authors: Array.isArray(item.a) ? item.a : [],
      year: typeof item.y === 'number' ? item.y : null,
      journal: item.j ?? null,
      citation_count: Number(item.c ?? 0),
      is_oa: Boolean(item.oa),
      oa_url: item.u ?? null,
      depth: Number(item.dp ?? 0),
      is_seed: Boolean(item.s),
      source_api: item.src || 'uploaded',
      abstract: item.abs ?? null,
      keywords: Array.isArray(item.kw) ? item.kw : [],
      affiliations: Array.isArray(item.aff) ? item.aff : [],
      reference_dois: Array.isArray(item.refs) ? item.refs : [],
      screening_status: item.scr ?? 'unscreened',
      discovery_source: item.dsrc ?? 'snowball',
      reference_completeness: item.rcomp ?? 'missing',
      pagerank: Number(item.pr ?? 0),
      rank: Number(item.r ?? 0),
      in_degree: Number(item.in ?? 0),
      out_degree: Number(item.out ?? 0),
      weighted_degree: Number(item.wd ?? 0),
      betweenness: Number(item.bw ?? 0),
      cluster_id: item.cl ?? null,
      node_type: item.nt ?? 'paper',
      avg_year: item.ay ?? null,
    }));

    const edges: GraphEdge[] = [];
    for (const pair of v2.edges) {
      if (Array.isArray(pair) && pair.length >= 2) {
        const sNode = nodes[Number(pair[0])];
        const tNode = nodes[Number(pair[1])];
        if (sNode && tNode) {
          edges.push({
            source: sNode.doi,
            target: tNode.doi,
            weight: pair.length >= 3 ? Number(pair[2]) : 1,
            shared_items: pair.length >= 4 && Array.isArray(pair[3]) ? (pair[3] as string[]) : [],
          });
        }
      }
    }

    const hasRanks = nodes.every((n) => n.rank > 0);
    const rankedNodes = hasRanks ? nodes : computePageRankAndDegrees(nodes, edges, 0.85);
    const maxDepth = rankedNodes.reduce((acc, n) => Math.max(acc, n.depth), 0);
    return {
      nodes: rankedNodes,
      edges,
      stats: {
        total_nodes: rankedNodes.length,
        total_edges: edges.length,
        max_depth_reached: v2.meta?.max_depth ?? maxDepth,
        direction: v2.meta?.direction ?? 'both',
        seeds: v2.meta?.seeds ?? rankedNodes.filter((n) => n.is_seed).map((n) => n.doi),
        cancelled: Boolean(v2.meta?.cancelled),
        network_mode: v2.meta?.network_mode ?? 'direct_citation',
        directed: v2.meta?.directed ?? true,
        modularity: v2.meta?.modularity ?? null,
        density: v2.meta?.density ?? 0,
        cluster_count: v2.meta?.cluster_count ?? 0,
        clusters: v2.meta?.clusters ?? [],
        cluster_names: v2.meta?.cluster_names ?? {},
        prisma: v2.meta?.prisma ?? null,
        query_metadata: v2.meta?.query_metadata ?? {},
      },
    };
  }

  if (Array.isArray(obj.nodes) && Array.isArray(obj.edges)) {
    const rawNodes = obj.nodes as Partial<PaperNode>[];
    const nodes: PaperNode[] = rawNodes
      .filter((n) => Boolean(n.doi))
      .map((n) => ({
        doi: normalizeDoi(n.doi) ?? String(n.doi).toLowerCase(),
        title: n.title || 'Untitled Paper',
        authors: Array.isArray(n.authors) ? n.authors : [],
        year: typeof n.year === 'number' ? n.year : null,
        journal: n.journal ?? null,
        citation_count: Number(n.citation_count ?? 0),
        is_oa: Boolean(n.is_oa),
        oa_url: n.oa_url ?? null,
        depth: Number(n.depth ?? 0),
        is_seed: Boolean(n.is_seed),
        source_api: n.source_api || 'uploaded',
        abstract: n.abstract ?? null,
        keywords: Array.isArray(n.keywords) ? n.keywords : [],
        affiliations: Array.isArray(n.affiliations) ? n.affiliations : [],
        reference_dois: Array.isArray(n.reference_dois) ? n.reference_dois : [],
        screening_status: n.screening_status ?? 'unscreened',
        discovery_source: n.discovery_source ?? 'snowball',
        reference_completeness: n.reference_completeness ?? 'missing',
        pagerank: Number(n.pagerank ?? 0),
        rank: Number(n.rank ?? 0),
        in_degree: Number(n.in_degree ?? 0),
        out_degree: Number(n.out_degree ?? 0),
        weighted_degree: Number(n.weighted_degree ?? 0),
        betweenness: Number(n.betweenness ?? 0),
        cluster_id: n.cluster_id ?? null,
        node_type: n.node_type ?? 'paper',
        avg_year: n.avg_year ?? null,
      }));

    const edges: GraphEdge[] = (obj.edges as Partial<GraphEdge>[])
      .filter((e) => Boolean(e.source && e.target))
      .map((e) => ({
        source: normalizeDoi(String(e.source)) ?? String(e.source).toLowerCase(),
        target: normalizeDoi(String(e.target)) ?? String(e.target).toLowerCase(),
        weight: Number(e.weight ?? 1),
        shared_items: Array.isArray(e.shared_items) ? e.shared_items : [],
      }));

    const rankedNodes = computePageRankAndDegrees(nodes, edges, 0.85);
    const maxDepth = rankedNodes.reduce((acc, n) => Math.max(acc, n.depth), 0);
    const rawStats = (obj.stats as Record<string, unknown> | undefined) ?? {};
    return {
      nodes: rankedNodes,
      edges,
      stats: {
        total_nodes: rankedNodes.length,
        total_edges: edges.length,
        max_depth_reached:
          typeof rawStats.max_depth_reached === 'number' ? rawStats.max_depth_reached : maxDepth,
        direction: typeof rawStats.direction === 'string' ? rawStats.direction : 'both',
        seeds: Array.isArray(rawStats.seeds)
          ? (rawStats.seeds as string[])
          : rankedNodes.filter((n) => n.is_seed).map((n) => n.doi),
        cancelled: Boolean(rawStats.cancelled),
      },
    };
  }

  throw new Error('Struktur JSON tidak dikenali sebagai data DOI-Graph.');
}

async function gzipCompressBytes(input: Uint8Array): Promise<Uint8Array> {
  if (typeof CompressionStream === 'undefined') {
    throw new Error('Browser tidak mendukung CompressionStream gzip.');
  }
  const copy = new Uint8Array(input.byteLength);
  copy.set(input);
  const cs = new CompressionStream('gzip');
  const stream = new Blob([copy]).stream().pipeThrough(cs);
  const buffer = await new Response(stream).arrayBuffer();
  return new Uint8Array(buffer);
}

async function gzipDecompressBytes(input: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Browser tidak mendukung DecompressionStream gzip.');
  }
  const copy = new Uint8Array(input.byteLength);
  copy.set(input);
  const ds = new DecompressionStream('gzip');
  const stream = new Blob([copy]).stream().pipeThrough(ds);
  const buffer = await new Response(stream).arrayBuffer();
  return new Uint8Array(buffer);
}

export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportCompactJsonGz(payload: GraphPayload): Promise<void> {
  const compact = toCompactV2(payload);
  const jsonBytes = new TextEncoder().encode(JSON.stringify(compact));
  const gzBytes = await gzipCompressBytes(jsonBytes);
  const copy = new Uint8Array(gzBytes.byteLength);
  copy.set(gzBytes);
  const blob = new Blob([copy], { type: 'application/gzip' });
  const stamp = new Date().toISOString().slice(0, 10);
  triggerDownload(blob, `doi-graph-${stamp}.json.gz`);
}

export function exportCompactJson(payload: GraphPayload): void {
  const compact = toCompactV2(payload);
  const blob = new Blob([JSON.stringify(compact, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const stamp = new Date().toISOString().slice(0, 10);
  triggerDownload(blob, `doi-graph-${stamp}.json`);
}

function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportRankingCsv(nodes: PaperNode[]): void {
  const sorted = [...nodes].sort((a, b) => a.rank - b.rank);
  const headers = [
    'Rank',
    'Cluster_ID',
    'DOI',
    'Title',
    'Authors',
    'Year',
    'Journal',
    'PageRank_Pct',
    'Betweenness',
    'Weighted_Degree',
    'In_Degree',
    'Out_Degree',
    'Citation_Count',
    'Depth',
    'Screening_Status',
    'Open_Access',
    'OA_URL',
  ];
  const rows = sorted.map((n) =>
    [
      n.rank,
      n.cluster_id ?? '',
      n.doi,
      n.title,
      n.authors.join('; '),
      n.year ?? '',
      n.journal ?? '',
      (n.pagerank * 100).toFixed(4),
      (n.betweenness ?? 0).toFixed(6),
      (n.weighted_degree ?? 0).toFixed(2),
      n.in_degree,
      n.out_degree,
      n.citation_count,
      n.depth,
      n.screening_status ?? 'unscreened',
      n.is_oa ? 'true' : 'false',
      n.oa_url ?? '',
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  const csv = [headers.join(','), ...rows].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const stamp = new Date().toISOString().slice(0, 10);
  triggerDownload(blob, `doi-graph-ranking-${stamp}.csv`);
}

export async function importGraphFile(file: File): Promise<GraphPayload> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const isGzipMagic = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
  const isGzExt = file.name.toLowerCase().endsWith('.gz');

  let text: string;
  if (isGzipMagic || isGzExt) {
    const decompressed = await gzipDecompressBytes(bytes);
    text = new TextDecoder().decode(decompressed);
  } else {
    text = new TextDecoder().decode(bytes);
  }

  const parsed = JSON.parse(text) as unknown;
  return fromCompactOrLegacyJson(parsed);
}
