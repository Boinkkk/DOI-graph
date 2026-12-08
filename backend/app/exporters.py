"""Interoperable exporters for Gephi (.gexf) and VOSviewer (.json)."""

from __future__ import annotations

import io
from typing import Any

import networkx as nx

from .models import GraphPayload


def export_gexf_bytes(payload: GraphPayload) -> bytes:
    """Serialize GraphPayload into Gephi-compatible GEXF XML bytes."""
    G = nx.DiGraph() if payload.stats.directed else nx.Graph()
    names = payload.stats.cluster_names or {}

    for node in payload.nodes:
        cid = node.cluster_id if node.cluster_id is not None else 0
        G.add_node(
            node.doi,
            label=node.title[:160],
            doi=node.doi,
            year=node.year or 0,
            journal=node.journal or "",
            pagerank=round(node.pagerank, 8),
            betweenness=round(node.betweenness, 8),
            weighted_degree=round(node.weighted_degree, 4),
            in_degree=node.in_degree,
            out_degree=node.out_degree,
            cluster_id=cid,
            cluster_name=names.get(str(cid), f"Cluster {cid}"),
            node_type=node.node_type,
            is_oa=bool(node.is_oa),
        )

    for edge in payload.edges:
        if G.has_node(edge.source) and G.has_node(edge.target):
            G.add_edge(edge.source, edge.target, weight=float(edge.weight))

    buf = io.BytesIO()
    nx.write_gexf(G, buf, encoding="utf-8", prettyprint=True)
    return buf.getvalue()


def export_vosviewer_json(payload: GraphPayload) -> dict[str, Any]:
    """Serialize GraphPayload into VOSviewer JSON network schema."""
    items: list[dict[str, Any]] = []
    for idx, node in enumerate(payload.nodes, start=1):
        items.append(
            {
                "id": node.doi,
                "label": node.title,
                "description": f"DOI: {node.doi} | Year: {node.year or '-'} | Journal: {node.journal or '-'}",
                "cluster": node.cluster_id or 1,
                "weights": {
                    "Links": node.in_degree if payload.stats.directed else node.out_degree,
                    "Total link strength": round(node.weighted_degree, 3),
                    "Citations": node.citation_count,
                    "PageRank": round(node.pagerank * 100, 4),
                },
                "scores": {
                    "Avg. pub. year": node.avg_year or node.year or 0,
                    "Betweenness": round(node.betweenness, 6),
                },
            }
        )

    links: list[dict[str, Any]] = []
    for edge in payload.edges:
        links.append(
            {
                "source_id": edge.source,
                "target_id": edge.target,
                "strength": round(float(edge.weight), 3),
            }
        )

    return {
        "network": {
            "items": items,
            "links": links,
        }
    }
