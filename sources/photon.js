// ============================================================
//  PHOTON SCRAPER - Fast OSM-backed geocoder for all 8 types
// ============================================================

import { ENDPOINTS, PROVINCE_HUBS } from '../config.js';
import { fetchJsonWithRetry, sleep } from '../utils.js';
import { belongsToProvince } from './geo.js';

const PHOTON_QUERIES = [
  (name) => ({ q: `bệnh viện ${name}`, allowedValues: new Set(['hospital', 'clinic']) }),
  (name) => ({ q: `nhà thuốc ${name}`, allowedValues: new Set(['pharmacy']) }),
  (name) => ({ q: `quầy thuốc ${name}`, allowedValues: new Set(['pharmacy']) }),
  (name) => ({ q: `bến xe ${name}`, allowedValues: new Set(['bus_station', 'ferry_terminal', 'station', 'aerodrome']) }),
  (name) => ({ q: `nhà ga ${name}`, allowedValues: new Set(['station', 'halt']) }),
  (name) => ({ q: `chợ ${name}`, allowedValues: new Set(['marketplace']) }),
  (name) => ({ q: `khách sạn ${name}`, allowedValues: new Set(['hotel', 'resort', 'guest_house', 'hostel', 'motel']) }),
  (name) => ({ q: `homestay ${name}`, allowedValues: new Set(['guest_house', 'hostel', 'hotel', 'resort']) }),
  (name) => ({ q: `nhà hàng ${name}`, allowedValues: new Set(['restaurant', 'cafe', 'fast_food', 'food_court']) }),
  (name) => ({ q: `quán phở ${name}`, allowedValues: new Set(['restaurant', 'cafe', 'fast_food']) }),
  (name) => ({ q: `cà phê ${name}`, allowedValues: new Set(['cafe', 'restaurant']) }),
  (name) => ({ q: `bảo tàng ${name}`, allowedValues: new Set(['museum', 'attraction', 'gallery', 'monument', 'memorial']) }),
  (name) => ({ q: `khu du lịch ${name}`, allowedValues: new Set(['attraction', 'theme_park', 'park', 'nature_reserve', 'viewpoint', 'resort']) }),
  (name) => ({ q: `chùa ${name}`, allowedValues: new Set(['place_of_worship', 'temple', 'attraction']) }),
  (name) => ({ q: `công viên ${name}`, allowedValues: new Set(['park', 'garden', 'attraction']) }),
  (name) => ({ q: `siêu thị ${name}`, allowedValues: new Set(['supermarket', 'mall', 'department_store', 'gift', 'craft']) }),
  (name) => ({ q: `trung tâm thương mại ${name}`, allowedValues: new Set(['mall', 'department_store', 'supermarket', 'marketplace']) }),
];

function photonTypeToOsmTags(osmKey, osmValue) {
  const tags = {};
  if (osmKey && osmValue) tags[osmKey] = osmValue;
  return tags;
}

export async function fetchPhotonPoisForProvince(province, featureById) {
  const hubs = [
    province.center,
    ...(PROVINCE_HUBS[province.id] || []),
  ].filter((c) => Array.isArray(c) && c.length === 2).slice(0, 2);

  const seen = new Set();
  const results = [];

  for (let hIdx = 0; hIdx < hubs.length; hIdx++) {
    const [lat, lon] = hubs[hIdx];
    const queries = hIdx === 0 ? PHOTON_QUERIES : PHOTON_QUERIES.slice(0, 10);

    for (const makeQuery of queries) {
      const { q, allowedValues } = makeQuery(province.name);
      const url = `${ENDPOINTS.photon}?q=${encodeURIComponent(q)}&lat=${lat}&lon=${lon}&limit=10`;
      try {
        const data = await fetchJsonWithRetry(url, { timeoutMs: 7000 }, 1);
        const features = data?.features || [];
        for (const f of features) {
          const props = f.properties || {};
          const coords = f.geometry?.coordinates;
          if (!Array.isArray(coords) || coords.length < 2) continue;
          const [pLon, pLat] = coords;
          const pName = (props.name || '').trim();
          if (!pName || pName.length < 3) continue;

          const osmKey = props.osm_key;
          const osmVal = props.osm_value;
          if (!allowedValues.has(osmVal)) continue;
          if (!belongsToProvince(pLat, pLon, province, featureById)) continue;

          const osmType = props.osm_type === 'W' ? 'way' : props.osm_type === 'R' ? 'relation' : 'node';
          const key = `${osmType}/${props.osm_id || pName}`;
          if (seen.has(key)) continue;
          seen.add(key);

          results.push({
            osmType,
            osmId: props.osm_id || 0,
            name: pName,
            lat: Number(pLat.toFixed(6)),
            lon: Number(pLon.toFixed(6)),
            osmTags: photonTypeToOsmTags(osmKey, osmVal),
            source: props.osm_id
              ? `https://www.openstreetmap.org/${osmType}/${props.osm_id}`
              : `https://photon.komoot.io/?q=${encodeURIComponent(pName)}`,
          });
        }
      } catch {
        // skip single query error
      }
      await sleep(120);
    }
  }

  // Also query generic Photon without province name bias right at center for sparse pharmacy/shop/marketplace
  const [cLat, cLon] = province.center || [16, 106];
  for (const [q, allowedValues] of [
    ['nhà thuốc', new Set(['pharmacy'])],
    ['siêu thị', new Set(['supermarket', 'mall', 'department_store'])],
    ['chợ', new Set(['marketplace'])],
  ]) {
    const url = `${ENDPOINTS.photon}?q=${encodeURIComponent(q)}&lat=${cLat}&lon=${cLon}&limit=8`;
    try {
      const data = await fetchJsonWithRetry(url, { timeoutMs: 7000 }, 1);
      for (const f of data?.features || []) {
        const props = f.properties || {};
        const coords = f.geometry?.coordinates;
        if (!Array.isArray(coords) || coords.length < 2) continue;
        const [pLon, pLat] = coords;
        const pName = (props.name || '').trim();
        if (!pName || pName.length < 3) continue;
        if (!allowedValues.has(props.osm_value)) continue;
        if (!belongsToProvince(pLat, pLon, province, featureById)) continue;
        const osmType = props.osm_type === 'W' ? 'way' : props.osm_type === 'R' ? 'relation' : 'node';
        const key = `${osmType}/${props.osm_id || pName}`;
        if (seen.has(key)) continue;
        seen.add(key);
        results.push({
          osmType,
          osmId: props.osm_id || 0,
          name: pName,
          lat: Number(pLat.toFixed(6)),
          lon: Number(pLon.toFixed(6)),
          osmTags: photonTypeToOsmTags(props.osm_key, props.osm_value),
          source: props.osm_id
            ? `https://www.openstreetmap.org/${osmType}/${props.osm_id}`
            : `https://photon.komoot.io/?q=${encodeURIComponent(pName)}`,
        });
      }
    } catch {
      // ignore
    }
    await sleep(120);
  }

  return results;
}
