// ============================================================
//  OVERPASS SCRAPER v4.0 - Plan v4 Section 5.1 & Section 7
//  - POST with User-Agent: VietNamTrip-DataBot/4.0 (...)
//  - Respectful backoff on 406/429/504
//  - Requires trustworthy OSM tags (wikidata/wikipedia/website) for visits
// ============================================================

import { ENDPOINTS, PROVINCE_HUBS } from '../config.js';
import { fetchJsonWithRetry, sleep, log } from '../utils.js';
import { belongsToProvince } from './geo.js';
import { isJunkName } from '../pipeline/hygiene.js';

function buildGroupQuery(lat, lon, groupTypes, radiusMeters = 18000) {
  const parts = [];
  if (groupTypes.has('pharmacy')) {
    parts.push(`node(around:${radiusMeters},${lat},${lon})["amenity"="pharmacy"]["name"];`);
  }
  if (groupTypes.has('hospital')) {
    parts.push(`node(around:${radiusMeters},${lat},${lon})["amenity"="hospital"]["name"];`);
    parts.push(`way(around:${radiusMeters},${lat},${lon})["amenity"="hospital"]["name"];`);
  }
  if (groupTypes.has('shop')) {
    parts.push(`node(around:${radiusMeters},${lat},${lon})["shop"~"^(mall|department_store|supermarket|gift|craft)$"]["name"];`);
    parts.push(`way(around:${radiusMeters},${lat},${lon})["shop"~"^(mall|department_store|supermarket)$"]["name"];`);
  }
  if (groupTypes.has('experience')) {
    parts.push(`node(around:${radiusMeters},${lat},${lon})["aerialway"="station"]["name"];`);
    parts.push(`node(around:${radiusMeters},${lat},${lon})["craft"]["name"];`);
    parts.push(`node(around:${radiusMeters},${lat},${lon})["natural"="hot_spring"]["name"];`);
    parts.push(`node(around:${radiusMeters},${lat},${lon})["leisure"~"^(water_park|spa|marina)$"]["name"];`);
    parts.push(`way(around:${radiusMeters},${lat},${lon})["tourism"="theme_park"]["name"];`);
    parts.push(`node(around:${radiusMeters},${lat},${lon})["amenity"="marketplace"]["name"]["wikidata"];`);
  }
  if (groupTypes.has('restaurant')) {
    parts.push(`node(around:${radiusMeters},${lat},${lon})["amenity"="restaurant"]["name"];`);
  }
  if (groupTypes.has('lodging')) {
    parts.push(`node(around:${radiusMeters},${lat},${lon})["tourism"~"^(hotel|resort|guest_house|hostel)$"]["name"];`);
    parts.push(`way(around:${radiusMeters},${lat},${lon})["tourism"~"^(hotel|resort)$"]["name"];`);
  }
  if (groupTypes.has('transport_hub')) {
    parts.push(`node(around:${radiusMeters},${lat},${lon})["amenity"~"^(bus_station|ferry_terminal)$"]["name"];`);
    parts.push(`node(around:${radiusMeters},${lat},${lon})["railway"="station"]["name"];`);
    parts.push(`way(around:${radiusMeters},${lat},${lon})["aeroway"="aerodrome"]["name"];`);
  }
  if (groupTypes.has('attraction')) {
    parts.push(`node(around:${radiusMeters},${lat},${lon})["natural"~"^(beach|waterfall|cave_entrance|hot_spring)$"]["name"];`);
    parts.push(`way(around:${radiusMeters},${lat},${lon})["natural"="beach"]["name"];`);
    parts.push(`way(around:${radiusMeters},${lat},${lon})["boundary"="national_park"]["name"];`);
    parts.push(`node(around:${radiusMeters},${lat},${lon})["tourism"~"^(museum|viewpoint)$"]["name"];`);
    parts.push(`node(around:${radiusMeters},${lat},${lon})["historic"]["name"]["wikidata"];`);
    parts.push(`node(around:${radiusMeters},${lat},${lon})["amenity"="place_of_worship"]["name"]["wikidata"];`);
  }
  if (parts.length === 0) return null;
  return `[out:json][timeout:18];\n(\n  ${parts.join('\n  ')}\n);\nout center 80;`;
}

async function runOverpassQl(ql) {
  for (const endpoint of ENDPOINTS.overpass) {
    try {
      const data = await fetchJsonWithRetry(
        endpoint,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: 'data=' + encodeURIComponent(ql),
          timeoutMs: 20000,
        },
        2
      );
      if (data && Array.isArray(data.elements)) {
        return data.elements;
      }
    } catch (err) {
      if (/406|429|504/.test(err.message)) {
        log('WARN', `  Overpass rate/timeout (${err.message}); backing off 4s...`);
        await sleep(4000);
      }
    }
  }
  return [];
}

function isTrustworthyVisit(tags) {
  if (tags.wikidata || tags.wikipedia || tags.website || tags['contact:website']) return true;
  if (tags.natural && /^(beach|waterfall|cave_entrance|hot_spring)$/.test(tags.natural)) return true;
  if (tags.boundary === 'national_park' || tags.leisure === 'nature_reserve') return true;
  if (tags.tourism === 'museum' || tags.tourism === 'theme_park' || tags.aerialway === 'station') return true;
  return false;
}

export async function fetchOsmGapFill(province, featureById, missingTypes) {
  if (!missingTypes || missingTypes.size === 0) return [];

  const hubs = PROVINCE_HUBS[province.id] && PROVINCE_HUBS[province.id].length > 0
    ? PROVINCE_HUBS[province.id]
    : [province.center || [16, 106]];

  const typeArr = [...missingTypes];
  const groups = [];
  for (let i = 0; i < typeArr.length; i += 3) {
    groups.push(new Set(typeArr.slice(i, i + 3)));
  }

  const seen = new Set();
  const results = [];

  for (const [lat, lon] of hubs) {
    for (const grp of groups) {
      const ql = buildGroupQuery(lat, lon, grp, 18000);
      if (!ql) continue;
      const elements = await runOverpassQl(ql);

      for (const el of elements) {
        const cLat = typeof el.lat === 'number' ? el.lat : el.center?.lat;
        const cLon = typeof el.lon === 'number' ? el.lon : el.center?.lon;
        if (typeof cLat !== 'number' || typeof cLon !== 'number') continue;
        const tags = el.tags || {};
        const name = (tags['name:vi'] || tags.name || '').normalize('NFC').trim();
        if (isJunkName(name, province.name)) continue;
        if (!belongsToProvince(cLat, cLon, province, featureById)) continue;

        // Plan v4 Section 5.1: visits must have trustworthy evidence
        const isAux = tags.amenity === 'hospital' || tags.amenity === 'pharmacy' || tags.amenity === 'restaurant' ||
          tags.amenity === 'bus_station' || tags.amenity === 'ferry_terminal' || tags.railway === 'station' ||
          tags.aeroway === 'aerodrome' || tags.shop || (tags.tourism && /^(hotel|resort|guest_house|hostel)$/.test(tags.tourism));
        if (!isAux && !isTrustworthyVisit(tags)) continue;

        const key = `${el.type}/${el.id}`;
        if (seen.has(key)) continue;
        seen.add(key);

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
      await sleep(1200);
    }
  }

  return results;
}
