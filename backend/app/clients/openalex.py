"""OpenAlex API client for scholarly metadata, references, citing works, and Boolean search."""

from __future__ import annotations

from typing import Any
from urllib.parse import quote

import httpx

from ..doi_utils import normalize_doi
from ..models import AffiliationInfo, PaperMetadataResult
from .base import PoliteRateLimiter, get_json_with_retry

OPENALEX_BASE = "https://api.openalex.org"


def _extract_openalex_short_id(oa_url: str | None) -> str | None:
    if not oa_url:
        return None
    part = oa_url.rstrip("/").rsplit("/", 1)[-1]
    if part.startswith("W"):
        return part
    return None


def _reconstruct_abstract(inverted_index: dict[str, list[int]] | None) -> str | None:
    """Reconstruct plain abstract text from OpenAlex abstract_inverted_index."""
    if not inverted_index or not isinstance(inverted_index, dict):
        return None
    pos_to_word: dict[int, str] = {}
    max_pos = -1
    for word, positions in inverted_index.items():
        if not isinstance(positions, list):
            continue
        for pos in positions:
            if isinstance(pos, int) and pos >= 0:
                pos_to_word[pos] = word
                if pos > max_pos:
                    max_pos = pos
    if max_pos < 0:
        return None
    words = [pos_to_word[i] for i in range(max_pos + 1) if i in pos_to_word]
    text = " ".join(words).strip()
    return text or None


def _parse_openalex_work(
    work: dict[str, Any], fallback_doi: str | None = None
) -> tuple[PaperMetadataResult | None, list[str]]:
    doi = normalize_doi(work.get("doi")) or fallback_doi
    if not doi:
        return None, []

    title = (work.get("title") or work.get("display_name") or "Untitled Paper").strip()
    authors: list[str] = []
    affiliations: list[AffiliationInfo] = []
    seen_aff: set[tuple[str | None, str | None, str | None]] = set()

    for authorship in work.get("authorships") or []:
        author_obj = authorship.get("author") or {}
        name = author_obj.get("display_name")
        if name:
            authors.append(str(name))
        insts = authorship.get("institutions") or []
        countries = authorship.get("countries") or []
        if insts:
            for inst in insts:
                inst_name = inst.get("display_name")
                country = inst.get("country_code") or (countries[0] if countries else None)
                key = (str(name) if name else None, str(inst_name) if inst_name else None, str(country) if country else None)
                if key not in seen_aff:
                    seen_aff.add(key)
                    affiliations.append(
                        AffiliationInfo(
                            name=key[0],
                            institution=key[1],
                            country=key[2],
                        )
                    )
        elif name and countries:
            key = (str(name), None, str(countries[0]))
            if key not in seen_aff:
                seen_aff.add(key)
                affiliations.append(AffiliationInfo(name=key[0], country=key[2]))

    year = work.get("publication_year")
    if not isinstance(year, int):
        year = None

    journal = None
    primary_loc = work.get("primary_location") or {}
    source = primary_loc.get("source") or {}
    if source.get("display_name"):
        journal = str(source["display_name"])
    elif (work.get("host_venue") or {}).get("display_name"):
        journal = str(work["host_venue"]["display_name"])

    citation_count = int(work.get("cited_by_count") or 0)
    oa_info = work.get("open_access") or {}
    is_oa = bool(oa_info.get("is_oa", False))
    oa_url = oa_info.get("oa_url")
    if not oa_url:
        best_oa = work.get("best_oa_location") or {}
        oa_url = best_oa.get("pdf_url") or best_oa.get("landing_page_url")

    abstract = _reconstruct_abstract(work.get("abstract_inverted_index"))

    keywords: list[str] = []
    seen_kw: set[str] = set()
    for kw in work.get("keywords") or []:
        val = kw.get("display_name") or kw.get("keyword")
        if val:
            s = str(val).strip()
            if s and s.lower() not in seen_kw:
                seen_kw.add(s.lower())
                keywords.append(s)
    if not keywords:
        for concept in work.get("concepts") or []:
            score = concept.get("score")
            val = concept.get("display_name")
            if val and (score is None or float(score) >= 0.3):
                s = str(val).strip()
                if s and s.lower() not in seen_kw:
                    seen_kw.add(s.lower())
                    keywords.append(s)
            if len(keywords) >= 10:
                break

    ref_oa_ids: list[str] = []
    for ref_url in work.get("referenced_works") or []:
        short_id = _extract_openalex_short_id(ref_url)
        if short_id:
            ref_oa_ids.append(short_id)

    oa_id = _extract_openalex_short_id(work.get("id"))

    meta = PaperMetadataResult(
        doi=doi,
        title=title,
        authors=authors,
        year=year,
        journal=journal,
        citation_count=citation_count,
        is_oa=is_oa,
        oa_url=oa_url,
        source_api="openalex",
        abstract=abstract,
        keywords=keywords,
        affiliations=affiliations,
        extra={"openalex_id": oa_id} if oa_id else {},
    )
    return meta, ref_oa_ids


