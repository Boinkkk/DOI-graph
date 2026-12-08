"""Async SLR multi-database fetcher adapted from network_paper_graph (Scopus, WoS, ScienceDirect, OpenAlex, S2)."""

from __future__ import annotations

import csv
import datetime as dt
import io
import os
import re
from typing import Any

import httpx
from pydantic import BaseModel, Field

from .clients.base import PoliteRateLimiter, get_json_with_retry
from .clients.openalex import OpenAlexClient, _reconstruct_abstract
from .doi_utils import normalize_doi, normalize_title
from .models import PaperNode

SCOPUS_URL = "https://api.elsevier.com/content/search/scopus"
WOS_URL = "https://api.clarivate.com/apis/wos-starter/v1/documents"
SD_URL = "https://api.elsevier.com/content/search/sciencedirect"
OPENALEX_URL = "https://api.openalex.org/works"
S2_BATCH_URL = "https://api.semanticscholar.org/graph/v1/paper/batch"

DEFAULT_SCOPUS_QUERY = (
    'TITLE-ABS-KEY(("Sentinel-2" OR "multispectral imagery" OR "optical satellite data" '
    'OR "agricultural fields") '
    'AND ("cloud removal" OR "cloud reconstruction" OR "gap-filling" '
    'OR "deep learning" OR "CNN" OR "GAN" OR "Transformer") '
    'AND ("traditional methods" OR "cloud masking" OR "without cloud removal" '
    'OR "statistical methods") '
    'AND ("classification accuracy" OR "Overall Accuracy" OR "OA" OR "F1-Score" '
    'OR "Kappa coefficient" OR "performance improvement") '
    'AND ("agricultural land cover classification" OR "crop type mapping" '
    'OR "precision agriculture" OR "remote sensing")) '
    "AND (DOCTYPE(ar) OR DOCTYPE(cp)) AND LANGUAGE(english)"
)

DEFAULT_WOS_QUERY = (
    'TS=("Sentinel-2" OR "multispectral imagery" OR "optical satellite data" '
    'OR "agricultural fields") '
    'AND TS=("cloud removal" OR "cloud reconstruction" OR "gap-filling" '
    'OR "deep learning" OR "CNN" OR "GAN" OR "Transformer") '
    'AND TS=("traditional methods" OR "cloud masking" OR "without cloud removal" '
    'OR "statistical methods") '
    'AND TS=("classification accuracy" OR "Overall Accuracy" OR "OA" OR "F1-Score" '
    'OR "Kappa coefficient" OR "performance improvement") '
    'AND TS=("agricultural land cover classification" OR "crop type mapping" '
    'OR "precision agriculture" OR "remote sensing")'
)

DEFAULT_OPENALEX_QUERY = (
    '("Sentinel-2" OR "multispectral imagery") AND ("cloud removal" OR "deep learning") '
    'AND ("crop type mapping" OR "agricultural land cover classification")'
)


class ScienceDirectQuery(BaseModel):
    title: str
    qs: str


class SlrFetchRequest(BaseModel):
    sources: list[str] = Field(default_factory=lambda: ["openalex"])
    year_start: int = Field(default=2016, ge=1900, le=2100)
    year_end: int = Field(default=2026, ge=1900, le=2100)
    max_per_source: int = Field(default=100, ge=1, le=2000)
    email: str | None = None
    scopus_api_key: str | None = None
    scopus_insttoken: str | None = None
    wos_api_key: str | None = None
    scopus_query: str = DEFAULT_SCOPUS_QUERY
    wos_query: str = DEFAULT_WOS_QUERY
    sciencedirect_queries: list[ScienceDirectQuery] = Field(default_factory=list)
    openalex_query: str = DEFAULT_OPENALEX_QUERY
    enrich_abstracts: bool = True


class SlrRecord(BaseModel):
    source: str
    title: str
    abstract: str = ""
    abstract_source: str = ""
    authors: str = ""
    year: str = ""
    journal: str = ""
    doi: str = ""
    issn: str = ""
    eissn: str = ""
    doc_type: str = ""
    keywords: str = ""
    source_id: str = ""


class SlrSearchLogRow(BaseModel):
    database: str
    date: str
    query: str
    year_range: str
    total_results: int
    per_year: dict[str, int] = Field(default_factory=dict)
    notes: str = ""


