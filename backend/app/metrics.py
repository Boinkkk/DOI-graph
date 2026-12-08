"""NetworkX-based graph metrics and Louvain community detection."""

from __future__ import annotations

from collections import defaultdict

import networkx as nx

from .models import ClusterSummary, GraphEdge, PaperNode


def compute_network_metrics(
    nodes: list[PaperNode],
    edges: list[GraphEdge],
    *,
    directed: bool = True,
    damping: float = 0.85,
    louvain_resolution: float = 1.0,
    cluster_names: dict[str, str] | None = None,
) -> tuple[list[PaperNode], float | None, float, list[ClusterSummary]]:
    """Compute PageRank, degree, weighted degree, betweenness centrality, Louvain clusters,
    modularity, and graph density.
    """
    n = len(nodes)
    if n == 0:
        return nodes, None, 0.0, []

    G_dir = nx.DiGraph() if directed else nx.Graph()
    G_undir = nx.Graph()

    for node in nodes:
        G_dir.add_node(node.doi)
        G_undir.add_node(node.doi)

    for edge in edges:
        if edge.source == edge.target:
            continue
        if not (G_dir.has_node(edge.source) and G_dir.has_node(edge.target)):
            continue
        w = max(0.0001, float(edge.weight))
        if G_dir.has_edge(edge.source, edge.target):
            G_dir[edge.source][edge.target]["weight"] += w
        else:
            G_dir.add_edge(edge.source, edge.target, weight=w)

        if G_undir.has_edge(edge.source, edge.target):
            G_undir[edge.source][edge.target]["weight"] += w
        else:
            G_undir.add_edge(edge.source, edge.target, weight=w)

    # PageRank
    try:
        pr = nx.pagerank(G_dir, alpha=damping, weight="weight", max_iter=100, tol=1e-7)
    except Exception:
        pr = {node.doi: 1.0 / n for node in nodes}

    # Betweenness centrality (sampled for very large graphs to stay responsive)
    k_sample = min(250, n) if n > 600 else None
    try:
        # Use inverse weight for distance in weighted graphs or unweighted shortest paths
        btw = nx.betweenness_centrality(G_undir, k=k_sample, normalized=True, seed=42)
    except Exception:
        btw = {node.doi: 0.0 for node in nodes}

    # Louvain community detection
    communities: list[set[str]] = []
    modularity_score: float | None = None
    if G_undir.number_of_edges() > 0:
        try:
            communities = list(
                nx.community.louvain_communities(
                    G_undir, weight="weight", resolution=louvain_resolution, seed=42
                )
            )
            communities.sort(key=lambda c: (-len(c), min(c)))
            modularity_score = float(
                nx.community.modularity(G_undir, communities, weight="weight")
            )
        except Exception:
            communities = [{node.doi} for node in nodes]
            modularity_score = 0.0
    else:
        communities = [{node.doi} for node in nodes]
        modularity_score = 0.0

    doi_to_cluster: dict[str, int] = {}
    for cid, comm in enumerate(communities, start=1):
        for doi in comm:
            doi_to_cluster[doi] = cid

    density = float(nx.density(G_dir)) if n > 1 else 0.0

    for node in nodes:
        doi = node.doi
        node.pagerank = float(pr.get(doi, 0.0))
        node.betweenness = float(btw.get(doi, 0.0))
        node.cluster_id = doi_to_cluster.get(doi)
        if directed:
            node.in_degree = int(G_dir.in_degree(doi))
            node.out_degree = int(G_dir.out_degree(doi))
            w_in = sum(d.get("weight", 1.0) for _, _, d in G_dir.in_edges(doi, data=True))
            w_out = sum(d.get("weight", 1.0) for _, _, d in G_dir.out_edges(doi, data=True))
            node.weighted_degree = float(w_in + w_out)
        else:
            deg = int(G_undir.degree(doi))
            node.in_degree = deg
            node.out_degree = deg
            node.weighted_degree = float(G_undir.degree(doi, weight="weight"))

    # Deterministic rank ordering
    ordered = sorted(
        range(n),
        key=lambda i: (-nodes[i].pagerank, -nodes[i].weighted_degree, -nodes[i].in_degree, nodes[i].doi),
    )
    for pos, idx in enumerate(ordered, start=1):
        nodes[idx].rank = pos

    # Build ClusterSummary list
    by_cluster: dict[int, list[PaperNode]] = defaultdict(list)
    for node in nodes:
        if node.cluster_id is not None:
            by_cluster[node.cluster_id].append(node)

    names_map = cluster_names or {}
    summaries: list[ClusterSummary] = []
    for cid, members in sorted(by_cluster.items(), key=lambda kv: (-len(kv[1]), kv[0])):
        members_sorted = sorted(members, key=lambda m: (m.rank, -m.weighted_degree))
        top_members = members_sorted[:10]
        bridge = max(members, key=lambda m: (m.betweenness, -m.rank))
        years = [m.year for m in members if isinstance(m.year, int)]
        avg_y = round(sum(years) / len(years), 1) if years else None
        custom_name = names_map.get(str(cid)) or f"Klaster {cid}"
        summaries.append(
            ClusterSummary(
                cluster_id=cid,
                name=custom_name,
                size=len(members),
                top_nodes=[m.doi for m in top_members],
                top_titles=[m.title for m in top_members],
                bridge_node=bridge.doi if bridge.betweenness > 0 else None,
                bridge_title=bridge.title if bridge.betweenness > 0 else None,
                avg_year=avg_y,
            )
        )

    return nodes, modularity_score, density, summaries
