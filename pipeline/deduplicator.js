// ============================================================
//  DEDUPLICATOR v4.0 - Spatial (150m visits / 115m aux) & name dedup
//  Preserves 14 PINNED_TEST_IDS & surviving baseline/curated IDs
// ============================================================

import { DEDUP, PINNED_TEST_IDS } from '../config.js';
import { normalizeName, toSnakeId } from '../utils.js';
import { haversineMeters } from '../sources/geo.js';

const isVisit = (p) => p?.type === 'attraction' || p?.type === 'experience';

export function deduplicateProvincePois(candidates) {
  const ordered = [...candidates].sort((a, b) => (b?._priority || 0) - (a?._priority || 0));
  const accepted = [];
  const acceptedIds = new Set();

  for (const poi of ordered) {
    if (!poi || !poi.name || !Number.isFinite(poi.lat) || !Number.isFinite(poi.lon)) continue;
    const norm = normalizeName(poi.name);
    if (!norm) continue;

    if (poi.id && acceptedIds.has(poi.id)) continue;

    const isPinned = PINNED_TEST_IDS.has(poi.id);
    let isDup = false;
    if (!isPinned) {
      for (const existing of accepted) {
        const dist = haversineMeters(poi.lat, poi.lon, existing.lat, existing.lon);
        const minMeters = isVisit(poi) && isVisit(existing)
          ? DEDUP.min_visit_distance_meters
          : DEDUP.min_distance_meters;
        if (dist <= minMeters) {
          isDup = true;
          break;
        }
        if (normalizeName(existing.name) === norm) {
          isDup = true;
          break;
        }
      }
    }
    if (isDup) continue;

    accepted.push(poi);
    if (poi.id) acceptedIds.add(poi.id);
  }

  return accepted;
}

export function finalizeIdsAndStripMeta(pois, globalIdRegistry) {
  const isMap = globalIdRegistry instanceof Map;
  const usedInCurrentCall = new Set();

  const isTakenByOther = (id, provId, isProtected) => {
    if (usedInCurrentCall.has(id)) return true;
    if (!globalIdRegistry) return false;
    if (isMap) {
      const owner = globalIdRegistry.get(id);
      return Boolean(owner && owner !== provId);
    }
    return !isProtected && globalIdRegistry.has(id);
  };

  const registerId = (id, provId) => {
    usedInCurrentCall.add(id);
    if (!globalIdRegistry) return;
    if (isMap) globalIdRegistry.set(id, provId);
    else globalIdRegistry.add(id);
  };

  return pois.map((poi, idx) => {
    let id = poi.id || toSnakeId(poi.name);
    if (!id) id = `poi_${poi.province_id}_${idx + 1}`;

    const isProtected = Boolean(poi._isPinned || poi._isCurated || poi._isBaseline);
    if (!PINNED_TEST_IDS.has(id) && isTakenByOther(id, poi.province_id, isProtected)) {
      const withProv = id.endsWith(`_${poi.province_id}`) ? id : `${id}_${poi.province_id}`;
      if (!isTakenByOther(withProv, poi.province_id, false)) {
        id = withProv;
      } else {
        let k = 2;
        while (isTakenByOther(`${withProv}_${k}`, poi.province_id, false)) k++;
        id = `${withProv}_${k}`;
      }
    }
    registerId(id, poi.province_id);

    const clean = { ...poi, id };
    delete clean._isPinned;
    delete clean._isSeed;
    delete clean._isCurated;
    delete clean._isBaseline;
    delete clean._dropWhenReplaced;
    delete clean._priority;
    delete clean._isWorship;
    delete clean.wiki_title;
    delete clean._estimatedFields;
    // Plan v4 Section 6: omit popularity when null/unknown (code uses neutral 0.5)
    if (clean.popularity == null) {
      delete clean.popularity;
    }
    return clean;
  });
}
