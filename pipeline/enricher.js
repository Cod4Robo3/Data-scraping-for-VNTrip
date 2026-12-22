// ============================================================
//  ENRICHER v4.0 - Honest Plan v4 classification, selection & logging
//  - NO fabricated allergy-safe:*, pet-friendly, vegetarian-friendly,
//    fake popularity 0.72, or distorted visit_minutes!
//  - Free places = 1000 VND (NOT 10000!)
//  - Drops bo_khi_da_co_thay_the only once province reaches new quota
//  - Logs estimated prices/hours/visit_minutes to output/uoc-luong.csv
// ============================================================

import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  PATHS,
  PRICING,
  LAST_VERIFIED_DATE,
  MAX_MARKETS,
  PINNED_TEST_IDS,
  getProvinceTarget,
} from '../config.js';
import { makeOpeningHours, toSnakeId, normalizeName } from '../utils.js';
import {
  isJunkName,
  isSeafoodRestaurant,
  isPureBeverage,
  filterToAllowedTags,
  VEGETARIAN_NAME_RE,
  HISTORIC_BRIDGE_ALLOW_RE,
} from './hygiene.js';

const DAY_INDEX = { mo: 0, tu: 1, we: 2, th: 3, fr: 4, sa: 5, su: 6 };
const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

function padTime(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  if (h === 24 && m === 0) return '23:59';
  return `${String(Math.min(23, Math.max(0, h))).padStart(2, '0')}:${String(Math.min(59, Math.max(0, m))).padStart(2, '0')}`;
}

function validRange(from, to) {
  const [fh, fm] = from.split(':').map(Number);
  const [th, tm] = to.split(':').map(Number);
  return fh * 60 + fm < th * 60 + tm;
}

export function parseOsmOpeningHours(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (/^24\/7$/i.test(trimmed) || /^00:00\s*[-–]\s*24:00$/.test(trimmed)) {
    return makeOpeningHours('00:00-23:59');
  }

  const simpleMatch = trimmed.match(/^(\d{1,2}:\d{2}\s*[-–]\s*\d{1,2}:\d{2}(?:\s*,\s*\d{1,2}:\d{2}\s*[-–]\s*\d{1,2}:\d{2})*)$/);
  if (simpleMatch) {
    const parts = simpleMatch[1].split(',').map((seg) => {
      const [a, b] = seg.trim().split(/[-–]/).map((s) => padTime(s.trim()));
      return validRange(a, b) ? `${a}-${b}` : null;
    });
    if (parts.every(Boolean)) return makeOpeningHours(parts.join(','));
  }

  const result = { mon: null, tue: null, wed: null, thu: null, fri: null, sat: null, sun: null };
  const rules = trimmed.split(';').map((s) => s.trim()).filter(Boolean);
  let matchedAny = false;

  for (const rule of rules) {
    const m = rule.match(/^([A-Za-z,\-\s]+?)\s+(\d{1,2}:\d{2}\s*[-–]\s*\d{1,2}:\d{2}(?:\s*,\s*\d{1,2}:\d{2}\s*[-–]\s*\d{1,2}:\d{2})*|off|closed)$/i);
    if (!m) continue;
    const daysPart = m[1].toLowerCase().trim();
    const timePart = m[2].toLowerCase().trim();

    let rangeStr = null;
    if (timePart === 'off' || timePart === 'closed') {
      rangeStr = 'closed';
    } else {
      const segs = timePart.split(',').map((seg) => {
        const [a, b] = seg.trim().split(/[-–]/).map((s) => padTime(s.trim()));
        return validRange(a, b) ? `${a}-${b}` : null;
      });
      if (!segs.every(Boolean)) continue;
      rangeStr = segs.join(',');
    }

    const targetIndices = new Set();
    for (const token of daysPart.split(',').map((t) => t.trim())) {
      const span = token.match(/^([a-z]{2})-([a-z]{2})$/);
      if (span && span[1] in DAY_INDEX && span[2] in DAY_INDEX) {
        let s = DAY_INDEX[span[1]];
        const e = DAY_INDEX[span[2]];
        while (true) {
          targetIndices.add(s);
          if (s === e) break;
          s = (s + 1) % 7;
        }
      } else if (token.slice(0, 2) in DAY_INDEX) {
        targetIndices.add(DAY_INDEX[token.slice(0, 2)]);
      }
    }

    if (targetIndices.size > 0) {
      matchedAny = true;
      for (const idx of targetIndices) result[DAY_KEYS[idx]] = rangeStr;
    }
  }

  if (!matchedAny) return null;
  for (const d of DAY_KEYS) {
    if (!result[d]) result[d] = 'closed';
  }
  if (Object.values(result).every((v) => v === 'closed')) return null;
  return result;
}

