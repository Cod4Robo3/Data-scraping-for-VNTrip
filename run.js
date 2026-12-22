// ============================================================
//  RUN.JS v4.0 - Plan v4 Orchestrator for VietNamTrip 34 Provinces
//
//  Usage:
//    node run.js --step=clean-baseline
//    node run.js --step=pois [--province=da_nang] [--no-final-merge] [--offline] [--skip-wiki]
//    node run.js --step=merge [--skip-wiki]
//    node run.js --step=edges [--province=da_nang]
//    node run.js --step=validate [--province=da_nang] [--skip-edges]
// ============================================================

import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { PATHS, DELAY, getProvinceTarget } from './config.js';
import { log, sleep } from './utils.js';
import { loadSeedData } from './sources/seed-loader.js';
import { fetchOsmGapFill } from './sources/overpass.js';
import { fetchWikidataLandmarks } from './sources/wikidata.js';
import { applyWikiPopularity } from './sources/wiki-popularity.js';
import {
  enrichSeedPoi,
  convertOsmToPoi,
  convertWikidataToPoi,
  selectBalancedProvincePois,
  writeEstimatedFieldsCsv,
} from './pipeline/enricher.js';
import { deduplicateProvincePois, finalizeIdsAndStripMeta } from './pipeline/deduplicator.js';
import { buildProvinceEdges, writeEstimatedEdgesCsv } from './sources/osrm.js';
import { validateAll } from './pipeline/validator.js';
import { isPureBeverage } from './pipeline/hygiene.js';

function parseArgs() {
  const out = {};
  for (const arg of process.argv.slice(2)) {
    if (!arg.startsWith('--')) continue;
    const eq = arg.indexOf('=');
    if (eq === -1) out[arg.slice(2)] = true;
    else out[arg.slice(2, eq)] = arg.slice(eq + 1);
  }
  return out;
}

function readJsonSafe(filePath, fallback = null) {
  if (!existsSync(filePath)) return fallback;
  return JSON.parse(readFileSync(filePath, 'utf8'));
}

function meetsV4Quota(candidates, provinceId) {
  const target = getProvinceTarget(provinceId);
  const visits = candidates.filter((p) => p.type === 'attraction' || p.type === 'experience').length;
  const realMeals = candidates.filter((p) => p.type === 'restaurant' && !isPureBeverage(p)).length;
  const lod = candidates.filter((p) => p.type === 'lodging').length;
  const hos = candidates.filter((p) => p.type === 'hospital').length;
  const pha = candidates.filter((p) => p.type === 'pharmacy').length;
  const shp = candidates.filter((p) => p.type === 'shop').length;
  const hub = candidates.filter((p) => p.type === 'transport_hub').length;
  return (
    visits >= target.min_visits &&
    realMeals >= target.by_type.restaurant.min &&
    lod >= target.by_type.lodging.min &&
    hos >= 2 && pha >= 2 && shp >= 2 && hub >= 2
  );
}

function mergeCachedProvinces(provinces) {
  const allPois = [];
  const globalIds = new Map();
  let renamedCount = 0;

  for (const prov of provinces) {
    const cacheFile = path.join(PATHS.provinceCacheDir, `${prov.id}.json`);
    const list = readJsonSafe(cacheFile, []);
    for (const item of list) {
      let id = item.id;
      const owner = globalIds.get(id);
      if (owner && owner !== prov.id) {
        const candidate = `${id}_${prov.id}`;
        let finalId = candidate;
        let k = 2;
        while (globalIds.has(finalId)) finalId = `${candidate}_${k++}`;
        id = finalId;
        renamedCount++;
      }
      globalIds.set(id, prov.id);
      allPois.push(id === item.id ? item : { ...item, id });
    }
  }

  const finalPoisPath = path.join(PATHS.finalDir, 'pois.json');
  writeFileSync(finalPoisPath, JSON.stringify(allPois, null, 2), 'utf8');
  log('INFO', `Merged ${allPois.length} POIs across ${provinces.length} provinces -> ${finalPoisPath}${renamedCount ? ` (${renamedCount} ID clashes disambiguated)` : ''}`);
  return allPois;
}

async function runCleanBaselineStep(seed) {
  const { provinces, baselinePois } = seed;
  const byProv = new Map();
  for (const p of baselinePois) {
    if (!byProv.has(p.province_id)) byProv.set(p.province_id, []);
    byProv.get(p.province_id).push(p);
  }
  const globalIdRegistry = new Map();
  for (const p of baselinePois) {
    if (!globalIdRegistry.has(p.id)) globalIdRegistry.set(p.id, p.province_id);
  }

  for (const prov of provinces) {
    const list = (byProv.get(prov.id) || []).map((p) => enrichSeedPoi(p));
    const finalized = finalizeIdsAndStripMeta(list, globalIdRegistry);
    writeFileSync(path.join(PATHS.provinceCacheDir, `${prov.id}.json`), JSON.stringify(finalized, null, 2), 'utf8');
  }
  return mergeCachedProvinces(provinces);
}

