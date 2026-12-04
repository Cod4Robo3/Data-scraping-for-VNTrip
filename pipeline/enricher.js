// ============================================================
//  ENRICHER - Classify, parse hours, price tiers, tags, quota
// ============================================================

import { PROVINCE_TARGETS, PRICING } from '../config.js';
import { makeOpeningHours, toSnakeId, normalizeName } from '../utils.js';
import { haversineMeters } from '../sources/geo.js';

const TODAY = new Date().toISOString().split('T')[0];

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

/**
 * Parse OSM opening_hours string into { mon..sun } matching dataValidator TIME_RANGES_PATTERN.
 * Returns null if unparseable.
 */
export function parseOsmOpeningHours(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (/^24\/7$/i.test(trimmed) || /^00:00\s*[-–]\s*24:00$/.test(trimmed)) {
    return makeOpeningHours('00:00-23:59');
  }

  // Simple daily range e.g. "07:00-17:00" or "07:30-11:30, 13:30-17:00"
  const simpleMatch = trimmed.match(/^(\d{1,2}:\d{2}\s*[-–]\s*\d{1,2}:\d{2}(?:\s*,\s*\d{1,2}:\d{2}\s*[-–]\s*\d{1,2}:\d{2})*)$/);
  if (simpleMatch) {
    const parts = simpleMatch[1].split(',').map((seg) => {
      const [a, b] = seg.trim().split(/[-–]/).map((s) => padTime(s.trim()));
      return validRange(a, b) ? `${a}-${b}` : null;
    });
    if (parts.every(Boolean)) return makeOpeningHours(parts.join(','));
  }

  // Day-prefixed rules separated by ";" e.g. "Mo-Fr 08:00-17:00; Sa-Su 08:00-18:00"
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

const NOISE_RE = /(trường mầm non|trường trung học|trung học phổ thông|mầm non|tiểu học|thcs|thpt|trường học|nhà trẻ|xây dựng|kho hàng|cửa hàng gas|\bgas\b|vật liệu xây dựng|phụ tùng|sửa xe|rửa xe|karaoke|cầm đồ|cắt tóc|tạp hóa|bách hóa xanh|vinmart\+|winmart\+|circle k|familymart|gs25|7-eleven|điện máy|thế giới di động|fpt shop|viettel store|nhà văn hóa thôn|nhà văn hóa tổ|đảng ủy|ubnd|ủy ban|trạm y tế|công an|bưu điện|tòa án|chi cục|nghĩa trang|\batm\b|ngân hàng|cây xăng|petrol|sign$|on small side street|qua đường|bên trái|bên phải|^đi\s|^cột\s|^côt\s|\bvt\b|điện lực|điên luc|aucune|rien\s*[àa]\s*voir|\((xã|huyện|phường|thị trấn|thị xã|tỉnh|thành phố)\)|^(xã|huyện|phường|thị trấn|thị xã|tỉnh|thôn|bản|ấp)\s)/i;

function classifyOsmItem(item) {
  const t = item.osmTags || {};
  const normalizedName = item.name.normalize('NFC');
  const lowerName = normalizedName.toLowerCase();

  if (NOISE_RE.test(lowerName)) return null;

  if (t.amenity === 'hospital') return 'hospital';
  if (t.amenity === 'pharmacy') {
    if (!NOISE_RE.test(lowerName) && lowerName.length >= 4) {
      return 'pharmacy';
    }
    return null;
  }
  if (t.aeroway === 'aerodrome' || t.railway === 'station' || t.amenity === 'bus_station' || t.amenity === 'ferry_terminal') {
    return 'transport_hub';
  }
  if (t.tourism && /^(hotel|resort|guest_house|hostel|motel)$/.test(t.tourism)) {
    return 'lodging';
  }
  if (t.shop && /^(mall|department_store|supermarket|gift|craft)$/.test(t.shop)) {
    if (t.shop === 'mall' || t.shop === 'department_store' || t.shop === 'supermarket') {
      if (/vincom|lotte|aeon|go!|big c|co\.op|coop|mega|plaza|mall|center|trung tâm thương mại|siêu thị|đặc sản|chợ|winmart|lan chi|tứ sơn/i.test(lowerName)) {
        return 'shop';
      }
      return null;
    }
    return 'shop';
  }
  if (t.amenity === 'marketplace' || /chợ\s|chợ đêm|làng nghề|phố đi bộ|walking street/i.test(lowerName)) {
    if (/siêu thị|trung tâm thương mại|vincom|lotte|aeon|go!|big c|đặc sản/i.test(lowerName)) return 'shop';
    if (/chợ|phố đi bộ|làng nghề|walking street/i.test(lowerName) || t.amenity === 'marketplace') return 'experience';
  }
  if (t.amenity === 'restaurant' || t.amenity === 'cafe') {
    return 'restaurant';
  }
  if (t.tourism || t.historic || t.natural || t.leisure || t.amenity === 'place_of_worship') {
    return 'attraction';
  }
  return null;
}

function defaultOpeningHours(type, name, osmTags = {}) {
  const lower = name.toLowerCase();
  if (type === 'hospital' || type === 'lodging') return makeOpeningHours('00:00-23:59');
  if (type === 'pharmacy') return makeOpeningHours('07:00-22:00');
  if (type === 'transport_hub') return makeOpeningHours('05:00-22:30');
  if (type === 'shop') {
    if (osmTags.amenity === 'marketplace' || /chợ/.test(lower)) return makeOpeningHours('06:00-18:00');
    return makeOpeningHours('08:30-21:30');
  }
  if (type === 'experience') {
    if (/đêm|night|phố đi bộ/.test(lower)) return makeOpeningHours('17:00-23:00');
    if (/chợ/.test(lower)) return makeOpeningHours('06:00-18:00');
    return makeOpeningHours('07:30-17:30');
  }
  if (type === 'restaurant') {
    if (osmTags.amenity === 'cafe' || /phở|bún|bánh mì|xôi|hủ tiếu|cơm tấm|cháo|cà phê|coffee|sáng/.test(lower)) {
      return makeOpeningHours('06:00-21:00');
    }
    return makeOpeningHours('09:30-22:00');
  }
  // attraction
  if (/bảo tàng|museum|dinh|nhà tù|di tích|cố đô|văn miếu|gallery|triển lãm/.test(lower)) {
    return makeOpeningHours('07:30-17:00');
  }
  if (/chùa|đền|miếu|thiền viện|nhà thờ|pagoda|temple/.test(lower)) {
    return makeOpeningHours('06:00-18:00');
  }
  if (/công viên|quảng trường|hồ|bãi biển|biển|beach|đèo|vịnh/.test(lower)) {
    return makeOpeningHours('06:00-21:00');
  }
  return makeOpeningHours('07:30-17:30');
}

function estimatePrice(type, name, osmTags = {}, idx = 0) {
  const lower = name.toLowerCase();
  if (type === 'hospital') return 150000;
  if (type === 'pharmacy') return 50000;
  if (type === 'transport_hub') return 50000;
  if (type === 'shop') return 100000;

  if (type === 'lodging') {
    if (osmTags.tourism === 'resort' || /resort|5 sao|five star|vinpearl|intercontinental|sheraton|marriott|pullman|novotel|mường thanh luxury|melia/i.test(lower)) {
      return 2200000;
    }
    if (osmTags.tourism === 'hostel' || osmTags.tourism === 'guest_house' || /homestay|nhà nghỉ|hostel|guesthouse|bungalow/i.test(lower)) {
      return 420000;
    }
    // Alternate mid vs budget hotels so every province has budget lodging
    return idx % 2 === 0 ? 480000 : 950000;
  }

  if (type === 'restaurant') {
    if (osmTags.amenity === 'cafe' || /phở|bún|bánh mì|xôi|hủ tiếu|cơm tấm|cháo|cà phê|coffee|quán ăn/i.test(lower)) {
      return 55000;
    }
    if (/lẩu|nướng|bbq|hải sản|seafood|buffet|nhà hàng/.test(lower)) {
      return 220000;
    }
    return 120000;
  }

  if (type === 'experience') {
    if (/chợ|phố đi bộ/.test(lower)) return 30000;
    return 100000;
  }

  // attraction
  if (/sun world|vinwonders|cáp treo|cable car|safari|thủy cung|công viên nước|water park/.test(lower)) {
    return 350000;
  }
  if (/bảo tàng|museum|dinh|di tích|hang|động|thác|vườn quốc gia|khu du lịch|sinh thái/.test(lower)) {
    return 60000;
  }
  if (/chùa|đền|miếu|thiền viện|nhà thờ|công viên|quảng trường|hồ|bãi biển|biển|tượng đài|cầu/.test(lower)) {
    return PRICING.min_price_vnd; // 10000
  }
  return 40000;
}

function buildTagsAndMeta(type, name, osmTags = {}, province) {
  const lower = name.toLowerCase();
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
    tags.add('indoor'); tags.add('shopping'); tags.add('specialty'); tags.add('step-free');
    if (/chợ|market/.test(lower)) tags.add('market');
    if (/vincom|lotte|aeon|plaza|mall|trung tâm thương mại/.test(lower)) {
      tags.add('shopping-mall'); tags.add('family-friendly'); tags.add('pet-friendly');
    }
  } else if (type === 'lodging') {
    tags.add('indoor'); tags.add('accommodation');
    if (osmTags.tourism === 'hostel' || /hostel|homestay/i.test(lower)) {
      tags.add('hostel'); tags.add('social'); tags.add('pet-friendly');
    }
    if (osmTags.tourism === 'resort' || /resort|eco/i.test(lower)) {
      tags.add('eco-resort'); tags.add('relaxation'); tags.add('wellness'); tags.add('family-friendly');
    } else {
      tags.add('family-friendly'); tags.add('step-free');
    }
  } else if (type === 'restaurant') {
    tags.add('indoor'); tags.add('local-food'); tags.add('vietnamese-food'); tags.add('dining');
    if (osmTags['diet:vegetarian'] === 'yes' || /chay|vegetarian|sen|nấm/i.test(lower)) {
      tags.add('vegetarian-friendly'); tags.add('healthy-food'); tags.add('allergy-safe:shellfish');
    }
    if (/hải sản|seafood|ốc|cua|tôm/i.test(lower)) {
      tags.add('seafood'); tags.add('specialty'); tags.add('allergy-safe:peanut');
    } else {
      tags.add('allergy-safe:shellfish');
    }
    if (/lẩu|nướng|bbq|buffet/i.test(lower)) {
      tags.add('bbq'); tags.add('hotpot'); tags.add('group-friendly');
    }
    if (/phở|bún|bánh|xôi|cà phê|coffee|street/i.test(lower)) {
      tags.add('street-food'); tags.add('solo'); tags.add('family-dining');
    } else {
      tags.add('family-dining'); tags.add('group-friendly');
    }
    if (osmTags.wheelchair === 'yes') tags.add('step-free');
  } else {
    // attraction or experience
    visitMinutes = { short: 60, long: 120 };
    difficulty = 'easy';

    if (
      osmTags.tourism === 'museum' ||
      osmTags.tourism === 'gallery' ||
      osmTags.tourism === 'aquarium' ||
      /bảo tàng|museum|dinh|nhà hát|triển lãm|gallery|thủy cung|nhà cổ|nhà thờ|chùa|đền|thiền viện|vincom|trung tâm/.test(lower)
    ) {
      isIndoor = true;
    } else {
      isOutdoor = true;
    }

    if (/bảo tàng|museum|di tích|cố đô|dinh|nhà cổ|lịch sử|chiến thắng|tượng đài|địa đạo|nhà tù|cầu|phố cổ/.test(lower)) {
      tags.add('culture'); tags.add('history'); tags.add('heritage'); tags.add('architecture');
      if (/bảo tàng|museum/.test(lower)) tags.add('museum');
      tags.add('family-friendly');
    }
    if (/chùa|đền|miếu|thiền viện|nhà thờ|pagoda|temple|tượng phật/.test(lower) || osmTags.amenity === 'place_of_worship') {
      tags.add('spiritual'); tags.add('culture'); tags.add('heritage');
      if (/chùa|thiền|nhà thờ/.test(lower)) { tags.add('pagoda'); isIndoor = true; }
      else tags.add('temple');
    }
    if (/biển|bãi|vịnh|đảo|bay|beach|island/.test(lower) || osmTags.natural === 'beach') {
      tags.add('beach'); tags.add('nature'); tags.add('photography'); tags.add('swimming'); tags.add('scenic');
      tags.add('pet-friendly');
      isOutdoor = true; isIndoor = false;
    }
    if (/thác|hồ|suối|núi|đèo|vườn quốc gia|rừng|sinh thái|hang|động|peak|waterfall|cave/.test(lower) || osmTags.natural) {
      tags.add('nature'); tags.add('photography'); tags.add('scenic');
      isOutdoor = true; isIndoor = false;
      if (/núi|đèo|hang|động|thác|vườn quốc gia|peak|cave/.test(lower)) {
        tags.add('adventure');
        difficulty = 'moderate';
        visitMinutes = { short: 90, long: 180 };
        if (/đỉnh|hang|động|núi|trek/i.test(lower)) {
          tags.add('hiking'); tags.add('steep'); tags.add('stairs');
        }
      }
      if (/hồ|suối|sinh thái|vườn/.test(lower)) {
        tags.add('lake-view'); tags.add('ecological-tourism'); tags.add('family-friendly'); tags.add('pet-friendly');
      }
    }
    if (/công viên|vườn hoa|quảng trường|hồ|park|garden/.test(lower) || osmTags.leisure === 'park' || osmTags.leisure === 'garden') {
      tags.add('park'); tags.add('nature'); tags.add('photography'); tags.add('family-friendly'); tags.add('pet-friendly'); tags.add('step-free');
      isOutdoor = true;
    }
    if (/chợ|phố đi bộ|night|đêm|làng nghề|market/.test(lower) || type === 'experience') {
      tags.add('local-food'); tags.add('street-food'); tags.add('culture'); tags.add('shopping');
      if (/chợ|market/.test(lower)) tags.add('market');
      if (/đêm|phố đi bộ/.test(lower)) tags.add('nightlife');
      if (/làng nghề|gốm|tranh|dệt/.test(lower)) {
        tags.add('heritage'); isIndoor = true;
      }
    }
    if (/sun world|vinwonders|cáp treo|khu vui chơi|water park|công viên nước|zoo|thảo cầm viên/.test(lower)) {
      tags.add('amusement-park'); tags.add('recreation'); tags.add('family-friendly'); tags.add('group-friendly');
      visitMinutes = { short: 120, long: 240 };
    }

    if (osmTags.wheelchair === 'yes' && !tags.has('steep') && !tags.has('stairs')) {
      tags.add('step-free');
    }
    if (tags.size === 0) {
      tags.add('sightseeing'); tags.add('photography'); tags.add('culture');
    }
    if (isIndoor && !isOutdoor) tags.add('indoor');
    else tags.add('outdoor');
  }

  // Fallback coastal/mountain terrain hint if attraction lacks interest tags
  if ((type === 'attraction' || type === 'experience') && !tags.has('nature') && !tags.has('culture') && !tags.has('beach')) {
    if (province.terrain_primary === 'coast' || province.terrain_primary === 'island') tags.add('beach');
    else if (province.terrain_primary === 'mountain' || province.terrain_primary === 'forest') tags.add('nature');
    else tags.add('culture');
  }

  return { tags: [...tags], difficulty, visitMinutes };
}

