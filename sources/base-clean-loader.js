// ============================================================
//  BASE CLEAN LOADER v4.0
//  Applies happyNoelA/don-dep.json & Plan v4 Section 4 rules:
//    1. Drop 71 `bo` + 8 `trung.bo`
//    2. Apply `doi_loai` (che_co_huong -> restaurant)
//    3. Drop the 31 `bo_khi_da_co_thay_the` ids too (junk names, no quota condition)
//    4. Clean/fix 16 `kiem_lai`
//    5. Strip ALL old allergy-safe:* tags from baseline restaurants
//    6. Strip `culture` from generic markets/parks/bridges
//    7. Tag all pure cafes/juice/tea/bars with cafe/beverage/bar
//    8. Preserve 14 PINNED_TEST_IDS & all surviving IDs
// ============================================================

import { existsSync, readFileSync } from 'node:fs';
import { PATHS, PINNED_TEST_IDS, PRICING } from '../config.js';
import { log, makeOpeningHours } from '../utils.js';
import {
  isPureBeverage,
  isSeafoodRestaurant,
  HISTORIC_BRIDGE_ALLOW_RE,
  filterToAllowedTags,
} from '../pipeline/hygiene.js';

function loadDonDep() {
  if (!existsSync(PATHS.donDepJson)) {
    throw new Error(`Missing required Plan v4 cleanup file: ${PATHS.donDepJson}`);
  }
  const raw = JSON.parse(readFileSync(PATHS.donDepJson, 'utf8'));
  const dropImmediate = new Set([
    ...(raw.bo?.ids || []),
    ...(raw.trung?.cap || []).map((c) => c.bo),
    ...(raw.bo_khi_da_co_thay_the?.ids || []), // bỏ hẳn, không chờ đủ định mức nữa
  ]);
  const dropWhenReplaced = new Set();
  const doiLoai = new Map((raw.doi_loai || []).map((d) => [d.id, d]));
  const kiemLai = new Set(raw.kiem_lai?.ids || []);
  return { dropImmediate, dropWhenReplaced, doiLoai, kiemLai };
}

function resolveBaselinePath() {
  if (existsSync(PATHS.baselinePoisJson)) return PATHS.baselinePoisJson;
  if (existsSync(PATHS.vntripPoisJson)) return PATHS.vntripPoisJson;
  return null;
}

// Verified fixes for kiem_lai IDs (Plan v4 Section 4 item 5)
const KIEM_LAI_PATCHES = {
  khu_trung_bay_may_bay: {
    name: 'Khu trưng bày máy bay Bảo tàng Phòng không - Không quân',
    tags: ['museum', 'history', 'heritage', 'culture', 'photography', 'outdoor'],
  },
  den_ba_chua_kho_hung_yen: {
    // Coords (21.204979, 106.084993) are Đền Bà Chúa Kho in Vũ Ninh, TP Bắc Ninh
    name: 'Đền Bà Chúa Kho Bắc Ninh',
    tags: ['spiritual', 'temple', 'culture', 'heritage', 'outdoor'],
  },
  thien_truong_bao_dien: {
    name: 'Thiên Trường Bảo Điện',
    tags: ['spiritual', 'pagoda', 'culture', 'indoor'],
  },
  khach_san_hoang_gia_correct_location: {
    name: 'Khách sạn Hoàng Gia',
  },
  ngoc_dich_lake: {
    name: 'Hồ Ngọc Dịch',
    tags: ['nature', 'lake', 'lake-view', 'photography', 'outdoor'],
  },
  yen_phu_park: {
    name: 'Công viên Yên Phú',
    tags: ['park', 'nature', 'outdoor', 'step-free'],
  },
  honey_bee_farm: {
    name: 'Trại ong mật Đồng Tháp',
    tags: ['nature', 'ecological-tourism', 'local-food', 'specialty', 'outdoor'],
  },
  cang_bac_me: {
    name: 'Căng Bắc Mê',
    tags: ['history', 'heritage', 'culture', 'outdoor'],
  },
  tom_coffee: {
    tags: ['indoor', 'cafe', 'beverage', 'local-food'],
  },
};

