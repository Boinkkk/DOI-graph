import React, { useEffect, useMemo, useState } from 'react';
import { Download, RotateCcw, Sparkles, Copy, Check, AlertTriangle } from 'lucide-react';
import type { PrismaStats, SlrFetchResponse } from '../types/graph';
import { triggerDownload } from '../utils/compactCodec';

interface PrismaRowLabel {
  label: string;
  n: string;
}

interface PrismaRowName {
  name: string;
  n: string;
}

interface PrismaState {
  dbs: PrismaRowName[];
  dup: string;
  auto: string;
  otherRemovedLabel: string;
  otherRemoved: string;
  screenExcl: PrismaRowLabel[];
  notRetrieved: string;
  eligExcl: PrismaRowLabel[];
  other: PrismaRowName[];
  oNotRetrieved: string;
  oEligExcl: PrismaRowLabel[];
  reports: string;
}

interface PrismaFlowPageProps {
  activePrismaStats: PrismaStats | null;
  lastSlrFetch: SlrFetchResponse | null;
}

const STORAGE_KEY = 'doi-graph-prisma2020-v1';

const PRISMA_ID_LABELS = {
  otherRemovedLabel: 'Bukan bahasa Inggris / bukan artikel',
  screenExcl: [
    'Bukan pertanian/perkebunan',
    'Tidak memakai ML/DL',
    'Konteks cloud computing (bukan awan)',
    '',
  ],
  eligExcl: [
    'Tidak ada metrik akurasi kuantitatif',
    'Tidak membahas tutupan awan',
    'Review / bukan studi primer',
    'Hanya urban/hutan (tanpa tanaman)',
    'Skor kualitas < 60%',
  ],
  other: ['Google Scholar', 'Penelusuran sitasi (snowballing)', ''],
  oEligExcl: ['Tidak memenuhi kriteria inklusi', 'Skor kualitas < 60%', ''],
};

function createBlankState(lang: 'en' | 'id'): PrismaState {
  const s: PrismaState = {
    dbs: [
      { name: 'Scopus', n: '' },
      { name: 'Web of Science', n: '' },
      { name: 'OpenAlex', n: '' },
      { name: 'ScienceDirect', n: '' },
      { name: '', n: '' },
    ],
    dup: '',
    auto: '',
    otherRemovedLabel: 'Non-English / non-article',
    otherRemoved: '',
    screenExcl: [
      { label: 'Not agriculture/plantation', n: '' },
      { label: 'Not ML/DL-based', n: '' },
      { label: 'Cloud computing context (not cloud cover)', n: '' },
      { label: '', n: '' },
    ],
    notRetrieved: '',
    eligExcl: [
      { label: 'No quantitative accuracy metric', n: '' },
      { label: 'Cloud cover not addressed', n: '' },
      { label: 'Review / non-primary study', n: '' },
      { label: 'Urban/forest only (no crops)', n: '' },
      { label: 'Quality score < 60%', n: '' },
    ],
    other: [
      { name: 'Google Scholar', n: '' },
      { name: 'Citation searching (snowballing)', n: '' },
      { name: '', n: '' },
    ],
    oNotRetrieved: '',
    oEligExcl: [
      { label: 'Did not meet inclusion criteria', n: '' },
      { label: 'Quality score < 60%', n: '' },
      { label: '', n: '' },
    ],
    reports: '',
  };
  if (lang === 'id') {
    s.otherRemovedLabel = PRISMA_ID_LABELS.otherRemovedLabel;
    PRISMA_ID_LABELS.screenExcl.forEach((l, i) => (s.screenExcl[i].label = l));
    PRISMA_ID_LABELS.eligExcl.forEach((l, i) => (s.eligExcl[i].label = l));
    PRISMA_ID_LABELS.other.forEach((l, i) => (s.other[i].name = l));
    PRISMA_ID_LABELS.oEligExcl.forEach((l, i) => (s.oEligExcl[i].label = l));
  }
  return s;
}

