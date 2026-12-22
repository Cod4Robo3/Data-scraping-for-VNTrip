// ============================================================
//  CONFIG - VietNamTrip Multi-Source Data Bot v4.0 (34 Provinces)
//  Aligned with happyNoelA/plan-cao-data-34-tinh-v4.md & kiem-tra-data.mjs
// ============================================================

import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));

export const LAST_VERIFIED_DATE = '2026-12-22';

export const PATHS = {
  rootDir:            ROOT_DIR,
  seedDir:            path.join(ROOT_DIR, 'seed'),
  happyNoelDir:       path.join(ROOT_DIR, 'happyNoelA'),
  donDepJson:         path.join(ROOT_DIR, 'happyNoelA', 'don-dep.json'),
  hatGiongTxt:        path.join(ROOT_DIR, 'happyNoelA', 'hat-giong.txt'),
  provincesJson:      path.join(ROOT_DIR, 'seed', 'provinces.json'),
  poisSeedJson:       path.join(ROOT_DIR, 'seed', 'pois.seed.json'),
  edgesSeedJson:      path.join(ROOT_DIR, 'seed', 'edges.seed.json'),
  contextSeedJson:    path.join(ROOT_DIR, 'seed', 'context.seed.json'),
  boundariesGeo:      path.join(ROOT_DIR, 'seed', 'boundaries.geojson'),
  scoreJson:          path.join(ROOT_DIR, 'seed', 'score.json'),
  curatedFiles: [
    path.join(ROOT_DIR, 'seed', 'curated_v4_da_nang.json'),
    path.join(ROOT_DIR, 'seed', 'curated_v4_dot1.json'),
    path.join(ROOT_DIR, 'seed', 'curated_v4_dot2a.json'),
    path.join(ROOT_DIR, 'seed', 'curated_v4_dot2b.json'),
    path.join(ROOT_DIR, 'seed', 'curated_v4_dot3.json'),
  ],
  outputDir:          path.join(ROOT_DIR, 'output'),
  backupBaselineDir:  path.join(ROOT_DIR, 'output', 'backup_baseline_01e8355'),
  baselinePoisJson:   path.join(ROOT_DIR, 'output', 'backup_baseline_01e8355', 'pois.json'),
  vntripRepoDir:      'C:\\Users\\User\\Documents\\DSA vntrip prj\\VietNamTrip-main-2026-12-22',
  vntripPoisJson:     'C:\\Users\\User\\Documents\\DSA vntrip prj\\VietNamTrip-main-2026-12-22\\data\\pois.json',
  vntripEdgesJson:    'C:\\Users\\User\\Documents\\DSA vntrip prj\\VietNamTrip-main-2026-12-22\\data\\edges.json',
  provinceCacheDir:   path.join(ROOT_DIR, 'output', 'provinces'),
  cacheDir:           path.join(ROOT_DIR, 'output', 'cache'),
  osrmCacheDir:       path.join(ROOT_DIR, 'output', 'cache', 'osrm'),
  wikiCacheJson:      path.join(ROOT_DIR, 'output', 'cache', 'wiki-pageviews.json'),
  nominatimCacheJson: path.join(ROOT_DIR, 'output', 'cache', 'nominatim.json'),
  uocLuongCsv:        path.join(ROOT_DIR, 'output', 'uoc-luong.csv'),
  canhUocLuongCsv:    path.join(ROOT_DIR, 'output', 'canh-uoc-luong.csv'),
  finalDir:           path.join(ROOT_DIR, 'output', 'final'),
  logsDir:            path.join(ROOT_DIR, 'logs'),
};

