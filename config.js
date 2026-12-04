// ============================================================
//  CONFIG - VietNamTrip Multi-Source Data Bot (34 Provinces)
// ============================================================

import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));

export const PATHS = {
  rootDir:       ROOT_DIR,
  seedDir:       path.join(ROOT_DIR, 'seed'),
  provincesJson: path.join(ROOT_DIR, 'seed', 'provinces.json'),
  poisSeedJson:  path.join(ROOT_DIR, 'seed', 'pois.seed.json'),
  edgesSeedJson: path.join(ROOT_DIR, 'seed', 'edges.seed.json'),
  contextSeedJson: path.join(ROOT_DIR, 'seed', 'context.seed.json'),
  boundariesGeo: path.join(ROOT_DIR, 'seed', 'boundaries.geojson'),
  scoreJson:     path.join(ROOT_DIR, 'seed', 'score.json'),
  outputDir:     path.join(ROOT_DIR, 'output'),
  provinceCacheDir: path.join(ROOT_DIR, 'output', 'provinces'),
  finalDir:      path.join(ROOT_DIR, 'output', 'final'),
  logsDir:       path.join(ROOT_DIR, 'logs'),
};

export const ENDPOINTS = {
  overpass: [
    'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
    'https://overpass-api.de/api/interpreter',
  ],
  wikidataSparql: 'https://query.wikidata.org/sparql',
  wikipediaVi:    'https://vi.wikipedia.org/w/api.php',
  nominatim:      'https://nominatim.openstreetmap.org/search',
  photon:         'https://photon.komoot.io/api/',
  osrmTable:      'https://router.project-osrm.org/table/v1/driving',
  openMeteoArchive: 'https://archive-api.open-meteo.com/v1/archive',
};

export const USER_AGENT = 'VietNamTrip-DataBot/2.0 (https://github.com/Cod4Robo3/Data-scraping-for-VNTrip)';

export const DELAY = {
  between_requests_ms: 500,
  between_provinces_ms: 800,
  retry_wait_ms: 2000,
  request_timeout_ms: 18000,
  max_retries: 2,
};

// Target counts per province (25 - 40 POIs total, balanced across all 8 types)
export const PROVINCE_TARGETS = {
  min_total: 25,
  max_total: 38,
  by_type: {
    attraction:    { min: 10, target: 13 },
    experience:    { min: 2,  target: 3 },
    restaurant:    { min: 5,  target: 6 },
    lodging:       { min: 3,  target: 4 },
    hospital:      { min: 1,  target: 2 },
    pharmacy:      { min: 1,  target: 2 },
    shop:          { min: 1,  target: 2 },
    transport_hub: { min: 1,  target: 2 },
  },
  min_indoor_selectable: 3,   // attraction/experience with 'indoor' for rainy-day backup
  min_breakfast_restaurants: 2, // open <= 07:30
};

export const PRICING = {
  min_price_vnd: 10000,       // Minimum positive price matching Completed-phase4 dataValidator.js
  transport_vnd_per_km: 12000, // Consistent with Completed-phase4 edges.json
};

export const DEDUP = {
  min_distance_meters: 110,   // > 100m (dataValidator DUPLICATE_POI threshold)
};

