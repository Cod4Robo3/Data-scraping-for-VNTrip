// ============================================================
//  DEDUPLICATOR - Spatial (<110m) and name deduplication
// ============================================================

import { DEDUP } from '../config.js';
import { normalizeName, toSnakeId } from '../utils.js';
import { haversineMeters } from '../sources/geo.js';

export function deduplicateProvincePois(candidates) {
  const accepted = [];

  for (const poi of candidates) {
    if (!poi || !poi.name || !Number.isFinite(poi.lat) || !Number.isFinite(poi.lon)) continue;
    const norm = normalizeName(poi.name);
    if (!norm) continue;

    let isDup = false;
    for (const existing of accepted) {
      const dist = haversineMeters(poi.lat, poi.lon, existing.lat, existing.lon);
      if (dist <= DEDUP.min_distance_meters) {
        isDup = true;
        break;
      }
      if (normalizeName(existing.name) === norm) {
        isDup = true;
        break;
      }
    }
    if (isDup) continue;

    accepted.push(poi);
  }

  return accepted;
}

export function finalizeIdsAndStripMeta(pois, globalUsedIds) {
  return pois.map((poi, idx) => {
    let id = poi.id || toSnakeId(poi.name);
    if (!id) id = `poi_${poi.province_id}_${idx + 1}`;
    if (!poi._isSeed && globalUsedIds.has(id)) {
      const withProv = `${id}_${poi.province_id}`;
      if (!globalUsedIds.has(withProv)) {
        id = withProv;
      } else {
        let k = 2;
        while (globalUsedIds.has(`${withProv}_${k}`)) k++;
        id = `${withProv}_${k}`;
      }
    }
    globalUsedIds.add(id);

    const clean = { ...poi, id };
    delete clean._isSeed;
    delete clean._priority;
    delete clean._isWorship;
    return clean;
  });
}