export const ENDPOINTS = {
  overpass: [
    'https://overpass-api.de/api/interpreter',
    'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  ],
  wikidataSparql:    'https://query.wikidata.org/sparql',
  wikipediaVi:       'https://vi.wikipedia.org/w/api.php',
  wikimediaPageviews:'https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/vi.wikipedia/all-access/user',
  nominatim:         'https://nominatim.openstreetmap.org/search',
  osrmTable:         'https://router.project-osrm.org/table/v1/driving',
  openMeteoArchive:  'https://archive-api.open-meteo.com/v1/archive',
};

export const USER_AGENT = 'VietNamTrip-DataBot/4.0 (https://github.com/Cod4Robo3/Data-scraping-for-VNTrip)';

export const DELAY = {
  between_requests_ms:  1100,
  between_provinces_ms: 1000,
  between_osrm_ms:      5200, // Plan v4 Section 7: >= 5s between provinces for OSRM demo
  retry_wait_ms:        2500,
  request_timeout_ms:   20000,
  max_retries:          3,
};

// 14 Test-Pinned IDs (Plan v4 Section 4 line 107) — NEVER drop or rename!
export const PINNED_TEST_IDS = new Set([
  'bv_da_khoa_tinh_ninh_binh',
  'cho_chu',
  'cho_dem',
  'dao_co_to',
  'dinh_bao_dai',
  'hang_mua',
  'nam_nuong',
  'nui_voi',
  'puppy_farm',
  'thac_datanla',
  'the_reed_hotel',
  'trang_an',
  'vinh_ha_long',
  'vuon_hoa_da_lat',
]);

// Exact province groupings matching happyNoelA/kiem-tra-data.mjs:33-36
export const FLAGSHIP_PROVINCES = new Set([
  'ha_noi', 'ho_chi_minh_city', 'da_nang', 'khanh_hoa', 'lam_dong',
  'quang_ninh', 'hue', 'ninh_binh', 'lao_cai', 'can_tho', 'an_giang',
]);

export const BEACH_MAIN_PROVINCES = new Set([
  'quang_ninh', 'hai_phong', 'thanh_hoa', 'nghe_an', 'ha_tinh',
  'quang_tri', 'hue', 'da_nang', 'quang_ngai', 'gia_lai',
  'dak_lak', 'khanh_hoa', 'lam_dong', 'ho_chi_minh_city', 'an_giang',
]);

export const BEACH_MINOR_PROVINCES = new Set([
  'hung_yen', 'ninh_binh', 'dong_thap', 'vinh_long', 'can_tho', 'ca_mau',
]);

export const DELTA_PROVINCES = new Set([
  'hung_yen', 'bac_ninh', 'dong_thap', 'vinh_long', 'can_tho', 'ca_mau', 'ha_noi',
]);

export const MAX_MARKETS = 3;
export const NATIONWIDE_HARD_CAP = 1950;

export function getInterestQuotas(provinceId) {
  return {
    nature:      DELTA_PROVINCES.has(provinceId) ? 3 : 5,
    culture:     5,
    food:        4,
    beach:       BEACH_MAIN_PROVINCES.has(provinceId) ? 4 : BEACH_MINOR_PROVINCES.has(provinceId) ? 1 : 0,
    adventure:   DELTA_PROVINCES.has(provinceId) ? 2 : 4,
    spiritual:   3,
    photography: 4,
    wellness:    2,
    nightlife:   FLAGSHIP_PROVINCES.has(provinceId) ? 1 : 0,
    shopping:    3,
  };
}

// Plan v4 Section 3 targets (~48 Standard, ~60 Flagship; nationwide ~1,750, hard cap 1,950)
const STANDARD_TARGET = {
  tier:         'standard',
  min_total:    42,
  target_total: 48,
  max_total:    52,
  min_visits:   24,
  target_visits:26,
  max_visits:   27,
  by_type: {
    attraction:    { min: 18, target: 20, max: 22 },
    experience:    { min: 4,  target: 6,  max: 8  },
    restaurant:    { min: 10, target: 10, max: 11 },
    lodging:       { min: 5,  target: 5,  max: 6  },
    hospital:      { min: 2,  target: 2,  max: 3  },
    pharmacy:      { min: 2,  target: 2,  max: 2  },
    shop:          { min: 2,  target: 2,  max: 2  },
    transport_hub: { min: 2,  target: 2,  max: 2  },
  },
};

const FLAGSHIP_TARGET = {
  tier:         'flagship',
  min_total:    54,
  target_total: 60,
  max_total:    64,
  min_visits:   34,
  target_visits:36,
  max_visits:   37,
  by_type: {
    attraction:    { min: 25, target: 28, max: 30 },
    experience:    { min: 6,  target: 8,  max: 10 },
    restaurant:    { min: 12, target: 12, max: 13 },
    lodging:       { min: 6,  target: 6,  max: 7  },
    hospital:      { min: 2,  target: 2,  max: 3  },
    pharmacy:      { min: 2,  target: 2,  max: 2  },
    shop:          { min: 2,  target: 2,  max: 2  },
    transport_hub: { min: 2,  target: 2,  max: 2  },
  },
};

export const PROVINCE_TARGETS = {
  standard: STANDARD_TARGET,
  flagship: FLAGSHIP_TARGET,
  max_markets: MAX_MARKETS,
  min_total: STANDARD_TARGET.min_total,
  max_total: STANDARD_TARGET.max_total,
  by_type: STANDARD_TARGET.by_type,
};

export function isFlagshipProvince(provinceId) {
  return FLAGSHIP_PROVINCES.has(provinceId);
}

export function getProvinceTarget(provinceId) {
  return FLAGSHIP_PROVINCES.has(provinceId) ? FLAGSHIP_TARGET : STANDARD_TARGET;
}

// Direct code-read tags allowed alongside config/score.json tags (Plan v4 line 130)
export const CODE_READ_TAGS = new Set([
  'indoor', 'outdoor',
  'pet-friendly', 'vegetarian-friendly', 'halal', 'vegan',
  'step-free', 'steep', 'stairs',
  'high-risk', 'cliff', 'deep-water', 'diving', 'rafting',
  'craft', 'cafe', 'beverage', 'bar',
  // Auxiliary type descriptive tags
  'accommodation', 'healthcare', 'emergency', 'transport',
]);

export const PRICING = {
  free_price_vnd:       1000,  // Plan v4: free places use 1000 VND (NOT 10000!)
  min_price_vnd:        1000,
  transport_vnd_per_km: 12000,
};

export const DEDUP = {
  min_distance_meters:       115, // > 100m (dataValidator DUPLICATE_POI threshold)
  min_visit_distance_meters: 150, // Plan v4 kiem-tra-data.mjs: 150m check for visits
};

// Strategic tourism & urban sub-hubs for all 34 provinces
export const PROVINCE_HUBS = {
  lam_dong:         [[11.9404, 108.4583], [10.9289, 108.1021], [10.9469, 108.2872], [11.9982, 107.6940]],
  tuyen_quang:      [[21.8236, 105.2142], [22.3450, 105.4050], [22.8233, 104.9836], [23.2772, 105.3638]],
  cao_bang:         [[22.6657, 106.2579], [22.8551, 106.7232], [22.9800, 106.0500]],
  lai_chau:         [[22.3964, 103.4582], [22.3560, 103.6550], [22.5830, 103.4280]],
  lao_cai:          [[22.3380, 103.8442], [22.4856, 103.9707], [22.5390, 104.2900], [21.8495, 104.0888], [21.7229, 104.9113]],
  thai_nguyen:      [[21.5942, 105.8482], [21.5840, 105.7100], [22.1470, 105.8348], [22.4167, 105.6167]],
  dien_bien:        [[21.3860, 103.0230], [21.4540, 103.1640], [21.8830, 103.3670]],
  lang_son:         [[21.8537, 106.7615], [21.8460, 106.9600], [21.6740, 106.3820]],
  son_la:           [[20.8473, 104.6425], [21.2580, 104.4560], [21.3256, 103.9188]],
  phu_tho:          [[21.3227, 105.4020], [21.4560, 105.6440], [21.3100, 105.5967], [20.6600, 105.0840], [20.8172, 105.3376]],
  bac_ninh:         [[21.1861, 106.0763], [21.2731, 106.1946], [21.2130, 106.7200]],
  quang_ninh:       [[20.9517, 107.0748], [21.0360, 106.7730], [21.0690, 107.4250], [20.9800, 107.7600]],
  ha_noi:           [[21.0285, 105.8542], [21.0580, 105.8230], [21.1380, 105.4740]],
  hai_phong:        [[20.8449, 106.6881], [20.7280, 107.0480], [20.7130, 106.7870], [20.9373, 106.3146]],
  hung_yen:         [[20.6464, 106.0511], [20.4463, 106.3366], [20.2850, 106.5650]],
  ninh_binh:        [[20.2506, 105.9745], [20.3150, 105.6250], [20.4388, 106.1621], [20.5385, 105.9229]],
  thanh_hoa:        [[19.8067, 105.7852], [19.7440, 105.9040], [20.4400, 105.2300], [20.0778, 105.6047]],
  nghe_an:          [[18.6796, 105.6813], [18.8030, 105.7140], [18.6730, 105.5560], [19.0430, 104.8830]],
  ha_tinh:          [[18.3428, 105.9057], [18.2580, 106.1150], [18.6270, 105.7820], [18.4360, 105.7640]],
  quang_tri:        [[16.8163, 107.1003], [17.0230, 107.1100], [17.4689, 106.6223], [17.5917, 106.2833]],
  hue:              [[16.4637, 107.5909], [16.5800, 107.6100], [16.2450, 108.0880]],
  da_nang:          [[16.0544, 108.2250], [15.8801, 108.3380], [15.7640, 108.1240], [15.5736, 108.4740]],
  quang_ngai:       [[15.1214, 108.8044], [15.3790, 109.1150], [14.3498, 108.0005], [14.6020, 108.2920]],
  gia_lai:          [[13.9833, 108.0000], [13.7829, 109.2197]],
  dak_lak:          [[12.6667, 108.0500], [12.4220, 108.1760], [13.0955, 109.3209]],
  khanh_hoa:        [[12.2388, 109.1967], [11.9980, 109.2190], [11.5646, 108.9886]],
  dong_nai:         [[10.9574, 106.8427], [11.1060, 107.0430], [11.4250, 107.4280], [11.5350, 106.8900]],
  tay_ninh:         [[11.3100, 106.0983], [11.3450, 106.3520], [10.5359, 106.4137], [10.6770, 105.9460]],
  ho_chi_minh_city: [[10.7769, 106.7009], [11.1420, 106.4620], [10.4110, 106.9540], [10.3460, 107.0843], [8.6850, 106.6050]],
  dong_thap:        [[10.4590, 105.6329], [10.2903, 105.7596], [10.3600, 106.3600]],
  an_giang:         [[10.3759, 105.4185], [10.7069, 105.1180], [10.0125, 105.0809], [10.2233, 103.9572]],
  vinh_long:        [[10.2537, 105.9722], [10.2434, 106.3756], [9.9347, 106.3453], [9.6220, 106.5480]],
  can_tho:          [[10.0452, 105.7469], [9.6038, 105.9742], [9.7845, 105.4701]],
  ca_mau:           [[9.1768, 105.1524], [8.6040, 104.7360], [9.2260, 104.9370], [9.2941, 105.7278]],
};