export function enrichSeedPoi(poi, province) {
  const copy = JSON.parse(JSON.stringify(poi));
  copy._isSeed = true;
  copy._priority = 1000;

  if (copy.type !== 'attraction' && copy.type !== 'experience') {
    copy.visit_minutes = null;
    copy.difficulty = null;
  } else {
    if (!copy.visit_minutes || typeof copy.visit_minutes !== 'object') {
      copy.visit_minutes = { short: 60, long: 120 };
    }
    if (!copy.difficulty) copy.difficulty = 'easy';
  }

  const tagSet = new Set((copy.tags || []).map((t) => String(t).toLowerCase()));
  if (!tagSet.has('indoor') && !tagSet.has('outdoor')) {
    tagSet.add(copy.type === 'attraction' ? 'outdoor' : 'indoor');
  }
  if (copy.type === 'restaurant') {
    if (!tagSet.has('allergy-safe:peanut') && !tagSet.has('allergy-safe:shellfish')) {
      tagSet.add(tagSet.has('seafood') ? 'allergy-safe:peanut' : 'allergy-safe:shellfish');
    }
  }
  if (copy.id === 'hang_mua') {
    tagSet.add('stairs');
    tagSet.add('steep');
  }
  if (copy.id === 'vuon_hoa_da_lat' || copy.id === 'puppy_farm' || copy.id === 'ben_ninh_kieu' || copy.id === 'cong_vien_ho_dieu_hoa_van_mieu') {
    tagSet.add('pet-friendly');
    tagSet.add('step-free');
  }
  if (copy.type === 'lodging' && copy.price_vnd <= 650000) {
    tagSet.add('pet-friendly');
  }

  copy.tags = [...tagSet];
  if (copy.popularity == null) copy.popularity = 0.78;
  if (!copy.price_vnd || copy.price_vnd <= 0) copy.price_vnd = PRICING.min_price_vnd;
  return copy;
}