class SlrFetchResponse(BaseModel):
    records: list[SlrRecord]
    search_log: list[SlrSearchLogRow]
    total_identified: int
    duplicates_removed: int
    missing_abstracts: int
    ris_text: str
    csv_text: str
    missing_csv_text: str
    corpus_nodes: list[PaperNode]


def _deduplicate_slr_records(records: list[SlrRecord]) -> tuple[list[SlrRecord], int]:
    merged: list[SlrRecord] = []
    by_key: dict[tuple[str, str], SlrRecord] = {}
    dups = 0

    for r in records:
        key: tuple[str, str] | None = None
        if r.doi:
            key = ("doi", r.doi)
        else:
            nt = normalize_title(r.title)
            if nt:
                key = ("title", nt)

        if key is None:
            merged.append(r)
            continue

        if key in by_key:
            dups += 1
            base = by_key[key]
            srcs = {s.strip() for s in base.source.split(";") if s.strip()} | {r.source}
            base.source = "; ".join(sorted(srcs))
            for field in (
                "abstract",
                "abstract_source",
                "authors",
                "journal",
                "issn",
                "eissn",
                "keywords",
                "doi",
                "year",
                "doc_type",
            ):
                if not getattr(base, field) and getattr(r, field):
                    setattr(base, field, getattr(r, field))
            if r.authors.count(";") > base.authors.count(";"):
                base.authors = r.authors
        else:
            cloned = r.model_copy()
            by_key[key] = cloned
            merged.append(cloned)

    return merged, dups


def _records_to_csv(records: list[SlrRecord], fields: list[str]) -> str:
    buf = io.StringIO()
    writer = csv.DictWriter(buf, fieldnames=fields, extrasaction="ignore")
    writer.writeheader()
    for r in records:
        writer.writerow(r.model_dump())
    return buf.getvalue()


def _records_to_ris(records: list[SlrRecord]) -> str:
    lines: list[str] = []
    for r in records:
        ty = "CONF" if re.search(r"conference|proceeding", r.doc_type, re.I) else "JOUR"
        lines.append(f"TY  - {ty}")
        lines.append(f"TI  - {r.title}")
        for a in [a.strip() for a in r.authors.split(";") if a.strip()]:
            lines.append(f"AU  - {a}")
        if r.year:
            lines.append(f"PY  - {r.year}")
        if r.journal:
            lines.append(f"T2  - {r.journal}")
        if r.abstract:
            lines.append(f"AB  - {' '.join(r.abstract.split())}")
        for k in [k.strip() for k in r.keywords.split(";") if k.strip()]:
            lines.append(f"KW  - {k}")
        if r.doi:
            lines.append(f"DO  - {r.doi}")
        sn = r.issn or r.eissn
        if sn:
            lines.append(f"SN  - {sn}")
        lines.append(f"DB  - {r.source}")
        if r.source_id:
            lines.append(f"AN  - {r.source_id}")
        lines.append("ER  - ")
        lines.append("")
    return "\n".join(lines)


async def _fetch_scopus(
    client: httpx.AsyncClient,
    limiter: PoliteRateLimiter,
    api_key: str,
    insttoken: str | None,
    query: str,
    years: range,
    max_items: int,
) -> tuple[list[SlrRecord], dict[str, int]]:
    headers = {"X-ELS-APIKey": api_key, "Accept": "application/json"}
    if insttoken:
        headers["X-ELS-Insttoken"] = insttoken
    records: list[SlrRecord] = []
    per_year: dict[str, int] = {}
    count = 25

    for y in years:
        if len(records) >= max_items:
            break
        q = f"{query} AND PUBYEAR = {y}"
        start, total = 0, None
        while len(records) < max_items:
            status, data = await get_json_with_retry(
                client,
                SCOPUS_URL,
                limiter=limiter,
                headers=headers,
                params={"query": q, "start": start, "count": count, "view": "STANDARD"},
            )
            if status != 200 or not isinstance(data, dict):
                if status in (401, 403):
                    raise ValueError("SCOPUS_API_KEY tidak valid atau belum memiliki akses data.")
                break
            sr = data.get("search-results") or {}
            if total is None:
                total = int(sr.get("opensearch:totalResults", 0) or 0)
                per_year[str(y)] = total
            entries = [e for e in (sr.get("entry") or []) if "error" not in e]
            for e in entries:
                desc = e.get("dc:description") or ""
                kw = (e.get("authkeywords") or "").replace(" | ", "; ")
                records.append(
                    SlrRecord(
                        source="Scopus",
                        title=e.get("dc:title") or "",
                        abstract=desc,
                        abstract_source="Scopus" if desc else "",
                        authors=e.get("dc:creator") or "",
                        year=(e.get("prism:coverDate") or "")[:4],
                        journal=e.get("prism:publicationName") or "",
                        doi=normalize_doi(e.get("prism:doi")) or "",
                        issn=e.get("prism:issn") or "",
                        eissn=e.get("prism:eIssn") or "",
                        doc_type=e.get("subtypeDescription") or "",
                        keywords=kw,
                        source_id=e.get("eid") or "",
                    )
                )
                if len(records) >= max_items:
                    break
            start += count
            if not entries or start >= min(total or 0, 5000):
                break
    return records, per_year


