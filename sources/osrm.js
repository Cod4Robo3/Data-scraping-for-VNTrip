// ============================================================
//  OSRM v4.0 - Full Intra-Province Edge Matrix (Plan v4 Section 8)
//  - Full n*(n-1)/2 undirected matrix (NO k-NN/DSU)
//  - 1 OSRM /table/v1/driving call per province (or chunked blocks if >65)
//  - Cache per province in output/cache/osrm/<prov>.json
//  - Sleep >= 5000ms between live OSRM province calls
//  - Recalculates ALL edges from scratch; logs fallback cells to output/canh-uoc-luong.csv
// ============================================================

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ENDPOINTS, DELAY, PATHS, PRICING } from '../config.js';
import { fetchJsonWithRetry, sleep, log } from '../utils.js';
import { haversineKm } from './geo.js';

const ISLAND_KEYWORDS = /(cô tô|co to|cát bà|cat ba|phú quốc|phu quoc|côn đảo|con dao|lý sơn|ly son|bạch long vĩ|nam du|hòn sơn|hòn tre|hòn mun|hòn tằm|đảo ngọc|cù lao chàm|cu lao cham|cồn cỏ|phú quý|bình ba|điệp sơn|đảo lớn|đảo bé|đảo hòn dấu|hòn dấu|hòn khô|đảo yến|hòn đá bạc|đảo lan châu)/i;

const MAX_SINGLE_BATCH = 65;
const CHUNK_SIZE = 32; // 32 + 32 = 64 <= 65

function isIslandPoi(poi) {
  return ISLAND_KEYWORDS.test(poi.name || '') || ISLAND_KEYWORDS.test(poi.id || '');
}

function coordSignature(pois) {
  return pois.map((p) => `${p.id}:${p.lon},${p.lat}`).join('|');
}

function loadOsrmCache(provinceId, expectedSig) {
  const file = path.join(PATHS.osrmCacheDir, `${provinceId}.json`);
  if (!existsSync(file)) return null;
  try {
    const data = JSON.parse(readFileSync(file, 'utf8'));
    if (data && data.signature === expectedSig && Array.isArray(data.durations) && Array.isArray(data.distances)) {
      return { durations: data.durations, distances: data.distances };
    }
  } catch {
    // ignore corrupt cache
  }
  return null;
}

function saveOsrmCache(provinceId, signature, durations, distances) {
  mkdirSync(PATHS.osrmCacheDir, { recursive: true });
  const file = path.join(PATHS.osrmCacheDir, `${provinceId}.json`);
  writeFileSync(file, JSON.stringify({ provinceId, signature, durations, distances }), 'utf8');
}

async function fetchOsrmFullMatrix(provinceId, provincePois) {
  const n = provincePois.length;
  const sig = coordSignature(provincePois);
  const cached = loadOsrmCache(provinceId, sig);
  if (cached) {
    log('INFO', `  OSRM cache hit for ${provinceId} (n=${n})`);
    return { ...cached, fromCache: true };
  }

  const durations = Array.from({ length: n }, () => new Array(n).fill(null));
  const distances = Array.from({ length: n }, () => new Array(n).fill(null));
  let anySuccess = false;

  if (n <= MAX_SINGLE_BATCH) {
    const coordStr = provincePois.map((p) => `${p.lon},${p.lat}`).join(';');
    const url = `${ENDPOINTS.osrmTable}/${coordStr}?annotations=duration,distance`;
    try {
      const res = await fetchJsonWithRetry(url, { timeoutMs: 30000 }, 3);
      if (res?.code === 'Ok' && Array.isArray(res.durations) && Array.isArray(res.distances)) {
        for (let i = 0; i < n; i++) {
          for (let j = 0; j < n; j++) {
            durations[i][j] = res.durations[i]?.[j] ?? null;
            distances[i][j] = res.distances[i]?.[j] ?? null;
          }
        }
        anySuccess = true;
      }
    } catch (err) {
      log('WARN', `  OSRM single-batch failed for ${provinceId} (n=${n}): ${err.message}`);
    }
  } else {
    const chunks = [];
    for (let start = 0; start < n; start += CHUNK_SIZE) {
      const idxs = [];
      for (let i = start; i < Math.min(n, start + CHUNK_SIZE); i++) idxs.push(i);
      chunks.push(idxs);
    }
    for (let bi = 0; bi < chunks.length; bi++) {
      for (let bj = bi; bj < chunks.length; bj++) {
        const combined = bi === bj ? chunks[bi] : [...chunks[bi], ...chunks[bj]];
        const coordStr = combined.map((idx) => `${provincePois[idx].lon},${provincePois[idx].lat}`).join(';');
        const url = `${ENDPOINTS.osrmTable}/${coordStr}?annotations=duration,distance`;
        try {
          const res = await fetchJsonWithRetry(url, { timeoutMs: 30000 }, 3);
          if (res?.code === 'Ok' && Array.isArray(res.durations) && Array.isArray(res.distances)) {
            anySuccess = true;
            for (let li = 0; li < combined.length; li++) {
              const gi = combined[li];
              for (let lj = 0; lj < combined.length; lj++) {
                const gj = combined[lj];
                if (durations[gi][gj] === null && res.durations[li]?.[lj] != null) durations[gi][gj] = res.durations[li][lj];
                if (distances[gi][gj] === null && res.distances[li]?.[lj] != null) distances[gi][gj] = res.distances[li][lj];
              }
            }
          }
        } catch (err) {
          log('WARN', `  OSRM block (${bi},${bj}) failed for ${provinceId}: ${err.message}`);
        }
        await sleep(1500);
      }
    }
  }

  if (anySuccess) {
    saveOsrmCache(provinceId, sig, durations, distances);
  }
  return { durations: anySuccess ? durations : null, distances: anySuccess ? distances : null, fromCache: false };
}