// Free public spaces where baseline had 10000/40000 placeholder -> honest 1000 VND
const FREE_PUBLIC_RE = /(công viên|quảng trường|hồ\s|bãi biển|bãi tắm|biển\s|chùa|đền|miếu|nhà thờ|thiền viện|đèo\s|cầu\s|phố đi bộ|chợ\s)/i;

/**
 * Clean a single baseline POI according to Plan v4 Section 4.
 * Returns null if it must be dropped immediately.
 */
export function cleanBaselinePoi(rawPoi, donDep, options = {}) {
  if (!rawPoi || typeof rawPoi !== 'object' || !rawPoi.id) return null;

  const isPinned = PINNED_TEST_IDS.has(rawPoi.id);
  if (!isPinned && donDep.dropImmediate.has(rawPoi.id)) {
    return null;
  }

  const poi = JSON.parse(JSON.stringify(rawPoi));
  const dropWhenReplaced = !isPinned && donDep.dropWhenReplaced.has(poi.id);

  // If options.dropReplacedProvinces includes this province (or dropAllReplaced), drop bo_khi_da_co_thay_the
  if (dropWhenReplaced && (options.dropAllReplaced || options.dropReplacedProvinces?.has(poi.province_id))) {
    return null;
  }

  // Apply doi_loai (e.g. che_co_huong: attraction -> restaurant)
  const change = donDep.doiLoai.get(poi.id);
  if (change && poi.type === change.tu) {
    poi.type = change.thanh;
    if (poi.type === 'restaurant') {
      poi.visit_minutes = null;
      poi.difficulty = null;
      poi.tags = ['indoor', 'local-food', 'street-food', 'vietnamese-food', 'dining'];
      if (!poi.opening_hours) poi.opening_hours = makeOpeningHours('07:00-21:00');
    }
  }

  // Apply verified kiem_lai patches
  const patch = KIEM_LAI_PATCHES[poi.id];
  if (patch) {
    if (patch.name) poi.name = patch.name;
    if (patch.tags) poi.tags = [...patch.tags];
  }

  const tagSet = new Set((poi.tags || []).map((t) => String(t).trim().toLowerCase()).filter(Boolean));

  // Rule: Strip ALL old allergy-safe:* tags from baseline restaurants (Plan v4 line 104)
  if (poi.type === 'restaurant') {
    for (const t of [...tagSet]) {
      if (t.startsWith('allergy-safe:')) tagSet.delete(t);
    }
    if (isSeafoodRestaurant({ ...poi, tags: [...tagSet] })) {
      tagSet.add('seafood');
      tagSet.delete('vegetarian-friendly');
    }
    // Tag all pure cafes/juice/tea/bars (45 existing venues) so they don't count as main-meal restaurants
    if (isPureBeverage({ ...poi, tags: [...tagSet] })) {
      const lower = `${poi.name || ''} ${poi.id || ''}`.toLowerCase();
      if (/bia|beer|bar|pub|lounge|bida/.test(lower)) {
        tagSet.add('bar');
        tagSet.add('beverage');
      } else if (/sinh tố|sinh tô|juice|smoothie|trà sữa|mixue/.test(lower)) {
        tagSet.add('beverage');
      } else {
        tagSet.add('cafe');
        tagSet.add('beverage');
      }
    }
  }

  // Rule: Strip `culture` from generic markets, parks, and bridges (Plan v4 line 105)
  if (poi.type === 'attraction' || poi.type === 'experience') {
    const lower = (poi.name || '').toLowerCase();
    const isGenericMarket = tagSet.has('market') && !/chợ nổi|chợ phiên/i.test(lower);
    const isGenericPark = tagSet.has('park') && !/bảo tàng|di tích|lịch sử|cố đô/i.test(lower);
    const isGenericBridge = /(cầu\s|bridge)/i.test(lower) && !HISTORIC_BRIDGE_ALLOW_RE.test(lower);
    if (isGenericMarket || isGenericPark || isGenericBridge) {
      tagSet.delete('culture');
      if (isGenericBridge) {
        tagSet.delete('history');
        tagSet.delete('heritage');
      }
    }
  }

  // Ensure indoor or outdoor tag present
  if (!tagSet.has('indoor') && !tagSet.has('outdoor')) {
    tagSet.add(poi.type === 'attraction' ? 'outdoor' : 'indoor');
  }

  // Keep only allowed score.json + code-read tags
  const cleanTags = filterToAllowedTags([...tagSet]);
  poi.tags = cleanTags.length > 0 ? cleanTags : [poi.type === 'attraction' ? 'outdoor' : 'indoor'];

  // Free public places priced at old placeholder 10000 -> honest 1000 VND (only when not pinned or safe)
  if ((poi.type === 'attraction' || poi.type === 'experience') && FREE_PUBLIC_RE.test(poi.name) && poi.price_vnd === 10000) {
    poi.price_vnd = PRICING.free_price_vnd;
  }
  if (typeof poi.price_vnd !== 'number' || poi.price_vnd < PRICING.min_price_vnd) {
    poi.price_vnd = PRICING.free_price_vnd;
  }

  if (poi.type === 'attraction' || poi.type === 'experience') {
    if (!poi.visit_minutes || typeof poi.visit_minutes !== 'object') {
      poi.visit_minutes = { short: 60, long: 120 };
    }
    if (!poi.difficulty) poi.difficulty = 'easy';
  } else {
    poi.visit_minutes = null;
    poi.difficulty = null;
  }

  poi._isPinned = isPinned;
  poi._isBaseline = true;
  poi._dropWhenReplaced = dropWhenReplaced;
  poi._priority = isPinned ? 3000 : (dropWhenReplaced ? 100 : 800);
  return poi;
}

