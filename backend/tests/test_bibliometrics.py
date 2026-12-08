"""Unit and API tests for Fase 1-5 bibliometric & SLR capabilities."""

from __future__ import annotations

import json
from pathlib import Path

import httpx
from fastapi.testclient import TestClient

from app.descriptive import compute_descriptive_stats
from app.doi_utils import deduplicate_papers, normalize_title
from app.exporters import export_gexf_bytes, export_vosviewer_json
from app.importers import import_bibliometric_file
from app.main import create_app
from app.models import (
    AffiliationInfo,
    CoAuthorshipLevel,
    NetworkBuildRequest,
    NetworkMode,
    PaperNode,
    SensitivityRequest,
    ThresholdConfig,
)
from app.network_builders import build_network, run_threshold_sensitivity
from app.storage import CrawlHistoryStore


def test_importers_scopus_wos_ris_bibtex_and_dedup() -> None:
    scopus_csv = (
        "Authors,Title,Year,Source title,Cited by,DOI,Abstract,Author Keywords,Affiliations,References\n"
        '"Putra A.; Lee B.","Deep Learning for Rice Mapping",2022,"Remote Sensing",15,"10.1000/p1","Rice mapping with CNN.","CNN; paddy","IPB University, Indonesia; Seoul National University, South Korea","Ref1 DOI 10.1000/r1; Ref2 DOI 10.1000/r2"\n'
        '"Putra A.; Wang C.","SAR Time Series",2023,"ISPRS",8,"10.1000/p2","Sentinel-1 paddy.","Sentinel-1; padi","IPB University, Indonesia","Ref1 DOI 10.1000/r1"\n'
    ).encode("utf-8")

    papers, prisma = import_bibliometric_file(scopus_csv, "scopus.csv")
    assert len(papers) == 2
    assert prisma.sources == ["scopus"]
    assert papers[0].reference_dois == ["10.1000/r1", "10.1000/r2"]
    assert papers[0].affiliations[0].country == "Indonesia"

    # WoS TSV
    wos_tsv = (
        "AU\tTI\tPY\tSO\tTC\tDI\tAB\tDE\tC1\tCR\n"
        "Lee B.\tDeep Learning for Rice Mapping\t2022\tRemote Sensing\t15\t10.1000/p1\tAbstract\tCNN\t[Lee B.] SNU, South Korea\t10.1000/r1\n"
        "Garcia D.\tCloud Removal\t2024\tIEEE\t3\t\tCloud study\tSentinel-2\tMIT, USA\t10.1000/r3\n"
    ).encode("utf-8")
    wos_papers, wos_prisma = import_bibliometric_file(wos_tsv, "savedrecs.txt")
    assert len(wos_papers) == 2
    assert wos_prisma.sources == ["wos"]

    # Deduplicate across Scopus + WoS
    merged, dups = deduplicate_papers([*papers, *wos_papers])
    assert dups == 1
    assert len(merged) == 3

    # RIS & BibTeX
    ris = b"TY  - JOUR\nTI  - RIS Paper\nAU  - Doe, J.\nPY  - 2021\nDO  - 10.1000/ris1\nKW  - ML\nER  - \n"
    ris_papers, _ = import_bibliometric_file(ris, "refs.ris")
    assert len(ris_papers) == 1
    assert ris_papers[0].doi == "10.1000/ris1"

    bib = b"@article{k1,\n  title={BibTeX Paper},\n  author={Ada Lovelace},\n  year={2020},\n  doi={10.1000/bib1},\n  keywords={AI, Graph}\n}\n"
    bib_papers, _ = import_bibliometric_file(bib, "refs.bib")
    assert len(bib_papers) == 1
    assert bib_papers[0].doi == "10.1000/bib1"
    assert normalize_title("Deep Learning: A Survey!") == "deep learning a survey"


