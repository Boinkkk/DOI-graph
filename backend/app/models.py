"""Pydantic models for DOI-Graph API, crawler, bibliometric networks, and storage."""

from __future__ import annotations

from enum import Enum
from typing import Any, Literal

from pydantic import BaseModel, Field


class CrawlDirection(str, Enum):
    REFERENCES = "references"
    CITATIONS = "citations"
    BOTH = "both"


class NetworkMode(str, Enum):
    DIRECT_CITATION = "direct_citation"
    CO_CITATION = "co_citation"
    BIBLIOGRAPHIC_COUPLING = "bibliographic_coupling"
    KEYWORD_COOCCURRENCE = "keyword_cooccurrence"
    CO_AUTHORSHIP = "co_authorship"


class CoAuthorshipLevel(str, Enum):
    AUTHOR = "author"
    INSTITUTION = "institution"
    COUNTRY = "country"


class AffiliationInfo(BaseModel):
    name: str | None = None
    institution: str | None = None
    country: str | None = None


class CrawlRequest(BaseModel):
    seeds: list[str] = Field(..., min_length=1, description="List of seed DOIs or doi.org URLs")
    max_depth: int = Field(default=2, ge=0, description="Maximum BFS depth (unlimited)")
    max_papers: int = Field(default=200, ge=1, le=10000, description="Maximum total papers to crawl")
    direction: CrawlDirection = Field(default=CrawlDirection.BOTH)


class ConceptBlock(BaseModel):
    terms: list[str] = Field(..., min_length=1, description="Terms joined by OR inside block")


class CorpusSearchRequest(BaseModel):
    blocks: list[ConceptBlock] = Field(default_factory=list, description="Blocks joined by AND")
    raw_query: str | None = None
    max_results: int = Field(default=100, ge=1, le=500)
    year_from: int | None = None
    year_to: int | None = None
    source: Literal["openalex", "crossref", "both"] = "openalex"


class ThresholdConfig(BaseModel):
    min_ref_citations: int = Field(default=1, ge=1, description="k: min citations for a reference")
    min_cocitation: int = Field(default=1, ge=1, description="w: min co-citation weight")
    min_coupling: int = Field(default=1, ge=1, description="s: min shared references")
    min_keyword_freq: int = Field(default=1, ge=1, description="min keyword occurrences")
    min_coauthorship: int = Field(default=1, ge=1, description="min shared publications")
    louvain_resolution: float = Field(default=1.0, gt=0.0, le=5.0)


class PaperNode(BaseModel):
    doi: str
    title: str = "Untitled Paper"
    authors: list[str] = Field(default_factory=list)
    year: int | None = None
    journal: str | None = None
    citation_count: int = 0
    is_oa: bool = False
    oa_url: str | None = None
    depth: int = 0
    is_seed: bool = False
    source_api: str = "openalex"
    # Bibliometric & SLR metadata (Fase 1)
    abstract: str | None = None
    keywords: list[str] = Field(default_factory=list)
    affiliations: list[AffiliationInfo] = Field(default_factory=list)
    reference_dois: list[str] = Field(default_factory=list)
    screening_status: Literal["unscreened", "included", "excluded"] = "unscreened"
    discovery_source: Literal["query", "import", "snowball"] = "snowball"
    reference_completeness: Literal["complete", "partial", "missing"] = "missing"
    # Graph & clustering metrics (Fase 2 & 3)
    pagerank: float = 0.0
    rank: int = 0
    in_degree: int = 0
    out_degree: int = 0
    weighted_degree: float = 0.0
    betweenness: float = 0.0
    cluster_id: int | None = None
    node_type: str = "paper"
    avg_year: float | None = None


class GraphEdge(BaseModel):
    source: str
    target: str
    weight: float = 1.0
    shared_items: list[str] = Field(default_factory=list)


class ClusterSummary(BaseModel):
    cluster_id: int
    name: str
    size: int
    top_nodes: list[str] = Field(default_factory=list)
    top_titles: list[str] = Field(default_factory=list)
    bridge_node: str | None = None
    bridge_title: str | None = None
    avg_year: float | None = None


