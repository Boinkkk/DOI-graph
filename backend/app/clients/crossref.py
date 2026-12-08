"""Crossref REST API client for metadata, keywords, affiliations, and search."""

from __future__ import annotations

import re
from typing import Any
from urllib.parse import quote

import httpx

from ..doi_utils import normalize_doi
from ..models import AffiliationInfo, PaperMetadataResult
from .base import PoliteRateLimiter, get_json_with_retry

CROSSREF_BASE = "https://api.crossref.org/works"
_XML_TAG_RE = re.compile(r"<[^>]+>")


def _extract_year(message: dict[str, Any]) -> int | None:
    for field in ("published-print", "published-online", "published", "issued", "created"):
        part = message.get(field) or {}
        date_parts = part.get("date-parts")
        if isinstance(date_parts, list) and date_parts and isinstance(date_parts[0], list) and date_parts[0]:
            yr = date_parts[0][0]
            if isinstance(yr, int):
                return yr
    return None


def _parse_crossref_item(
    msg: dict[str, Any],
    fallback_doi: str | None = None,
    max_refs: int = 120,
) -> PaperMetadataResult | None:
    norm_doi = normalize_doi(msg.get("DOI")) or fallback_doi
    if not norm_doi:
        return None

    titles = msg.get("title") or []
    title = str(titles[0]).strip() if titles else "Untitled Paper"

    authors: list[str] = []
    affiliations: list[AffiliationInfo] = []
    for a in msg.get("author") or []:
        given = (a.get("given") or "").strip()
        family = (a.get("family") or "").strip()
        name = (a.get("name") or "").strip()
        full = f"{given} {family}".strip() if (given or family) else name
        if full:
            authors.append(full)
        for aff in a.get("affiliation") or []:
            inst = (aff.get("name") or "").strip()
            if inst:
                affiliations.append(AffiliationInfo(name=full or None, institution=inst))

    year = _extract_year(msg)
    containers = msg.get("container-title") or []
    journal = str(containers[0]).strip() if containers else None
    citation_count = int(msg.get("is-referenced-by-count") or 0)

    raw_abstract = msg.get("abstract")
    abstract = None
    if isinstance(raw_abstract, str) and raw_abstract.strip():
        abstract = re.sub(r"\s+", " ", _XML_TAG_RE.sub(" ", raw_abstract)).strip() or None

    keywords = [str(s).strip() for s in (msg.get("subject") or []) if str(s).strip()]

    is_oa = False
    oa_url: str | None = None
    for lic in msg.get("license") or []:
        lic_url = str(lic.get("URL") or "").lower()
        if "creativecommons.org" in lic_url or "open" in lic_url:
            is_oa = True
            break
    for link in msg.get("link") or []:
        if link.get("content-type") == "application/pdf" and link.get("URL"):
            oa_url = str(link["URL"])
            break

    ref_dois: list[str] = []
    seen: set[str] = set()
    for ref in msg.get("reference") or []:
        ref_doi = normalize_doi(ref.get("DOI"))
        if ref_doi and ref_doi not in seen:
            seen.add(ref_doi)
            ref_dois.append(ref_doi)
        if len(ref_dois) >= max_refs:
            break

    return PaperMetadataResult(
        doi=norm_doi,
        title=title,
        authors=authors,
        year=year,
        journal=journal,
        citation_count=citation_count,
        is_oa=is_oa,
        oa_url=oa_url if is_oa else None,
        source_api="crossref",
        abstract=abstract,
        keywords=keywords,
        affiliations=affiliations,
        reference_dois=ref_dois,
    )


class CrossrefClient:
    """Async Crossref REST API client."""

    def __init__(
        self,
        client: httpx.AsyncClient,
        limiter: PoliteRateLimiter,
        max_refs: int = 120,
    ) -> None:
        self.client = client
        self.limiter = limiter
        self.max_refs = max_refs

    async def fetch_paper(self, doi: str) -> PaperMetadataResult | None:
        norm_doi = normalize_doi(doi)
        if not norm_doi:
            return None

        url = f"{CROSSREF_BASE}/{quote(norm_doi, safe='')}"
        status, data = await get_json_with_retry(self.client, url, limiter=self.limiter)
        if status != 200 or not isinstance(data, dict):
            return None

        msg = data.get("message")
        if not isinstance(msg, dict):
            return None

        return _parse_crossref_item(msg, fallback_doi=norm_doi, max_refs=self.max_refs)

    async def search_works(
        self,
        query: str,
        *,
        max_results: int = 100,
        year_from: int | None = None,
        year_to: int | None = None,
    ) -> list[PaperMetadataResult]:
        params: dict[str, Any] = {
            "query": query,
            "rows": min(100, max_results),
        }
        filters: list[str] = []
        if year_from is not None:
            filters.append(f"from-pub-date:{year_from}")
        if year_to is not None:
            filters.append(f"until-pub-date:{year_to}")
        if filters:
            params["filter"] = ",".join(filters)

        status, data = await get_json_with_retry(
            self.client, CROSSREF_BASE, limiter=self.limiter, params=params
        )
        if status != 200 or not isinstance(data, dict):
            return []

        items = (data.get("message") or {}).get("items") or []
        results: list[PaperMetadataResult] = []
        for item in items:
            parsed = _parse_crossref_item(item, max_refs=self.max_refs)
            if parsed:
                results.append(parsed)
        return results