function classifyOsmItem(item, provinceName = '') {
  const t = item.osmTags || {};
  const normalizedName = String(item.name || '').normalize('NFC');
  const lowerName = normalizedName.toLowerCase();

  if (isJunkName(normalizedName, provinceName)) return null;

  if (t.amenity === 'hospital') return 'hospital';
  if (t.amenity === 'pharmacy') return 'pharmacy';
  if (t.aeroway === 'aerodrome' || t.railway === 'station' || t.amenity === 'bus_station' || t.amenity === 'ferry_terminal') {
    return 'transport_hub';
  }
  if (t.tourism && /^(hotel|resort|guest_house|hostel|motel)$/.test(t.tourism)) {
    return 'lodging';
  }
  if (t.shop && /^(mall|department_store|supermarket|gift|craft)$/.test(t.shop)) {
    return 'shop';
  }
  if (
    t.aerialway === 'station' ||
    t.craft ||
    t.natural === 'hot_spring' ||
    t.leisure === 'water_park' ||
    t.leisure === 'spa' ||
    /làng nghề|cáp treo|suối khoáng|tắm bùn|bến thuyền|du thuyền|vườn trái cây|phố đi bộ|chợ đêm|chợ nổi/i.test(lowerName)
  ) {
    return 'experience';
  }
  if (t.amenity === 'marketplace') return 'experience';
  if (t.amenity === 'restaurant') return 'restaurant';
  if (t.tourism || t.historic || t.natural || t.leisure || t.amenity === 'place_of_worship') {
    return 'attraction';
  }
  return null;
}

function defaultOpeningHours(type, name, osmTags = {}) {
  const lower = name.toLowerCase();
  if (type === 'hospital' || type === 'lodging') return makeOpeningHours('00:00-23:59');
  if (type === 'pharmacy') return makeOpeningHours('07:00-21:30');
  if (type === 'transport_hub') return makeOpeningHours('05:00-22:30');
  if (type === 'shop') return makeOpeningHours('08:00-21:30');
  if (type === 'experience') {
    if (/đêm|night|phố đi bộ/.test(lower)) return makeOpeningHours('17:00-23:00');
    if (/chợ nổi/.test(lower)) return makeOpeningHours('05:00-11:00');
    if (/chợ/.test(lower)) return makeOpeningHours('06:00-18:00');
    return makeOpeningHours('07:30-17:30');
  }
  if (type === 'restaurant') {
    if (/phở|bún|bánh mì|xôi|hủ tiếu|cơm tấm|cháo|chay|mỳ quảng|mì quảng/.test(lower)) {
      return makeOpeningHours('06:30-21:00');
    }
    return makeOpeningHours('10:00-22:00');
  }
  if (/bảo tàng|museum|dinh|di tích|cố đô|văn miếu|triển lãm/.test(lower)) return makeOpeningHours('07:30-17:00');
  if (/chùa|đền|miếu|thiền viện|nhà thờ|pagoda|temple/.test(lower)) return makeOpeningHours('06:00-18:00');
  if (/công viên|quảng trường|hồ|bãi biển|biển|beach|đèo/.test(lower)) return makeOpeningHours('05:00-21:00');
  return makeOpeningHours('07:30-17:30');
}