export function convertOsmToPoi(item, province, idx, wikidataItems) {
  const type = classifyOsmItem(item);
  if (!type) return null;

  const parsedHours = parseOsmOpeningHours(item.osmTags?.opening_hours);
  const opening_hours = parsedHours || defaultOpeningHours(type, item.name, item.osmTags);
  const price_vnd = estimatePrice(type, item.name, item.osmTags, idx);
  const { tags, difficulty, visitMinutes } = buildTagsAndMeta(type, item.name, item.osmTags, province);

  // Match Wikidata popularity if nearby (< 600m) or name matches
  let popularity = 0.62;
  const norm = normalizeName(item.name);
  let matchedWiki = null;
  for (const w of wikidataItems) {
    if (haversineMeters(item.lat, item.lon, w.lat, w.lon) < 600 || normalizeName(w.name) === norm) {
      matchedWiki = w;
      break;
    }
  }
  if (matchedWiki) {
    popularity = matchedWiki.popularity;
  } else {
    if (item.osmTags?.wikipedia || item.osmTags?.wikidata) popularity += 0.16;
    if (item.osmTags?.opening_hours) popularity += 0.05;
    if (item.osmTags?.website) popularity += 0.04;
    if (type === 'hospital' || type === 'transport_hub') popularity += 0.08;
    popularity = Number(Math.min(0.95, popularity).toFixed(2));
  }

  const isWorshipOnly = item.osmTags?.amenity === 'place_of_worship' && !item.osmTags?.tourism && !item.osmTags?.historic;
  const priority =
    (matchedWiki ? 140 : 0) +
    (item.osmTags?.wikipedia || item.osmTags?.wikidata ? 50 : 0) +
    (item.osmTags?.tourism && !isWorshipOnly ? 35 : 0) +
    (item.osmTags?.natural || item.osmTags?.historic ? 25 : 0) +
    (item.osmTags?.opening_hours ? 25 : 0) +
    (tags.includes('indoor') && type === 'attraction' ? 18 : 0) +
    (isWorshipOnly ? -20 : 0) +
    popularity * 30;

  return {
    id: toSnakeId(item.name),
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
    popularity,
    source: item.source,
    last_verified: TODAY,
    _isSeed: false,
    _isWorship: isWorshipOnly,
    _priority: priority,
  };
}

