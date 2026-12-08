"""Builders for 5 bibliometric network types + threshold sensitivity analysis."""

from __future__ import annotations

from collections import Counter, defaultdict
from itertools import combinations

from .doi_utils import normalize_title
from .metrics import compute_network_metrics
from .models import (
    CoAuthorshipLevel,
    GraphEdge,
    GraphPayload,
    GraphStats,
    NetworkBuildRequest,
    NetworkMode,
    PaperNode,
    SensitivityRequest,
    SensitivityStepResult,
)


def apply_thesaurus(term: str, thesaurus: dict[str, str]) -> str:
    """Normalize term and map through synonym thesaurus if present."""
    cleaned = " ".join(term.strip().split())
    if not cleaned:
        return ""
    lower = cleaned.lower()
    if lower in thesaurus:
        return thesaurus[lower].strip()
    return cleaned


def _filter_corpus(corpus: list[PaperNode], scope: str) -> list[PaperNode]:
    if scope == "included_only":
        return [p for p in corpus if p.screening_status == "included"]
    return [p for p in corpus if p.screening_status != "excluded"]


def _build_direct_citation(
    papers: list[PaperNode],
    direct_edges: list[GraphEdge],
    min_ref_citations: int,
) -> tuple[list[PaperNode], list[GraphEdge]]:
    by_doi = {p.doi: p.model_copy(deep=True) for p in papers}
    edge_pairs: set[tuple[str, str]] = set()

    for e in direct_edges:
        if e.source in by_doi and e.target in by_doi and e.source != e.target:
            edge_pairs.add((e.source, e.target))

    for p in papers:
        for ref in p.reference_dois:
            if ref in by_doi and ref != p.doi:
                edge_pairs.add((p.doi, ref))

    if min_ref_citations > 1:
        in_counts = Counter(tgt for _, tgt in edge_pairs)
        kept_dois = {
            doi
            for doi, node in by_doi.items()
            if node.is_seed or in_counts[doi] >= min_ref_citations
        }
        # Keep nodes that have >= k incoming or are connected to kept nodes
        filtered_edges = [
            GraphEdge(source=s, target=t, weight=1.0)
            for s, t in sorted(edge_pairs)
            if s in kept_dois and t in kept_dois
        ]
        filtered_nodes = [n for d, n in by_doi.items() if d in kept_dois]
        return filtered_nodes, filtered_edges

    nodes = list(by_doi.values())
    edges = [GraphEdge(source=s, target=t, weight=1.0) for s, t in sorted(edge_pairs)]
    return nodes, edges


def _build_co_citation(
    papers: list[PaperNode],
    direct_edges: list[GraphEdge],
    min_ref_citations: int,
    min_cocitation: int,
) -> tuple[list[PaperNode], list[GraphEdge]]:
    corpus_by_doi = {p.doi: p for p in papers}
    refs_per_paper: dict[str, set[str]] = defaultdict(set)

    for p in papers:
        for ref in p.reference_dois:
            if ref != p.doi:
                refs_per_paper[p.doi].add(ref)
    for e in direct_edges:
        if e.source in corpus_by_doi and e.source != e.target:
            refs_per_paper[e.source].add(e.target)

    ref_citers: dict[str, list[str]] = defaultdict(list)
    for citing_doi, ref_set in refs_per_paper.items():
        for ref in ref_set:
            ref_citers[ref].append(citing_doi)

    eligible_refs = {
        ref for ref, citers in ref_citers.items() if len(citers) >= min_ref_citations
    }

    pair_citers: dict[tuple[str, str], list[str]] = defaultdict(list)
    for citing_doi, ref_set in refs_per_paper.items():
        filtered = sorted(r for r in ref_set if r in eligible_refs)
        for r1, r2 in combinations(filtered, 2):
            pair_citers[(r1, r2)].append(citing_doi)

    edges: list[GraphEdge] = []
    connected_refs: set[str] = set()
    for (r1, r2), citers in pair_citers.items():
        if len(citers) >= min_cocitation:
            edges.append(
                GraphEdge(
                    source=r1,
                    target=r2,
                    weight=float(len(citers)),
                    shared_items=citers[:25],
                )
            )
            connected_refs.add(r1)
            connected_refs.add(r2)

    nodes_to_emit = connected_refs if edges else eligible_refs
    nodes: list[PaperNode] = []
    for ref in sorted(nodes_to_emit):
        existing = corpus_by_doi.get(ref)
        if existing:
            n = existing.model_copy(deep=True)
            n.node_type = "reference"
            n.citation_count = len(ref_citers[ref])
            nodes.append(n)
        else:
            title = ref[4:] if ref.startswith("ref:") else f"Reference ({ref})"
            nodes.append(
                PaperNode(
                    doi=ref,
                    title=title,
                    citation_count=len(ref_citers[ref]),
                    source_api="reference",
                    node_type="reference",
                )
            )
    return nodes, edges