function createExampleState(lang: 'en' | 'id'): PrismaState {
  const s = createBlankState(lang);
  [412, 298, 156, 187].forEach((v, i) => (s.dbs[i].n = String(v)));
  s.dup = '341';
  s.auto = '0';
  s.otherRemoved = '38';
  [210, 145, 86].forEach((v, i) => (s.screenExcl[i].n = String(v)));
  s.notRetrieved = '9';
  [41, 37, 22, 18, 12].forEach((v, i) => (s.eligExcl[i].n = String(v)));
  s.other[0].n = '45';
  s.other[1].n = '23';
  s.oNotRetrieved = '4';
  s.oEligExcl[0].n = '38';
  s.oEligExcl[1].n = '11';
  return s;
}

function buildPrismaSvg(S: PrismaState, lang: 'en' | 'id') {
  const L =
    lang === 'id'
      ? {
          hdrDb: 'Identifikasi studi melalui basis data dan registri',
          hdrOther: 'Identifikasi studi melalui metode lain',
          ph: ['Identifikasi', 'Penyaringan', 'Diinklusi'],
          idFrom: 'Rekaman teridentifikasi dari:',
          total: 'Total',
          removed: 'Rekaman dihapus sebelum penyaringan:',
          dup: 'Rekaman duplikat',
          auto: 'Tidak layak menurut alat otomatis',
          screened: 'Rekaman disaring',
          excluded: 'Rekaman dikeluarkan',
          sought: 'Laporan dicari untuk diunduh',
          notRet: 'Laporan tidak diperoleh',
          assessed: 'Laporan dinilai kelayakannya',
          repExcl: 'Laporan dikeluarkan:',
          studies: 'Studi diinklusi dalam review',
          reports: 'Laporan dari studi yang diinklusi',
        }
      : {
          hdrDb: 'Identification of studies via databases and registers',
          hdrOther: 'Identification of studies via other methods',
          ph: ['Identification', 'Screening', 'Included'],
          idFrom: 'Records identified from:',
          total: 'Total',
          removed: 'Records removed before screening:',
          dup: 'Duplicate records',
          auto: 'Marked ineligible by automation tools',
          screened: 'Records screened',
          excluded: 'Records excluded',
          sought: 'Reports sought for retrieval',
          notRet: 'Reports not retrieved',
          assessed: 'Reports assessed for eligibility',
          repExcl: 'Reports excluded:',
          studies: 'Studies included in review',
          reports: 'Reports of included studies',
        };

  const num = (v: string) => {
    if (v === '' || v === null || v === undefined) return null;
    const parsed = Number(v);
    return Number.isNaN(parsed) ? null : parsed;
  };
  const sum = (arr: string[]) => {
    const xs = arr.map(num).filter((x): x is number => x !== null);
    return xs.length ? xs.reduce((a, b) => a + b, 0) : null;
  };
  const sub = (a: number | null, b: number | null) => (a === null ? null : a - (b || 0));
  const f = (v: number | null) => (v === null ? '…' : String(v));
  const n = (v: number | null) => `(n\u00A0=\u00A0${f(v)})`;

  const dbs = S.dbs.filter((d) => d.name.trim());
  const oth = S.other.filter((d) => d.name.trim());
  const scrR = S.screenExcl.filter((d) => d.label.trim());
  const elR = S.eligExcl.filter((d) => d.label.trim());
  const oElR = S.oEligExcl.filter((d) => d.label.trim());

  const total = sum(dbs.map((d) => d.n));
  const removed = sum([S.dup, S.auto, S.otherRemoved]);
  const screened = sub(total, removed);
  const scrExcl = sum(scrR.map((d) => d.n));
  const sought = sub(screened, scrExcl);
  const assessed = sub(sought, num(S.notRetrieved));
  const elExcl = sum(elR.map((d) => d.n));
  const incDb = sub(assessed, elExcl);
  const oTotal = sum(oth.map((d) => d.n));
  const oAssessed = sub(oTotal, num(S.oNotRetrieved));
  const oElExcl = sum(oElR.map((d) => d.n));
  const incO = sub(oAssessed, oElExcl);
  const studies = incDb === null && incO === null ? null : (incDb || 0) + (incO || 0);
  const reports = num(S.reports) !== null ? num(S.reports) : studies;

  const COL: Record<string, [number, number]> = {
    A: [60, 300],
    B: [395, 320],
    C: [750, 290],
    D: [1075, 320],
  };
  const W = 1410;
  const LH = 17;
  const PAD = 10;
  const GAP = 38;
  const FS = 12.5;
  const CW = 6.6;
  const esc = (str: string) =>
    String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  const wrap = (text: string, maxc: number) => {
    const words = text.split(' ');
    const out: string[] = [];
    let cur = '';
    for (const w of words) {
      if ((cur + ' ' + w).trim().length > maxc && cur) {
        out.push(cur);
        cur = w;
      } else {
        cur = (cur + ' ' + w).trim();
      }
    }
    if (cur) out.push(cur);
    return out;
  };

  interface LineSpec {
    t: string;
    ind?: number;
    b?: number;
  }
  interface BoxSpec {
    x: number;
    w: number;
    y: number;
    h: number;
    lines: { t: string; ind: number; b?: number }[];
    align: string;
  }

  const mk = (col: string, lines: LineSpec[], align = 'left'): BoxSpec => {
    const [x, w] = COL[col];
    const out: { t: string; ind: number; b?: number }[] = [];
    for (const ln of lines) {
      const ind = ln.ind ? 14 : 0;
      const maxc = Math.floor((w - 20 - ind) / CW);
      wrap(ln.t, maxc).forEach((t, i) =>
        out.push({ t: (ln.ind && i === 0 ? '• ' : ln.ind ? '   ' : '') + t, ind, b: ln.b })
      );
    }
    return { x, w, y: 0, lines: out, align, h: out.length * LH + 2 * PAD };
  };

  const A1 = mk('A', [
    { t: L.idFrom, b: 1 },
    ...dbs.map((d) => ({ t: `${d.name} ${n(num(d.n))}`, ind: 1 })),
    { t: `${L.total} ${n(total)}`, b: 1 },
  ]);
  const B1 = mk('B', [
    { t: L.removed, b: 1 },
    { t: `${L.dup} ${n(num(S.dup))}`, ind: 1 },
    { t: `${L.auto} ${n(num(S.auto))}`, ind: 1 },
    ...(S.otherRemovedLabel.trim()
      ? [{ t: `${S.otherRemovedLabel} ${n(num(S.otherRemoved))}`, ind: 1 }]
      : []),
  ]);
  const C1 = mk('C', [
    { t: L.idFrom, b: 1 },
    ...oth.map((d) => ({ t: `${d.name} ${n(num(d.n))}`, ind: 1 })),
    { t: `${L.total} ${n(oTotal)}`, b: 1 },
  ]);
  const A2 = mk('A', [{ t: `${L.screened} ${n(screened)}` }], 'center');
  const B2 = mk('B', [
    { t: `${L.excluded} ${n(scrExcl)}${scrR.length ? ':' : ''}`, b: 1 },
    ...scrR.map((d) => ({ t: `${d.label} ${n(num(d.n))}`, ind: 1 })),
  ]);
  const A3 = mk('A', [{ t: `${L.sought} ${n(sought)}` }], 'center');
  const B3 = mk('B', [{ t: `${L.notRet} ${n(num(S.notRetrieved))}` }], 'center');
  const C3 = mk('C', [{ t: `${L.sought} ${n(oTotal)}` }], 'center');
  const D3 = mk('D', [{ t: `${L.notRet} ${n(num(S.oNotRetrieved))}` }], 'center');
  const A4 = mk('A', [{ t: `${L.assessed} ${n(assessed)}` }], 'center');
  const B4 = mk('B', [
    { t: `${L.repExcl.replace(':', '')} ${n(elExcl)}${elR.length ? ':' : ''}`, b: 1 },
    ...elR.map((d) => ({ t: `${d.label} ${n(num(d.n))}`, ind: 1 })),
  ]);
  const C4 = mk('C', [{ t: `${L.assessed} ${n(oAssessed)}` }], 'center');
  const D4 = mk('D', [
    { t: `${L.repExcl.replace(':', '')} ${n(oElExcl)}${oElR.length ? ':' : ''}`, b: 1 },
    ...oElR.map((d) => ({ t: `${d.label} ${n(num(d.n))}`, ind: 1 })),
  ]);
  const A5 = mk(
    'A',
    [
      { t: `${L.studies} ${n(studies)}`, b: 1 },
      { t: `${L.reports} ${n(reports)}` },
    ],
    'center'
  );

  const hasOther = oth.length > 0;
  const rows = [
    [A1, B1, ...(hasOther ? [C1] : [])],
    [A2, B2],
    [A3, B3, ...(hasOther ? [C3, D3] : [])],
    [A4, B4, ...(hasOther ? [C4, D4] : [])],
    [A5],
  ];

  let y = 62;
  const rowY: [number, number][] = [];
  rows.forEach((r, ri) => {
    const h = Math.max(...r.map((b) => b.h), ri === 4 ? 100 : 0);
    rowY.push([y, h]);
    r.forEach((b) => {
      b.y = y + (h - b.h) / 2;
    });
    y += h + GAP;
  });
  const H = y - GAP + 14;
  const svgW = hasOther ? W : 735;

  let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${svgW} ${H}" width="${svgW}" height="${H}" font-family="Arial, Helvetica, sans-serif" font-size="${FS}">`;
  svg += `<defs><marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#222"/></marker></defs>`;
  svg += `<rect width="100%" height="100%" fill="#fff"/>`;

  const hdr = (x: number, w: number, t: string) =>
    `<rect x="${x}" y="10" width="${w}" height="36" rx="4" fill="#FCE8A6" stroke="#B8962E"/><text x="${x + w / 2}" y="33" text-anchor="middle" font-weight="bold" font-size="13.5" fill="#1d2330">${esc(t)}</text>`;
  svg += hdr(60, 655, L.hdrDb);
  if (hasOther) svg += hdr(750, 645, L.hdrOther);

  const bar = (y0: number, y1: number, t: string) => {
    const cy = (y0 + y1) / 2;
    return `<rect x="10" y="${y0}" width="34" height="${y1 - y0}" rx="4" fill="#C9DCF0" stroke="#7A9CC0"/><text x="27" y="${cy}" transform="rotate(-90 27 ${cy})" text-anchor="middle" dominant-baseline="middle" font-weight="bold" font-size="13" fill="#1d2330">${esc(t)}</text>`;
  };
  svg += bar(rowY[0][0], rowY[0][0] + rowY[0][1], L.ph[0]);
  svg += bar(rowY[1][0], rowY[3][0] + rowY[3][1], L.ph[1]);
  svg += bar(rowY[4][0], rowY[4][0] + rowY[4][1], L.ph[2]);

  const drawBox = (b: BoxSpec) => {
    let o = `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="#fff" stroke="#222" stroke-width="1.2"/>`;
    b.lines.forEach((ln, i) => {
      const ty = b.y + PAD + LH * i + 12.5;
      const isNeg = /\(n\u00A0=\u00A0-\d/.test(ln.t);
      const fill = isNeg ? ' fill="#C0392B"' : ' fill="#1d2330"';
      if (b.align === 'center') {
        o += `<text x="${b.x + b.w / 2}" y="${ty}" text-anchor="middle"${ln.b ? ' font-weight="bold"' : ''}${fill}>${esc(ln.t)}</text>`;
      } else {
        o += `<text x="${b.x + 10 + ln.ind}" y="${ty}"${ln.b ? ' font-weight="bold"' : ''}${fill}>${esc(ln.t)}</text>`;
      }
    });
    return o;
  };
  rows.flat().forEach((b) => {
    svg += drawBox(b);
  });

  const ar = (x1: number, y1: number, x2: number, y2: number) =>
    `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#222" stroke-width="1.3" marker-end="url(#ah)"/>`;
  const cx = (b: BoxSpec) => b.x + b.w / 2;
  const my = (b: BoxSpec) => b.y + b.h / 2;
  const bot = (b: BoxSpec) => b.y + b.h;
  const right = (b: BoxSpec) => b.x + b.w;

  svg += ar(cx(A1), bot(A1), cx(A2), A2.y - 1);
  svg += ar(cx(A2), bot(A2), cx(A3), A3.y - 1);
  svg += ar(cx(A3), bot(A3), cx(A4), A4.y - 1);
  svg += ar(cx(A4), bot(A4), cx(A5), A5.y - 1);
  [
    [A1, B1],
    [A2, B2],
    [A3, B3],
    [A4, B4],
  ].forEach(([a, b]) => {
    svg += ar(right(a), my(a), b.x - 1, my(a));
  });
  if (hasOther) {
    svg += ar(cx(C1), bot(C1), cx(C3), C3.y - 1);
    svg += ar(cx(C3), bot(C3), cx(C4), C4.y - 1);
    svg += ar(right(C3), my(C3), D3.x - 1, my(C3));
    svg += ar(right(C4), my(C4), D4.x - 1, my(C4));
    svg += `<path d="M${cx(C4)},${bot(C4)} L${cx(C4)},${my(A5)} L${right(A5) + 1},${my(A5)}" fill="none" stroke="#222" stroke-width="1.3" marker-end="url(#ah)"/>`;
  }
  svg += `</svg>`;

  const hasNegative = [screened, sought, assessed, incDb, oAssessed, incO].some(
    (v) => v !== null && v < 0
  );
  return { svg, svgW, H, hasNegative, screened, studies };
}

export const PrismaFlowPage: React.FC<PrismaFlowPageProps> = ({
  activePrismaStats,
  lastSlrFetch,
}) => {
  const [lang, setLang] = useState<'en' | 'id'>('id');
  const [state, setState] = useState<PrismaState>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { S?: PrismaState; lang?: 'en' | 'id' };
        if (parsed.S) return parsed.S;
      }
    } catch {
      // ignore storage error
    }
    return createBlankState('id');
  });
  const [copiedSvg, setCopiedSvg] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ S: state, lang }));
    } catch {
      // ignore
    }
  }, [state, lang]);

  const built = useMemo(() => buildPrismaSvg(state, lang), [state, lang]);

  const handleSyncFromSession = () => {
    const next = createBlankState(lang);
    if (lastSlrFetch) {
      const dbLogs = lastSlrFetch.search_log.filter((l) => l.database !== 'Gabungan');
      dbLogs.forEach((l, i) => {
        if (i < next.dbs.length) {
          next.dbs[i] = { name: l.database, n: String(l.total_results) };
        }
      });
      next.dup = String(lastSlrFetch.duplicates_removed);
    }
    if (activePrismaStats) {
      if (!lastSlrFetch) {
        const srcs = activePrismaStats.sources.length ? activePrismaStats.sources : ['OpenAlex'];
        next.dbs[0] = { name: srcs.join(' + '), n: String(activePrismaStats.records_identified) };
        next.dup = String(activePrismaStats.duplicates_removed);
      }
      if (activePrismaStats.records_excluded > 0) {
        next.screenExcl[0].n = String(activePrismaStats.records_excluded);
      }
      if (activePrismaStats.snowball_added > 0) {
        next.other[1] = {
          name: lang === 'id' ? 'Penelusuran sitasi (snowballing)' : 'Citation searching (snowballing)',
          n: String(activePrismaStats.snowball_added),
        };
      }
    }
    setState(next);
  };

  const handleDownloadSvg = () => {
    triggerDownload(new Blob([built.svg], { type: 'image/svg+xml;charset=utf-8' }), 'prisma2020_flow.svg');
  };

  const handleDownloadPng = () => {
    const scale = 3;
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = built.svgW * scale;
      canvas.height = built.H * scale;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => {
        if (blob) triggerDownload(blob, 'prisma2020_flow.png');
      }, 'image/png');
    };
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(built.svg)}`;
  };

  const handleCopySvg = async () => {
    await navigator.clipboard.writeText(built.svg);
    setCopiedSvg(true);
    setTimeout(() => setCopiedSvg(false), 1500);
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden bg-slate-950">
      {/* Left Interactive Form */}
      <aside className="w-full lg:w-[400px] shrink-0 border-b lg:border-b-0 lg:border-r border-slate-800 bg-slate-900/80 p-4 space-y-3 overflow-y-auto text-xs">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-white">PRISMA 2020 Flow Builder</h2>
          <div className="flex rounded-md overflow-hidden border border-slate-700">
            <button
              type="button"
              onClick={() => setLang('en')}
              className={`px-2 py-1 text-[11px] ${
                lang === 'en' ? 'bg-sky-600 text-white' : 'bg-slate-950 text-slate-400'
              }`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => setLang('id')}
              className={`px-2 py-1 text-[11px] ${
                lang === 'id' ? 'bg-sky-600 text-white' : 'bg-slate-950 text-slate-400'
              }`}
            >
              ID
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            disabled={!activePrismaStats && !lastSlrFetch}
            onClick={handleSyncFromSession}
            className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 px-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white font-medium text-[11px]"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Ambil dari Sesi Aktif</span>
          </button>
          <button
            type="button"
            onClick={() => setState(createExampleState(lang))}
            className="py-1.5 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[11px]"
          >
            Contoh
          </button>
          <button
            type="button"
            onClick={() => setState(createBlankState(lang))}
            className="inline-flex items-center gap-1 py-1.5 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-[11px]"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset</span>
          </button>
        </div>

        {/* 1. Databases */}
        <fieldset className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5 space-y-1.5">
          <legend className="px-1 text-[11px] font-semibold text-sky-400">
            1. Identifikasi: Basis Data
          </legend>
          {state.dbs.map((row, idx) => (
            <div key={idx} className="grid grid-cols-[1fr_72px] gap-1.5">
              <input
                type="text"
                value={row.name}
                placeholder="Nama database..."
                onChange={(e) =>
                  setState((s) => ({
                    ...s,
                    dbs: s.dbs.map((r, i) => (i === idx ? { ...r, name: e.target.value } : r)),
                  }))
                }
                className="rounded bg-slate-900 border border-slate-700 px-2 py-1 text-slate-100"
              />
              <input
                type="number"
                min={0}
                value={row.n}
                placeholder="n"
                onChange={(e) =>
                  setState((s) => ({
                    ...s,
                    dbs: s.dbs.map((r, i) => (i === idx ? { ...r, n: e.target.value } : r)),
                  }))
                }
                className="rounded bg-slate-900 border border-slate-700 px-2 py-1 text-right font-mono text-slate-100"
              />
            </div>
          ))}
        </fieldset>

        {/* Removed before screening */}
        <fieldset className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5 space-y-1.5">
          <legend className="px-1 text-[11px] font-semibold text-sky-400">
            Dihapus Sebelum Penyaringan
          </legend>
          <div className="grid grid-cols-[1fr_72px] gap-1.5 items-center">
            <span className="text-slate-300">Duplikat</span>
            <input
              type="number"
              min={0}
              value={state.dup}
              placeholder="n"
              onChange={(e) => setState((s) => ({ ...s, dup: e.target.value }))}
              className="rounded bg-slate-900 border border-slate-700 px-2 py-1 text-right font-mono text-slate-100"
            />
          </div>
          <div className="grid grid-cols-[1fr_72px] gap-1.5 items-center">
            <span className="text-slate-300">Alat Otomatis</span>
            <input
              type="number"
              min={0}
              value={state.auto}
              placeholder="n"
              onChange={(e) => setState((s) => ({ ...s, auto: e.target.value }))}
              className="rounded bg-slate-900 border border-slate-700 px-2 py-1 text-right font-mono text-slate-100"
            />
          </div>
          <div className="grid grid-cols-[1fr_72px] gap-1.5">
            <input
              type="text"
              value={state.otherRemovedLabel}
              onChange={(e) => setState((s) => ({ ...s, otherRemovedLabel: e.target.value }))}
              className="rounded bg-slate-900 border border-slate-700 px-2 py-1 text-slate-100"
            />
            <input
              type="number"
              min={0}
              value={state.otherRemoved}
              placeholder="n"
              onChange={(e) => setState((s) => ({ ...s, otherRemoved: e.target.value }))}
              className="rounded bg-slate-900 border border-slate-700 px-2 py-1 text-right font-mono text-slate-100"
            />
          </div>
        </fieldset>

        {/* 2. Screening Exclusions */}
        <fieldset className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5 space-y-1.5">
          <legend className="px-1 text-[11px] font-semibold text-sky-400">
            2. Penyaringan Judul/Abstrak (Dikeluarkan)
          </legend>
          {state.screenExcl.map((row, idx) => (
            <div key={idx} className="grid grid-cols-[1fr_72px] gap-1.5">
              <input
                type="text"
                value={row.label}
                placeholder="Alasan eksklusi..."
                onChange={(e) =>
                  setState((s) => ({
                    ...s,
                    screenExcl: s.screenExcl.map((r, i) =>
                      i === idx ? { ...r, label: e.target.value } : r
                    ),
                  }))
                }
                className="rounded bg-slate-900 border border-slate-700 px-2 py-1 text-slate-100"
              />
              <input
                type="number"
                min={0}
                value={row.n}
                placeholder="n"
                onChange={(e) =>
                  setState((s) => ({
                    ...s,
                    screenExcl: s.screenExcl.map((r, i) =>
                      i === idx ? { ...r, n: e.target.value } : r
                    ),
                  }))
                }
                className="rounded bg-slate-900 border border-slate-700 px-2 py-1 text-right font-mono text-slate-100"
              />
            </div>
          ))}
          <div className="grid grid-cols-[1fr_72px] gap-1.5 items-center pt-1">
            <span className="text-slate-300">Teks lengkap tidak diperoleh</span>
            <input
              type="number"
              min={0}
              value={state.notRetrieved}
              placeholder="n"
              onChange={(e) => setState((s) => ({ ...s, notRetrieved: e.target.value }))}
              className="rounded bg-slate-900 border border-slate-700 px-2 py-1 text-right font-mono text-slate-100"
            />
          </div>
        </fieldset>

        {/* 3. Eligibility Exclusions */}
        <fieldset className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5 space-y-1.5">
          <legend className="px-1 text-[11px] font-semibold text-sky-400">
            3. Kelayakan Teks Lengkap (Dikeluarkan)
          </legend>
          {state.eligExcl.map((row, idx) => (
            <div key={idx} className="grid grid-cols-[1fr_72px] gap-1.5">
              <input
                type="text"
                value={row.label}
                placeholder="Alasan eksklusi..."
                onChange={(e) =>
                  setState((s) => ({
                    ...s,
                    eligExcl: s.eligExcl.map((r, i) =>
                      i === idx ? { ...r, label: e.target.value } : r
                    ),
                  }))
                }
                className="rounded bg-slate-900 border border-slate-700 px-2 py-1 text-slate-100"
              />
              <input
                type="number"
                min={0}
                value={row.n}
                placeholder="n"
                onChange={(e) =>
                  setState((s) => ({
                    ...s,
                    eligExcl: s.eligExcl.map((r, i) =>
                      i === idx ? { ...r, n: e.target.value } : r
                    ),
                  }))
                }
                className="rounded bg-slate-900 border border-slate-700 px-2 py-1 text-right font-mono text-slate-100"
              />
            </div>
          ))}
        </fieldset>

        {/* Other Methods (Snowballing) */}
        <fieldset className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5 space-y-1.5">
          <legend className="px-1 text-[11px] font-semibold text-purple-300">
            Metode Lain / Snowballing (Kolom Kanan)
          </legend>
          {state.other.map((row, idx) => (
            <div key={idx} className="grid grid-cols-[1fr_72px] gap-1.5">
              <input
                type="text"
                value={row.name}
                placeholder="Sumber metode lain..."
                onChange={(e) =>
                  setState((s) => ({
                    ...s,
                    other: s.other.map((r, i) => (i === idx ? { ...r, name: e.target.value } : r)),
                  }))
                }
                className="rounded bg-slate-900 border border-slate-700 px-2 py-1 text-slate-100"
              />
              <input
                type="number"
                min={0}
                value={row.n}
                placeholder="n"
                onChange={(e) =>
                  setState((s) => ({
                    ...s,
                    other: s.other.map((r, i) => (i === idx ? { ...r, n: e.target.value } : r)),
                  }))
                }
                className="rounded bg-slate-900 border border-slate-700 px-2 py-1 text-right font-mono text-slate-100"
              />
            </div>
          ))}
          <div className="grid grid-cols-[1fr_72px] gap-1.5 items-center pt-1">
            <span className="text-slate-300">Tidak diperoleh</span>
            <input
              type="number"
              min={0}
              value={state.oNotRetrieved}
              placeholder="n"
              onChange={(e) => setState((s) => ({ ...s, oNotRetrieved: e.target.value }))}
              className="rounded bg-slate-900 border border-slate-700 px-2 py-1 text-right font-mono text-slate-100"
            />
          </div>
          {state.oEligExcl.map((row, idx) => (
            <div key={idx} className="grid grid-cols-[1fr_72px] gap-1.5">
              <input
                type="text"
                value={row.label}
                placeholder="Dikeluarkan..."
                onChange={(e) =>
                  setState((s) => ({
                    ...s,
                    oEligExcl: s.oEligExcl.map((r, i) =>
                      i === idx ? { ...r, label: e.target.value } : r
                    ),
                  }))
                }
                className="rounded bg-slate-900 border border-slate-700 px-2 py-1 text-slate-100"
              />
              <input
                type="number"
                min={0}
                value={row.n}
                placeholder="n"
                onChange={(e) =>
                  setState((s) => ({
                    ...s,
                    oEligExcl: s.oEligExcl.map((r, i) =>
                      i === idx ? { ...r, n: e.target.value } : r
                    ),
                  }))
                }
                className="rounded bg-slate-900 border border-slate-700 px-2 py-1 text-right font-mono text-slate-100"
              />
            </div>
          ))}
        </fieldset>
      </aside>

      {/* Right Live SVG Preview & Export */}
      <div className="flex-1 min-w-0 flex flex-col overflow-hidden p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-3 text-xs text-slate-300">
            <span>
              Disaring: <strong className="font-mono text-sky-300">{built.screened ?? '—'}</strong>
            </span>
            <span>·</span>
            <span>
              Studi Diinklusi:{' '}
              <strong className="font-mono text-emerald-400">{built.studies ?? '—'}</strong>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={handleDownloadPng}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-semibold"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Unduh PNG (3×)</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadSvg}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-emerald-300"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Unduh .svg</span>
            </button>
            <button
              type="button"
              onClick={() => void handleCopySvg()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200"
            >
              {copiedSvg ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedSvg ? 'SVG Tersalin' : 'Salin SVG'}</span>
            </button>
          </div>
        </div>

        {built.hasNegative && (
          <div className="rounded-lg bg-rose-950/60 border border-rose-500/40 px-3 py-2 text-xs text-rose-200 flex items-center gap-2 shrink-0">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>
              Ada hasil pengurangan negatif (ditandai merah pada diagram). Periksa kembali jumlah
              eksklusi.
            </span>
          </div>
        )}

        <div className="flex-1 min-h-0 rounded-xl bg-white border border-slate-700 p-4 overflow-auto flex items-start justify-center">
          <div
            className="w-full max-w-[1150px]"
            dangerouslySetInnerHTML={{ __html: built.svg }}
          />
        </div>
      </div>
    </div>
  );
};
