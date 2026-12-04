// ============================================================
//  OSRM - Intra-province travel time (minutes) & distance (km)
// ============================================================

import { ENDPOINTS, DELAY, PRICING } from '../config.js';
import { fetchJsonWithRetry, sleep, log } from '../utils.js';
import { haversineKm } from './geo.js';

const ISLAND_KEYWORDS = /(cô tô|co to|cát bà|cat ba|phú quốc|phu quoc|côn đảo|con dao|lý sơn|ly son|bạch long vĩ|nam du|hòn sơn|hòn tre|đảo ngọc|cù lao chàm)/i;

function isIslandPoi(poi) {
  return ISLAND_KEYWORDS.test(poi.name || '') || ISLAND_KEYWORDS.test(poi.id || '');
}

/**
 * Compute undirected intra-province edges using OSRM Table API.
 * Stores each pair once (i < j), symmetric average, minutes >= 1, km >= 0.1.
 */
export async function buildProvinceEdges(provinceId, provincePois, seedEdgeIndex) {
  if (!Array.isArray(provincePois) || provincePois.length < 2) return [];

  let durations = null;
  let distances = null;

  // OSRM public demo supports up to ~100 coords cleanly in 1 GET request
  if (provincePois.length <= 60) {
    try {
      const coordStr = provincePois.map((p) => `${p.lon},${p.lat}`).join(';');
      const url = `${ENDPOINTS.osrmTable}/${coordStr}?annotations=duration,distance`;
      const res = await fetchJsonWithRetry(url, { timeoutMs: 25000 }, 2);
      if (res?.code === 'Ok' && Array.isArray(res.durations) && Array.isArray(res.distances)) {
        durations = res.durations;
        distances = res.distances;
      }
    } catch (err) {
      log('WARN', `  OSRM failed for ${provinceId}, using Haversine fallback: ${err.message}`);
    }
  }

  const edges = [];
  for (let i = 0; i < provincePois.length; i++) {
    for (let j = i + 1; j < provincePois.length; j++) {
      const a = provincePois[i];
      const b = provincePois[j];
      const seedKey = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
      const existing = seedEdgeIndex.get(seedKey);

      if (existing && typeof existing.minutes === 'number' && typeof existing.km === 'number' && typeof existing.cost_vnd === 'number' && existing.minutes > 0) {
        const kmVal = Math.max(0.1, existing.km);
        const costVal = existing.cost_vnd > 0
          ? existing.cost_vnd
          : Math.max(PRICING.min_price_vnd, Math.round(kmVal * PRICING.transport_vnd_per_km));
        edges.push({
          from: a.id,
          to: b.id,
          minutes: existing.minutes,
          km: kmVal,
          cost_vnd: costVal,
        });
        continue;
      }

      const straightKm = haversineKm(a.lat, a.lon, b.lat, b.lon);
      let km = null;
      let minutes = null;

      // Island-to-mainland pairs need ferry time rather than OSRM snap-to-mainland
      const islandHop = isIslandPoi(a) !== isIslandPoi(b);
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
          // Sanity check: OSRM snapping on remote islands can give weird 0m or >5x straightKm
          if (avgMeters >= 50 && avgMeters / 1000 <= Math.max(25, straightKm * 3.5)) {
            km = Number(Math.max(0.1, avgMeters / 1000).toFixed(1));
            minutes = Math.max(1, Math.round(avgSec / 60));
          }
        }
      }

      if (km === null || minutes === null) {
        if (islandHop) {
          km = Number(Math.max(1, straightKm * 1.15).toFixed(1));
          // High-speed boat/ferry ~28 km/h + 25 min boarding
          minutes = Math.max(25, Math.round((km / 28) * 60 + 25));
        } else {
          km = Number(Math.max(0.1, straightKm * 1.3).toFixed(1));
          minutes = Math.max(1, Math.round((km / 38) * 60));
        }
      }

      const cost_vnd = Math.max(PRICING.min_price_vnd, Math.round(km * PRICING.transport_vnd_per_km));
      edges.push({
        from: a.id,
        to: b.id,
        minutes,
        km,
        cost_vnd,
      });
    }
  }

  await sleep(DELAY.between_requests_ms / 2);
  return edges;
}