/**
 * Build FULL undirected edge matrix n*(n-1)/2 for a province (from < to, 0 duplicates, 0 missing pairs).
 * Recalculates all edges from scratch (ignores legacy seed edges per Plan v4 Section 8).
 */
export async function buildProvinceEdges(provinceId, provincePois, _legacySeedIndex = null, options = {}) {
  if (!Array.isArray(provincePois) || provincePois.length < 2) {
    return options.returnMeta ? { edges: [], estimatedLogs: [], fromCache: true } : [];
  }

  const n = provincePois.length;
  let durations = null;
  let distances = null;
  let fromCache = true;

  if (!options.skipOsrm) {
    const res = await fetchOsrmFullMatrix(provinceId, provincePois);
    durations = res.durations;
    distances = res.distances;
    fromCache = res.fromCache;
  }

  const edgeMap = new Map();
  const estimatedLogs = [];

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const a = provincePois[i];
      const b = provincePois[j];
      if (!a?.id || !b?.id || a.id === b.id) continue;

      const [from, to] = a.id < b.id ? [a.id, b.id] : [b.id, a.id];
      const key = `${from}|${to}`;
      if (edgeMap.has(key)) continue;

      const straightKm = haversineKm(a.lat, a.lon, b.lat, b.lon);
      const islandHop = isIslandPoi(a) !== isIslandPoi(b);
      let km = null;
      let minutes = null;
      let estReason = null;

      if (!islandHop && durations && distances) {
        const d1 = distances[i]?.[j];
        const d2 = distances[j]?.[i];
        const t1 = durations[i]?.[j];
        const t2 = durations[j]?.[i];
        const validD = [d1, d2].filter((v) => typeof v === 'number' && Number.isFinite(v));
        const validT = [t1, t2].filter((v) => typeof v === 'number' && Number.isFinite(v));
        if (validD.length > 0 && validT.length > 0) {
          const avgMeters = validD.reduce((s, v) => s + v, 0) / validD.length;
          const avgSec = validT.reduce((s, v) => s + v, 0) / validT.length;
          // Sanity check against OSRM island snapping anomalies
          if (avgMeters >= 30 && avgMeters / 1000 <= Math.max(25, straightKm * 4.0)) {
            km = Number(Math.max(0.1, avgMeters / 1000).toFixed(2));
            minutes = Math.max(1, Math.round(avgSec / 60));
          } else {
            estReason = 'osrm_anomaly_fallback';
          }
        } else {
          estReason = 'osrm_null_cell';
        }
      } else if (islandHop) {
        estReason = 'island_ferry_hop';
      } else {
        estReason = 'osrm_unavailable';
      }

      if (km === null || minutes === null) {
        km = Number(Math.max(0.1, straightKm * 1.3).toFixed(2));
        if (islandHop) {
          minutes = Math.max(25, Math.round((km / 28) * 60 + 25));
        } else {
          minutes = Math.max(1, Math.round((km / 40) * 60));
        }
        estimatedLogs.push({ province_id: provinceId, from, to, reason: estReason, km, minutes });
      }

      const cost_vnd = Math.max(PRICING.free_price_vnd, Math.round(km * 12) * 1000);
      edgeMap.set(key, { from, to, minutes, km, cost_vnd });
    }
  }

  const edges = [...edgeMap.values()].sort((x, y) =>
    x.from !== y.from ? (x.from < y.from ? -1 : 1) : (x.to < y.to ? -1 : 1)
  );

  if (!options.skipOsrm && !fromCache && !options.noSleep) {
    await sleep(DELAY.between_osrm_ms);
  }

  if (options.returnMeta) {
    return { edges, estimatedLogs, fromCache };
  }
  return edges;
}

export function writeEstimatedEdgesCsv(estimatedLogs, filePath = PATHS.canhUocLuongCsv) {
  mkdirSync(path.dirname(filePath), { recursive: true });
  const header = 'province_id,from,to,reason,km,minutes,cost_vnd\n';
  const lines = estimatedLogs.map((r) => {
    const cost = Math.max(PRICING.free_price_vnd, Math.round(r.km * 12) * 1000);
    return `${r.province_id},${r.from},${r.to},${r.reason},${r.km},${r.minutes},${cost}`;
  });
  writeFileSync(filePath, header + lines.join('\n') + (lines.length ? '\n' : ''), 'utf8');
}