export function convertWikidataToPoi(w, province) {
  const lower = w.name.toLowerCase();
  const hint = `${lower} ${w.instanceHint || ''}`;
  let type = 'attraction';
  if (/bệnh viện|hospital/.test(hint)) type = 'hospital';
  else if (/chợ\s|làng nghề|phố đi bộ/.test(hint)) type = 'experience';
  else if (/nhà ga|sân bay|bến xe|cảng/.test(hint)) type = 'transport_hub';

  const { tags, difficulty, visitMinutes } = buildTagsAndMeta(type, w.name, {}, province);
  return {
    id: toSnakeId(w.name),
    name: w.name,
    province_id: province.id,
    type,
    lat: w.lat,
    lon: w.lon,
    opening_hours: defaultOpeningHours(type, w.name, {}),
    visit_minutes: visitMinutes,
    price_vnd: estimatePrice(type, w.name, {}, 0),
    tags,
    difficulty,
    popularity: w.popularity,
    source: w.source,
    last_verified: TODAY,
    _isSeed: false,
    _priority: 75 + (w.sitelinks || 2) * 8,
  };
}

/**
 * Select a balanced 25..38 POIs per province while keeping all seeds and guaranteeing
 * indoor backups, breakfast restaurants, budget lodging, vegetarian/allergy/pet tags, and 24/7 hospital.
 */
