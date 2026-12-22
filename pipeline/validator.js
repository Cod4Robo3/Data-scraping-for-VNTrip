// ============================================================
//  VALIDATOR v4.0 - Aligned with happyNoelA/kiem-tra-data.mjs
// ============================================================

import { readFileSync } from 'node:fs';
import {
  PATHS,
  PRICING,
  MAX_MARKETS,
  NATIONWIDE_HARD_CAP,
  getProvinceTarget,
  getInterestQuotas,
} from '../config.js';
import { normalizeName } from '../utils.js';
import { haversineMeters, isInBbox, belongsToProvince } from '../sources/geo.js';
import {
  isSeafoodRestaurant,
  isPureBeverage,
  isOpenCoveringSat,
} from './hygiene.js';

const POI_TYPES = [
  'attraction', 'restaurant', 'lodging', 'hospital',
  'pharmacy', 'transport_hub', 'shop', 'experience',
];
const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const TIME_RANGES_PATTERN = /^\d{2}:\d{2}-\d{2}:\d{2}(,\d{2}:\d{2}-\d{2}:\d{2})*$/;
const DIFFICULTIES = ['easy', 'moderate', 'hard'];

function toMin(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function edgePairKey(a, b) {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

export function validateAll({
  provinces,
  pois,
  edges = [],
  featureById,
  targetProvinceIds = null,
}) {
  const errors = [];
  const warnings = [];
  const score = JSON.parse(readFileSync(PATHS.scoreJson, 'utf8'));
  const provinceById = new Map(provinces.map((p) => [p.id, p]));
  const poiById = new Map();

  const targetSet = targetProvinceIds ? new Set(targetProvinceIds) : null;
  const targetProvs = targetSet ? provinces.filter((p) => targetSet.has(p.id)) : provinces;
  const scopedPois = targetSet ? pois.filter((p) => targetSet.has(p.province_id)) : pois;

  if (!targetSet && scopedPois.length > NATIONWIDE_HARD_CAP) {
    errors.push(`NATIONWIDE_CAP_EXCEEDED: ${scopedPois.length} > ${NATIONWIDE_HARD_CAP}`);
  }

  for (let i = 0; i < scopedPois.length; i++) {
    const p = scopedPois[i];
    const where = `pois[${i}] (${p?.id})`;

    if (!p.id || typeof p.id !== 'string' || !/^[a-z0-9_]+$/.test(p.id)) errors.push(`${where}: invalid id`);
    else if (poiById.has(p.id)) errors.push(`${where}: duplicate id "${p.id}"`);
    else poiById.set(p.id, p);

    if (!p.name || typeof p.name !== 'string') errors.push(`${where}: missing name`);
    const prov = provinceById.get(p.province_id);
    if (!prov) errors.push(`${where}: unknown province_id "${p.province_id}"`);
    if (!POI_TYPES.includes(p.type)) errors.push(`${where}: invalid type "${p.type}"`);

    if (typeof p.lat !== 'number' || typeof p.lon !== 'number' || !Number.isFinite(p.lat) || !Number.isFinite(p.lon)) {
      errors.push(`${where}: invalid lat/lon`);
    } else if (prov) {
      if (!isInBbox(p.lat, p.lon, prov.bbox)) errors.push(`${where}: outside bbox of ${prov.id}`);
      if (featureById && !belongsToProvince(p.lat, p.lon, prov, featureById)) {
        warnings.push(`${where}: outside polygon of ${prov.id}`);
      }
    }

    if (typeof p.price_vnd !== 'number' || p.price_vnd < PRICING.min_price_vnd) {
      errors.push(`${where}: price_vnd must be >= ${PRICING.min_price_vnd}, got ${p.price_vnd}`);
    }
    if (p.popularity != null && (typeof p.popularity !== 'number' || p.popularity < 0 || p.popularity > 1)) {
      errors.push(`${where}: popularity must be in [0,1] or omitted, got ${p.popularity}`);
    }
    if (!Array.isArray(p.tags) || p.tags.length === 0) {
      errors.push(`${where}: empty tags`);
    } else if (!p.tags.includes('indoor') && !p.tags.includes('outdoor')) {
      errors.push(`${where}: tags missing indoor/outdoor`);
    }

    if (p.type === 'restaurant' && !isPureBeverage(p) && isSeafoodRestaurant(p)) {
      const badTags = (p.tags || []).filter((t) => /^allergy-safe:(shellfish|seafood)$/.test(t));
      if (badTags.length > 0) {
        errors.push(`ALLERGY_CONTRADICTION (${p.province_id}): ${p.id} carries ${badTags.join(',')}`);
      }
    }

    if (!p.opening_hours || typeof p.opening_hours !== 'object') {
      errors.push(`${where}: missing opening_hours`);
    } else {
      for (const d of DAYS) {
        const v = p.opening_hours[d];
        if (v === undefined || v === null) {
          errors.push(`${where}: opening_hours.${d} missing`);
        } else if (v !== 'closed') {
          if (typeof v !== 'string' || !TIME_RANGES_PATTERN.test(v)) {
            errors.push(`${where}: invalid opening_hours.${d}="${v}"`);
          } else {
            for (const r of v.split(',')) {
              const [a, b] = r.split('-');
              if (toMin(a) >= toMin(b) || toMin(b) > 1440) errors.push(`${where}: bad range "${r}" on ${d}`);
            }
          }
        }
      }
    }

    if (p.type === 'attraction' || p.type === 'experience') {
      if (!p.visit_minutes || !(p.visit_minutes.short > 0) || p.visit_minutes.short > p.visit_minutes.long) {
        errors.push(`${where}: invalid visit_minutes`);
      }
      if (!DIFFICULTIES.includes(p.difficulty)) errors.push(`${where}: invalid difficulty "${p.difficulty}"`);
    } else {
      if (p.visit_minutes !== null) errors.push(`${where}: non-visit visit_minutes must be null`);
      if (p.difficulty !== null) errors.push(`${where}: non-visit difficulty must be null`);
    }

    if (!p.source) errors.push(`${where}: missing source`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p.last_verified || '')) errors.push(`${where}: bad last_verified`);
  }

  // Global allergy-safe <= 30% honesty check
  const allFood = scopedPois.filter((p) => p.type === 'restaurant');
  const allergyTagged = allFood.filter((p) => (p.tags || []).some((t) => t.startsWith('allergy-safe:'))).length;
  if (allFood.length > 0 && allergyTagged > 0.3 * allFood.length) {
    errors.push(`MASS_ALLERGY_TAGGING: ${allergyTagged}/${allFood.length} (> 30%)`);
  }

  const poisByProv = new Map();
  for (const p of scopedPois) {
    if (!poisByProv.has(p.province_id)) poisByProv.set(p.province_id, []);
    poisByProv.get(p.province_id).push(p);
  }

  const provinceStats = {};
  for (const prov of targetProvs) {
    const list = poisByProv.get(prov.id) || [];
    const target = getProvinceTarget(prov.id);
    const iq = getInterestQuotas(prov.id);

    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i];
        const b = list[j];
        const dist = haversineMeters(a.lat, a.lon, b.lat, b.lon);
        if (dist <= 100) errors.push(`DUPLICATE_COORDS (${prov.id}): ${a.id} & ${b.id} (${Math.round(dist)}m)`);
        if (normalizeName(a.name) === normalizeName(b.name)) errors.push(`DUPLICATE_NAME (${prov.id}): ${a.id} & ${b.id}`);
      }
    }

    const visits = list.filter((p) => p.type === 'attraction' || p.type === 'experience');
    const markets = visits.filter((p) => p.tags.includes('market')).length;
    const realFood = list.filter((p) => p.type === 'restaurant' && !isPureBeverage(p));
    const mealB = realFood.filter((p) => isOpenCoveringSat(p, 450, 480)).length;
    const mealL = realFood.filter((p) => isOpenCoveringSat(p, 690, 750)).length;
    const mealD = realFood.filter((p) => isOpenCoveringSat(p, 1080, 1140)).length;

    const interestCounts = {};
    for (const [interest, iTags] of Object.entries(score.interestTags || {})) {
      const cnt = visits.filter((p) => iTags.some((t) => p.tags.includes(t))).length;
      interestCounts[interest] = cnt;
      if (cnt < (iq[interest] || 0)) {
        warnings.push(`INTEREST_SHORT (${prov.id}): ${interest} ${cnt}/${iq[interest]}`);
      }
    }

    if (visits.length < target.min_visits) warnings.push(`LOW_VISITS (${prov.id}): ${visits.length}/${target.min_visits}`);
    if (markets > MAX_MARKETS) errors.push(`TOO_MANY_MARKETS (${prov.id}): ${markets} (> ${MAX_MARKETS})`);
    if (mealB < 4) warnings.push(`MEAL_BREAKFAST_LOW (${prov.id}): ${mealB}/4`);
    if (mealL < 4) warnings.push(`MEAL_LUNCH_LOW (${prov.id}): ${mealL}/4`);
    if (mealD < 4) warnings.push(`MEAL_DINNER_LOW (${prov.id}): ${mealD}/4`);

    provinceStats[prov.id] = {
      tier: target.tier,
      total: list.length,
      visits: visits.length,
      markets,
      realRestaurants: realFood.length,
      mealsSat: { b: mealB, l: mealL, d: mealD },
      interestCounts,
    };
  }

  // Full matrix edge verification
  if (Array.isArray(edges) && edges.length > 0) {
    const seenEdge = new Set();
    for (let i = 0; i < edges.length; i++) {
      const e = edges[i];
      if (!poiById.has(e.from) || !poiById.has(e.to)) {
        if (!targetSet) errors.push(`edges[${i}]: unknown POI (${e.from} -> ${e.to})`);
        continue;
      }
      if (e.from === e.to || !(e.from < e.to)) {
        errors.push(`EDGE_DIRECTION_OR_DUP: edges[${i}] (${e.from} -> ${e.to})`);
      }
      const k = edgePairKey(e.from, e.to);
      if (seenEdge.has(k)) errors.push(`EDGE_DIRECTION_OR_DUP: duplicate ${k}`);
      seenEdge.add(k);
    }
    for (const prov of targetProvs) {
      const ids = (poisByProv.get(prov.id) || []).map((p) => p.id);
      let missing = 0;
      for (let i = 0; i < ids.length; i++) {
        for (let j = i + 1; j < ids.length; j++) {
          if (!seenEdge.has(edgePairKey(ids[i], ids[j]))) missing++;
        }
      }
      if (missing > 0) errors.push(`MISSING_FULL_MATRIX_EDGES (${prov.id}): ${missing} missing pairs`);
    }
  }

  return {
    ok: errors.length === 0,
    summary: {
      provincesChecked: targetProvs.length,
      poisTotal: scopedPois.length,
      edgesTotal: edges.length,
      allergyTaggedRatio: allFood.length ? Number((allergyTagged / allFood.length).toFixed(3)) : 0,
      errorsCount: errors.length,
      warningsCount: warnings.length,
    },
    provinceStats,
    errors,
    warnings,
  };
}
