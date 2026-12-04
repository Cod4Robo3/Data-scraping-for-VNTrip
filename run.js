// ============================================================
//  RUN.JS - Main orchestrator for VietNamTrip 34-Province Bot
//
//  Usage:
//    node run.js --step=all
//    node run.js --step=pois [--province=lam_dong] [--resume]
//    node run.js --step=edges
//    node run.js --step=context
//    node run.js --step=validate
// ============================================================

import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { PATHS, DELAY } from './config.js';
import { log, sleep } from './utils.js';
import { loadSeedData } from './sources/seed-loader.js';
import { fetchNominatimPoisForProvince } from './sources/nominatim.js';
import { fetchOsmGapFill } from './sources/overpass.js';
import { fetchWikidataLandmarks } from './sources/wikidata.js';
import {
  enrichSeedPoi,
  convertOsmToPoi,
  convertWikidataToPoi,
  selectBalancedProvincePois,
} from './pipeline/enricher.js';
import { deduplicateProvincePois, finalizeIdsAndStripMeta } from './pipeline/deduplicator.js';
import { buildProvinceEdges } from './sources/osrm.js';
import { buildContextForProvince } from './sources/openmeteo.js';
import { validateAll } from './pipeline/validator.js';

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

  const globalUsedIds = new Set();
  // Reserve all seed IDs first
  for (const s of seedPois) globalUsedIds.add(s.id);

  // If filtering to specific province(s), load existing cached provinces so IDs stay globally unique
  const targetIdSet = new Set(targetProvs.map((p) => p.id));
  if (opts.province) {
    for (const p of provinces) {
      if (targetIdSet.has(p.id)) continue;
      const cached = readJsonSafe(path.join(PATHS.provinceCacheDir, `${p.id}.json`), []);
      for (const item of cached) globalUsedIds.add(item.id);
    }
  }

  for (let idx = 0; idx < targetProvs.length; idx++) {
    const prov = targetProvs[idx];
    const cacheFile = path.join(PATHS.provinceCacheDir, `${prov.id}.json`);

    if (opts.resume && existsSync(cacheFile)) {
      const cached = readJsonSafe(cacheFile, []);
      if (cached.length >= 25) {
        for (const c of cached) globalUsedIds.add(c.id);
        log('SKIP', `[${idx + 1}/${targetProvs.length}] ${prov.name} (${prov.id}) loaded from cache (${cached.length} POIs)`);
        continue;
      }
    }

    log('STEP', `[${idx + 1}/${targetProvs.length}] Scraping ${prov.name} (${prov.id})...`);
    const seeds = (seedByProv.get(prov.id) || []).map((s) => enrichSeedPoi(s, prov));
    const wikiItems = await fetchWikidataLandmarks(prov, featureById);
    const nomItems = await fetchNominatimPoisForProvince(prov, featureById);

    const osmPois = [];
    for (let k = 0; k < nomItems.length; k++) {
      const converted = convertOsmToPoi(nomItems[k], prov, k, wikiItems);
      if (converted) osmPois.push(converted);
    }
    const wikiPois = wikiItems.map((w) => convertWikidataToPoi(w, prov));

    // Gap-fill missing critical types via lightweight Overpass only when needed
    const preTypes = new Set([...seeds, ...osmPois, ...wikiPois].map((p) => p.type));
    const all8 = ['attraction', 'experience', 'restaurant', 'lodging', 'hospital', 'pharmacy', 'shop', 'transport_hub'];
    const missingTypes = new Set(all8.filter((t) => !preTypes.has(t)));
    if (missingTypes.size > 0) {
      const gapItems = await fetchOsmGapFill(prov, featureById, missingTypes);
      for (let k = 0; k < gapItems.length; k++) {
        const converted = convertOsmToPoi(gapItems[k], prov, k + 200, wikiItems);
        if (converted) osmPois.push(converted);
      }
    }

    // Combine: seeds -> nominatim -> wikidata fallback, dedup -> balance quota -> finalize clean IDs
    const combined = [...seeds, ...osmPois, ...wikiPois];
    const deduped = deduplicateProvincePois(combined);
    const balanced = selectBalancedProvincePois(deduped);
    const selected = finalizeIdsAndStripMeta(balanced, globalUsedIds);

    writeFileSync(cacheFile, JSON.stringify(selected, null, 2), 'utf8');
    const counts = {};
    for (const item of selected) counts[item.type] = (counts[item.type] || 0) + 1;
    log('INFO', `  Saved ${prov.id}: ${selected.length} POIs (${JSON.stringify(counts)}) [Nominatim=${nomItems.length}, Wiki=${wikiItems.length}]`);

    if (idx < targetProvs.length - 1) {
      await sleep(DELAY.between_provinces_ms);
    }
  }

  // Merge all 34 cached province files into output/final/pois.json
  const allPois = [];
  for (const prov of provinces) {
    const cacheFile = path.join(PATHS.provinceCacheDir, `${prov.id}.json`);
    const list = readJsonSafe(cacheFile, []);
    allPois.push(...list);
  }
  const finalPoisPath = path.join(PATHS.finalDir, 'pois.json');
  writeFileSync(finalPoisPath, JSON.stringify(allPois, null, 2), 'utf8');
  log('INFO', `Merged ${allPois.length} POIs -> ${finalPoisPath}`);
  return allPois;
}