def _sample_corpus() -> list[PaperNode]:
    return [
        PaperNode(
            doi="10.1000/x",
            title="Paper X",
            authors=["Putra", "Lee"],
            year=2021,
            journal="Remote Sensing",
            keywords=["CNN", "padi", "Sentinel-1"],
            affiliations=[
                AffiliationInfo(name="Putra", institution="IPB", country="ID"),
                AffiliationInfo(name="Lee", institution="SNU", country="KR"),
            ],
            reference_dois=["10.1000/a", "10.1000/b", "10.1000/c"],
            screening_status="included",
        ),
        PaperNode(
            doi="10.1000/y",
            title="Paper Y",
            authors=["Putra", "Wang"],
            year=2022,
            journal="ISPRS",
            keywords=["convolutional neural network", "padi", "LSTM"],
            affiliations=[
                AffiliationInfo(name="Putra", institution="IPB", country="ID"),
                AffiliationInfo(name="Wang", institution="PKU", country="CN"),
            ],
            reference_dois=["10.1000/a", "10.1000/b"],
            screening_status="included",
        ),
        PaperNode(
            doi="10.1000/z",
            title="Paper Z",
            authors=["Lee", "Wang", "Garcia"],
            year=2024,
            journal="Remote Sensing",
            keywords=["Sentinel-2", "LSTM"],
            affiliations=[
                AffiliationInfo(name="Lee", institution="SNU", country="KR"),
                AffiliationInfo(name="Garcia", institution="MIT", country="US"),
            ],
            reference_dois=["10.1000/a", "10.1000/b", "10.1000/d"],
            screening_status="included",
        ),
    ]


def test_five_network_builders_and_louvain_metrics() -> None:
    corpus = _sample_corpus()

    # Co-citation: A-B weight=3; C-D unconnected
    cocite = build_network(
        NetworkBuildRequest(
            corpus=corpus,
            mode=NetworkMode.CO_CITATION,
            thresholds=ThresholdConfig(min_ref_citations=1, min_cocitation=1),
        )
    )
    edge_weights = {tuple(sorted((e.source, e.target))): e.weight for e in cocite.edges}
    assert edge_weights[("10.1000/a", "10.1000/b")] == 3.0
    assert ("10.1000/c", "10.1000/d") not in edge_weights
    assert cocite.stats.directed is False
    assert cocite.stats.cluster_count >= 1
    assert cocite.stats.modularity is not None

    # Bibliographic coupling: X-Y share A,B (2); X-Z share A,B (2); Y-Z share A,B (2)
    coupling = build_network(
        NetworkBuildRequest(
            corpus=corpus,
            mode=NetworkMode.BIBLIOGRAPHIC_COUPLING,
            thresholds=ThresholdConfig(min_coupling=2),
        )
    )
    assert len(coupling.edges) == 3
    assert all(e.weight == 2.0 for e in coupling.edges)

    # Keyword co-occurrence with thesaurus ("cnn" -> "convolutional neural network")
    kw_net = build_network(
        NetworkBuildRequest(
            corpus=corpus,
            mode=NetworkMode.KEYWORD_COOCCURRENCE,
            thresholds=ThresholdConfig(min_keyword_freq=2),
            thesaurus={"cnn": "convolutional neural network"},
        )
    )
    kw_titles = {n.title.lower() for n in kw_net.nodes}
    assert "convolutional neural network" in kw_titles
    assert "cnn" not in kw_titles

    # Co-authorship (author & country levels)
    coauth = build_network(
        NetworkBuildRequest(
            corpus=corpus,
            mode=NetworkMode.CO_AUTHORSHIP,
            coauthorship_level=CoAuthorshipLevel.AUTHOR,
            thresholds=ThresholdConfig(min_coauthorship=1),
        )
    )
    assert len(coauth.nodes) == 4
    assert coauth.stats.density > 0


def test_threshold_sensitivity_descriptive_and_exporters() -> None:
    corpus = _sample_corpus()
    steps = run_threshold_sensitivity(
        SensitivityRequest(
            corpus=corpus,
            mode=NetworkMode.CO_CITATION,
            values=[1, 2, 3],
        )
    )
    assert [s.threshold_value for s in steps] == [1, 2, 3]
    assert steps[0].edges >= steps[2].edges

    desc = compute_descriptive_stats(corpus)
    assert desc.total_papers == 3
    assert desc.included_papers == 3
    assert desc.top_journals[0].name == "Remote Sensing"

    coupling = build_network(
        NetworkBuildRequest(
            corpus=corpus,
            mode=NetworkMode.BIBLIOGRAPHIC_COUPLING,
            thresholds=ThresholdConfig(min_coupling=1),
        )
    )
    gexf_bytes = export_gexf_bytes(coupling)
    assert b"<gexf" in gexf_bytes
    vos = export_vosviewer_json(coupling)
    assert len(vos["network"]["items"]) == 3
    assert len(vos["network"]["links"]) == 3


