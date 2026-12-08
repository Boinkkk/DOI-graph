"""FastAPI application for DOI-Graph backend."""

from __future__ import annotations

import asyncio
import json
import os
import uuid
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx
from fastapi import FastAPI, File, Form, HTTPException, Request, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles

from .clients.base import PoliteRateLimiter
from .clients.doi_resolver import DoiMetadataResolver
from .config import settings
from .crawler import CitationCrawler
from .descriptive import compute_descriptive_stats
from .doi_utils import deduplicate_papers, normalize_doi
from .exporters import export_gexf_bytes, export_vosviewer_json
from .importers import import_bibliometric_file
from .metrics import compute_network_metrics
from .models import (
    CorpusSearchRequest,
    CrawlDirection,
    CrawlRequest,
    DescriptiveStats,
    GraphEdge,
    GraphPayload,
    GraphStats,
    HistorySummary,
    NetworkBuildRequest,
    PaperNode,
    PrismaStats,
    SensitivityRequest,
    SensitivityStepResult,
)
from .network_builders import build_network, run_threshold_sensitivity
from .slr_fetcher import SlrFetchRequest, SlrFetchResponse, run_slr_fetch
from .storage import CrawlHistoryStore


def _format_sse(event: str, data: dict[str, Any]) -> str:
    payload = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    return f"event: {event}\ndata: {payload}\n\n"


def _build_boolean_query(req: CorpusSearchRequest) -> str:
    if req.raw_query and req.raw_query.strip():
        return req.raw_query.strip()
    clauses: list[str] = []
    for block in req.blocks:
        terms = [t.strip() for t in block.terms if t.strip()]
        if not terms:
            continue
        if len(terms) == 1:
            clauses.append(terms[0])
        else:
            joined = " OR ".join(f'"{t}"' if " " in t else t for t in terms)
            clauses.append(f"({joined})")
    return " AND ".join(clauses)


