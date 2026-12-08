"""Compact indexed JSON serialization (v2/v3) and zlib/gzip compression helpers."""

from __future__ import annotations

import gzip
import json
import zlib
from typing import Any

from .models import (
    AffiliationInfo,
    ClusterSummary,
    GraphEdge,
    GraphPayload,
    GraphStats,
    PaperNode,
    PrismaStats,
)

COMPACT_FORMAT_VERSION = 2


def to_compact_v2(payload: GraphPayload) -> dict[str, Any]:
    """Convert a GraphPayload into portable compact indexed JSON.

    Nodes are stored in an array and edges are stored as [sourceIdx, targetIdx] (or
    [sourceIdx, targetIdx, weight] when weighted) integer pairs.
    """
    doi_to_idx: dict[str, int] = {}
    compact_nodes: list[dict[str, Any]] = []

    for idx, node in enumerate(payload.nodes):
        doi_to_idx[node.doi] = idx
        entry: dict[str, Any] = {
            "d": node.doi,
            "t": node.title,
            "a": node.authors,
            "y": node.year,
            "j": node.journal,
            "c": node.citation_count,
            "oa": 1 if node.is_oa else 0,
            "u": node.oa_url,
            "dp": node.depth,
            "s": 1 if node.is_seed else 0,
            "src": node.source_api,
            "pr": round(node.pagerank, 10),
            "r": node.rank,
            "in": node.in_degree,
            "out": node.out_degree,
        }
        # Only serialize extended bibliometric fields when non-default to keep payload ultra-compact
        if node.abstract:
            entry["abs"] = node.abstract
        if node.keywords:
            entry["kw"] = node.keywords
        if node.affiliations:
            entry["aff"] = [a.model_dump() for a in node.affiliations]
        if node.reference_dois:
            entry["refs"] = node.reference_dois
        if node.screening_status != "unscreened":
            entry["scr"] = node.screening_status
        if node.discovery_source != "snowball":
            entry["dsrc"] = node.discovery_source
        if node.reference_completeness != "missing":
            entry["rcomp"] = node.reference_completeness
        if node.weighted_degree:
            entry["wd"] = round(node.weighted_degree, 4)
        if node.betweenness:
            entry["bw"] = round(node.betweenness, 8)
        if node.cluster_id is not None:
            entry["cl"] = node.cluster_id
        if node.node_type != "paper":
            entry["nt"] = node.node_type
        if node.avg_year is not None:
            entry["ay"] = node.avg_year
        compact_nodes.append(entry)

    compact_edges: list[list[Any]] = []
    seen: set[tuple[int, int]] = set()
    for edge in payload.edges:
        s_idx = doi_to_idx.get(edge.source)
        t_idx = doi_to_idx.get(edge.target)
        if s_idx is None or t_idx is None:
            continue
        if (s_idx, t_idx) in seen:
            continue
        seen.add((s_idx, t_idx))
        if edge.weight != 1.0 or edge.shared_items:
            row: list[Any] = [s_idx, t_idx, edge.weight]
            if edge.shared_items:
                row.append(edge.shared_items)
            compact_edges.append(row)
        else:
            compact_edges.append([s_idx, t_idx])

    meta: dict[str, Any] = {
        "seeds": payload.stats.seeds,
        "direction": payload.stats.direction,
        "max_depth": payload.stats.max_depth_reached,
        "cancelled": payload.stats.cancelled,
        "network_mode": payload.stats.network_mode,
        "directed": payload.stats.directed,
        "modularity": payload.stats.modularity,
        "density": payload.stats.density,
        "cluster_count": payload.stats.cluster_count,
        "clusters": [c.model_dump() for c in payload.stats.clusters],
        "cluster_names": payload.stats.cluster_names,
    }
    if payload.stats.prisma:
        meta["prisma"] = payload.stats.prisma.model_dump()
    if payload.stats.query_metadata:
        meta["query_metadata"] = payload.stats.query_metadata

    return {
        "v": COMPACT_FORMAT_VERSION,
        "meta": meta,
        "nodes": compact_nodes,
        "edges": compact_edges,
    }


