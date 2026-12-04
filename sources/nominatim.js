// ============================================================
//  NOMINATIM SCRAPER - Reliable OSM structured & text search
// ============================================================

import { ENDPOINTS } from '../config.js';
import { fetchJsonWithRetry, sleep } from '../utils.js';
import { belongsToProvince } from './geo.js';

const STRUCTURED_QUERIES = [
  { q: '[amenity=hospital]', limit: 15 },
  { q: '[amenity=pharmacy]', limit: 20 },
  { q: '[amenity=bus_station]', limit: 15 },
  { q: '[railway=station]', limit: 10 },
  { q: '[aeroway=aerodrome]', limit: 5 },
  { q: '[amenity=marketplace]', limit: 20 },
  { q: '[shop=mall]', limit: 15 },
  { q: '[shop=supermarket]', limit: 20 },
  { q: '[tourism=hotel]', limit: 25 },
  { q: '[tourism=resort]', limit: 15 },
  { q: '[tourism=guest_house]', limit: 20 },
  { q: '[amenity=restaurant]', limit: 30 },
  { q: '[amenity=cafe]', limit: 20 },
  { q: '[tourism=attraction]', limit: 25 },
  { q: '[tourism=museum]', limit: 15 },
  { q: '[tourism=viewpoint]', limit: 15 },
  { q: '[leisure=park]', limit: 20 },
  { q: '[leisure=nature_reserve]', limit: 15 },
  { q: '[natural=waterfall]', limit: 15 },
  { q: '[natural=peak]', limit: 15 },
  { q: '[historic=monument]', limit: 20 },
  { q: '[amenity=place_of_worship]', limit: 20 },
];

const JUNK_NAME_RE = /(on small side street|aucune|rien\s*[àa]\s*voir|nothing to see|unnamed|no name|\btest\b|qua đường|bên trái|bên phải|nhà vệ sinh|toilet|\bwc\b|bãi đỗ xe|parking|điện lực|điên luc|tạp hóa|nhà riêng|^đi\s|^cột\s|^côt\s|\bvt\b|chủ nghĩa|đảng ủy|ubnd|ủy ban|\((xã|huyện|phường|thị trấn|thị xã|tỉnh|thành phố)\)|^(xã|huyện|phường|thị trấn|thị xã|tỉnh)\s|^nhà hàng$|^khách sạn$|^nhà nghỉ$|^quán ăn$|^nhà thuốc$|^siêu thị$|^chợ$|^bệnh viện$|^công viên$|^bến xe$|^nha hang$|^khach san$|^hotel$|^restaurant$|^pharmacy$|^supermarket$|^local bus station$)/i;
const NON_LATIN_SCRIPT_RE = /[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af\u0400-\u04ff\u0e00-\u0e7f]/;

function extractRealName(item, provinceName) {
  const nd = item.namedetails || {};
  const raw = (nd['name:vi'] || nd.name || item.name || '').normalize('NFC').trim();
  if (!raw || raw.length < 3) return null;
  if (NON_LATIN_SCRIPT_RE.test(raw)) return null;
  if (JUNK_NAME_RE.test(raw)) return null;
  if (provinceName && raw.toLowerCase() === provinceName.normalize('NFC').toLowerCase()) return null;
  return raw;
}

export async function fetchNominatimPoisForProvince(province, featureById) {
  const [minLon, minLat, maxLon, maxLat] = province.bbox;
  const viewbox = `${minLon},${maxLat},${maxLon},${minLat}`;
  const seen = new Set();
  const results = [];

  const addItem = (item) => {
    const name = extractRealName(item, province.name);
    if (!name) return;
    const lat = parseFloat(item.lat);
    const lon = parseFloat(item.lon);
    if (!belongsToProvince(lat, lon, province, featureById)) return;

    const osmType = item.osm_type || 'node';
    const osmId = item.osm_id || 0;
    const key = `${osmType}/${osmId || name}`;
    if (seen.has(key)) return;
    seen.add(key);

    const osmTags = { ...(item.extratags || {}) };
    if (item.category && item.type && !osmTags[item.category]) {
      osmTags[item.category] = item.type;
    }

    results.push({
      osmType,
      osmId,
      name,
      lat: Number(lat.toFixed(6)),
      lon: Number(lon.toFixed(6)),
      osmTags,
      source: osmId
        ? `https://www.openstreetmap.org/${osmType}/${osmId}`
        : `https://nominatim.openstreetmap.org/ui/search.html?q=${encodeURIComponent(name)}`,
    });
  };

  for (const spec of STRUCTURED_QUERIES) {
    const url = `${ENDPOINTS.nominatim}?q=${encodeURIComponent(spec.q)}&viewbox=${viewbox}&bounded=1&countrycodes=vn&format=jsonv2&extratags=1&namedetails=1&limit=${spec.limit}`;
    try {
      const data = await fetchJsonWithRetry(url, { timeoutMs: 12000 }, 2);
      if (Array.isArray(data)) {
        for (const item of data) addItem(item);
      }
    } catch {
      // continue
    }
    await sleep(1050);
  }

  // Targeted text queries for named pharmacies, markets, hotels, and landmarks
  const textQueries = [
    `nhà thuốc ${province.name}`,
    `siêu thị ${province.name}`,
    `chợ ${province.name}`,
    `bảo tàng ${province.name}`,
    `khu du lịch ${province.name}`,
    `bệnh viện ${province.name}`,
    province.id === 'dong_nai' ? 'Chợ Biên Hòa' : `thác ${province.name}`,
  ];
  for (const tq of textQueries) {
    const url = `${ENDPOINTS.nominatim}?q=${encodeURIComponent(tq)}&viewbox=${viewbox}&bounded=1&countrycodes=vn&format=jsonv2&extratags=1&namedetails=1&limit=10`;
    try {
      const data = await fetchJsonWithRetry(url, { timeoutMs: 12000 }, 2);
      if (Array.isArray(data)) {
        for (const item of data) addItem(item);
      }
    } catch {
      // ignore
    }
    await sleep(1050);
  }

  return results;
}