def create_app(
    *,
    store: CrawlHistoryStore | None = None,
    http_client_factory: Callable[[], httpx.AsyncClient] | None = None,
) -> FastAPI:
    """Application factory supporting dependency injection for tests."""
    history_store = store or CrawlHistoryStore(settings.db_path)
    active_cancellations: dict[str, asyncio.Event] = {}

    def _default_client_factory() -> httpx.AsyncClient:
        return httpx.AsyncClient(
            timeout=httpx.Timeout(settings.http_timeout),
            headers={"User-Agent": settings.user_agent},
            follow_redirects=True,
        )

    client_factory = http_client_factory or _default_client_factory

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        yield
        for ev in active_cancellations.values():
            ev.set()

    app = FastAPI(
        title="DOI-Graph API",
        version="2.0.0",
        description="Interactive scholarly citation network explorer, bibliometric & SLR toolkit",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.state.history_store = history_store
    app.state.active_cancellations = active_cancellations

    @app.get("/api/health")
    async def health() -> dict[str, str]:
        return {"status": "ok"}

    @app.post("/api/crawl/stream")
    async def crawl_stream(
        crawl_req: CrawlRequest,
        request: Request,
    ) -> StreamingResponse:
        crawl_id = uuid.uuid4().hex[:12]
        cancel_event = asyncio.Event()
        active_cancellations[crawl_id] = cancel_event

        async def event_generator() -> AsyncIterator[str]:
            yield _format_sse("started", {"crawl_id": crawl_id})
            try:
                async with client_factory() as client:
                    resolver = DoiMetadataResolver(
                        client,
                        openalex_mailto=settings.openalex_mailto,
                        s2_api_key=settings.s2_api_key,
                        max_concurrency=settings.max_concurrency,
                        min_interval=settings.min_request_interval,
                        max_refs=settings.max_refs_per_paper,
                        max_cites=settings.max_cites_per_paper,
                    )
                    crawler = CitationCrawler(
                        resolver,
                        max_concurrency=settings.max_concurrency,
                    )

                    async for event_name, payload in crawler.crawl_stream(
                        crawl_req, cancel_event=cancel_event
                    ):
                        if await request.is_disconnected():
                            cancel_event.set()
                            break

                        if event_name == "complete":
                            graph_payload = GraphPayload.model_validate(payload)
                            if graph_payload.nodes:
                                saved = history_store.save_crawl(
                                    graph_payload,
                                    max_depth=crawl_req.max_depth,
                                    max_papers=crawl_req.max_papers,
                                )
                                payload["history_id"] = saved.id
                                payload["history_summary"] = saved.model_dump()

                        yield _format_sse(event_name, payload)
            except asyncio.CancelledError:
                cancel_event.set()
            except Exception as exc:
                yield _format_sse("error", {"message": f"Crawl failed: {exc}"})
            finally:
                active_cancellations.pop(crawl_id, None)

        return StreamingResponse(
            event_generator(),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no",
            },
        )

    @app.post("/api/crawl/{crawl_id}/cancel")
    async def cancel_crawl(crawl_id: str) -> dict[str, Any]:
        ev = active_cancellations.get(crawl_id)
        if ev is None:
            return {"cancelled": False, "crawl_id": crawl_id, "detail": "Crawl not active"}
        ev.set()
        return {"cancelled": True, "crawl_id": crawl_id}

    @app.post("/api/corpus/search", response_model=GraphPayload)
    async def search_corpus(req: CorpusSearchRequest) -> GraphPayload:
        query = _build_boolean_query(req)
        if not query:
            raise HTTPException(status_code=400, detail="Query Boolean tidak boleh kosong.")

        search_date = datetime.now(timezone.utc).date().isoformat()
        raw_nodes: list[PaperNode] = []
        sources_used: list[str] = []

        async with client_factory() as client:
            resolver = DoiMetadataResolver(
                client,
                openalex_mailto=settings.openalex_mailto,
                s2_api_key=settings.s2_api_key,
                max_concurrency=settings.max_concurrency,
                min_interval=settings.min_request_interval,
                max_refs=settings.max_refs_per_paper,
                max_cites=settings.max_cites_per_paper,
            )

            results = []
            if req.source in ("openalex", "both"):
                oa_res = await resolver.openalex.search_works(
                    query,
                    max_results=req.max_results,
                    year_from=req.year_from,
                    year_to=req.year_to,
                )
                results.extend(oa_res)
                sources_used.append("OpenAlex")

            if req.source in ("crossref", "both"):
                cr_res = await resolver.crossref.search_works(
                    query,
                    max_results=req.max_results,
                    year_from=req.year_from,
                    year_to=req.year_to,
                )
                results.extend(cr_res)
                sources_used.append("Crossref")

            for idx, meta in enumerate(results):
                raw_nodes.append(
                    PaperNode(
                        doi=meta.doi,
                        title=meta.title,
                        authors=meta.authors,
                        year=meta.year,
                        journal=meta.journal,
                        citation_count=meta.citation_count,
                        is_oa=meta.is_oa,
                        oa_url=meta.oa_url,
                        depth=0,
                        is_seed=(idx < 5),
                        source_api=meta.source_api,
                        abstract=meta.abstract,
                        keywords=meta.keywords,
                        affiliations=meta.affiliations,
                        reference_dois=meta.reference_dois,
                        screening_status="unscreened",
                        discovery_source="query",
                        reference_completeness="complete" if meta.reference_dois else "missing",
                    )
                )

        unique_nodes, duplicates_removed = deduplicate_papers(raw_nodes)
        doi_set = {n.doi for n in unique_nodes}
        edges: list[GraphEdge] = []
        seen_edges: set[tuple[str, str]] = set()
        for n in unique_nodes:
            for ref in n.reference_dois:
                if ref in doi_set and ref != n.doi and (n.doi, ref) not in seen_edges:
                    seen_edges.add((n.doi, ref))
                    edges.append(GraphEdge(source=n.doi, target=ref, weight=1.0))

        unique_nodes, modularity, density, clusters = compute_network_metrics(
            unique_nodes, edges, directed=True, damping=0.85
        )
        missing_refs = sum(1 for n in unique_nodes if not n.reference_dois)

        prisma = PrismaStats(
            records_identified=len(raw_nodes),
            duplicates_removed=duplicates_removed,
            records_screened=len(unique_nodes),
            records_excluded=0,
            records_included=0,
            snowball_added=0,
            missing_references_count=missing_refs,
            sources=sources_used,
            query_string=query,
            search_date=search_date,
        )

        stats = GraphStats(
            total_nodes=len(unique_nodes),
            total_edges=len(edges),
            max_depth_reached=0,
            direction="references",
            seeds=[n.doi for n in unique_nodes[:5]],
            network_mode="direct_citation",
            directed=True,
            modularity=modularity,
            density=density,
            cluster_count=len(clusters),
            clusters=clusters,
            prisma=prisma,
            query_metadata={
                "query": query,
                "search_date": search_date,
                "sources": sources_used,
                "year_from": req.year_from,
                "year_to": req.year_to,
            },
        )
        return GraphPayload(nodes=unique_nodes, edges=edges, stats=stats)

    @app.post("/api/corpus/import", response_model=GraphPayload)
    async def import_corpus_files(
        files: list[UploadFile] = File(...),
        source_hint: str = Form("auto"),
    ) -> GraphPayload:
        all_nodes: list[PaperNode] = []
        total_identified = 0
        total_dups = 0
        sources: list[str] = []

        for f in files:
            raw = await f.read()
            parsed_nodes, file_prisma = import_bibliometric_file(
                raw, f.filename or "upload.csv", source_hint=source_hint
            )
            all_nodes.extend(parsed_nodes)
            total_identified += file_prisma.records_identified
            total_dups += file_prisma.duplicates_removed
            sources.extend(file_prisma.sources)

        unique_nodes, cross_file_dups = deduplicate_papers(all_nodes)
        duplicates_removed = total_dups + cross_file_dups

        doi_set = {n.doi for n in unique_nodes}
        edges: list[GraphEdge] = []
        seen_edges: set[tuple[str, str]] = set()
        for n in unique_nodes:
            for ref in n.reference_dois:
                if ref in doi_set and ref != n.doi and (n.doi, ref) not in seen_edges:
                    seen_edges.add((n.doi, ref))
                    edges.append(GraphEdge(source=n.doi, target=ref, weight=1.0))

        unique_nodes, modularity, density, clusters = compute_network_metrics(
            unique_nodes, edges, directed=True, damping=0.85
        )
        missing_refs = sum(1 for n in unique_nodes if not n.reference_dois)

        prisma = PrismaStats(
            records_identified=total_identified,
            duplicates_removed=duplicates_removed,
            records_screened=len(unique_nodes),
            records_excluded=0,
            records_included=0,
            snowball_added=0,
            missing_references_count=missing_refs,
            sources=sorted(set(sources)),
            search_date=datetime.now(timezone.utc).date().isoformat(),
        )
        stats = GraphStats(
            total_nodes=len(unique_nodes),
            total_edges=len(edges),
            max_depth_reached=0,
            direction="references",
            seeds=[],
            network_mode="direct_citation",
            directed=True,
            modularity=modularity,
            density=density,
            cluster_count=len(clusters),
            clusters=clusters,
            prisma=prisma,
        )
        return GraphPayload(nodes=unique_nodes, edges=edges, stats=stats)

    @app.post("/api/corpus/enrich", response_model=list[PaperNode])
    async def enrich_corpus(nodes: list[PaperNode]) -> list[PaperNode]:
        """Fill missing abstract, keywords, affiliations, and references from OpenAlex/S2/Crossref."""
        async with client_factory() as client:
            resolver = DoiMetadataResolver(
                client,
                openalex_mailto=settings.openalex_mailto,
                s2_api_key=settings.s2_api_key,
                max_concurrency=settings.max_concurrency,
                min_interval=settings.min_request_interval,
                max_refs=settings.max_refs_per_paper,
                max_cites=settings.max_cites_per_paper,
            )
            sem = asyncio.Semaphore(settings.max_concurrency)

            async def _enrich_one(node: PaperNode) -> PaperNode:
                norm = normalize_doi(node.doi)
                if not norm:
                    return node
                needs = (
                    not node.abstract
                    or not node.keywords
                    or not node.reference_dois
                    or not node.affiliations
                )
                if not needs:
                    return node
                async with sem:
                    meta = await resolver.resolve(norm, CrawlDirection.REFERENCES)
                if not meta:
                    return node
                updated = node.model_copy(deep=True)
                if not updated.abstract and meta.abstract:
                    updated.abstract = meta.abstract
                if not updated.keywords and meta.keywords:
                    updated.keywords = meta.keywords
                if not updated.affiliations and meta.affiliations:
                    updated.affiliations = meta.affiliations
                if not updated.reference_dois and meta.reference_dois:
                    updated.reference_dois = meta.reference_dois
                    updated.reference_completeness = "complete"
                if not updated.oa_url and meta.oa_url:
                    updated.oa_url = meta.oa_url
                    updated.is_oa = meta.is_oa
                return updated

            enriched = await asyncio.gather(*(_enrich_one(n) for n in nodes))
            return list(enriched)

    @app.post("/api/network/build", response_model=GraphPayload)
    async def build_bibliometric_network(req: NetworkBuildRequest) -> GraphPayload:
        return build_network(req)

    @app.post("/api/network/sensitivity", response_model=list[SensitivityStepResult])
    async def sensitivity_analysis(req: SensitivityRequest) -> list[SensitivityStepResult]:
        return run_threshold_sensitivity(req)

    @app.post("/api/analytics/descriptive", response_model=DescriptiveStats)
    async def descriptive_analytics(payload: GraphPayload) -> DescriptiveStats:
        return compute_descriptive_stats(payload.nodes, payload.edges)

    @app.post("/api/export/gexf")
    async def export_gexf(payload: GraphPayload) -> Response:
        gexf_bytes = export_gexf_bytes(payload)
        return Response(
            content=gexf_bytes,
            media_type="application/gexf+xml",
            headers={"Content-Disposition": 'attachment; filename="doi-graph.gexf"'},
        )

    @app.post("/api/export/vosviewer")
    async def export_vosviewer(payload: GraphPayload) -> Response:
        vos = export_vosviewer_json(payload)
        raw = json.dumps(vos, ensure_ascii=False, indent=2).encode("utf-8")
        return Response(
            content=raw,
            media_type="application/json",
            headers={"Content-Disposition": 'attachment; filename="doi-graph-vosviewer.json"'},
        )

    @app.get("/api/history", response_model=list[HistorySummary])
    async def list_history(limit: int = 50) -> list[HistorySummary]:
        return history_store.list_history(limit=max(1, min(limit, 200)))

    @app.get("/api/history/{history_id}", response_model=GraphPayload)
    async def get_history_item(history_id: str) -> GraphPayload:
        payload = history_store.get_crawl(history_id)
        if payload is None:
            raise HTTPException(status_code=404, detail="History item not found")
        return payload

    @app.get("/api/history/{history_id}/download")
    async def download_history_gzip(history_id: str) -> Response:
        res = history_store.get_crawl_gzip(history_id)
        if res is None:
            raise HTTPException(status_code=404, detail="History item not found")
        gz_bytes, filename = res
        return Response(
            content=gz_bytes,
            media_type="application/gzip",
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )

    @app.delete("/api/history/{history_id}")
    async def delete_history_item(history_id: str) -> dict[str, Any]:
        deleted = history_store.delete_crawl(history_id)
        if not deleted:
            raise HTTPException(status_code=404, detail="History item not found")
        return {"deleted": True, "id": history_id}

    @app.post("/api/slr/fetch", response_model=SlrFetchResponse)
    async def slr_fetch_endpoint(req: SlrFetchRequest) -> SlrFetchResponse:
        limiter = PoliteRateLimiter(
            max_concurrency=settings.max_concurrency,
            min_interval=settings.min_request_interval,
        )
        try:
            async with client_factory() as client:
                return await run_slr_fetch(req, client, limiter)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    # Serve compiled Vite frontend when bundled (Docker / single-port deployment)
    static_candidates = [
        Path(os.environ["DOI_GRAPH_STATIC_DIR"]) if os.getenv("DOI_GRAPH_STATIC_DIR") else None,
        Path(__file__).resolve().parent.parent / "static",
        Path(__file__).resolve().parent.parent.parent / "frontend" / "dist",
    ]
    static_dir = next((p for p in static_candidates if p and (p / "index.html").is_file()), None)
    if static_dir is not None:
        assets_dir = static_dir / "assets"
        if assets_dir.is_dir():
            app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

        @app.get("/{full_path:path}")
        async def serve_spa(full_path: str) -> Response:
            if full_path.startswith("api/"):
                raise HTTPException(status_code=404, detail="API route not found")
            candidate = (static_dir / full_path).resolve()
            if full_path and candidate.is_file() and candidate.is_relative_to(static_dir.resolve()):
                return FileResponse(str(candidate))
            return FileResponse(str(static_dir / "index.html"))

    return app


app = create_app()