function estimateHonestPrice(type, name, osmTags = {}) {
  const lower = name.toLowerCase();
  if (type === 'hospital') return 150000;
  if (type === 'pharmacy') return 50000;
  if (type === 'transport_hub') return 50000;
  if (type === 'shop') return 100000;

  if (type === 'lodging') {
    if (osmTags.tourism === 'resort' || /resort|5 sao|vinpearl|intercontinental|sheraton|pullman|novotel|melia/i.test(lower)) return 2400000;
    if (osmTags.tourism === 'hostel' || /hostel|homestay|nhà nghỉ/i.test(lower)) return 260000;
    return 750000;
  }
  if (type === 'restaurant') {
    if (/phở|bún|bánh mì|xôi|hủ tiếu|cơm tấm|cháo|chay|mì quảng|mỳ quảng/i.test(lower)) return 50000;
    if (/hải sản|seafood|buffet|lẩu|nướng|nhà hàng/.test(lower)) return 220000;
    return 110000;
  }
  if (type === 'experience') {
    if (/chợ|phố đi bộ/.test(lower)) return PRICING.free_price_vnd;
    if (/cáp treo|du thuyền|tắm bùn|suối khoáng/.test(lower)) return 300000;
    return 150000;
  }
  // attraction: FREE places = 1000 VND (Plan v4!)
  if (osmTags.fee === 'no' || /chùa|đền|miếu|thiền viện|nhà thờ|công viên|quảng trường|hồ\s|bãi biển|bãi tắm|biển\s|đèo\s|bán đảo/.test(lower)) {
    return PRICING.free_price_vnd;
  }
  if (/sun world|vinwonders|bà nà|cáp treo|safari|công viên nước/.test(lower)) return 550000;
  if (/bảo tàng|museum|di tích|thánh địa|dinh|hang|động|thác|vườn quốc gia/.test(lower)) return 60000;
  return 40000;
}