def test_api_search_import_network_build_and_exports(tmp_path: Path) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if "api.openalex.org/works" in url and "search=" in url:
            return httpx.Response(
                200,
                json={
                    "results": [
                        {
                            "id": "https://openalex.org/W10",
                            "doi": "https://doi.org/10.1000/oa1",
                            "title": "Boolean Search Paper",
                            "publication_year": 2023,
                            "cited_by_count": 4,
                            "abstract_inverted_index": {"Deep": [0], "learning": [1]},
                            "keywords": [{"display_name": "Deep Learning"}],
                            "authorships": [
                                {
                                    "author": {"display_name": "Alice"},
                                    "institutions": [{"display_name": "MIT", "country_code": "US"}],
                                }
                            ],
                            "primary_location": {"source": {"display_name": "Nature"}},
                            "open_access": {"is_oa": True, "oa_url": "https://oa/1.pdf"},
                            "referenced_works": ["https://openalex.org/W20"],
                        }
                    ]
                },
            )
        if "api.openalex.org/works" in url and "filter=openalex" in url:
            return httpx.Response(
                200,
                json={"results": [{"id": "https://openalex.org/W20", "doi": "https://doi.org/10.1000/ref20"}]},
            )
        return httpx.Response(404)

    store = CrawlHistoryStore(tmp_path / "biblio_api.db")
    transport = httpx.MockTransport(handler)
    app = create_app(store=store, http_client_factory=lambda: httpx.AsyncClient(transport=transport))

    with TestClient(app) as client:
        # 1. Boolean search
        sr = client.post(
            "/api/corpus/search",
            json={
                "blocks": [{"terms": ["deep learning", "CNN"]}, {"terms": ["rice"]}],
                "max_results": 10,
                "source": "openalex",
            },
        )
        assert sr.status_code == 200
        sr_data = sr.json()
        assert len(sr_data["nodes"]) == 1
        assert sr_data["nodes"][0]["abstract"] == "Deep learning"
        assert sr_data["nodes"][0]["reference_dois"] == ["10.1000/ref20"]
        assert sr_data["stats"]["prisma"]["query_string"] == '("deep learning" OR CNN) AND rice'

        # 2. Import file
        csv_bytes = (
            "Authors,Title,Year,Source title,Cited by,DOI,References\n"
            '"Bob","Imported Study",2022,"Science",5,"10.1000/imp1","10.1000/ref20"\n'
        ).encode("utf-8")
        imp = client.post(
            "/api/corpus/import",
            files={"files": ("scopus.csv", csv_bytes, "text/csv")},
            data={"source_hint": "auto"},
        )
        assert imp.status_code == 200
        imp_data = imp.json()
        assert len(imp_data["nodes"]) == 1

        # 3. Network build (Bibliographic Coupling between oa1 and imp1 sharing ref20!)
        combined_corpus = [sr_data["nodes"][0], imp_data["nodes"][0]]
        net = client.post(
            "/api/network/build",
            json={
                "corpus": combined_corpus,
                "mode": "bibliographic_coupling",
                "thresholds": {"min_coupling": 1},
            },
        )
        assert net.status_code == 200
        net_data = net.json()
        assert len(net_data["edges"]) == 1
        assert net_data["edges"][0]["weight"] == 1.0

        # 4. Descriptive analytics + Exports
        desc = client.post("/api/analytics/descriptive", json=net_data)
        assert desc.status_code == 200
        assert desc.json()["total_papers"] == 2

        gexf = client.post("/api/export/gexf", json=net_data)
        assert gexf.status_code == 200
        assert b"<gexf" in gexf.content

        vos = client.post("/api/export/vosviewer", json=net_data)
        assert vos.status_code == 200
        assert "network" in json.loads(vos.content)

        # 5. SLR Fetcher endpoint (OpenAlex + mock Scopus)
        slr_res = client.post(
            "/api/slr/fetch",
            json={
                "sources": ["openalex"],
                "year_start": 2020,
                "year_end": 2024,
                "max_per_source": 10,
                "openalex_query": "deep learning",
                "enrich_abstracts": False,
            },
        )
        assert slr_res.status_code == 200
        slr_data = slr_res.json()
        assert len(slr_data["records"]) == 1
        assert "TY  - JOUR" in slr_data["ris_text"]
        assert len(slr_data["corpus_nodes"]) == 1