def from_compact_v2(data: dict[str, Any]) -> GraphPayload:
    """Restore a GraphPayload from compact v2/v3 indexed JSON (or full v1 JSON)."""
    if data.get("v") in (2, 3):
        raw_nodes = data.get("nodes", [])
        nodes: list[PaperNode] = []
        for item in raw_nodes:
            affs = [AffiliationInfo.model_validate(a) for a in item.get("aff", [])]
            nodes.append(
                PaperNode(
                    doi=item["d"],
                    title=item.get("t", "Untitled Paper"),
                    authors=item.get("a", []),
                    year=item.get("y"),
                    journal=item.get("j"),
                    citation_count=item.get("c", 0),
                    is_oa=bool(item.get("oa", 0)),
                    oa_url=item.get("u"),
                    depth=item.get("dp", 0),
                    is_seed=bool(item.get("s", 0)),
                    source_api=item.get("src", "openalex"),
                    abstract=item.get("abs"),
                    keywords=item.get("kw", []),
                    affiliations=affs,
                    reference_dois=item.get("refs", []),
                    screening_status=item.get("scr", "unscreened"),
                    discovery_source=item.get("dsrc", "snowball"),
                    reference_completeness=item.get("rcomp", "missing"),
                    pagerank=item.get("pr", 0.0),
                    rank=item.get("r", 0),
                    in_degree=item.get("in", 0),
                    out_degree=item.get("out", 0),
                    weighted_degree=item.get("wd", 0.0),
                    betweenness=item.get("bw", 0.0),
                    cluster_id=item.get("cl"),
                    node_type=item.get("nt", "paper"),
                    avg_year=item.get("ay"),
                )
            )

        edges: list[GraphEdge] = []
        for pair in data.get("edges", []):
            if isinstance(pair, (list, tuple)) and len(pair) >= 2:
                s_idx, t_idx = int(pair[0]), int(pair[1])
                if 0 <= s_idx < len(nodes) and 0 <= t_idx < len(nodes):
                    weight = float(pair[2]) if len(pair) >= 3 else 1.0
                    shared = list(pair[3]) if len(pair) >= 4 and isinstance(pair[3], list) else []
                    edges.append(
                        GraphEdge(
                            source=nodes[s_idx].doi,
                            target=nodes[t_idx].doi,
                            weight=weight,
                            shared_items=shared,
                        )
                    )

        meta = data.get("meta", {})
        max_depth = max((n.depth for n in nodes), default=0)
        clusters = [ClusterSummary.model_validate(c) for c in meta.get("clusters", [])]
        prisma = PrismaStats.model_validate(meta["prisma"]) if meta.get("prisma") else None
        stats = GraphStats(
            total_nodes=len(nodes),
            total_edges=len(edges),
            max_depth_reached=meta.get("max_depth", max_depth),
            direction=meta.get("direction", "both"),
            seeds=meta.get("seeds", [n.doi for n in nodes if n.is_seed]),
            cancelled=bool(meta.get("cancelled", False)),
            network_mode=meta.get("network_mode", "direct_citation"),
            directed=bool(meta.get("directed", True)),
            modularity=meta.get("modularity"),
            density=float(meta.get("density", 0.0)),
            cluster_count=int(meta.get("cluster_count", len(clusters))),
            clusters=clusters,
            cluster_names=meta.get("cluster_names", {}),
            prisma=prisma,
            query_metadata=meta.get("query_metadata", {}),
        )
        return GraphPayload(nodes=nodes, edges=edges, stats=stats)

    return GraphPayload.model_validate(data)


def compress_zlib(payload: GraphPayload) -> bytes:
    """Serialize GraphPayload to compact JSON and compress with zlib."""
    compact = to_compact_v2(payload)
    raw = json.dumps(compact, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    return zlib.compress(raw, level=6)


def decompress_zlib(blob: bytes) -> GraphPayload:
    """Decompress zlib blob and deserialize GraphPayload."""
    raw = zlib.decompress(blob)
    data = json.loads(raw.decode("utf-8"))
    return from_compact_v2(data)


def compress_gzip(payload: GraphPayload) -> bytes:
    """Serialize GraphPayload to compact JSON and compress as .json.gz."""
    compact = to_compact_v2(payload)
    raw = json.dumps(compact, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    return gzip.compress(raw, compresslevel=6)