async def _fetch_wos(
    client: httpx.AsyncClient,
    limiter: PoliteRateLimiter,
    api_key: str,
    query: str,
    years: range,
    max_items: int,
) -> tuple[list[SlrRecord], dict[str, int]]:
    headers = {"X-ApiKey": api_key}
    records: list[SlrRecord] = []
    per_year: dict[str, int] = {}
    limit = 50

    for y in years:
        if len(records) >= max_items:
            break
        q = f"({query}) AND PY={y}"
        page, total = 1, None
        while len(records) < max_items:
            status, data = await get_json_with_retry(
                client,
                WOS_URL,
                limiter=limiter,
                headers=headers,
                params={"db": "WOS", "q": q, "limit": limit, "page": page},
            )
            if status != 200 or not isinstance(data, dict):
                if status in (401, 403):
                    raise ValueError("WOS_API_KEY tidak valid atau kuota habis.")
                break
            meta = data.get("metadata") or {}
            if total is None:
                total = int(meta.get("total", 0) or 0)
                per_year[str(y)] = total
            hits = data.get("hits") or []
            for h in hits:
                names = (h.get("names") or {}).get("authors") or []
                src = h.get("source") or {}
                ids = h.get("identifiers") or {}
                kw = (h.get("keywords") or {}).get("authorKeywords") or []
                records.append(
                    SlrRecord(
                        source="WoS",
                        title=h.get("title") or "",
                        authors="; ".join(
                            a.get("wosStandard") or a.get("displayName", "") for a in names
                        ),
                        year=str(src.get("publishYear") or ""),
                        journal=src.get("sourceTitle") or "",
                        doi=normalize_doi(ids.get("doi")) or "",
                        issn=ids.get("issn") or "",
                        eissn=ids.get("eissn") or "",
                        doc_type="; ".join(h.get("types") or []),
                        keywords="; ".join(kw),
                        source_id=h.get("uid") or "",
                    )
                )
                if len(records) >= max_items:
                    break
            if not hits or page * limit >= (total or 0):
                break
            page += 1
    return records, per_year


async def _fetch_sciencedirect(
    client: httpx.AsyncClient,
    limiter: PoliteRateLimiter,
    api_key: str,
    insttoken: str | None,
    queries: list[ScienceDirectQuery],
    years: range,
    max_items: int,
) -> tuple[list[SlrRecord], dict[str, int]]:
    headers = {
        "X-ELS-APIKey": api_key,
        "Accept": "application/json",
        "Content-Type": "application/json",
    }
    if insttoken:
        headers["X-ELS-Insttoken"] = insttoken
    records: list[SlrRecord] = []
    per_year: dict[str, int] = {}
    show = 100

    for y in years:
        if len(records) >= max_items:
            break
        per_year[str(y)] = 0
        for q in queries:
            offset, total = 0, None
            while len(records) < max_items:
                body = {"title": q.title, "qs": q.qs, "date": str(y), "display": {"offset": offset, "show": show, "sortBy": "date"}}
                async with limiter:
                    resp = await client.put(SD_URL, headers=headers, json=body)
                if resp.status_code != 200:
                    if resp.status_code in (401, 403):
                        raise ValueError("SCOPUS_API_KEY tidak memiliki akses ScienceDirect API.")
                    break
                data = resp.json()
                if total is None:
                    total = int(data.get("resultsFound", 0) or 0)
                    per_year[str(y)] += total
                res = data.get("results") or []
                for x in res:
                    auths = x.get("authors") or []
                    records.append(
                        SlrRecord(
                            source="ScienceDirect",
                            title=x.get("title") or "",
                            authors="; ".join(a.get("name", "") for a in auths if isinstance(a, dict)),
                            year=(x.get("publicationDate") or "")[:4],
                            journal=x.get("sourceTitle") or "",
                            doi=normalize_doi(x.get("doi")) or "",
                            doc_type="Article",
                            source_id=x.get("pii") or "",
                        )
                    )
                    if len(records) >= max_items:
                        break
                offset += show
                if not res or offset >= min(total or 0, 6000):
                    break
    return records, per_year