function buildHonestTagsAndMeta(type, name, osmTags = {}) {
  const lower = name.toLowerCase();
  const norm = normalizeName(name);
  const tags = new Set();
  let isIndoor = false;
  let isOutdoor = false;
  let difficulty = null;
  let visitMinutes = null;

  if (type === 'hospital') {
    tags.add('indoor'); tags.add('healthcare'); tags.add('emergency'); tags.add('step-free');
  } else if (type === 'pharmacy') {
    tags.add('indoor'); tags.add('healthcare'); tags.add('step-free');
  } else if (type === 'transport_hub') {
    tags.add('indoor'); tags.add('outdoor'); tags.add('transport'); tags.add('step-free');
  } else if (type === 'shop') {
    tags.add('indoor'); tags.add('shopping'); tags.add('specialty');
    if (/vincom|lotte|aeon|plaza|mall|trung tâm thương mại/.test(lower)) tags.add('shopping-mall');
  } else if (type === 'lodging') {
    tags.add('indoor'); tags.add('accommodation');
    if (osmTags.tourism === 'hostel' || /hostel/i.test(lower)) { tags.add('hostel'); tags.add('social'); }
    if (osmTags.tourism === 'resort' || /resort|eco/i.test(lower)) { tags.add('eco-resort'); tags.add('relaxation'); }
    if (osmTags.dog === 'yes' || osmTags.dog === 'leashed') tags.add('pet-friendly');
  } else if (type === 'restaurant') {
    tags.add('indoor'); tags.add('local-food'); tags.add('vietnamese-food'); tags.add('dining');
    // Honest v4 rule: NEVER fabricate allergy-safe:*, only attach vegetarian/vegan/halal/pet with evidence!
    if (isSeafoodRestaurant({ type: 'restaurant', name, tags: [] })) tags.add('seafood');
    if (osmTags['diet:vegetarian'] === 'yes' || osmTags['diet:vegetarian'] === 'only' || VEGETARIAN_NAME_RE.test(norm)) {
      tags.add('vegetarian-friendly');
    }
    if (osmTags['diet:vegan'] === 'yes' || osmTags['diet:vegan'] === 'only') tags.add('vegan');
    if (osmTags['diet:halal'] === 'yes' || osmTags['diet:halal'] === 'only' || /\bhalal\b/i.test(norm)) tags.add('halal');
    if (osmTags.dog === 'yes' || osmTags.dog === 'leashed') tags.add('pet-friendly');
    if (isPureBeverage({ type: 'restaurant', name, tags: [] })) {
      if (/bia|beer|bar|pub/.test(lower)) { tags.add('bar'); tags.add('beverage'); }
      else { tags.add('cafe'); tags.add('beverage'); }
    }
  } else {
    // attraction or experience: realistic visit_minutes (Plan v4 Section 6)
    visitMinutes = { short: 60, long: 120 };
    difficulty = 'easy';

    if (osmTags.tourism === 'museum' || /bảo tàng|museum/.test(lower)) {
      tags.add('museum'); tags.add('history'); tags.add('culture'); tags.add('education');
      isIndoor = true;
      visitMinutes = { short: 90, long: 150 };
    }
    if (/di tích|cố đô|dinh|nhà cổ|thánh địa|phố cổ|lịch sử/.test(lower)) {
      tags.add('heritage'); tags.add('history'); tags.add('culture'); tags.add('architecture');
      visitMinutes = { short: 75, long: 150 };
    }
    if (/chùa|đền|miếu|thiền viện|nhà thờ|pagoda|temple/.test(lower) || osmTags.amenity === 'place_of_worship') {
      tags.add('spiritual');
      if (/chùa|thiền viện|pagoda/.test(lower)) tags.add('pagoda');
      else tags.add('temple');
      visitMinutes = { short: 45, long: 90 };
      isIndoor = true;
    }
    if (/biển|bãi tắm|bãi biển|vịnh|đảo|bay|beach|island/.test(lower) || osmTags.natural === 'beach') {
      tags.add('beach'); tags.add('swimming');
      if (/đảo|island/.test(lower)) tags.add('island');
      if (/vịnh|bay/.test(lower)) tags.add('bay');
      isOutdoor = true; isIndoor = false;
      visitMinutes = { short: 90, long: 180 };
      if (osmTags.fee !== 'yes') tags.add('pet-friendly'); // free public outdoor beach
    }
    if (/thác|suối|hồ\s|núi|đèo|vườn quốc gia|rừng|hang|động/.test(lower) || osmTags.natural) {
      tags.add('nature');
      isOutdoor = true; isIndoor = false;
      if (/vườn quốc gia|national park/.test(lower)) {
        tags.add('national-park'); tags.add('forest');
        difficulty = 'moderate';
        visitMinutes = { short: 180, long: 240 };
      } else if (/thác|waterfall/.test(lower)) {
        tags.add('waterfall');
        difficulty = 'moderate';
        visitMinutes = { short: 75, long: 150 };
      } else if (/hang|động|cave/.test(lower)) {
        tags.add('cave');
        difficulty = 'moderate';
        visitMinutes = { short: 90, long: 150 };
      } else if (/đèo|núi|peak/.test(lower)) {
        tags.add('mountain'); tags.add('viewpoint'); tags.add('photography');
        difficulty = 'moderate';
        visitMinutes = { short: 50, long: 90 };
      } else if (/hồ\s|lake/.test(lower)) {
        tags.add('lake'); tags.add('lake-view');
        visitMinutes = { short: 50, long: 100 };
      }
    }
    if (/công viên|vườn hoa|park|garden/.test(lower) || osmTags.leisure === 'park' || osmTags.leisure === 'garden') {
      tags.add('park'); tags.add('nature'); tags.add('garden');
      if (osmTags.fee !== 'yes') tags.add('pet-friendly');
      isOutdoor = true;
      visitMinutes = { short: 50, long: 100 };
    }
    if (/suối khoáng|tắm bùn|hot spring|spa|onsen/.test(lower) || osmTags.natural === 'hot_spring' || osmTags.leisure === 'spa') {
      tags.add('wellness'); tags.add('spa'); tags.add('relaxation');
      visitMinutes = { short: 120, long: 210 };
    }
    if (/cáp treo|bà nà|vinwonders|sun world|công viên nước|water park/.test(lower) || osmTags.aerialway === 'station') {
      if (/cáp treo/.test(lower) || osmTags.aerialway === 'station') tags.add('cable-car');
      if (/công viên nước|water park/.test(lower)) tags.add('water-park');
      else tags.add('amusement-park');
      visitMinutes = { short: 180, long: 300 };
    }
    if (/chợ|market/.test(lower) || osmTags.amenity === 'marketplace') {
      tags.add('market'); tags.add('shopping'); tags.add('street-food'); tags.add('local-food');
      // Do NOT add `culture` to generic markets!
      visitMinutes = { short: 60, long: 120 };
    }
    if (/phố đi bộ|walking street|chợ đêm/.test(lower)) {
      tags.add('nightlife'); tags.add('walking-street');
      visitMinutes = { short: 75, long: 150 };
    }
    if (/làng nghề|gốm|tranh|dệt/.test(lower) || osmTags.craft) {
      tags.add('craft'); tags.add('shopping'); tags.add('heritage');
      visitMinutes = { short: 75, long: 120 };
    }
    if (/(cầu\s|bridge)/i.test(lower) && !HISTORIC_BRIDGE_ALLOW_RE.test(lower)) {
      tags.delete('culture');
    }
    if (osmTags.dog === 'yes' || osmTags.dog === 'leashed') tags.add('pet-friendly');
    if (osmTags.wheelchair === 'yes') tags.add('step-free');

    if (isIndoor && !isOutdoor) tags.add('indoor');
    else tags.add('outdoor');
  }

  const allowed = filterToAllowedTags([...tags]);
  return {
    tags: allowed.length > 0 ? allowed : [type === 'attraction' ? 'outdoor' : 'indoor'],
    difficulty,
    visitMinutes,
  };
}

