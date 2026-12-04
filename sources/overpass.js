// ============================================================
//  OVERPASS SCRAPER - Targeted gap-fill OpenStreetMap query
// ============================================================

import { ENDPOINTS } from '../config.js';
import { fetchJsonWithRetry, log } from '../utils.js';
import { belongsToProvince } from './geo.js';

function buildTargetedGapQuery(lat, lon, missingTypes, radiusMeters = 25000) {
  const parts = [];
  if (missingTypes.has('pharmacy')) {
    parts.push(`node(around:${radiusMeters},${lat},${lon})["amenity"="pharmacy"]["name"];`);
  }
  if (missingTypes.has('shop')) {
    parts.push(`node(around:${radiusMeters},${lat},${lon})["shop"~"^(mall|department_store|supermarket|gift|craft)$"]["name"];`);
    parts.push(`way(around:${radiusMeters},${lat},${lon})["shop"~"^(mall|department_store|supermarket)$"]["name"];`);
  }
  if (missingTypes.has('experience')) {
    parts.push(`node(around:${radiusMeters},${lat},${lon})["amenity"="marketplace"]["name"];`);
    parts.push(`way(around:${radiusMeters},${lat},${lon})["amenity"="marketplace"]["name"];`);
  }
  if (missingTypes.has('restaurant')) {
    parts.push(`node(around:${radiusMeters},${lat},${lon})["amenity"~"^(restaurant|cafe)$"]["name"];`);
  }
  if (missingTypes.has('lodging')) {
    parts.push(`node(around:${radiusMeters},${lat},${lon})["tourism"~"^(hotel|resort|guest_house|hostel)$"]["name"];`);
  }
  if (missingTypes.has('hospital')) {
    parts.push(`node(around:${radiusMeters},${lat},${lon})["amenity"="hospital"]["name"];`);
    parts.push(`way(around:${radiusMeters},${lat},${lon})["amenity"="hospital"]["name"];`);
  }
  if (missingTypes.has('transport_hub')) {
    parts.push(`node(around:${radiusMeters},${lat},${lon})["amenity"~"^(bus_station|ferry_terminal)$"]["name"];`);
    parts.push(`node(around:${radiusMeters},${lat},${lon})["railway"="station"]["name"];`);
  }
  if (missingTypes.has('attraction')) {
    parts.push(`node(around:${radiusMeters},${lat},${lon})["tourism"~"^(attraction|museum|viewpoint)$"]["name"];`);
    parts.push(`node(around:${radiusMeters},${lat},${lon})["leisure"~"^(park|garden)$"]["name"];`);
  }
  if (parts.length === 0) return null;
  return `[out:json][timeout:10];\n(\n  ${parts.join('\n  ')}\n);\nout center 80;`;
}

export async function fetchOsmGapFill(province, featureById, missingTypes) {
  if (!missingTypes || missingTypes.size === 0) return [];
  const [lat, lon] = province.center || [16, 106];
  const ql = buildTargetedGapQuery(lat, lon, missingTypes, 25000);
  if (!ql) return [];

  let elements = [];
  for (const endpoint of [ENDPOINTS.overpass[0]]) {
    try {
      const data = await fetchJsonWithRetry(
        endpoint,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: 'data=' + encodeURIComponent(ql),
          timeoutMs: 11000,
        },
        1
      );
      if (data && Array.isArray(data.elements)) {
        elements = data.elements;
        break;
      }
    } catch (err) {
      log('WARN', `  Overpass gap-fill skipped for ${province.id}: ${err.message}`);
    }
  }

  const results = [];
  for (const el of elements) {
    const cLat = typeof el.lat === 'number' ? el.lat : el.center?.lat;
    const cLon = typeof el.lon === 'number' ? el.lon : el.center?.lon;
    if (typeof cLat !== 'number' || typeof cLon !== 'number') continue;
    const tags = el.tags || {};
    const name = (tags['name:vi'] || tags.name || '').trim();
    if (!name || name.length < 3) continue;
    if (!belongsToProvince(cLat, cLon, province, featureById)) continue;

    results.push({
      osmType: el.type,
      osmId: el.id,
      name,
      lat: Number(cLat.toFixed(6)),
      lon: Number(cLon.toFixed(6)),
      osmTags: tags,
      source: `https://www.openstreetmap.org/${el.type}/${el.id}`,
    });
  }
  return results;
}