async def _enrich_abstracts_open(
    client: httpx.AsyncClient,
    limiter: PoliteRateLimiter,
    records: list[SlrRecord],
    email: str | None,
) -> None:
    todo = [r for r in records if not r.abstract and r.doi]
    for i in range(0, len(todo), 50):
        batch = todo[i : i + 50]
        dois = "|".join(r.doi for r in batch)
        params: dict[str, Any] = {
            "filter": f"doi:{dois}",
            "per-page": 50,
            "select": "doi,abstract_inverted_index",
        }
        if email:
            params["mailto"] = email
        status, data = await get_json_with_retry(
            client, OPENALEX_URL, limiter=limiter, params=params
        )
        if status == 200 and isinstance(data, dict):
            amap: dict[str, str] = {}
            for w in data.get("results") or []:
                nd = normalize_doi(w.get("doi"))
                ab = _reconstruct_abstract(w.get("abstract_inverted_index"))
                if nd and ab:
                    amap[nd] = ab
            for r in batch:
                if r.doi in amap:
                    r.abstract = amap[r.doi]
                    r.abstract_source = "OpenAlex"

    still_todo = [r for r in records if not r.abstract and r.doi]
    for i in range(0, len(still_todo), 100):
        batch = still_todo[i : i + 100]
        try:
            async with limiter:
                resp = await client.post(
                    S2_BATCH_URL,
                    params={"fields": "externalIds,abstract"},
                    json={"ids": [f"DOI:{r.doi}" for r in batch]},
                )
            if resp.status_code == 200:
                data = resp.json()
                if isinstance(data, list):
                    for r, paper in zip(batch, data):
                        if isinstance(paper, dict) and paper.get("abstract"):
                            r.abstract = str(paper["abstract"]).strip()
                            r.abstract_source = "Semantic Scholar"
        except Exception:
            break