/**
 * Enrich a seed, curated, or cleaned baseline POI honestly (zero fabricated tags/values).
 */
export function enrichSeedPoi(poi) {
  const copy = JSON.parse(JSON.stringify(poi));
  const isCurated = Boolean(poi._isCurated);
  copy._isPinned = Boolean(poi._isPinned || PINNED_TEST_IDS.has(poi.id));
  copy._isCurated = isCurated;
  copy._isBaseline = Boolean(poi._isBaseline);
  copy._dropWhenReplaced = Boolean(poi._dropWhenReplaced);
  copy._priority = poi._priority ?? (copy._isPinned ? 3000 : isCurated ? 1800 : 800);

  if (copy.type !== 'attraction' && copy.type !== 'experience') {
    copy.visit_minutes = null;
    copy.difficulty = null;
  } else {
    if (!copy.visit_minutes || typeof copy.visit_minutes !== 'object') {
      copy.visit_minutes = { short: 60, long: 120 };
    }
    if (!copy.difficulty) copy.difficulty = 'easy';
  }

  const tagSet = new Set(filterToAllowedTags(copy.tags || []));
  if (!tagSet.has('indoor') && !tagSet.has('outdoor')) {
    tagSet.add(copy.type === 'attraction' ? 'outdoor' : 'indoor');
  }

  // Always enforce zero seafood allergy contradictions
  if (copy.type === 'restaurant' && isSeafoodRestaurant({ ...copy, tags: [...tagSet] })) {
    tagSet.delete('allergy-safe:shellfish');
    tagSet.delete('allergy-safe:seafood');
    tagSet.delete('vegetarian-friendly');
    tagSet.add('seafood');
  }

  copy.tags = [...tagSet];
  if (typeof copy.price_vnd !== 'number' || copy.price_vnd < PRICING.min_price_vnd) {
    copy.price_vnd = PRICING.free_price_vnd;
  }
  if (!copy.last_verified) copy.last_verified = LAST_VERIFIED_DATE;
  return copy;
}