def _build_bibliographic_coupling(
    papers: list[PaperNode],
    direct_edges: list[GraphEdge],
    min_coupling: int,
) -> tuple[list[PaperNode], list[GraphEdge]]:
    corpus_by_doi = {p.doi: p for p in papers}
    refs_per_paper: dict[str, set[str]] = defaultdict(set)

    for p in papers:
        for ref in p.reference_dois:
            if ref != p.doi:
                refs_per_paper[p.doi].add(ref)
    for e in direct_edges:
        if e.source in corpus_by_doi and e.source != e.target:
            refs_per_paper[e.source].add(e.target)

    # Inverted index: reference -> list of corpus papers citing it
    ref_to_papers: dict[str, list[str]] = defaultdict(list)
    for p_doi, ref_set in refs_per_paper.items():
        for ref in ref_set:
            ref_to_papers[ref].append(p_doi)

    pair_shared: dict[tuple[str, str], list[str]] = defaultdict(list)
    for ref, p_list in ref_to_papers.items():
        unique_p = sorted(set(p_list))
        if len(unique_p) < 2:
            continue
        for p1, p2 in combinations(unique_p, 2):
            pair_shared[(p1, p2)].append(ref)

    edges: list[GraphEdge] = []
    connected: set[str] = set()
    for (p1, p2), shared_refs in pair_shared.items():
        if len(shared_refs) >= min_coupling:
            edges.append(
                GraphEdge(
                    source=p1,
                    target=p2,
                    weight=float(len(shared_refs)),
                    shared_items=shared_refs[:25],
                )
            )
            connected.add(p1)
            connected.add(p2)

    nodes = [
        corpus_by_doi[d].model_copy(deep=True)
        for d in sorted(connected if edges else corpus_by_doi.keys())
    ]
    return nodes, edges


def _build_keyword_cooccurrence(
    papers: list[PaperNode],
    min_keyword_freq: int,
    thesaurus: dict[str, str],
) -> tuple[list[PaperNode], list[GraphEdge]]:
    lower_thesaurus = {k.strip().lower(): v.strip() for k, v in thesaurus.items() if k.strip() and v.strip()}
    kw_papers: dict[str, list[PaperNode]] = defaultdict(list)
    paper_kws: dict[str, list[str]] = {}

    for p in papers:
        seen_in_paper: dict[str, str] = {}
        for raw_kw in p.keywords:
            mapped = apply_thesaurus(raw_kw, lower_thesaurus)
            if not mapped:
                continue
            key = mapped.lower()
            if key not in seen_in_paper:
                seen_in_paper[key] = mapped
        if seen_in_paper:
            paper_kws[p.doi] = list(seen_in_paper.keys())
            for k_norm, k_disp in seen_in_paper.items():
                kw_papers[k_norm].append(p)

    # Display label picks most common casing or thesaurus value
    display_name: dict[str, str] = {}
    for p in papers:
        for raw_kw in p.keywords:
            mapped = apply_thesaurus(raw_kw, lower_thesaurus)
            if mapped:
                display_name.setdefault(mapped.lower(), mapped)

    eligible = {k for k, plist in kw_papers.items() if len(plist) >= min_keyword_freq}

    pair_papers: dict[tuple[str, str], list[str]] = defaultdict(list)
    for p_doi, kws in paper_kws.items():
        filtered = sorted(k for k in kws if k in eligible)
        for k1, k2 in combinations(filtered, 2):
            pair_papers[(k1, k2)].append(p_doi)

    edges: list[GraphEdge] = []
    connected: set[str] = set()
    for (k1, k2), shared_p in pair_papers.items():
        edges.append(
            GraphEdge(
                source=f"kw:{k1}",
                target=f"kw:{k2}",
                weight=float(len(shared_p)),
                shared_items=shared_p[:25],
            )
        )
        connected.add(k1)
        connected.add(k2)

    target_kws = connected if edges else eligible
    nodes: list[PaperNode] = []
    for k in sorted(target_kws):
        plist = kw_papers[k]
        years = [p.year for p in plist if isinstance(p.year, int)]
        avg_y = round(sum(years) / len(years), 1) if years else None
        nodes.append(
            PaperNode(
                doi=f"kw:{k}",
                title=display_name.get(k, k),
                year=round(avg_y) if avg_y is not None else None,
                avg_year=avg_y,
                citation_count=len(plist),
                source_api="keyword",
                node_type="keyword",
            )
        )
    return nodes, edges