async function runEdgesStep(seed, pois) {
  const seedEdgeIndex = new Map();
  for (const e of seed.seedEdges) {
    const k = e.from < e.to ? `${e.from}|${e.to}` : `${e.to}|${e.from}`;
    seedEdgeIndex.set(k, e);
  }

  const byProv = new Map();
  for (const p of pois) {
    if (!byProv.has(p.province_id)) byProv.set(p.province_id, []);
    byProv.get(p.province_id).push(p);
  }

  const allEdges = [];
  for (let i = 0; i < seed.provinces.length; i++) {
    const prov = seed.provinces[i];
    const provPois = byProv.get(prov.id) || [];
    if (provPois.length < 2) continue;
    log('STEP', `[${i + 1}/${seed.provinces.length}] Building edges for ${prov.id} (${provPois.length} POIs)...`);
    const edges = await buildProvinceEdges(prov.id, provPois, seedEdgeIndex);
    allEdges.push(...edges);
  }

  const finalEdgesPath = path.join(PATHS.finalDir, 'edges.json');
  writeFileSync(finalEdgesPath, JSON.stringify(allEdges, null, 2), 'utf8');
  log('INFO', `Built ${allEdges.length} intra-province edges -> ${finalEdgesPath}`);
  return allEdges;
}

async function runContextStep(seed) {
  const seedContextMap = new Map();
  for (const c of seed.seedContext) {
    if (!seedContextMap.has(c.province_id)) seedContextMap.set(c.province_id, []);
    seedContextMap.get(c.province_id).push(c);
  }

  const allContext = [];
  for (let i = 0; i < seed.provinces.length; i++) {
    const prov = seed.provinces[i];
    log('STEP', `[${i + 1}/${seed.provinces.length}] Building 12-month context for ${prov.id}...`);
    const records = await buildContextForProvince(prov, seedContextMap);
    allContext.push(...records);
  }

  const finalCtxPath = path.join(PATHS.finalDir, 'context.json');
  writeFileSync(finalCtxPath, JSON.stringify(allContext, null, 2), 'utf8');
  log('INFO', `Built ${allContext.length} context records -> ${finalCtxPath}`);
  return allContext;
}

function runValidateStep(seed, pois, edges, context) {
  const report = validateAll({
    provinces: seed.provinces,
    pois,
    edges,
    context,
    featureById: seed.featureById,
  });

  const reportPath = path.join(PATHS.finalDir, 'report.json');
  writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');
  log(report.ok ? 'INFO' : 'ERROR', `Validation complete: ${report.summary.poisTotal} POIs, ${report.summary.edgesTotal} edges, ${report.summary.contextTotal} context | Errors=${report.summary.errorsCount}, Warnings=${report.summary.warningsCount}`);
  if (report.errors.length > 0) {
    report.errors.slice(0, 15).forEach((e) => log('ERROR', `  ${e}`));
  }
  if (report.warnings.length > 0) {
    report.warnings.slice(0, 15).forEach((w) => log('WARN', `  ${w}`));
  }
  return report;
}

async function main() {
  mkdirSync(PATHS.provinceCacheDir, { recursive: true });
  mkdirSync(PATHS.finalDir, { recursive: true });
  mkdirSync(PATHS.logsDir, { recursive: true });

  const args = parseArgs();
  const step = args.step || 'all';
  const seed = loadSeedData();

  log('INFO', `VietNamTrip 34-Province Bot | step=${step} | resume=${Boolean(args.resume)}`);

  let pois = readJsonSafe(path.join(PATHS.finalDir, 'pois.json'), []);
  let edges = readJsonSafe(path.join(PATHS.finalDir, 'edges.json'), []);
  let context = readJsonSafe(path.join(PATHS.finalDir, 'context.json'), []);

  if (step === 'all' || step === 'pois') {
    pois = await runPoisStep(seed, args);
  }
  if (step === 'all' || step === 'edges') {
    if (pois.length === 0) pois = readJsonSafe(path.join(PATHS.finalDir, 'pois.json'), []);
    edges = await runEdgesStep(seed, pois);
  }
  if (step === 'all' || step === 'context') {
    context = await runContextStep(seed);
  }
  if (step === 'all' || step === 'validate') {
    if (pois.length === 0) pois = readJsonSafe(path.join(PATHS.finalDir, 'pois.json'), []);
    if (edges.length === 0) edges = readJsonSafe(path.join(PATHS.finalDir, 'edges.json'), []);
    if (context.length === 0) context = readJsonSafe(path.join(PATHS.finalDir, 'context.json'), []);
    const report = runValidateStep(seed, pois, edges, context);
    if (!report.ok) process.exitCode = 1;
  }
}

main().catch((err) => {
  log('ERROR', `Fatal: ${err.message}`);
  console.error(err);
  process.exit(1);
});