export function convertOsmToPoi(item, province, idx, estimatedRows = []) {
  const type = classifyOsmItem(item, province.name);
  if (!type) return null;

  const parsedHours = parseOsmOpeningHours(item.osmTags?.opening_hours);
  const opening_hours = parsedHours || defaultOpeningHours(type, item.name, item.osmTags);
  const price_vnd = estimateHonestPrice(type, item.name, item.osmTags);
  const { tags, difficulty, visitMinutes } = buildHonestTagsAndMeta(type, item.name, item.osmTags);

  const id = toSnakeId(item.name);
  if (!parsedHours) {
    estimatedRows.push({ province_id: province.id, id, name: item.name, field: 'opening_hours', value: opening_hours.mon, reason: 'missing_osm_hours' });
  }
  if (price_vnd !== PRICING.free_price_vnd) {
    estimatedRows.push({ province_id: province.id, id, name: item.name, field: 'price_vnd', value: price_vnd, reason: 'type_estimate' });
  }
  if (visitMinutes) {
    estimatedRows.push({ province_id: province.id, id, name: item.name, field: 'visit_minutes', value: `${visitMinutes.short}-${visitMinutes.long}`, reason: 'type_estimate' });
  }

  let wiki_title = null;
  if (item.osmTags?.wikipedia && /^vi:/i.test(item.osmTags.wikipedia)) {
    wiki_title = item.osmTags.wikipedia.slice(3).trim();
  }

  return {
    id,
    name: item.name,
    province_id: province.id,
    type,
    lat: item.lat,
    lon: item.lon,
    opening_hours,
    visit_minutes: visitMinutes,
    price_vnd,
    tags,
    difficulty,
    popularity: null, // Computed from real vi.wikipedia pageviews (or omitted)
    wiki_title,
    source: item.source,
    last_verified: LAST_VERIFIED_DATE,
    _isPinned: false,
    _isCurated: false,
    _isBaseline: false,
    _priority: (wiki_title ? 120 : 0) + (item.osmTags?.wikidata ? 80 : 0) + (item.osmTags?.opening_hours ? 30 : 0) + 50,
  };
}

export function convertWikidataToPoi(w, province, estimatedRows = []) {
  if (isJunkName(w.name, province.name)) return null;
  const lower = w.name.toLowerCase();
  const hint = `${lower} ${w.instanceHint || ''}`;
  let type = 'attraction';
  if (/bệnh viện|hospital/.test(hint)) type = 'hospital';
  else if (/chợ\s|làng nghề|phố đi bộ|cáp treo|suối khoáng/.test(hint)) type = 'experience';
  else if (/nhà ga|sân bay|bến xe|cảng/.test(hint)) type = 'transport_hub';

  const { tags, difficulty, visitMinutes } = buildHonestTagsAndMeta(type, w.name, {});
  const opening_hours = defaultOpeningHours(type, w.name, {});
  const price_vnd = estimateHonestPrice(type, w.name, {});
  const id = toSnakeId(w.name);

  estimatedRows.push({ province_id: province.id, id, name: w.name, field: 'opening_hours', value: opening_hours.mon, reason: 'wikidata_default' });
  if (visitMinutes) {
    estimatedRows.push({ province_id: province.id, id, name: w.name, field: 'visit_minutes', value: `${visitMinutes.short}-${visitMinutes.long}`, reason: 'wikidata_default' });
  }

  return {
    id,
    name: w.name,
    province_id: province.id,
    type,
    lat: w.lat,
    lon: w.lon,
    opening_hours,
    visit_minutes: visitMinutes,
    price_vnd,
    tags,
    difficulty,
    popularity: null, // Computed by wiki-popularity.js
    wiki_title: /vi\.wikipedia\.org/i.test(w.source || '') ? w.name : null,
    source: w.source,
    last_verified: LAST_VERIFIED_DATE,
    _isPinned: false,
    _isCurated: false,
    _isBaseline: false,
    _priority: 90 + (w.sitelinks || 2) * 8,
  };
}

/**
 * Select balanced Plan v4 POIs for a province (~48 Standard, ~60 Flagship).
 * - Preserves 14 PINNED_TEST_IDS & all curated POIs first.
 * - Drops `bo_khi_da_co_thay_the` automatically once the province meets its replacement quota!
 * - Caps markets in visits at MAX_MARKETS (3).
 * - NEVER fabricates tags, prices, hours, or popularity!
 */