class PrismaStats(BaseModel):
    records_identified: int = 0
    duplicates_removed: int = 0
    records_screened: int = 0
    records_excluded: int = 0
    records_included: int = 0
    snowball_added: int = 0
    missing_references_count: int = 0
    sources: list[str] = Field(default_factory=list)
    query_string: str | None = None
    search_date: str | None = None


class GraphStats(BaseModel):
    total_nodes: int
    total_edges: int
    max_depth_reached: int
    direction: str
    seeds: list[str]
    cancelled: bool = False
    network_mode: str = NetworkMode.DIRECT_CITATION.value
    directed: bool = True
    modularity: float | None = None
    density: float = 0.0
    cluster_count: int = 0
    clusters: list[ClusterSummary] = Field(default_factory=list)
    cluster_names: dict[str, str] = Field(default_factory=dict)
    prisma: PrismaStats | None = None
    query_metadata: dict[str, Any] = Field(default_factory=dict)


class GraphPayload(BaseModel):
    nodes: list[PaperNode]
    edges: list[GraphEdge]
    stats: GraphStats


class NetworkBuildRequest(BaseModel):
    corpus: list[PaperNode]
    direct_edges: list[GraphEdge] = Field(default_factory=list)
    mode: NetworkMode = NetworkMode.DIRECT_CITATION
    coauthorship_level: CoAuthorshipLevel = CoAuthorshipLevel.AUTHOR
    scope: Literal["all", "included_only"] = "all"
    thresholds: ThresholdConfig = Field(default_factory=ThresholdConfig)
    thesaurus: dict[str, str] = Field(default_factory=dict)
    cluster_names: dict[str, str] = Field(default_factory=dict)
    prisma: PrismaStats | None = None
    seeds: list[str] = Field(default_factory=list)


class SensitivityStepResult(BaseModel):
    label: str
    threshold_value: int
    nodes: int
    edges: int
    cluster_count: int
    modularity: float | None
    density: float


class SensitivityRequest(BaseModel):
    corpus: list[PaperNode]
    direct_edges: list[GraphEdge] = Field(default_factory=list)
    mode: NetworkMode = NetworkMode.CO_CITATION
    coauthorship_level: CoAuthorshipLevel = CoAuthorshipLevel.AUTHOR
    scope: Literal["all", "included_only"] = "all"
    values: list[int] = Field(default_factory=lambda: [1, 2, 3, 5])
    thesaurus: dict[str, str] = Field(default_factory=dict)


class YearlyCount(BaseModel):
    year: int
    count: int


class NamedCount(BaseModel):
    name: str
    count: int


class BurstItem(BaseModel):
    term: str
    total_count: int
    peak_year: int | None
    burst_score: float


class DescriptiveStats(BaseModel):
    total_papers: int
    included_papers: int
    excluded_papers: int
    missing_references: int
    papers_per_year: list[YearlyCount] = Field(default_factory=list)
    reference_years: list[YearlyCount] = Field(default_factory=list)
    top_journals: list[NamedCount] = Field(default_factory=list)
    top_authors: list[NamedCount] = Field(default_factory=list)
    top_institutions: list[NamedCount] = Field(default_factory=list)
    top_countries: list[NamedCount] = Field(default_factory=list)
    top_cited_references: list[NamedCount] = Field(default_factory=list)
    keyword_bursts: list[BurstItem] = Field(default_factory=list)


class HistorySummary(BaseModel):
    id: str
    title: str
    seeds: list[str]
    direction: str
    max_depth: int
    max_papers: int
    node_count: int
    edge_count: int
    cancelled: bool
    compressed_bytes: int
    created_at: str


class PaperMetadataResult(BaseModel):
    """Internal metadata structure returned by scientific API clients."""

    doi: str
    title: str = "Untitled Paper"
    authors: list[str] = Field(default_factory=list)
    year: int | None = None
    journal: str | None = None
    citation_count: int = 0
    is_oa: bool = False
    oa_url: str | None = None
    source_api: str = "openalex"
    abstract: str | None = None
    keywords: list[str] = Field(default_factory=list)
    affiliations: list[AffiliationInfo] = Field(default_factory=list)
    reference_dois: list[str] = Field(default_factory=list)
    citation_dois: list[str] = Field(default_factory=list)
    extra: dict[str, Any] = Field(default_factory=dict)
