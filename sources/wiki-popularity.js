// ============================================================
//  WIKI POPULARITY v4.0 - Real Vietnamese Wikipedia pageviews
//  Formula (Plan v4 Section 6):
//    popularity = round2(0.35 + 0.6 * log(1 + v) / log(1 + vmax))
//  If no Wikipedia article -> omit / null (NEVER fake 0.72!)
// ============================================================

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { ENDPOINTS, PATHS } from '../config.js';
import { fetchJsonWithRetry, sleep, log } from '../utils.js';

// Latest 12 full calendar months on Wikimedia REST API
const PV_START = '20250401';
const PV_END = '20260331';

// Reference nationwide vmax (monthly avg views of top Vietnam landmark on vi.wikipedia)
// Used as minimum floor when running single-province pilot so single-province popularity stays calibrated
const DEFAULT_VMAX_FLOOR = 25000;

function loadCache() {
  if (!existsSync(PATHS.wikiCacheJson)) return { curidToTitle: {}, monthlyViews: {} };
  try {
    const data = JSON.parse(readFileSync(PATHS.wikiCacheJson, 'utf8'));
    return {
      curidToTitle: data.curidToTitle || {},
      monthlyViews: data.monthlyViews || {},
    };
  } catch {
    return { curidToTitle: {}, monthlyViews: {} };
  }
}

function saveCache(cache) {
  mkdirSync(PATHS.cacheDir, { recursive: true });
  writeFileSync(PATHS.wikiCacheJson, JSON.stringify(cache, null, 2), 'utf8');
}

function extractWikiFromSource(source) {
  if (!source || typeof source !== 'string') return { title: null, curid: null };
  const curidMatch = source.match(/vi\.wikipedia\.org\/.*[?&]curid=(\d+)/i);
  if (curidMatch) return { title: null, curid: curidMatch[1] };
  const wikiMatch = source.match(/vi\.wikipedia\.org\/wiki\/([^#?]+)/i);
  if (wikiMatch) {
    try {
      return { title: decodeURIComponent(wikiMatch[1]).replace(/_/g, ' '), curid: null };
    } catch {
      return { title: wikiMatch[1].replace(/_/g, ' '), curid: null };
    }
  }
  return { title: null, curid: null };
}

async function resolveCurids(curids, cache) {
  const missing = curids.filter((id) => !(id in cache.curidToTitle));
  for (let i = 0; i < missing.length; i += 40) {
    const batch = missing.slice(i, i + 40);
    const url = `${ENDPOINTS.wikipediaVi}?action=query&pageids=${batch.join('|')}&format=json`;
    try {
      const data = await fetchJsonWithRetry(url, { timeoutMs: 15000 }, 2);
      const pages = data?.query?.pages || {};
      for (const id of batch) {
        const page = pages[id];
        cache.curidToTitle[id] = page && !page.missing && page.title ? page.title : null;
      }
    } catch (err) {
      log('WARN', `  Wikipedia curid resolve failed: ${err.message}`);
    }
    await sleep(350);
  }
}

async function fetchMonthlyAvgViews(title, cache) {
  const key = title.trim().replace(/\s+/g, '_');
  if (key in cache.monthlyViews) return cache.monthlyViews[key];

  const encoded = encodeURIComponent(key);
  const url = `${ENDPOINTS.wikimediaPageviews}/${encoded}/monthly/${PV_START}/${PV_END}`;
  try {
    const data = await fetchJsonWithRetry(url, { timeoutMs: 12000 }, 2);
    const items = Array.isArray(data?.items) ? data.items : [];
    if (items.length === 0) {
      cache.monthlyViews[key] = null;
      return null;
    }
    const total = items.reduce((s, it) => s + (Number(it.views) || 0), 0);
    const avg = Math.round(total / items.length);
    cache.monthlyViews[key] = avg;
    return avg;
  } catch {
    // 404 means no pageviews / title mismatch -> store null in cache
    cache.monthlyViews[key] = null;
    return null;
  }
}

/**
 * Compute real Wikipedia-based popularity for a list of POIs in-place.
 * POIs with `wiki_title` or `vi.wikipedia.org` source get log-scaled popularity in [0.35, 0.95].
 * POIs without a Wikipedia article get `popularity: null` (honest v4 rule, never fake 0.72).
 */
export async function applyWikiPopularity(pois, { offline = false, useGlobalFloor = true } = {}) {
  const cache = loadCache();
  const curidsNeeded = new Set();

  for (const p of pois) {
    if (p.wiki_title) continue;
    const { curid } = extractWikiFromSource(p.source);
    if (curid) curidsNeeded.add(curid);
  }

  if (!offline && curidsNeeded.size > 0) {
    await resolveCurids([...curidsNeeded], cache);
  }

  const viewsByPoiId = new Map();
  let fetched = 0;

  for (const p of pois) {
    let title = p.wiki_title || null;
    if (!title) {
      const { title: srcTitle, curid } = extractWikiFromSource(p.source);
      if (srcTitle) title = srcTitle;
      else if (curid && cache.curidToTitle[curid]) title = cache.curidToTitle[curid];
    }

    if (!title) continue;
    const key = title.trim().replace(/\s+/g, '_');

    let avgViews = null;
    if (key in cache.monthlyViews) {
      avgViews = cache.monthlyViews[key];
    } else if (!offline) {
      avgViews = await fetchMonthlyAvgViews(title, cache);
      fetched++;
      await sleep(180);
    }

    if (typeof avgViews === 'number' && avgViews > 0) {
      viewsByPoiId.set(p.id, avgViews);
    }
  }

  if (fetched > 0 || curidsNeeded.size > 0) {
    saveCache(cache);
  }

  let vmax = useGlobalFloor ? DEFAULT_VMAX_FLOOR : 1;
  for (const v of viewsByPoiId.values()) {
    if (v > vmax) vmax = v;
  }

  let computedCount = 0;
  let clearedCount = 0;
  for (const p of pois) {
    const v = viewsByPoiId.get(p.id);
    if (typeof v === 'number' && v > 0) {
      const score = 0.35 + 0.6 * (Math.log(1 + v) / Math.log(1 + vmax));
      p.popularity = Number(Math.min(0.95, Math.max(0.35, score)).toFixed(2));
      computedCount++;
    } else if (p._isCurated || !p._isBaseline) {
      // Honest v4 rule: no Wikipedia article -> null (code uses neutral 0.5)
      p.popularity = null;
      clearedCount++;
    } else if (p.popularity === 0.72 || p.popularity === 0.62) {
      // Clear legacy bot template placeholder 0.72 / 0.62 when no Wikipedia article exists
      p.popularity = null;
      clearedCount++;
    }
  }

  log('INFO', `Wiki popularity applied: ${computedCount} computed from vi.wikipedia (vmax=${vmax}), ${clearedCount} set to null (fetched=${fetched} live)`);
  return { computedCount, clearedCount, vmax };
}