def _build_co_authorship(
    papers: list[PaperNode],
    level: CoAuthorshipLevel,
    min_coauthorship: int,
    thesaurus: dict[str, str],
) -> tuple[list[PaperNode], list[GraphEdge]]:
    lower_thesaurus = {k.strip().lower(): v.strip() for k, v in thesaurus.items() if k.strip() and v.strip()}
    entity_papers: dict[str, list[PaperNode]] = defaultdict(list)
    entity_display: dict[str, str] = {}
    paper_entities: dict[str, list[str]] = {}

    for p in papers:
        ents: set[str] = set()
        if level == CoAuthorshipLevel.AUTHOR:
            for a in p.authors:
                mapped = apply_thesaurus(a, lower_thesaurus)
                if mapped:
                    key = normalize_title(mapped) or mapped.lower()
                    ents.add(key)
                    entity_display.setdefault(key, mapped)
        elif level == CoAuthorshipLevel.INSTITUTION:
            for aff in p.affiliations:
                if aff.institution:
                    mapped = apply_thesaurus(aff.institution, lower_thesaurus)
                    key = normalize_title(mapped) or mapped.lower()
                    ents.add(key)
                    entity_display.setdefault(key, mapped)
        else:
            for aff in p.affiliations:
                if aff.country:
                    mapped = apply_thesaurus(aff.country, lower_thesaurus)
                    key = mapped.lower()
                    ents.add(key)
                    entity_display.setdefault(key, mapped.upper() if len(mapped) <= 3 else mapped)

        if ents:
            paper_entities[p.doi] = sorted(ents)
            for ek in ents:
                entity_papers[ek].append(p)

    pair_shared: dict[tuple[str, str], list[str]] = defaultdict(list)
    for p_doi, ents in paper_entities.items():
        for e1, e2 in combinations(ents, 2):
            pair_shared[(e1, e2)].append(p_doi)

    edges: list[GraphEdge] = []
    connected: set[str] = set()
    for (e1, e2), shared_p in pair_shared.items():
        if len(shared_p) >= min_coauthorship:
            edges.append(
                GraphEdge(
                    source=f"{level.value}:{e1}",
                    target=f"{level.value}:{e2}",
                    weight=float(len(shared_p)),
                    shared_items=shared_p[:25],
                )
            )
            connected.add(e1)
            connected.add(e2)

    target_ents = connected if edges else set(entity_papers.keys())
    nodes: list[PaperNode] = []
    for ek in sorted(target_ents):
        plist = entity_papers[ek]
        years = [p.year for p in plist if isinstance(p.year, int)]
        avg_y = round(sum(years) / len(years), 1) if years else None
        nodes.append(
            PaperNode(
                doi=f"{level.value}:{ek}",
                title=entity_display.get(ek, ek),
                year=round(avg_y) if avg_y is not None else None,
                avg_year=avg_y,
                citation_count=len(plist),
                source_api=level.value,
                node_type=level.value,
            )
        )
    return nodes, edges


