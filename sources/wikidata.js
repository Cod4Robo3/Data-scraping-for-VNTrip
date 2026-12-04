// ============================================================
//  WIKIDATA & WIKIPEDIA - Strictly filtered real landmarks only
// ============================================================

import { ENDPOINTS, DELAY, PROVINCE_HUBS } from '../config.js';
import { fetchJsonWithRetry, sleep, log } from '../utils.js';
import { belongsToProvince } from './geo.js';

const LANDMARK_TITLE_RE = /(chùa|đền|miếu|đình\s|nhà thờ|thiền viện|tu viện|tịnh xá|bảo tàng|di tích|cố đô|thành cổ|kinh thành|lăng\s|dinh\s|biệt điện|nhà cổ|thác\s|suối\s|hồ\s|đầm\s|núi\s|đỉnh\s|đèo\s|hang\s|động\s|vườn quốc gia|khu bảo tồn|khu du lịch|công viên|vườn hoa|thung lũng|bãi biển|biển\s|vịnh\s|đảo\s|cù lao|hòn\s|chợ\s|phố cổ|phố đi bộ|làng cổ|làng nghề|quảng trường|tượng đài|đài tưởng niệm|tháp\s|nhà hát|cầu\s|cảng\s|sân bay|nhà ga|suối khoáng)/i;
const ADMIN_TITLE_RE = /(\((xã|huyện|phường|thị trấn|thị xã|tỉnh|thành phố)\)|^(xã|huyện|phường|thị trấn|thị xã|tỉnh|thành phố|thôn|bản|ấp|xóm|trường)\s|trung học phổ thông|tiểu học|mầm non)/i;

function parseWktPoint(wkt) {
  const m = String(wkt || '').match(/Point\(([-\d.]+)\s+([-\d.]+)\)/i);
  if (!m) return null;
  return { lon: parseFloat(m[1]), lat: parseFloat(m[2]) };
}

function sitelinksToPopularity(sitelinks) {
  const n = Number(sitelinks) || 1;
  const raw = 0.65 + Math.min(0.31, Math.log2(n + 1) * 0.068);
  return Number(raw.toFixed(2));
}

function buildSparqlQuery(bbox) {
  const [minLon, minLat, maxLon, maxLat] = bbox;
  return `SELECT DISTINCT ?item ?itemLabel ?coord ?sitelinks ?instanceLabel ?article WHERE {
  ?item wdt:P625 ?coord ;
        wikibase:sitelinks ?sitelinks .
  FILTER(?sitelinks >= 2)
  ?item wdt:P31/wdt:P279* ?cls .
  VALUES ?cls {
    wd:Q570116 wd:Q33506 wd:Q46169 wd:Q839954
    wd:Q34038 wd:Q35509 wd:Q8502 wd:Q23397 wd:Q40080
    wd:Q16970 wd:Q44539 wd:Q22698 wd:Q32815
    wd:Q4989906 wd:Q2065736
  }
  FILTER NOT EXISTS { ?item wdt:P31/wdt:P279* wd:Q56061 }
  FILTER NOT EXISTS { ?item wdt:P31/wdt:P279* wd:Q486972 }
  FILTER NOT EXISTS { ?item wdt:P31/wdt:P279* wd:Q3914 }
  SERVICE wikibase:box {
    ?item wdt:P625 ?coord .
    bd:serviceParam wikibase:cornerSouthWest "Point(${minLon} ${minLat})"^^geo:wktLiteral .
    bd:serviceParam wikibase:cornerNorthEast "Point(${maxLon} ${maxLat})"^^geo:wktLiteral .
  }
  OPTIONAL { ?item wdt:P31 ?instance . }
  OPTIONAL {
    ?article schema:about ?item ;
             schema:isPartOf <https://vi.wikipedia.org/> .
  }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "vi,en". }
}
ORDER BY DESC(?sitelinks)
LIMIT 50`;
}

export async function fetchWikidataLandmarks(province, featureById) {
  const items = [];
  const normProvName = province.name.normalize('NFC').toLowerCase();

  try {
    const sparql = buildSparqlQuery(province.bbox);
    const url = `${ENDPOINTS.wikidataSparql}?format=json&query=${encodeURIComponent(sparql)}`;
    const data = await fetchJsonWithRetry(url, { timeoutMs: 22000 }, 2);
    const rows = data?.results?.bindings || [];

    const seenQid = new Set();
    for (const row of rows) {
      const itemUri = row.item?.value || '';
      const qid = itemUri.split('/').pop();
      if (!qid || seenQid.has(qid)) continue;

      const label = (row.itemLabel?.value || '').normalize('NFC').trim();
      if (!label || /^Q\d+$/.test(label)) continue;
      if (ADMIN_TITLE_RE.test(label) || label.toLowerCase() === normProvName) continue;

      const pt = parseWktPoint(row.coord?.value);
      if (!pt || !belongsToProvince(pt.lat, pt.lon, province, featureById)) continue;

      seenQid.add(qid);
      items.push({
        qid,
        name: label,
        lat: Number(pt.lat.toFixed(6)),
        lon: Number(pt.lon.toFixed(6)),
        sitelinks: parseInt(row.sitelinks?.value || '2', 10),
        popularity: sitelinksToPopularity(row.sitelinks?.value),
        instanceHint: (row.instanceLabel?.value || '').toLowerCase(),
        source: row.article?.value || itemUri,
      });
    }
  } catch (err) {
    log('WARN', `  Wikidata SPARQL skipped/failed for ${province.id}: ${err.message}`);
  }

  // Wikipedia GeoSearch supplement: ONLY accept pages whose title matches LANDMARK_TITLE_RE
  if (items.length < 10) {
    const hubs = [province.center, ...(PROVINCE_HUBS[province.id] || [])].slice(0, 3);
    const seenPage = new Set(items.map((x) => x.name.toLowerCase()));
    for (const [lat, lon] of hubs) {
      try {
        const url = `${ENDPOINTS.wikipediaVi}?action=query&list=geosearch&gscoord=${lat}|${lon}&gsradius=10000&gslimit=30&format=json`;
        const res = await fetchJsonWithRetry(url, { timeoutMs: 12000 }, 2);
        const geo = res?.query?.geosearch || [];
        for (const g of geo) {
          const title = (g.title || '').normalize('NFC').trim();
          if (!title || seenPage.has(title.toLowerCase())) continue;
          if (ADMIN_TITLE_RE.test(title) || title.toLowerCase() === normProvName) continue;
          if (!LANDMARK_TITLE_RE.test(title)) continue;
          if (!belongsToProvince(g.lat, g.lon, province, featureById)) continue;

          seenPage.add(title.toLowerCase());
          items.push({
            qid: `wiki_${g.pageid}`,
            name: title,
            lat: Number(g.lat.toFixed(6)),
            lon: Number(g.lon.toFixed(6)),
            sitelinks: 2,
            popularity: 0.75,
            instanceHint: title.toLowerCase(),
            source: `https://vi.wikipedia.org/?curid=${g.pageid}`,
          });
        }
      } catch {
        // ignore secondary wikipedia error
      }
      await sleep(DELAY.between_requests_ms / 2);
    }
  }

  return items;
}