// Strategic tourism & urban sub-hubs for large/merged provinces (guarantees coverage beyond single center)
export const PROVINCE_HUBS = {
  lam_dong:        [[11.9404, 108.4583], [10.9289, 108.1021], [10.9469, 108.2872], [11.9982, 107.6940]], // Da Lat, Phan Thiet, Mui Ne, Gia Nghia
  tuyen_quang:     [[21.8236, 105.2142], [22.8233, 104.9836], [23.2772, 105.3638]], // Tuyen Quang, Ha Giang, Dong Van
  cao_bang:        [[22.6657, 106.2579], [22.8551, 106.7232]], // Cao Bang, Ban Gioc
  lai_chau:        [[22.3964, 103.4582], [22.4600, 103.3000]],
  lao_cai:         [[22.4856, 103.9707], [22.3380, 103.8442], [21.7229, 104.9113]], // Lao Cai, Sa Pa, Yen Bai
  thai_nguyen:     [[21.5942, 105.8482], [22.1470, 105.8348], [22.4167, 105.6167]], // Thai Nguyen, Bac Kan, Ba Be
  dien_bien:       [[21.3860, 103.0230]],
  lang_son:        [[21.8537, 106.7615]],
  son_la:          [[21.3256, 103.9188], [20.8473, 104.6425]], // Son La, Moc Chau
  phu_tho:         [[21.3227, 105.4020], [21.3100, 105.5967], [20.8172, 105.3376]], // Viet Tri, Vinh Yen, Hoa Binh
  bac_ninh:        [[21.1861, 106.0763], [21.2731, 106.1946]], // Bac Ninh, Bac Giang
  quang_ninh:      [[20.9517, 107.0748], [21.1214, 107.2925], [20.9800, 107.7600]], // Ha Long, Cam Pha/Van Don, Co To
  ha_noi:          [[21.0285, 105.8542], [21.1380, 105.4740]], // Central Hanoi, Ba Vi/Son Tay
  hai_phong:       [[20.8449, 106.6881], [20.7280, 107.0480], [20.9373, 106.3146]], // Hai Phong, Cat Ba, Hai Duong
  hung_yen:        [[20.6464, 106.0511], [20.4463, 106.3366]], // Hung Yen, Thai Binh
  ninh_binh:       [[20.2506, 105.9745], [20.4388, 106.1621], [20.5385, 105.9229]], // Ninh Binh, Nam Dinh, Phu Ly
  thanh_hoa:       [[19.8067, 105.7852], [19.7440, 105.9040], [20.4400, 105.2300]], // Thanh Hoa, Sam Son, Pu Luong
  nghe_an:         [[18.6796, 105.6813], [18.8030, 105.7140]], // Vinh, Cua Lo
  ha_tinh:         [[18.3428, 105.9057]],
  quang_tri:       [[16.8163, 107.1003], [17.4689, 106.6223], [17.5917, 106.2833]], // Dong Ha, Dong Hoi, Phong Nha
  hue:             [[16.4637, 107.5909], [16.2450, 108.0880]], // Hue, Lang Co
  da_nang:         [[16.0544, 108.2022], [15.8801, 108.3380], [15.5736, 108.4740]], // Da Nang, Hoi An, Tam Ky
  quang_ngai:      [[15.1214, 108.8044], [14.3498, 108.0005], [15.3790, 109.1150]], // Quang Ngai, Kon Tum, Ly Son
  gia_lai:         [[13.9833, 108.0000], [13.7829, 109.2197]], // Pleiku, Quy Nhon
  dak_lak:         [[12.6667, 108.0500], [13.0955, 109.3209]], // Buon Ma Thuot, Tuy Hoa
  khanh_hoa:       [[12.2388, 109.1967], [11.5646, 108.9886]], // Nha Trang, Phan Rang
  dong_nai:        [[10.9574, 106.8427], [11.5350, 106.8900], [11.4250, 107.4280]], // Bien Hoa, Dong Xoai, Cat Tien
  tay_ninh:        [[11.3100, 106.0983], [10.5359, 106.4137]], // Tay Ninh, Tan An
  ho_chi_minh_city:[[10.7769, 106.7009], [10.3460, 107.0843], [10.9805, 106.6519], [8.6850, 106.6050]], // HCMC, Vung Tau, Thu Dau Mot, Con Dao
  dong_thap:       [[10.4590, 105.6329], [10.3600, 106.3600], [10.2903, 105.7596]], // Cao Lanh, My Tho, Sa Dec
  an_giang:        [[10.3759, 105.4185], [10.7069, 105.1180], [10.2233, 103.9572], [10.0125, 105.0809]], // Long Xuyen, Chau Doc, Phu Quoc, Rach Gia
  vinh_long:       [[10.2537, 105.9722], [10.2434, 106.3756], [9.9347, 106.3453]], // Vinh Long, Ben Tre, Tra Vinh
  can_tho:         [[10.0452, 105.7469], [9.6038, 105.9742], [9.7845, 105.4701]], // Can Tho, Soc Trang, Vi Thanh
  ca_mau:          [[9.1768, 105.1524], [9.2941, 105.7278]], // Ca Mau, Bac Lieu
};