/**
 * Load & clean baseline data/pois.json per Plan v4 Section 4.
 * Also caps excess generic markets (> 3 per province) keeping Wikipedia/pinned/iconic markets first.
 */
export function loadCleanedBaselinePois(options = {}) {
  const filePath = resolveBaselinePath();
  if (!filePath) {
    log('WARN', 'Baseline pois.json not found.');
    return { pois: [], removedCount: 0, donDep: loadDonDep(), sourcePath: null };
  }

  const donDep = loadDonDep();
  const rawList = JSON.parse(readFileSync(filePath, 'utf8'));
  const cleaned = [];
  const seenIds = new Set();
  let removedCount = 0;

  for (const raw of rawList) {
    const item = cleanBaselinePoi(raw, donDep, options);
    if (!item || seenIds.has(item.id)) {
      removedCount++;
      continue;
    }
    seenIds.add(item.id);
    cleaned.push(item);
  }

  // Enforce max 3 markets in visits per province (keep pinned, Wikipedia, floating/night/iconic markets)
  const byProv = new Map();
  for (const p of cleaned) {
    if (!byProv.has(p.province_id)) byProv.set(p.province_id, []);
    byProv.get(p.province_id).push(p);
  }

  const kept = [];
  for (const list of byProv.values()) {
    const markets = list.filter((p) => (p.type === 'attraction' || p.type === 'experience') && p.tags.includes('market'));
    if (markets.length <= 3) {
      kept.push(...list);
      continue;
    }
    const marketRank = (p) =>
      (p._isPinned ? 1000 : 0) +
      (/wikipedia\.org/i.test(p.source || '') ? 200 : 0) +
      (/chợ nổi|chợ phiên|chợ đêm|đồng xuân|bến thành|hàn|cồn|đông ba|đầm/i.test(p.name || '') ? 100 : 0);
    const sortedMkts = [...markets].sort((a, b) => marketRank(b) - marketRank(a));
    const dropMktIds = new Set(sortedMkts.slice(3).filter((m) => !m._isPinned).map((m) => m.id));
    for (const p of list) {
      if (dropMktIds.has(p.id)) {
        removedCount++;
      } else {
        kept.push(p);
      }
    }
  }

  log('INFO', `Loaded v4 cleaned baseline: ${kept.length}/${rawList.length} POIs kept (${removedCount} dropped) from ${filePath}`);
  return { pois: kept, removedCount, donDep, sourcePath: filePath };
}