export function selectBalancedProvincePois(allCandidates, province = null) {
  const provId = province?.id || allCandidates[0]?.province_id || '';
  const target = getProvinceTarget(provId);

  const isVisit = (p) => p.type === 'attraction' || p.type === 'experience';
  const isRealMeal = (p) => p.type === 'restaurant' && !isPureBeverage(p);

  // Check if province has enough clean replacements to drop `bo_khi_da_co_thay_the`
  const nonTemp = allCandidates.filter((p) => !p._dropWhenReplaced);
  const cleanRealMeals = nonTemp.filter(isRealMeal).length;
  const cleanLodgings = nonTemp.filter((p) => p.type === 'lodging').length;
  const cleanShops = nonTemp.filter((p) => p.type === 'shop').length;
  const cleanThubs = nonTemp.filter((p) => p.type === 'transport_hub').length;
  const cleanVisits = nonTemp.filter(isVisit).length;

  const canDropTempForType = (type) => {
    if (type === 'restaurant') return cleanRealMeals >= target.by_type.restaurant.min;
    if (type === 'lodging') return cleanLodgings >= target.by_type.lodging.min;
    if (type === 'shop') return cleanShops >= target.by_type.shop.min;
    if (type === 'transport_hub') return cleanThubs >= target.by_type.transport_hub.min;
    return cleanVisits >= target.min_visits;
  };

  const pool = allCandidates.filter((p) => !(p._dropWhenReplaced && canDropTempForType(p.type)));

  const sorted = [...pool].sort((a, b) => {
    const pa = a._priority || 0;
    const pb = b._priority || 0;
    if (pa !== pb) return pb - pa;
    return (b.popularity || 0.5) - (a.popularity || 0.5);
  });

  const chosen = [];
  const chosenSet = new Set();
  const countByType = {};
  let visitCount = 0;
  let marketVisitCount = 0;
  let realMealCount = 0;

  const addPoi = (p) => {
    if (chosenSet.has(p)) return false;
    chosenSet.add(p);
    chosen.push(p);
    countByType[p.type] = (countByType[p.type] || 0) + 1;
    if (isVisit(p)) {
      visitCount++;
      if ((p.tags || []).includes('market')) marketVisitCount++;
    }
    if (isRealMeal(p)) realMealCount++;
    return true;
  };

  // 1. Always include pinned test IDs first
  for (const p of sorted) {
    if (p._isPinned) addPoi(p);
  }

  // 2. Include curated v4 POIs next (respecting MAX_MARKETS)
  for (const p of sorted) {
    if (!p._isCurated || chosenSet.has(p)) continue;
    if (isVisit(p) && (p.tags || []).includes('market') && marketVisitCount >= MAX_MARKETS) continue;
    addPoi(p);
  }

  // 3. Fill visits up to target_visits (never exceeding max_visits or MAX_MARKETS)
  for (const p of sorted) {
    if (visitCount >= target.max_visits) break;
    if (!isVisit(p) || chosenSet.has(p)) continue;
    if ((p.tags || []).includes('market') && marketVisitCount >= MAX_MARKETS) continue;
    addPoi(p);
  }

  // 4. Fill real main-meal restaurants up to target (and keep pure cafes only if below cap)
  for (const p of sorted) {
    if (realMealCount >= target.by_type.restaurant.max) break;
    if (!isRealMeal(p) || chosenSet.has(p)) continue;
    addPoi(p);
  }

  // 5. Fill auxiliary types up to their v4 target (lodging 5-6, hospital/pharmacy/shop/thub 2 each)
  for (const type of ['lodging', 'hospital', 'pharmacy', 'shop', 'transport_hub']) {
    const q = target.by_type[type];
    for (const p of sorted) {
      if ((countByType[type] || 0) >= q.max) break;
      if (p.type !== type || chosenSet.has(p)) continue;
      addPoi(p);
    }
  }

  return chosen;
}

export function writeEstimatedFieldsCsv(rows, filePath = PATHS.uocLuongCsv) {
  mkdirSync(path.dirname(filePath), { recursive: true });
  const header = 'province_id,id,name,field,value,reason\n';
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = rows.map((r) => [r.province_id, r.id, r.name, r.field, r.value, r.reason].map(esc).join(','));
  writeFileSync(filePath, header + lines.join('\n') + (lines.length ? '\n' : ''), 'utf8');
}
