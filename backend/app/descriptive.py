"""Descriptive bibliometric analytics and temporal citation/keyword burst detection."""

from __future__ import annotations

import math
from collections import Counter, defaultdict

from .models import BurstItem, DescriptiveStats, GraphEdge, NamedCount, PaperNode, YearlyCount


def compute_descriptive_stats(
    corpus: list[PaperNode],
    direct_edges: list[GraphEdge] | None = None,
) -> DescriptiveStats:
    """Compute corpus-level descriptive statistics and simple temporal bursts."""
    active = [p for p in corpus if p.screening_status != "excluded"]
    included_count = sum(1 for p in corpus if p.screening_status == "included")
    excluded_count = sum(1 for p in corpus if p.screening_status == "excluded")
    missing_refs = sum(1 for p in active if not p.reference_dois)

    pub_years = Counter(p.year for p in active if isinstance(p.year, int))
    papers_per_year = [YearlyCount(year=y, count=c) for y, c in sorted(pub_years.items())]

    # Reference years: gather years of papers referenced by active corpus
    by_doi = {p.doi: p for p in corpus}
    ref_year_counter: Counter[int] = Counter()
    ref_cit_counter: Counter[str] = Counter()

    for p in active:
        for ref in p.reference_dois:
            ref_cit_counter[ref] += 1
            ref_node = by_doi.get(ref)
            if ref_node and isinstance(ref_node.year, int):
                ref_year_counter[ref_node.year] += 1

    for e in direct_edges or []:
        if e.source in by_doi and e.target in by_doi:
            if e.target not in by_doi[e.source].reference_dois:
                ref_cit_counter[e.target] += 1
                if isinstance(by_doi[e.target].year, int):
                    ref_year_counter[by_doi[e.target].year] += 1

    reference_years = [YearlyCount(year=y, count=c) for y, c in sorted(ref_year_counter.items())]

    journals = Counter(p.journal.strip() for p in active if p.journal and p.journal.strip())
    authors = Counter(a.strip() for p in active for a in p.authors if a.strip())
    institutions = Counter(
        aff.institution.strip()
        for p in active
        for aff in p.affiliations
        if aff.institution and aff.institution.strip()
    )
    countries = Counter(
        aff.country.strip()
        for p in active
        for aff in p.affiliations
        if aff.country and aff.country.strip()
    )

    top_cited_refs: list[NamedCount] = []
    for ref_doi, cnt in ref_cit_counter.most_common(15):
        ref_node = by_doi.get(ref_doi)
        label = f"{ref_node.title} ({ref_doi})" if ref_node else ref_doi
        top_cited_refs.append(NamedCount(name=label, count=cnt))

    # Keyword temporal burst detection (z-score of peak year vs baseline)
    kw_by_year: dict[str, Counter[int]] = defaultdict(Counter)
    kw_display: dict[str, str] = {}
    kw_totals: Counter[str] = Counter()
    for p in active:
        if not isinstance(p.year, int):
            continue
        seen_kw: set[str] = set()
        for raw_kw in p.keywords:
            k = raw_kw.strip().lower()
            if not k or k in seen_kw:
                continue
            seen_kw.add(k)
            kw_display.setdefault(k, raw_kw.strip())
            kw_by_year[k][p.year] += 1
            kw_totals[k] += 1

    all_years = sorted(pub_years.keys())
    bursts: list[BurstItem] = []
    if len(all_years) >= 2:
        for k, total in kw_totals.most_common(40):
            if total < 2:
                continue
            series = [kw_by_year[k].get(y, 0) for y in all_years]
            mean = sum(series) / len(series)
            var = sum((x - mean) ** 2 for x in series) / len(series)
            std = math.sqrt(var) if var > 0 else 1.0
            peak_val = max(series)
            peak_idx = len(series) - 1 - series[::-1].index(peak_val)
            z = (peak_val - mean) / std if std > 0 else 0.0
            if z > 0.8:
                bursts.append(
                    BurstItem(
                        term=kw_display[k],
                        total_count=total,
                        peak_year=all_years[peak_idx],
                        burst_score=round(z, 2),
                    )
                )
        bursts.sort(key=lambda b: (-b.burst_score, -b.total_count))

    return DescriptiveStats(
        total_papers=len(corpus),
        included_papers=included_count,
        excluded_papers=excluded_count,
        missing_references=missing_refs,
        papers_per_year=papers_per_year,
        reference_years=reference_years,
        top_journals=[NamedCount(name=n, count=c) for n, c in journals.most_common(12)],
        top_authors=[NamedCount(name=n, count=c) for n, c in authors.most_common(12)],
        top_institutions=[NamedCount(name=n, count=c) for n, c in institutions.most_common(12)],
        top_countries=[NamedCount(name=n, count=c) for n, c in countries.most_common(12)],
        top_cited_references=top_cited_refs,
        keyword_bursts=bursts[:12],
    )