def build_network(request: NetworkBuildRequest) -> GraphPayload:
    """Construct one of the 5 bibliometric networks and compute Louvain + network metrics."""
    papers = _filter_corpus(request.corpus, request.scope)
    th = request.thresholds

    directed = request.mode == NetworkMode.DIRECT_CITATION

    if request.mode == NetworkMode.DIRECT_CITATION:
        nodes, edges = _build_direct_citation(papers, request.direct_edges, th.min_ref_citations)
    elif request.mode == NetworkMode.CO_CITATION:
        nodes, edges = _build_co_citation(
            papers, request.direct_edges, th.min_ref_citations, th.min_cocitation
        )
    elif request.mode == NetworkMode.BIBLIOGRAPHIC_COUPLING:
        nodes, edges = _build_bibliographic_coupling(papers, request.direct_edges, th.min_coupling)
    elif request.mode == NetworkMode.KEYWORD_COOCCURRENCE:
        nodes, edges = _build_keyword_cooccurrence(papers, th.min_keyword_freq, request.thesaurus)
    else:
        nodes, edges = _build_co_authorship(
            papers, request.coauthorship_level, th.min_coauthorship, request.thesaurus
        )

    nodes, modularity, density, clusters = compute_network_metrics(
        nodes,
        edges,
        directed=directed,
        damping=0.85,
        louvain_resolution=th.louvain_resolution,
        cluster_names=request.cluster_names,
    )

    max_depth = max((n.depth for n in nodes), default=0)
    stats = GraphStats(
        total_nodes=len(nodes),
        total_edges=len(edges),
        max_depth_reached=max_depth,
        direction="directed" if directed else "undirected",
        seeds=request.seeds or [n.doi for n in nodes if n.is_seed],
        cancelled=False,
        network_mode=request.mode.value,
        directed=directed,
        modularity=modularity,
        density=density,
        cluster_count=len(clusters),
        clusters=clusters,
        cluster_names=request.cluster_names,
        prisma=request.prisma,
    )
    return GraphPayload(nodes=nodes, edges=edges, stats=stats)


def run_threshold_sensitivity(request: SensitivityRequest) -> list[SensitivityStepResult]:
    """Compare graph density, modularity, and cluster stability across threshold values."""
    results: list[SensitivityStepResult] = []
    for val in request.values:
        th_kwargs: dict[str, int] = {}
        if request.mode == NetworkMode.CO_CITATION:
            th_kwargs["min_cocitation"] = max(1, val)
            label = f"min_cocitation >= {val}"
        elif request.mode == NetworkMode.BIBLIOGRAPHIC_COUPLING:
            th_kwargs["min_coupling"] = max(1, val)
            label = f"min_coupling >= {val}"
        elif request.mode == NetworkMode.KEYWORD_COOCCURRENCE:
            th_kwargs["min_keyword_freq"] = max(1, val)
            label = f"min_keyword_freq >= {val}"
        elif request.mode == NetworkMode.CO_AUTHORSHIP:
            th_kwargs["min_coauthorship"] = max(1, val)
            label = f"min_coauthorship >= {val}"
        else:
            th_kwargs["min_ref_citations"] = max(1, val)
            label = f"min_ref_citations >= {val}"

        payload = build_network(
            NetworkBuildRequest(
                corpus=request.corpus,
                direct_edges=request.direct_edges,
                mode=request.mode,
                coauthorship_level=request.coauthorship_level,
                scope=request.scope,
                thresholds=NetworkBuildRequest.model_fields["thresholds"].default_factory(**th_kwargs),  # type: ignore[misc]
                thesaurus=request.thesaurus,
            )
        )
        results.append(
            SensitivityStepResult(
                label=label,
                threshold_value=val,
                nodes=payload.stats.total_nodes,
                edges=payload.stats.total_edges,
                cluster_count=payload.stats.cluster_count,
                modularity=payload.stats.modularity,
                density=payload.stats.density,
            )
        )
    return results
