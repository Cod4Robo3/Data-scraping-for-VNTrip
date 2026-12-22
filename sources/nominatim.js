// ============================================================
//  NOMINATIM LOOKUP v4.0 - Single-name coordinate lookup ONLY
//  Plan v4 Section 7:
//    - NEVER bulk-scan hubs (forbidden by OSM Nominatim policy)
//    - Max 1 req/sec, single-threaded, cached in output/cache/nominatim.json
// ============================================================

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { ENDPOINTS, PATHS } from '../config.js';
import { fetchJsonWithRetry, sleep } from '../utils.js';
import { belongsToProvince } from './geo.js';

let lastCallTs = 0;

function loadCache() {
  if (!existsSync(PATHS.nominatimCacheJson)) return {};
  try {
    return JSON.parse(readFileSync(PATHS.nominatimCacheJson, 'utf8'));
  } catch {
    return {};
  }
}

function saveCache(cache) {
  mkdirSync(PATHS.cacheDir, { recursive: true });
  writeFileSync(PATHS.nominatimCacheJson, JSON.stringify(cache, null, 2), 'utf8');
}

/**
 * Look up a single specific place name inside a province (cached, <= 1 req/sec).
 */
export async function lookupNominatimName(placeName, province, featureById) {
  const query = `${placeName}, ${province.name}, Vietnam`;
  const cache = loadCache();
  const cacheKey = `${province.id}|${placeName.trim().toLowerCase()}`;
  if (cacheKey in cache) return cache[cacheKey];

  const now = Date.now();
  const wait = Math.max(0, 1100 - (now - lastCallTs));
  if (wait > 0) await sleep(wait);
  lastCallTs = Date.now();

  const [minLon, minLat, maxLon, maxLat] = province.bbox;
  const viewbox = `${minLon},${maxLat},${maxLon},${minLat}`;
  const url = `${ENDPOINTS.nominatim}?q=${encodeURIComponent(query)}&viewbox=${viewbox}&bounded=1&countrycodes=vn&format=jsonv2&extratags=1&namedetails=1&limit=3`;

  try {
    const data = await fetchJsonWithRetry(url, { timeoutMs: 12000 }, 2);
    let found = null;
    if (Array.isArray(data)) {
      for (const item of data) {
        const lat = parseFloat(item.lat);
        const lon = parseFloat(item.lon);
        if (!belongsToProvince(lat, lon, province, featureById)) continue;
        const osmType = item.osm_type || 'node';
        const osmId = item.osm_id || 0;
        found = {
          osmType,
          osmId,
          name: (item.namedetails?.['name:vi'] || item.namedetails?.name || placeName).normalize('NFC').trim(),
          lat: Number(lat.toFixed(6)),
          lon: Number(lon.toFixed(6)),
          osmTags: item.extratags || {},
          source: osmId
            ? `https://www.openstreetmap.org/${osmType}/${osmId}`
            : `https://nominatim.openstreetmap.org/ui/search.html?q=${encodeURIComponent(query)}`,
        };
        break;
      }
    }
    cache[cacheKey] = found;
    saveCache(cache);
    return found;
  } catch {
    return null;
  }
}

// Legacy export stub (Plan v4 forbids Nominatim bulk hub scanning; use Overpass instead)
export async function fetchNominatimPoisForProvince() {
  return [];
}
