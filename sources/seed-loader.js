// ============================================================
//  SEED LOADER v4.0 - Load provinces, boundaries, cleaned baseline
//  (after don-dep.json), and curated_v4_*.json wave files
// ============================================================

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { PATHS, PINNED_TEST_IDS, PRICING } from '../config.js';
import { log } from '../utils.js';
import { loadCleanedBaselinePois } from './base-clean-loader.js';
import { filterToAllowedTags } from '../pipeline/hygiene.js';

function readCuratedWaveFile(filePath) {
  if (!existsSync(filePath)) return [];
  const raw = JSON.parse(readFileSync(filePath, 'utf8'));
  let items = [];
  if (Array.isArray(raw)) {
    items = raw;
  } else if (raw && Array.isArray(raw.pois)) {
    items = raw.pois;
  } else if (raw && typeof raw === 'object') {
    for (const val of Object.values(raw)) {
      if (Array.isArray(val)) items.push(...val);
    }
  }
  return items.map((p) => {
    const copy = JSON.parse(JSON.stringify(p));
    if (typeof copy.price_vnd !== 'number' || copy.price_vnd < PRICING.min_price_vnd) {
      copy.price_vnd = PRICING.free_price_vnd;
    }
    copy.tags = filterToAllowedTags(copy.tags || []);
    copy._isPinned = PINNED_TEST_IDS.has(copy.id);
    copy._isCurated = true;
    copy._priority = copy._isPinned ? 3100 : 1800;
    return copy;
  });
}

export function loadSeedData(options = {}) {
  const provinces = JSON.parse(readFileSync(PATHS.provincesJson, 'utf8'));
  const seedEdges = existsSync(PATHS.edgesSeedJson) ? JSON.parse(readFileSync(PATHS.edgesSeedJson, 'utf8')) : [];
  const seedContext = existsSync(PATHS.contextSeedJson) ? JSON.parse(readFileSync(PATHS.contextSeedJson, 'utf8')) : [];
  const scoreConfig = JSON.parse(readFileSync(PATHS.scoreJson, 'utf8'));

  const rawGeo = JSON.parse(readFileSync(PATHS.boundariesGeo, 'utf8'));
  const features = Array.isArray(rawGeo)
    ? rawGeo.flatMap((fc) => fc.features || [])
    : rawGeo.features || [];

  const featureById = new Map();
  for (const f of features) {
    if (f?.properties?.id) {
      featureById.set(f.properties.id, f);
    }
  }

  const provinceById = new Map(provinces.map((p) => [p.id, p]));

  // 1. Load v4 cleaned baseline (drops 71 bo + 8 trung + strips allergy-safe:* + tags cafes)
  const { pois: baselinePois, donDep } = loadCleanedBaselinePois(options);

  // 2. Load curated_v4_*.json files (da_nang, dot1, dot2a, dot2b, dot3)
  const curatedPois = [];
  for (const filePath of PATHS.curatedFiles) {
    const list = readCuratedWaveFile(filePath);
    if (list.length > 0) {
      log('INFO', `Loaded ${list.length} curated v4 POIs from ${path.basename(filePath)}`);
      curatedPois.push(...list);
    }
  }

  // 3. Merge by ID: curated overrides baseline when same ID (preserving pinned IDs)
  const byId = new Map();
  for (const p of baselinePois) {
    byId.set(p.id, p);
  }
  for (const c of curatedPois) {
    const existing = byId.get(c.id);
    if (existing && existing._isPinned) {
      byId.set(c.id, { ...c, _isPinned: true, _isCurated: true, _priority: 3100 });
    } else {
      byId.set(c.id, c);
    }
  }

  const seedPois = [...byId.values()];

  return {
    provinces,
    provinceById,
    baselinePois,
    curatedPois,
    seedPois,
    donDep,
    seedEdges,
    seedContext,
    scoreConfig,
    featureById,
  };
}