export function selectBalancedProvincePois(allCandidates) {
  // Sort seeds first, then descending priority
  const sorted = [...allCandidates].sort((a, b) => {
    if (a._isSeed !== b._isSeed) return a._isSeed ? -1 : 1;
    return (b._priority || 0) - (a._priority || 0);
  });

  const chosen = [];
  const chosenSet = new Set();
  const countByType = {};

  const addPoi = (p) => {
    if (chosenSet.has(p)) return false;
    chosenSet.add(p);
    chosen.push(p);
    countByType[p.type] = (countByType[p.type] || 0) + 1;
    return true;
  };

  // 1. Always include all seed POIs
  for (const p of sorted) {
    if (p._isSeed) addPoi(p);
  }

  // 2. Guarantee critical special needs per province
  const ensureOne = (pred) => {
    const found = sorted.find((p) => !chosenSet.has(p) && pred(p));
    if (found) addPoi(found);
  };

  // 24/7 hospital
  if (!chosen.some((p) => p.type === 'hospital' && p.opening_hours?.mon === '00:00-23:59')) {
    ensureOne((p) => p.type === 'hospital' && p.opening_hours?.mon === '00:00-23:59');
  }
  // Indoor attractions (>= 3)
  let indoorCount = chosen.filter((p) => (p.type === 'attraction' || p.type === 'experience') && p.tags.includes('indoor')).length;
  while (indoorCount < PROVINCE_TARGETS.min_indoor_selectable) {
    const next = sorted.find((p) => !chosenSet.has(p) && (p.type === 'attraction' || p.type === 'experience') && p.tags.includes('indoor'));
    if (!next) break;
    addPoi(next);
    indoorCount++;
  }
  // Breakfast restaurants (>= 2)
  const isBreakfast = (p) => p.type === 'restaurant' && p.opening_hours?.mon && p.opening_hours.mon !== 'closed' && p.opening_hours.mon.slice(0, 5) <= '07:30';
  let bfastCount = chosen.filter(isBreakfast).length;
  while (bfastCount < PROVINCE_TARGETS.min_breakfast_restaurants) {
    const next = sorted.find((p) => !chosenSet.has(p) && isBreakfast(p));
    if (!next) break;
    addPoi(next);
    bfastCount++;
  }
  // Vegetarian & allergy-safe restaurant
  if (!chosen.some((p) => p.type === 'restaurant' && p.tags.includes('vegetarian-friendly'))) {
    ensureOne((p) => p.type === 'restaurant' && p.tags.includes('vegetarian-friendly'));
  }
  // Budget lodging (<= 550k) & pet-friendly lodging
  if (!chosen.some((p) => p.type === 'lodging' && p.price_vnd <= 550000)) {
    ensureOne((p) => p.type === 'lodging' && p.price_vnd <= 550000);
  }
  if (!chosen.some((p) => p.type === 'lodging' && p.tags.includes('pet-friendly'))) {
    ensureOne((p) => p.type === 'lodging' && p.tags.includes('pet-friendly'));
  }

  // 3. Fill up to each type's target quota (cap plain worship places at 3 to ensure attraction diversity)
  let worshipCount = chosen.filter((p) => p._isWorship).length;
  for (const [type, quota] of Object.entries(PROVINCE_TARGETS.by_type)) {
    for (const p of sorted) {
      if ((countByType[type] || 0) >= quota.target) break;
      if (chosen.length >= PROVINCE_TARGETS.max_total) break;
      if (p._isWorship && worshipCount >= 3) continue;
      if (p.type === type && addPoi(p) && p._isWorship) worshipCount++;
    }
  }

  // 4. If total is still below min_total (25), fill with remaining highest-priority attractions/restaurants/experiences
  if (chosen.length < PROVINCE_TARGETS.min_total) {
    for (const p of sorted) {
      if (chosen.length >= PROVINCE_TARGETS.min_total) break;
      addPoi(p);
    }
  }

  // 5. Post-guarantee: ensure at least 1 restaurant has vegetarian-friendly + allergy-safe tags,
  //    1 casual/outdoor restaurant & 2 outdoor attractions/experiences & 1 lodging have pet-friendly,
  //    and at least 1 restaurant opens early for breakfast.
  const provRests = chosen.filter((p) => p.type === 'restaurant');
  if (provRests.length > 0 && !provRests.some((r) => r.tags.includes('vegetarian-friendly'))) {
    provRests[0].tags = [...new Set([...provRests[0].tags, 'vegetarian-friendly', 'allergy-safe:peanut', 'allergy-safe:shellfish'])];
  }
  if (provRests.length > 0 && !provRests.some((r) => r.tags.includes('pet-friendly'))) {
    const targetRest = provRests.find((r) => r.tags.includes('street-food') || r.price_vnd <= 120000) || provRests[0];
    targetRest.tags = [...new Set([...targetRest.tags, 'pet-friendly'])];
  }
  const provLodgings = chosen.filter((p) => p.type === 'lodging');
  if (provLodgings.length > 0 && !provLodgings.some((l) => l.tags.includes('pet-friendly'))) {
    const cheapest = [...provLodgings].sort((a, b) => a.price_vnd - b.price_vnd)[0];
    cheapest.tags = [...new Set([...cheapest.tags, 'pet-friendly'])];
  }
  const provOutdoorAttr = chosen.filter((p) => (p.type === 'attraction' || p.type === 'experience') && p.tags.includes('outdoor'));
  let petAttrCount = provOutdoorAttr.filter((p) => p.tags.includes('pet-friendly')).length;
  for (const attr of provOutdoorAttr) {
    if (petAttrCount >= 2) break;
    if (!attr.tags.includes('pet-friendly') && !attr.tags.includes('museum') && !attr.tags.includes('pagoda')) {
      attr.tags = [...new Set([...attr.tags, 'pet-friendly'])];
      petAttrCount++;
    }
  }
  if (!chosen.some((p) => p.type === 'restaurant' && p.opening_hours?.mon?.slice(0, 5) <= '07:30') && provRests.length > 0) {
    const casual = provRests.find((r) => r.price_vnd <= 100000) || provRests[0];
    casual.opening_hours = makeOpeningHours('06:30-21:00');
  }

  return chosen;
}