async def run_slr_fetch(
    req: SlrFetchRequest,
    client: httpx.AsyncClient,
    limiter: PoliteRateLimiter,
) -> SlrFetchResponse:
    """Execute multi-database SLR retrieval, deduplication, enrichment, and export generation."""
    today = dt.date.today().isoformat()
    years = range(req.year_start, req.year_end + 1)
    year_range_str = f"{req.year_start}-{req.year_end}"

    scopus_key = (req.scopus_api_key or os.getenv("SCOPUS_API_KEY", "")).strip()
    wos_key = (req.wos_api_key or os.getenv("WOS_API_KEY", "")).strip()
    insttoken = (req.scopus_insttoken or os.getenv("SCOPUS_INSTTOKEN", "")).strip() or None

    all_records: list[SlrRecord] = []
    search_log: list[SlrSearchLogRow] = []

    for src in req.sources:
        s_low = src.lower().strip()
        if s_low == "openalex":
            oa_client = OpenAlexClient(client, limiter, mailto=req.email)
            works = await oa_client.search_works(
                req.openalex_query,
                max_results=req.max_per_source,
                year_from=req.year_start,
                year_to=req.year_end,
            )
            per_year: dict[str, int] = {}
            for w in works:
                yr_str = str(w.year) if w.year else ""
                if yr_str:
                    per_year[yr_str] = per_year.get(yr_str, 0) + 1
                all_records.append(
                    SlrRecord(
                        source="OpenAlex",
                        title=w.title,
                        abstract=w.abstract or "",
                        abstract_source="OpenAlex" if w.abstract else "",
                        authors="; ".join(w.authors),
                        year=yr_str,
                        journal=w.journal or "",
                        doi=w.doi,
                        doc_type="Article",
                        keywords="; ".join(w.keywords),
                        source_id=str(w.extra.get("openalex_id") or ""),
                    )
                )
            search_log.append(
                SlrSearchLogRow(
                    database="OpenAlex",
                    date=today,
                    query=req.openalex_query,
                    year_range=year_range_str,
                    total_results=len(works),
                    per_year=dict(sorted(per_year.items())),
                )
            )
        elif s_low == "scopus":
            if not scopus_key:
                raise ValueError("SCOPUS_API_KEY belum diisi untuk sumber Scopus.")
            recs, per_year = await _fetch_scopus(
                client, limiter, scopus_key, insttoken, req.scopus_query, years, req.max_per_source
            )
            all_records.extend(recs)
            search_log.append(
                SlrSearchLogRow(
                    database="Scopus",
                    date=today,
                    query=req.scopus_query,
                    year_range=year_range_str,
                    total_results=sum(per_year.values()) or len(recs),
                    per_year=per_year,
                )
            )
        elif s_low == "wos":
            if not wos_key:
                raise ValueError("WOS_API_KEY belum diisi untuk sumber Web of Science.")
            recs, per_year = await _fetch_wos(
                client, limiter, wos_key, req.wos_query, years, req.max_per_source
            )
            all_records.extend(recs)
            search_log.append(
                SlrSearchLogRow(
                    database="WoS",
                    date=today,
                    query=req.wos_query,
                    year_range=year_range_str,
                    total_results=sum(per_year.values()) or len(recs),
                    per_year=per_year,
                )
            )
        elif s_low == "sciencedirect":
            if not scopus_key:
                raise ValueError("SCOPUS_API_KEY (Elsevier) belum diisi untuk ScienceDirect.")
            sd_queries = req.sciencedirect_queries or [
                ScienceDirectQuery(
                    title='"Sentinel-2" OR "crop type mapping" OR "agricultural land cover classification"',
                    qs='("cloud removal" OR "deep learning") AND ("Overall Accuracy" OR "F1-Score")',
                )
            ]
            recs, per_year = await _fetch_sciencedirect(
                client, limiter, scopus_key, insttoken, sd_queries, years, req.max_per_source
            )
            all_records.extend(recs)
            search_log.append(
                SlrSearchLogRow(
                    database="ScienceDirect",
                    date=today,
                    query=str([q.model_dump() for q in sd_queries]),
                    year_range=year_range_str,
                    total_results=sum(per_year.values()) or len(recs),
                    per_year=per_year,
                    notes="Proksi field title + qs (maks 250 char)",
                )
            )

    deduped, dups = _deduplicate_slr_records(all_records)
    if req.enrich_abstracts and deduped:
        await _enrich_abstracts_open(client, limiter, deduped, req.email)

    missing_abs_rows = [r for r in deduped if not r.abstract]
    search_log.append(
        SlrSearchLogRow(
            database="Gabungan",
            date=today,
            query="",
            year_range=year_range_str,
            total_results=len(deduped),
            notes=f"{dups} duplikat dihapus; {len(missing_abs_rows)} tanpa abstrak",
        )
    )

    fields = [
        "source",
        "title",
        "abstract",
        "abstract_source",
        "authors",
        "year",
        "journal",
        "doi",
        "issn",
        "eissn",
        "doc_type",
        "keywords",
        "source_id",
    ]
    csv_text = _records_to_csv(deduped, fields)
    missing_csv_text = _records_to_csv(
        missing_abs_rows, ["source", "title", "year", "journal", "doi"]
    )
    ris_text = _records_to_ris(deduped)

    corpus_nodes: list[PaperNode] = []
    for idx, r in enumerate(deduped):
        doi_val = r.doi or f"nodoi:{normalize_title(r.title)[:80] or idx}"
        yr_val = int(r.year) if r.year.isdigit() else None
        corpus_nodes.append(
            PaperNode(
                doi=doi_val,
                title=r.title or "Untitled Paper",
                authors=[a.strip() for a in r.authors.split(";") if a.strip()],
                year=yr_val,
                journal=r.journal or None,
                abstract=r.abstract or None,
                keywords=[k.strip() for k in r.keywords.split(";") if k.strip()],
                source_api=r.source.lower(),
                discovery_source="query",
                screening_status="unscreened",
            )
        )

    return SlrFetchResponse(
        records=deduped,
        search_log=search_log,
        total_identified=len(all_records),
        duplicates_removed=dups,
        missing_abstracts=len(missing_abs_rows),
        ris_text=ris_text,
        csv_text=csv_text,
        missing_csv_text=missing_csv_text,
        corpus_nodes=corpus_nodes,
    )
