# DOI-Graph — Bibliometrik, SLR Fetcher & PRISMA 2020

Aplikasi web full-stack terintegrasi dengan 3 halaman utama:
1. **DOI-Graph (`/`)**: Penelusuran jaringan sitasi BFS real-time (SSE), 5 tipe jaringan bibliometrik (`Direct Citation`, `Co-citation`, `Bibliographic Coupling`, `Keyword Co-occurrence`, `Co-authorship`), PageRank berarah, deteksi klaster **Louvain** (`NetworkX`), Betweenness, Thresholding, Analisis Deskriptif, Laporan Naskah, serta ekspor `.json.gz`, `.gexf`, `.json` (VOSviewer), `.csv`, dan `.png`.
2. **SLR Fetcher (`/slr-fetcher`)**: Adaptasi web dari `network_paper_graph/1_skrip_python` untuk pencarian multi-database (**OpenAlex**, **Scopus**, **Web of Science**, **ScienceDirect**), deduplikasi DOI & judul, pelengkapan abstrak otomatis, dan ekspor `hasil_rayyan.ris`, `hasil_gabungan.csv`, `abstrak_kosong.csv`, `log_pencarian.csv`.
3. **PRISMA 2020 Flow Diagram (`/prisma-2020`)**: Adaptasi interaktif dari `network_paper_graph/2_template_PRISMA` (Bahasa Indonesia & English), sinkronisasi otomatis dari sesi aktif, serta ekspor PNG (3×) dan SVG.

## Deploy Cepat dengan Docker & Docker Compose

```bash
docker compose up -d --build
```

Aplikasi gabungan (backend FastAPI + frontend terkompilasi) berjalan di port **8083** (`http://localhost:8083`). Untuk mengubah port host sesuai urutan mahasiswa, ubah bagian `ports` di [docker-compose.yml](docker-compose.yml):

```yaml
ports:
  - "8083:5000"
```

## Menjalankan Lokal Tanpa Docker

### Backend
```bash
cd backend
python -m venv .venv
.venv\Scripts\activate
pip install -r ..\requirements.txt
uvicorn app.main:app --reload --port 8000
```

### Frontend
```bash
cd frontend
npm install
npm run dev
```

## Pengujian
```bash
# Backend
cd backend && .venv\Scripts\pytest.exe -v

# Frontend
cd frontend && npm test && npm run build
```
