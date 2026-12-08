"""DOI normalization, title normalization, seed parsing, and dual-layer deduplication."""

from __future__ import annotations

import re
import unicodedata
from typing import TYPE_CHECKING
from urllib.parse import unquote

if TYPE_CHECKING:
    from .models import PaperNode

_DOI_URL_RE = re.compile(r"^https?://(?:dx\.)?doi\.org/", re.IGNORECASE)
_DOI_PREFIX_RE = re.compile(r"^doi:\s*", re.IGNORECASE)
_DOI_VALID_RE = re.compile(r"^10\.\d{4,9}/[^\s]+$")
_SPLIT_RE = re.compile(r"[\s,;]+")
_NON_ALNUM_RE = re.compile(r"[^\w\s]+", re.UNICODE)
_MULTI_SPACE_RE = re.compile(r"\s+")
_EMBEDDED_DOI_RE = re.compile(r"(10\.\d{4,9}/[^\s,;\"'<>]+)", re.IGNORECASE)


def normalize_doi(raw: str | None) -> str | None:
    """Normalize a DOI or DOI URL to lowercase canonical form without prefix.

    Returns None if the input cannot be normalized to a valid DOI.
    """
    if not raw or not isinstance(raw, str):
        return None

    value = raw.strip()
    if not value:
        return None

    is_url = bool(_DOI_URL_RE.match(value))
    value = _DOI_URL_RE.sub("", value)
    value = _DOI_PREFIX_RE.sub("", value)

    if is_url:
        value = value.split("?", 1)[0].split("#", 1)[0]
        value = unquote(value)

    value = value.strip().strip("\"'<>[]")
    value = value.rstrip(".,;")
    value = value.lower()

    if not _DOI_VALID_RE.match(value):
        return None
    return value


def extract_doi_from_text(text: str | None) -> str | None:
    """Extract and normalize the first DOI embedded in a reference string."""
    if not text:
        return None
    m = _EMBEDDED_DOI_RE.search(text)
    if not m:
        return None
    return normalize_doi(m.group(1))


def doi_to_url(doi: str) -> str:
    """Return canonical https://doi.org/ URL for a normalized DOI."""
    norm = normalize_doi(doi) or doi.strip().lower()
    return f"https://doi.org/{norm}"


def parse_seed_dois(raw: str | list[str]) -> list[str]:
    """Parse one or more DOIs/URLs into a deduplicated ordered list of normalized DOIs."""
    if isinstance(raw, str):
        tokens = _SPLIT_RE.split(raw.strip())
    else:
        tokens = []
        for item in raw:
            tokens.extend(_SPLIT_RE.split(str(item).strip()))

    seen: set[str] = set()
    result: list[str] = []
    for token in tokens:
        if not token:
            continue
        norm = normalize_doi(token)
        if norm and norm not in seen:
            seen.add(norm)
            result.append(norm)
    return result


def normalize_title(title: str | None) -> str:
    """Normalize a paper title (lowercase, accent-folded, punctuation stripped) for deduplication."""
    if not title:
        return ""
    text = unicodedata.normalize("NFKD", title)
    text = "".join(ch for ch in text if not unicodedata.combining(ch))
    text = text.lower()
    text = _NON_ALNUM_RE.sub(" ", text)
    text = _MULTI_SPACE_RE.sub(" ", text).strip()
    return text


def deduplicate_papers(papers: list["PaperNode"]) -> tuple[list["PaperNode"], int]:
    """Deduplicate papers by normalized DOI first, then normalized title.

    Merges missing metadata (abstract, keywords, references, affiliations) from duplicates
    into the retained record and returns (unique_papers, duplicates_removed_count).
    """
    by_doi: dict[str, PaperNode] = {}
    by_title: dict[str, str] = {}
    ordered_keys: list[str] = []
    duplicates_removed = 0

    for p in papers:
        norm_d = normalize_doi(p.doi)
        norm_t = normalize_title(p.title)
        key = norm_d or f"title:{norm_t}" if norm_t else p.doi

        existing_key: str | None = None
        if norm_d and norm_d in by_doi:
            existing_key = norm_d
        elif norm_t and norm_t in by_title and norm_t != "untitled paper":
            existing_key = by_title[norm_t]

        if existing_key is not None:
            duplicates_removed += 1
            target = by_doi[existing_key]
            # Enrich missing fields
            if not target.abstract and p.abstract:
                target.abstract = p.abstract
            if not target.keywords and p.keywords:
                target.keywords = list(p.keywords)
            if not target.affiliations and p.affiliations:
                target.affiliations = list(p.affiliations)
            if not target.authors and p.authors:
                target.authors = list(p.authors)
            if target.year is None and p.year is not None:
                target.year = p.year
            if not target.journal and p.journal:
                target.journal = p.journal
            if len(p.reference_dois) > len(target.reference_dois):
                merged_refs = list(dict.fromkeys([*target.reference_dois, *p.reference_dois]))
                target.reference_dois = merged_refs
                target.reference_completeness = "complete" if merged_refs else target.reference_completeness
            continue

        cloned = p.model_copy(deep=True)
        if norm_d:
            cloned.doi = norm_d
        by_doi[key] = cloned
        if norm_t and norm_t != "untitled paper":
            by_title[norm_t] = key
        ordered_keys.append(key)

    return [by_doi[k] for k in ordered_keys], duplicates_removed