class OpenAlexClient:
    """Async OpenAlex client with batched reference resolution and Boolean search."""

    def __init__(
        self,
        client: httpx.AsyncClient,
        limiter: PoliteRateLimiter,
        mailto: str | None = None,
        max_refs: int = 120,
        max_cites: int = 120,
    ) -> None:
        self.client = client
        self.limiter = limiter
        self.mailto = mailto
        self.max_refs = max_refs
        self.max_cites = max_cites

    def _base_params(self) -> dict[str, Any]:
        return {"mailto": self.mailto} if self.mailto else {}

    async def fetch_paper(
        self,
        doi: str,
        *,
        include_references: bool = True,
        include_citations: bool = True,
    ) -> PaperMetadataResult | None:
        norm_doi = normalize_doi(doi)
        if not norm_doi:
            return None

        encoded_doi = quote(f"https://doi.org/{norm_doi}", safe=":/")
        url = f"{OPENALEX_BASE}/works/{encoded_doi}"
        status, data = await get_json_with_retry(
            self.client, url, limiter=self.limiter, params=self._base_params()
        )
        if status != 200 or not isinstance(data, dict):
            return None

        meta, ref_oa_ids = _parse_openalex_work(data, fallback_doi=norm_doi)
        if not meta:
            return None

        if include_references and ref_oa_ids:
            meta.reference_dois = await self._resolve_oa_ids_to_dois(
                ref_oa_ids[: self.max_refs]
            )

        oa_id = meta.extra.get("openalex_id")
        if include_citations and oa_id and meta.citation_count > 0:
            meta.citation_dois = await self._fetch_citing_dois(oa_id, self.max_cites)

        return meta

    async def search_works(
        self,
        query: str,
        *,
        max_results: int = 100,
        year_from: int | None = None,
        year_to: int | None = None,
    ) -> list[PaperMetadataResult]:
        """Search OpenAlex works using a Boolean query string and optional year bounds."""
        results: list[PaperMetadataResult] = []
        ref_map: dict[str, list[str]] = {}
        all_ref_ids: list[str] = []
        seen_ref_ids: set[str] = set()

        filters: list[str] = ["has_doi:true"]
        if year_from is not None and year_to is not None:
            filters.append(f"publication_year:{year_from}-{year_to}")
        elif year_from is not None:
            filters.append(f"from_publication_date:{year_from}-01-01")
        elif year_to is not None:
            filters.append(f"to_publication_date:{year_to}-12-31")

        per_page = min(100, max_results)
        page = 1
        while len(results) < max_results:
            params: dict[str, Any] = {
                **self._base_params(),
                "search": query,
                "filter": ",".join(filters),
                "per-page": min(per_page, max_results - len(results)),
                "page": page,
            }
            status, data = await get_json_with_retry(
                self.client, f"{OPENALEX_BASE}/works", limiter=self.limiter, params=params
            )
            if status != 200 or not isinstance(data, dict):
                break
            works = data.get("results") or []
            if not works:
                break

            for work in works:
                meta, ref_oa_ids = _parse_openalex_work(work)
                if not meta:
                    continue
                limited_refs = ref_oa_ids[: self.max_refs]
                ref_map[meta.doi] = limited_refs
                for rid in limited_refs:
                    if rid not in seen_ref_ids:
                        seen_ref_ids.add(rid)
                        all_ref_ids.append(rid)
                results.append(meta)
                if len(results) >= max_results:
                    break

            if len(works) < per_page:
                break
            page += 1

        if all_ref_ids:
            oa_to_doi = await self._resolve_oa_id_map(all_ref_ids[:1500])
            for meta in results:
                meta.reference_dois = [
                    oa_to_doi[rid] for rid in ref_map.get(meta.doi, []) if rid in oa_to_doi
                ]

        return results

    async def _resolve_oa_id_map(self, oa_ids: list[str]) -> dict[str, str]:
        """Batch resolve OpenAlex W-IDs to {W_id: normalized_doi}."""
        mapping: dict[str, str] = {}
        chunk_size = 50
        for i in range(0, len(oa_ids), chunk_size):
            chunk = oa_ids[i : i + chunk_size]
            filter_val = "|".join(chunk)
            params = {
                **self._base_params(),
                "filter": f"openalex:{filter_val}",
                "select": "id,doi",
                "per-page": len(chunk),
            }
            status, data = await get_json_with_retry(
                self.client, f"{OPENALEX_BASE}/works", limiter=self.limiter, params=params
            )
            if status != 200 or not isinstance(data, dict):
                continue
            for work in data.get("results") or []:
                short_id = _extract_openalex_short_id(work.get("id"))
                doi = normalize_doi(work.get("doi"))
                if short_id and doi:
                    mapping[short_id] = doi
        return mapping

    async def _resolve_oa_ids_to_dois(self, oa_ids: list[str]) -> list[str]:
        """Batch resolve OpenAlex W-IDs to normalized DOIs (chunks of 50)."""
        mapping = await self._resolve_oa_id_map(oa_ids)
        seen: set[str] = set()
        resolved: list[str] = []
        for oid in oa_ids:
            doi = mapping.get(oid)
            if doi and doi not in seen:
                seen.add(doi)
                resolved.append(doi)
        return resolved

    async def _fetch_citing_dois(self, oa_id: str, limit: int) -> list[str]:
        """Fetch DOIs of papers that cite the given OpenAlex work ID."""
        per_page = min(limit, 200)
        params = {
            **self._base_params(),
            "filter": f"cites:{oa_id}",
            "select": "id,doi",
            "per-page": per_page,
            "sort": "cited_by_count:desc",
        }
        status, data = await get_json_with_retry(
            self.client, f"{OPENALEX_BASE}/works", limiter=self.limiter, params=params
        )
        if status != 200 or not isinstance(data, dict):
            return []

        citing: list[str] = []
        seen: set[str] = set()
        for work in data.get("results") or []:
            doi = normalize_doi(work.get("doi"))
            if doi and doi not in seen:
                seen.add(doi)
                citing.append(doi)
            if len(citing) >= limit:
                break
        return citing