async function runPoisStep(seed, opts) {
  const { provinces, seedPois, featureById } = seed;
  const seedByProv = new Map();
  for (const p of seedPois) {
    if (!seedByProv.has(p.province_id)) seedByProv.set(p.province_id, []);
    seedByProv.get(p.province_id).push(p);
  }

  const targetProvs = opts.province
    ? provinces.filter((p) => opts.province.split(',').includes(p.id))
    : provinces;

  if (targetProvs.length === 0) {
    throw new Error(`Province "${opts.province}" not found in seed/provinces.json`);
  }

  const globalIdRegistry = new Map();
  for (const s of seedPois) {
    if (!globalIdRegistry.has(s.id)) globalIdRegistry.set(s.id, s.province_id);
  }
  const targetIdSet = new Set(targetProvs.map((p) => p.id));
  for (const p of provinces) {
    if (targetIdSet.has(p.id)) continue;
    const cached = readJsonSafe(path.join(PATHS.provinceCacheDir, `${p.id}.json`), []);
    for (const item of cached) {
      if (!globalIdRegistry.has(item.id)) globalIdRegistry.set(item.id, p.id);
    }
  }

  const estimatedRows = [];

  for (let idx = 0; idx < targetProvs.length; idx++) {
    const prov = targetProvs[idx];
    const target = getProvinceTarget(prov.id);
    const cacheFile = path.join(PATHS.provinceCacheDir, `${prov.id}.json`);

    const seeds = (seedByProv.get(prov.id) || []).map((s) => enrichSeedPoi(s));
    const preDedup = deduplicateProvincePois(seeds);
    const skipLive = Boolean(opts.offline) || (!opts['force-scrape'] && meetsV4Quota(preDedup, prov.id));

    const osmPois = [];
    let wikiPois = [];

    if (skipLive) {
      const reason = opts.offline ? 'offline' : 'curated+baseline meets v4 quota';
      log('STEP', `[${idx + 1}/${targetProvs.length}] Processing ${prov.name} (${prov.id}) [${target.tier}] (${reason}, candidates=${preDedup.length})...`);
    } else {
      log('STEP', `[${idx + 1}/${targetProvs.length}] Overpass+Wikidata gap-fill for ${prov.name} (${prov.id}) [${target.tier}]...`);
      const wikiItems = await fetchWikidataLandmarks(prov, featureById);
      wikiPois = wikiItems.map((w) => convertWikidataToPoi(w, prov, estimatedRows)).filter(Boolean);

      const preCounts = {};
      for (const p of preDedup) {
        if (p.type === 'restaurant' && isPureBeverage(p)) continue;
        preCounts[p.type] = (preCounts[p.type] || 0) + 1;
      }
      const missingTypes = new Set(
        Object.entries(target.by_type)
          .filter(([t, q]) => (preCounts[t] || 0) < q.min)
          .map(([t]) => t)
      );
      if (missingTypes.size > 0) {
        const gapItems = await fetchOsmGapFill(prov, featureById, missingTypes);
        for (let k = 0; k < gapItems.length; k++) {
          const converted = convertOsmToPoi(gapItems[k], prov, k, estimatedRows);
          if (converted) osmPois.push(converted);
        }
      }
    }

    const combined = [...seeds, ...osmPois, ...wikiPois];
    const deduped = deduplicateProvincePois(combined);
    const balanced = selectBalancedProvincePois(deduped, prov);

    if (!opts['skip-wiki']) {
      await applyWikiPopularity(balanced, { offline: Boolean(opts.offline) });
    }

    const selected = finalizeIdsAndStripMeta(balanced, globalIdRegistry);
    writeFileSync(cacheFile, JSON.stringify(selected, null, 2), 'utf8');

    const counts = {};
    for (const item of selected) counts[item.type] = (counts[item.type] || 0) + 1;
    log('INFO', `  Saved ${prov.id} [${target.tier}]: ${selected.length} POIs (${JSON.stringify(counts)})`);

    if (!skipLive && idx < targetProvs.length - 1) {
      await sleep(DELAY.between_provinces_ms);
    }
  }

  if (estimatedRows.length > 0 && !opts['no-final-merge']) {
    writeEstimatedFieldsCsv(estimatedRows, PATHS.uocLuongCsv);
  }

  if (opts['no-final-merge']) {
    log('INFO', 'Skipping final merge (--no-final-merge enabled).');
    return null;
  }
  return mergeCachedProvinces(provinces);
}

