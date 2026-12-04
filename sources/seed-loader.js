// ============================================================
//  SEED LOADER - Load provinces, boundaries, and 75 seed POIs
// ============================================================

import { readFileSync } from 'node:fs';
import { PATHS } from '../config.js';

export function loadSeedData() {
  const provinces = JSON.parse(readFileSync(PATHS.provincesJson, 'utf8'));
  const seedPois = JSON.parse(readFileSync(PATHS.poisSeedJson, 'utf8'));
  const seedEdges = JSON.parse(readFileSync(PATHS.edgesSeedJson, 'utf8'));
  const seedContext = JSON.parse(readFileSync(PATHS.contextSeedJson, 'utf8'));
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

  return {
    provinces,
    provinceById,
    seedPois,
    seedEdges,
    seedContext,
    scoreConfig,
    featureById,
  };
}
