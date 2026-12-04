// ============================================================
//  VALIDATOR - Strict schema + data quality + pipeline checks
// ============================================================

import { PROVINCE_TARGETS } from '../config.js';
import { normalizeName } from '../utils.js';
import { haversineMeters, isInBbox, belongsToProvince } from '../sources/geo.js';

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

export function validateAll({ provinces, pois, edges, context, featureById }) {
  const errors = [];
  const warnings = [];
  const provinceById = new Map(provinces.map((p) => [p.id, p]));
  const poiById = new Map();

  // 1. Validate POIs
  for (let i = 0; i < pois.length; i++) {
    const p = pois[i];
    const where = `pois[${i}] (${p?.id})`;

    if (!p.id || typeof p.id !== 'string') errors.push(`${where}: missing id`);
    else if (poiById.has(p.id)) errors.push(`${where}: duplicate id "${p.id}"`);
    else poiById.set(p.id, p);

    if (!p.name || typeof p.name !== 'string') errors.push(`${where}: missing name`);
    const prov = provinceById.get(p.province_id);
    if (!prov) errors.push(`${where}: unknown province_id "${p.province_id}"`);
    if (!POI_TYPES.includes(p.type)) errors.push(`${where}: invalid type "${p.type}"`);

    if (typeof p.lat !== 'number' || typeof p.lon !== 'number' || !Number.isFinite(p.lat) || !Number.isFinite(p.lon)) {
      errors.push(`${where}: invalid lat/lon`);
    } else if (prov) {
      if (!isInBbox(p.lat, p.lon, prov.bbox)) {
        errors.push(`${where}: (${p.lat}, ${p.lon}) outside bbox of ${prov.id}`);
      }
      if (!belongsToProvince(p.lat, p.lon, prov, featureById)) {
        warnings.push(`${where}: (${p.lat}, ${p.lon}) outside polygon of ${prov.id}`);
      }
    }

    if (typeof p.price_vnd !== 'number' || p.price_vnd <= 0) {
      errors.push(`${where}: price_vnd must be > 0, got ${p.price_vnd}`);
    }
    if (p.popularity != null && (typeof p.popularity !== 'number' || p.popularity < 0 || p.popularity > 1)) {
      errors.push(`${where}: popularity must be in [0,1], got ${p.popularity}`);
    }
    if (!Array.isArray(p.tags) || p.tags.length === 0) {
      errors.push(`${where}: empty tags`);
    } else if (!p.tags.includes('indoor') && !p.tags.includes('outdoor')) {
      errors.push(`${where}: tags missing indoor/outdoor`);
    }

    if (!p.opening_hours || typeof p.opening_hours !== 'object') {
      errors.push(`${where}: missing opening_hours`);
    } else {
      for (const d of DAYS) {
        const v = p.opening_hours[d];
        if (v === undefined || v === null) {
          errors.push(`${where}: opening_hours.${d} is null/missing`);
        } else if (v !== 'closed') {
          if (typeof v !== 'string' || !TIME_RANGES_PATTERN.test(v)) {
            errors.push(`${where}: invalid opening_hours.${d} = "${v}"`);
          } else {
            for (const r of v.split(',')) {
              const [a, b] = r.split('-');
              if (toMin(a) >= toMin(b) || toMin(b) > 1440) {
                errors.push(`${where}: invalid range "${r}" on ${d}`);
              }
            }
          }
        }
      }
    }

    if (p.type === 'attraction' || p.type === 'experience') {
      if (!p.visit_minutes || typeof p.visit_minutes !== 'object' || !(p.visit_minutes.short > 0) || p.visit_minutes.short > p.visit_minutes.long) {
        errors.push(`${where}: invalid visit_minutes for ${p.type}`);
      }
      if (!DIFFICULTIES.includes(p.difficulty)) {
        errors.push(`${where}: invalid difficulty "${p.difficulty}"`);
      }
    } else {
      if (p.visit_minutes !== null) errors.push(`${where}: non-attraction/experience visit_minutes must be null`);
      if (p.difficulty !== null) errors.push(`${where}: non-attraction/experience difficulty must be null`);
    }

    if (!p.source) errors.push(`${where}: missing source`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p.last_verified || '')) errors.push(`${where}: bad last_verified`);
  }

  // 2. Spatial & Name duplicates per province
  const poisByProv = new Map();
  for (const p of pois) {
    if (!poisByProv.has(p.province_id)) poisByProv.set(p.province_id, []);
    poisByProv.get(p.province_id).push(p);
  }
  const provinceStats = {};
  for (const prov of provinces) {
    const list = poisByProv.get(prov.id) || [];
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        const dist = haversineMeters(a.lat, a.lon, b.lat, b.lon);
        if (dist <= 100) {
          errors.push(`DUPLICATE_COORDS (${prov.id}): ${a.id} & ${b.id} only ${Math.round(dist)}m apart`);
        }
        if (normalizeName(a.name) === normalizeName(b.name)) {
          errors.push(`DUPLICATE_NAME (${prov.id}): ${a.id} & ${b.id} share name "${a.name}"`);
        }
      }
    }

    const byType = {};
    for (const p of list) byType[p.type] = (byType[p.type] || 0) + 1;
    const indoorAttr = list.filter((p) => (p.type === 'attraction' || p.type === 'experience') && p.tags.includes('indoor')).length;
    const breakfastRest = list.filter((p) => p.type === 'restaurant' && p.opening_hours?.mon !== 'closed' && p.opening_hours?.mon?.slice(0, 5) <= '07:30').length;
    const hosp24 = list.filter((p) => p.type === 'hospital' && p.opening_hours?.mon === '00:00-23:59').length;
    const budgetLodging = list.filter((p) => p.type === 'lodging' && p.price_vnd <= 550000).length;

    provinceStats[prov.id] = {
      total: list.length,
      byType,
      indoorSelectable: indoorAttr,
      breakfastRestaurants: breakfastRest,
      hospitals24h: hosp24,
      budgetLodging,
    };

    if (list.length < PROVINCE_TARGETS.min_total) {
      warnings.push(`PROVINCE_LOW_COUNT (${prov.id}): ${list.length} POIs (< ${PROVINCE_TARGETS.min_total})`);
    }
    if (hosp24 < 1) warnings.push(`MISSING_24H_HOSPITAL (${prov.id})`);
    if (breakfastRest < 1) warnings.push(`MISSING_BREAKFAST (${prov.id})`);
    if (indoorAttr < 2) warnings.push(`LOW_INDOOR_BACKUP (${prov.id}): ${indoorAttr}`);
    if (budgetLodging < 1) warnings.push(`MISSING_BUDGET_LODGING (${prov.id})`);
    for (const t of POI_TYPES) {
      if (!byType[t]) warnings.push(`MISSING_TYPE_${t.toUpperCase()} (${prov.id})`);
    }
  }

  // 3. Validate Edges
  const seenEdge = new Set();
  for (let i = 0; i < edges.length; i++) {
    const e = edges[i];
    if (!poiById.has(e.from) || !poiById.has(e.to)) {
      errors.push(`edges[${i}]: unknown POI (${e.from} -> ${e.to})`);
    }
    if (e.from === e.to) errors.push(`edges[${i}]: self edge ${e.from}`);
    if (!(e.minutes > 0) || !(e.km >= 0.1) || !(e.cost_vnd > 0)) {
      errors.push(`edges[${i}]: invalid metrics (${e.minutes}m, ${e.km}km, ${e.cost_vnd}đ)`);
    }
    const pairKey = e.from < e.to ? `${e.from}|${e.to}` : `${e.to}|${e.from}`;
    if (seenEdge.has(pairKey)) errors.push(`edges[${i}]: duplicate undirected edge ${pairKey}`);
    seenEdge.add(pairKey);
  }

  // 4. Validate Context
  const seenCtx = new Set();
  for (let i = 0; i < context.length; i++) {
    const c = context[i];
    if (!provinceById.has(c.province_id)) errors.push(`context[${i}]: unknown province ${c.province_id}`);
    if (!Number.isInteger(c.month) || c.month < 1 || c.month > 12) errors.push(`context[${i}]: bad month ${c.month}`);
    const k = `${c.province_id}|${c.month}`;
    if (seenCtx.has(k)) errors.push(`context[${i}]: duplicate ${k}`);
    seenCtx.add(k);
    for (const f of ['avg_temp_c', 'rain_mm', 'season', 'storm_flood_risk', 'crowd_level', 'price_level']) {
      if (c[f] == null) errors.push(`context[${i}]: null ${f}`);
    }
  }
  if (context.length !== provinces.length * 12) {
    errors.push(`context: expected ${provinces.length * 12} records, got ${context.length}`);
  }

  return {
    ok: errors.length === 0,
    summary: {
      provincesTotal: provinces.length,
      poisTotal: pois.length,
      edgesTotal: edges.length,
      contextTotal: context.length,
      errorsCount: errors.length,
      warningsCount: warnings.length,
    },
    provinceStats,
    errors,
    warnings,
  };
}