async function runEdgesStep(seed, pois, opts = {}) {
  const byProv = new Map();
  for (const p of pois) {
    if (!byProv.has(p.province_id)) byProv.set(p.province_id, []);
    byProv.get(p.province_id).push(p);
  }

  const targetProvs = opts.province
    ? seed.provinces.filter((p) => opts.province.split(',').includes(p.id))
    : seed.provinces;

  const finalEdgesPath = path.join(PATHS.finalDir, 'edges.json');
  const existingEdges = opts.province ? readJsonSafe(finalEdgesPath, []) : [];
  const targetIdSet = new Set(targetProvs.map((p) => p.id));

  // If updating only a subset of provinces, keep other provinces' existing edges cleanly
  const poiProvOf = new Map(pois.map((p) => [p.id, p.province_id]));
  const keptOtherEdges = opts.province
    ? existingEdges.filter((e) => {
        const pf = poiProvOf.get(e.from);
        const pt = poiProvOf.get(e.to);
        return pf && pt && pf === pt && !targetIdSet.has(pf);
      })
    : [];

  const newEdges = [];
  const allEstimatedLogs = [];

  for (let i = 0; i < targetProvs.length; i++) {
    const prov = targetProvs[i];
    const provPois = byProv.get(prov.id) || [];
    if (provPois.length < 2) continue;
    log('STEP', `[${i + 1}/${targetProvs.length}] Building FULL OSRM matrix for ${prov.id} (${provPois.length} POIs -> ${(provPois.length * (provPois.length - 1)) / 2} edges)...`);
    const { edges, estimatedLogs } = await buildProvinceEdges(prov.id, provPois, null, {
      skipOsrm: Boolean(opts['skip-osrm']),
      returnMeta: true,
      noSleep: i === targetProvs.length - 1,
    });
    newEdges.push(...edges);
    allEstimatedLogs.push(...estimatedLogs);
  }

  const mergedEdges = [...keptOtherEdges, ...newEdges];
  writeFileSync(finalEdgesPath, JSON.stringify(mergedEdges, null, 2), 'utf8');
  writeEstimatedEdgesCsv(allEstimatedLogs, PATHS.canhUocLuongCsv);
  log('INFO', `Built ${newEdges.length} new edges (total=${mergedEdges.length}, estimated=${allEstimatedLogs.length}) -> ${finalEdgesPath}`);
  return mergedEdges;
}

function runValidateStep(seed, pois, edges, opts = {}) {
  const targetProvinceIds = opts.province ? opts.province.split(',').filter(Boolean) : null;
  let validatePois = pois;
  if (targetProvinceIds) {
    const fromCache = [];
    for (const pid of targetProvinceIds) {
      fromCache.push(...readJsonSafe(path.join(PATHS.provinceCacheDir, `${pid}.json`), []));
    }
    if (fromCache.length > 0) validatePois = fromCache;
  }

  const report = validateAll({
    provinces: seed.provinces,
    pois: validatePois,
    edges: opts['skip-edges'] ? [] : edges,
    featureById: seed.featureById,
    targetProvinceIds,
  });

  if (!targetProvinceIds) {
    writeFileSync(path.join(PATHS.finalDir, 'report.json'), JSON.stringify(report, null, 2), 'utf8');
  }
  log(
    report.ok ? 'INFO' : 'ERROR',
    `Validation v4 complete: ${report.summary.poisTotal} POIs (${report.summary.provincesChecked} provs), ${report.summary.edgesTotal} edges, allergyRatio=${report.summary.allergyTaggedRatio} | Errors=${report.summary.errorsCount}, Warnings=${report.summary.warningsCount}`
  );
  if (report.errors.length > 0) report.errors.slice(0, 25).forEach((e) => log('ERROR', `  ${e}`));
  if (report.warnings.length > 0) report.warnings.slice(0, 25).forEach((w) => log('WARN', `  ${w}`));
  return report;
}

async function main() {
  mkdirSync(PATHS.provinceCacheDir, { recursive: true });
  mkdirSync(PATHS.finalDir, { recursive: true });
  mkdirSync(PATHS.cacheDir, { recursive: true });
  mkdirSync(PATHS.osrmCacheDir, { recursive: true });
  mkdirSync(PATHS.logsDir, { recursive: true });

  const args = parseArgs();
  const step = args.step || 'all';
  const seed = loadSeedData();

  log('INFO', `VietNamTrip 34-Province Bot v4.0 | step=${step} | offline=${Boolean(args.offline)} | noFinalMerge=${Boolean(args['no-final-merge'])}`);

  let pois = readJsonSafe(path.join(PATHS.finalDir, 'pois.json'), []);
  let edges = readJsonSafe(path.join(PATHS.finalDir, 'edges.json'), []);

  if (step === 'clean-baseline') {
    await runCleanBaselineStep(seed);
    return;
  }
  if (step === 'merge') {
    pois = mergeCachedProvinces(seed.provinces);
    return;
  }
  if (step === 'all' || step === 'pois') {
    const res = await runPoisStep(seed, args);
    if (Array.isArray(res)) pois = res;
  }
  if (step === 'all' || step === 'edges') {
    if (pois.length === 0) pois = readJsonSafe(path.join(PATHS.finalDir, 'pois.json'), []);
    edges = await runEdgesStep(seed, pois, args);
  }
  if (step === 'all' || step === 'validate') {
    if (pois.length === 0) pois = readJsonSafe(path.join(PATHS.finalDir, 'pois.json'), []);
    if (edges.length === 0) edges = readJsonSafe(path.join(PATHS.finalDir, 'edges.json'), []);
    const report = runValidateStep(seed, pois, edges, args);
    if (!report.ok) process.exitCode = 1;
  }
}

main().catch((err) => {
  log('ERROR', `Fatal: ${err.message}`);
  console.error(err);
  process.exit(1);
});
