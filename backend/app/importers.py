"""Bibliometric file importers for Scopus, Web of Science, Lens.org, RIS, and BibTeX."""

from __future__ import annotations

import csv
import io
import json
import re
from typing import Any

from .doi_utils import (
    deduplicate_papers,
    extract_doi_from_text,
    normalize_doi,
    normalize_title,
)
from .models import AffiliationInfo, PaperNode, PrismaStats

_BIB_ENTRY_RE = re.compile(r"@\w+\s*\{[^,]+,(.*?)\n\}", re.DOTALL | re.IGNORECASE)
_BIB_FIELD_RE = re.compile(r"(\w+)\s*=\s*(?:\{((?:[^{}]|\{[^{}]*\})*)\}|\"([^\"]*)\"|(\d+))", re.DOTALL)
_COUNTRY_TAIL_RE = re.compile(r",\s*([A-Za-z\s.-]{2,40})$")


def _decode_bytes(raw: bytes) -> str:
    for enc in ("utf-8-sig", "utf-8", "latin-1"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    return raw.decode("utf-8", errors="replace")


def _parse_int(val: Any) -> int | None:
    if val is None:
        return None
    s = str(val).strip()
    if not s:
        return None
    m = re.search(r"\d{4}", s) if len(s) >= 4 else re.search(r"\d+", s)
    if not m:
        return None
    try:
        return int(m.group(0))
    except ValueError:
        return None


def _parse_refs_list(raw_refs: str | None) -> list[str]:
    if not raw_refs:
        return []
    parts = [p.strip() for p in re.split(r"[;\n]+", raw_refs) if p.strip()]
    refs: list[str] = []
    seen: set[str] = set()
    for part in parts:
        doi = extract_doi_from_text(part)
        if doi:
            key = doi
        else:
            norm_t = normalize_title(part[:140])
            if len(norm_t) < 8:
                continue
            key = f"ref:{norm_t}"
        if key not in seen:
            seen.add(key)
            refs.append(key)
    return refs


def _parse_affiliations_str(raw_aff: str | None) -> list[AffiliationInfo]:
    if not raw_aff:
        return []
    items = [p.strip() for p in re.split(r"[;\n]+", raw_aff) if p.strip()]
    out: list[AffiliationInfo] = []
    for item in items[:25]:
        # Strip WoS "[Author Name]" prefix if present
        cleaned = re.sub(r"^\[[^\]]+\]\s*", "", item).strip()
        country = None
        m = _COUNTRY_TAIL_RE.search(cleaned)
        if m:
            country = m.group(1).strip().rstrip(".")
        inst = cleaned.split(",")[0].strip() if cleaned else None
        if inst or country:
            out.append(AffiliationInfo(institution=inst, country=country))
    return out


def _split_authors(raw: str | None) -> list[str]:
    if not raw:
        return []
    if ";" in raw:
        return [a.strip() for a in raw.split(";") if a.strip()]
    if " and " in raw:
        return [a.strip() for a in raw.split(" and ") if a.strip()]
    # Scopus often separates authors by ", " when formatted as "Smith J., Doe A."
    if ".," in raw:
        return [f"{a.strip()}." if not a.strip().endswith(".") else a.strip() for a in raw.split(".,") if a.strip()]
    return [a.strip() for a in raw.split(",") if a.strip()]


def _split_keywords(raw: str | None) -> list[str]:
    if not raw:
        return []
    seen: set[str] = set()
    out: list[str] = []
    for token in re.split(r"[;,\n]+", raw):
        kw = token.strip()
        if kw and kw.lower() not in seen:
            seen.add(kw.lower())
            out.append(kw)
    return out


def _build_node_from_row(
    *,
    doi: str | None,
    title: str,
    authors: list[str],
    year: int | None,
    journal: str | None,
    citation_count: int,
    abstract: str | None,
    keywords: list[str],
    affiliations: list[AffiliationInfo],
    refs: list[str],
    source_label: str,
    fallback_idx: int,
) -> PaperNode:
    norm_d = normalize_doi(doi)
    if not norm_d:
        norm_t = normalize_title(title) or f"item-{fallback_idx}"
        norm_d = f"nodoi:{norm_t[:80]}"

    return PaperNode(
        doi=norm_d,
        title=title.strip() or "Untitled Paper",
        authors=authors,
        year=year,
        journal=journal.strip() if journal else None,
        citation_count=citation_count,
        is_oa=False,
        depth=0,
        is_seed=False,
        source_api=source_label,
        abstract=abstract.strip() if abstract else None,
        keywords=keywords,
        affiliations=affiliations,
        reference_dois=refs,
        screening_status="unscreened",
        discovery_source="import",
        reference_completeness="complete" if refs else "missing",
    )


def _parse_csv_or_tsv(text: str, source_hint: str) -> tuple[list[PaperNode], str]:
    sample = text[:4096]
    delimiter = "\t" if sample.count("\t") > sample.count(",") else ","
    reader = csv.DictReader(io.StringIO(text), delimiter=delimiter)
    headers = {h.strip(): h for h in (reader.fieldnames or []) if h}

    # Detect Scopus vs WoS vs Lens
    is_wos = "TI" in headers and ("DI" in headers or "AU" in headers)
    is_scopus = "Title" in headers and ("Source title" in headers or "Author Keywords" in headers or "EID" in headers)
    is_lens = "Lens ID" in headers or "Publication Year" in headers or "Citing Works Count" in headers

    detected = source_hint
    if detected == "auto":
        if is_wos:
            detected = "wos"
        elif is_scopus:
            detected = "scopus"
        elif is_lens:
            detected = "lens"
        else:
            detected = "csv"

    papers: list[PaperNode] = []
    for idx, row in enumerate(reader):
        def g(*keys: str) -> str:
            for k in keys:
                actual = headers.get(k)
                if actual and row.get(actual):
                    return str(row[actual]).strip()
            return ""

        title = g("Title", "TI", "title")
        if not title:
            continue
        doi = g("DOI", "DI", "doi")
        authors = _split_authors(g("Authors", "AU", "AF", "Author(s)", "authors"))
        year = _parse_int(g("Year", "PY", "Publication Year", "year"))
        journal = g("Source title", "Source Title", "SO", "Journal", "journal")
        cited_by = _parse_int(g("Cited by", "TC", "Z9", "Citing Works Count", "citation_count")) or 0
        abstract = g("Abstract", "AB", "abstract")
        kw_raw = "; ".join(
            part for part in (g("Author Keywords", "DE", "Keywords", "keywords"), g("Index Keywords", "ID", "Fields of Study")) if part
        )
        keywords = _split_keywords(kw_raw)
        affiliations = _parse_affiliations_str(g("Affiliations", "C1", "Author Affiliations"))
        refs = _parse_refs_list(g("References", "CR", "references"))

        papers.append(
            _build_node_from_row(
                doi=doi,
                title=title,
                authors=authors,
                year=year,
                journal=journal,
                citation_count=cited_by,
                abstract=abstract,
                keywords=keywords,
                affiliations=affiliations,
                refs=refs,
                source_label=detected,
                fallback_idx=idx,
            )
        )
    return papers, detected


def _parse_ris(text: str) -> list[PaperNode]:
    records: list[dict[str, list[str]]] = []
    current: dict[str, list[str]] = {}
    last_tag: str | None = None

    for line in text.splitlines():
        m = re.match(r"^([A-Z0-9]{2})\s{1,2}-\s*(.*)$", line)
        if m:
            tag, val = m.group(1), m.group(2).strip()
            if tag == "ER":
                if current:
                    records.append(current)
                    current = {}
                last_tag = None
                continue
            current.setdefault(tag, []).append(val)
            last_tag = tag
        elif last_tag and line.strip():
            current[last_tag][-1] = f"{current[last_tag][-1]} {line.strip()}".strip()

    if current:
        records.append(current)

    papers: list[PaperNode] = []
    for idx, rec in enumerate(records):
        title = (rec.get("TI") or rec.get("T1") or ["Untitled Paper"])[0]
        doi = (rec.get("DO") or [None])[0]
        authors = rec.get("AU") or rec.get("A1") or []
        year = _parse_int((rec.get("PY") or rec.get("Y1") or [None])[0])
        journal = (rec.get("JO") or rec.get("JF") or rec.get("T2") or [None])[0]
        abstract = " ".join(rec.get("AB") or []) or None
        keywords = _split_keywords("; ".join(rec.get("KW") or []))
        affiliations = _parse_affiliations_str("; ".join(rec.get("AD") or []))
        refs = _parse_refs_list("; ".join(rec.get("CR") or []))
        papers.append(
            _build_node_from_row(
                doi=doi,
                title=title,
                authors=authors,
                year=year,
                journal=journal,
                citation_count=0,
                abstract=abstract,
                keywords=keywords,
                affiliations=affiliations,
                refs=refs,
                source_label="ris",
                fallback_idx=idx,
            )
        )
    return papers


def _parse_bibtex(text: str) -> list[PaperNode]:
    papers: list[PaperNode] = []
    for idx, m in enumerate(_BIB_ENTRY_RE.finditer(text)):
        body = m.group(1)
        fields: dict[str, str] = {}
        for fm in _BIB_FIELD_RE.finditer(body):
            key = fm.group(1).lower()
            val = fm.group(2) or fm.group(3) or fm.group(4) or ""
            fields[key] = re.sub(r"\s+", " ", val).replace("{", "").replace("}", "").strip()

        title = fields.get("title") or "Untitled Paper"
        papers.append(
            _build_node_from_row(
                doi=fields.get("doi"),
                title=title,
                authors=_split_authors(fields.get("author")),
                year=_parse_int(fields.get("year")),
                journal=fields.get("journal") or fields.get("booktitle"),
                citation_count=0,
                abstract=fields.get("abstract"),
                keywords=_split_keywords(fields.get("keywords")),
                affiliations=[],
                refs=_parse_refs_list(fields.get("references")),
                source_label="bibtex",
                fallback_idx=idx,
            )
        )
    return papers


def _parse_lens_json(text: str) -> list[PaperNode]:
    data = json.loads(text)
    if isinstance(data, dict) and isinstance(data.get("data"), list):
        items = data["data"]
    elif isinstance(data, list):
        items = data
    else:
        return []

    papers: list[PaperNode] = []
    for idx, item in enumerate(items):
        if not isinstance(item, dict):
            continue
        ext_ids = item.get("external_ids") or []
        doi = item.get("doi")
        if not doi and isinstance(ext_ids, list):
            for eid in ext_ids:
                if isinstance(eid, dict) and str(eid.get("type")).lower() == "doi":
                    doi = eid.get("value")
                    break
        authors_raw = item.get("authors") or []
        authors: list[str] = []
        affs: list[AffiliationInfo] = []
        for a in authors_raw:
            if isinstance(a, dict):
                name = a.get("display_name") or f"{a.get('first_name', '')} {a.get('last_name', '')}".strip()
                if name:
                    authors.append(name)
                for aff in a.get("affiliations") or []:
                    if isinstance(aff, dict) and aff.get("name"):
                        affs.append(AffiliationInfo(name=name or None, institution=aff.get("name"), country=aff.get("country_code")))
            elif isinstance(a, str):
                authors.append(a)

        refs: list[str] = []
        for r in item.get("references") or []:
            if isinstance(r, dict):
                rd = normalize_doi(r.get("doi"))
                if rd:
                    refs.append(rd)
            elif isinstance(r, str):
                rd = extract_doi_from_text(r)
                if rd:
                    refs.append(rd)

        source_obj = item.get("source") or {}
        journal = source_obj.get("title") if isinstance(source_obj, dict) else item.get("source_title")
        papers.append(
            _build_node_from_row(
                doi=doi,
                title=str(item.get("title") or "Untitled Paper"),
                authors=authors,
                year=_parse_int(item.get("year_published") or item.get("publication_year")),
                journal=journal,
                citation_count=int(item.get("scholarly_citations_count") or item.get("citing_works_count") or 0),
                abstract=item.get("abstract"),
                keywords=[str(k) for k in (item.get("fields_of_study") or item.get("keywords") or []) if k],
                affiliations=affs,
                refs=refs,
                source_label="lens",
                fallback_idx=idx,
            )
        )
    return papers


def import_bibliometric_file(
    raw_bytes: bytes,
    filename: str,
    source_hint: str = "auto",
) -> tuple[list[PaperNode], PrismaStats]:
    """Parse Scopus/WoS/Lens/RIS/BibTeX file and deduplicate records with PRISMA metrics."""
    text = _decode_bytes(raw_bytes)
    lower_name = filename.lower()

    detected = source_hint
    if lower_name.endswith(".ris") or re.search(r"^TY\s{1,2}-", text[:512], re.MULTILINE):
        raw_papers = _parse_ris(text)
        detected = "ris"
    elif lower_name.endswith(".bib") or "@" in text[:256] and _BIB_ENTRY_RE.search(text[:2048]):
        raw_papers = _parse_bibtex(text)
        detected = "bibtex"
    elif lower_name.endswith(".json"):
        raw_papers = _parse_lens_json(text)
        detected = "lens"
    else:
        raw_papers, detected = _parse_csv_or_tsv(text, source_hint)

    unique_papers, duplicates_removed = deduplicate_papers(raw_papers)
    missing_refs = sum(1 for p in unique_papers if p.reference_completeness == "missing")

    prisma = PrismaStats(
        records_identified=len(raw_papers),
        duplicates_removed=duplicates_removed,
        records_screened=len(unique_papers),
        records_excluded=0,
        records_included=0,
        snowball_added=0,
        missing_references_count=missing_refs,
        sources=[detected],
    )
    return unique_papers, prisma
