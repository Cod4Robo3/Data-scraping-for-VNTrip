// ============================================================
//  BENCH-SHORTEST-PATHS.JS
//  Mirrors VietNamTrip tests/VietNamTrip.Tests/shortestPaths.test.js:
//    - buildShortestPathEdges (all-pairs Dijkstra per province)
//    - 2x countViolations O(n^3) check (raw > 0, shortestPaths === 0)
//    - Connected-component verification (exact n*(n-1)/2 pairs)
//    - Timing target: < 3000 ms (Vitest default timeout is 5000 ms)
//
//  Usage:
//    node scripts/bench-shortest-paths.js
//    node scripts/bench-shortest-paths.js --baseline
//    node scripts/bench-shortest-paths.js --pois=path/to/pois.json --edges=path/to/edges.json
// ============================================================

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { PATHS } from '../config.js';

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

class MinHeap {
  constructor(compare) {
    this.compare = compare;
    this.items = [];
  }
  get size() { return this.items.length; }
  push(item) {
    this.items.push(item);
    let i = this.items.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.compare(this.items[i], this.items[p]) >= 0) break;
      [this.items[i], this.items[p]] = [this.items[p], this.items[i]];
      i = p;
    }
  }
  pop() {
    if (this.items.length === 0) return undefined;
    const top = this.items[0];
    const last = this.items.pop();
    if (this.items.length > 0) {
      this.items[0] = last;
      let i = 0;
      while (true) {
        const l = i * 2 + 1;
        const r = l + 1;
        let smallest = i;
        if (l < this.items.length && this.compare(this.items[l], this.items[smallest]) < 0) smallest = l;
        if (r < this.items.length && this.compare(this.items[r], this.items[smallest]) < 0) smallest = r;
        if (smallest === i) break;
        [this.items[i], this.items[smallest]] = [this.items[smallest], this.items[i]];
        i = smallest;
      }
    }
    return top;
  }
}

function edgePairKey(idA, idB) {
  return idA < idB ? `${idA}|${idB}` : `${idB}|${idA}`;
}

function numberOr0(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

function compareEntries(a, b) {
  if (a.dist !== b.dist) return a.dist - b.dist;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function dijkstra(adjacency, sourceId, weightFn) {
  const settled = new Map();
  const bestDist = new Map([[sourceId, 0]]);
  const heap = new MinHeap(compareEntries);
  heap.push({ id: sourceId, dist: 0, prev: null });

  while (heap.size > 0) {
    const cur = heap.pop();
    if (settled.has(cur.id)) continue;
    settled.set(cur.id, { dist: cur.dist, prev: cur.prev });

    for (const { to, edge } of adjacency.get(cur.id) ?? []) {
      if (settled.has(to)) continue;
      const w = weightFn(edge);
      if (!Number.isFinite(w)) continue;
      if (w < 0) throw new RangeError(`Negative edge weight ${w}`);
      const nextDist = cur.dist + w;
      if (nextDist < (bestDist.get(to) ?? Infinity)) {
        bestDist.set(to, nextDist);
        heap.push({ id: to, dist: nextDist, prev: cur.id });
      }
    }
  }
  return settled;
}

// Exact mirror of VietNamTrip src/VietNamTrip.Core/shortestPaths.js buildShortestPathEdges
function buildShortestPathEdges(edges, pois, { alpha = 1, beta = 0 } = {}) {
  const weightFn = (edge) => alpha * numberOr0(edge.minutes) + beta * numberOr0(edge.cost_vnd);
  const provinceOf = new Map((pois ?? []).map((poi) => [poi.id, poi.province_id]));

  const bestEdge = new Map();
  for (const edge of edges ?? []) {
    if (!edge || edge.from === edge.to || !Number.isFinite(edge.minutes)) continue;
    const province = provinceOf.get(edge.from);
    if (province === undefined || province !== provinceOf.get(edge.to)) continue;
    const key = edgePairKey(edge.from, edge.to);
    const prev = bestEdge.get(key);
    if (!prev || weightFn(edge) < weightFn(prev)) bestEdge.set(key, edge);
  }

  const adjacency = new Map();
  for (const edge of bestEdge.values()) {
    if (!adjacency.has(edge.from)) adjacency.set(edge.from, []);
    if (!adjacency.has(edge.to)) adjacency.set(edge.to, []);
    adjacency.get(edge.from).push({ to: edge.to, edge });
    adjacency.get(edge.to).push({ to: edge.from, edge });
  }

  const result = [];
  const sources = [...adjacency.keys()].sort();
  for (const source of sources) {
    const tree = dijkstra(adjacency, source, weightFn);
    for (const target of [...tree.keys()].sort()) {
      if (target <= source) continue;
      const pathNodes = [target];
      let minutes = 0;
      let km = 0;
      let costVnd = 0;
      for (let node = target; node !== source; node = tree.get(node).prev) {
        const prevNode = tree.get(node).prev;
        const edge = bestEdge.get(edgePairKey(prevNode, node));
        minutes += numberOr0(edge.minutes);
        km += numberOr0(edge.km);
        costVnd += numberOr0(edge.cost_vnd);
        pathNodes.push(prevNode);
      }
      pathNodes.reverse();
      result.push({
        from: source,
        to: target,
        minutes,
        km: Number(km.toFixed(2)),
        cost_vnd: costVnd,
        via: pathNodes.slice(1, -1),
      });
    }
  }
  return result;
}

// Exact mirror of VietNamTrip tests/VietNamTrip.Tests/shortestPaths.test.js:118-136
function countViolations(edges, pois) {
  const minutes = new Map(edges.map((e) => [edgePairKey(e.from, e.to), e.minutes]));
  const byProvince = new Map();
  for (const p of pois) {
    if (!byProvince.has(p.province_id)) byProvince.set(p.province_id, []);
    byProvince.get(p.province_id).push(p.id);
  }
  let count = 0;
  for (const ids of byProvince.values()) {
    for (const a of ids) {
      for (const b of ids) {
        for (const c of ids) {
          if (a === b || b === c || a === c) continue;
          const ab = minutes.get(edgePairKey(a, b));
          const bc = minutes.get(edgePairKey(b, c));
          const ac = minutes.get(edgePairKey(a, c));
          if (ab !== undefined && bc !== undefined && ac !== undefined && ab + bc < ac) count++;
        }
      }
    }
  }
  return count;
}

function main() {
  const args = parseArgs();
  const poisPath = args.pois
    ? path.resolve(args.pois)
    : args.baseline
      ? path.join(PATHS.backupBaselineDir, 'pois.json')
      : path.join(PATHS.finalDir, 'pois.json');
  const edgesPath = args.edges
    ? path.resolve(args.edges)
    : args.baseline
      ? path.join(PATHS.backupBaselineDir, 'edges.json')
      : path.join(PATHS.finalDir, 'edges.json');

  const pois = JSON.parse(readFileSync(poisPath, 'utf8'));
  const raw = JSON.parse(readFileSync(edgesPath, 'utf8'));

  const byProv = new Map();
  for (const p of pois) {
    if (!byProv.has(p.province_id)) byProv.set(p.province_id, []);
    byProv.get(p.province_id).push(p.id);
  }
  const expectedPairs = [...byProv.values()].reduce((s, ids) => s + (ids.length * (ids.length - 1)) / 2, 0);
  const sumN3 = [...byProv.values()].reduce((s, ids) => s + ids.length ** 3, 0);

  const t0 = performance.now();
  const rawViolations = countViolations(raw, pois);
  const t1 = performance.now();
  const spEdges = buildShortestPathEdges(raw, pois);
  const t2 = performance.now();
  const spViolations = countViolations(spEdges, pois);
  const t3 = performance.now();

  const rawMs = t1 - t0;
  const dijkstraMs = t2 - t1;
  const spMs = t3 - t2;
  const totalMs = t3 - t0;

  const largestProvs = [...byProv.entries()]
    .map(([id, ids]) => ({ id, n: ids.length, n3: ids.length ** 3 }))
    .sort((a, b) => b.n - a.n)
    .slice(0, 10);

  console.log('=== VietNamTrip shortestPaths.test.js O(n^3) Benchmark ===');
  console.log(`POIs file : ${poisPath} (${pois.length} POIs, ${byProv.size} provinces)`);
  console.log(`Edges file: ${edgesPath} (${raw.length} raw edges -> ${spEdges.length}/${expectedPairs} shortest-path pairs)`);
  console.log(`Sum(n^3)  : ${sumN3.toLocaleString()}`);
  console.log(`Top 10 largest provinces: ${largestProvs.map((p) => `${p.id}(${p.n})`).join(', ')}`);
  console.log(`1. countViolations(raw)      : ${rawViolations} violations in ${rawMs.toFixed(1)} ms`);
  console.log(`2. buildShortestPathEdges    : ${spEdges.length} edges in ${dijkstraMs.toFixed(1)} ms`);
  console.log(`3. countViolations(spEdges)  : ${spViolations} violations in ${spMs.toFixed(1)} ms`);
  console.log(`TOTAL simulated test time    : ${totalMs.toFixed(1)} ms (target < 3000 ms, vitest limit 5000 ms)`);

  let failed = false;
  if (spEdges.length !== expectedPairs) {
    console.error(`❌ FAIL: Graph disconnected! Expected ${expectedPairs} shortest-path pairs, got ${spEdges.length}`);
    failed = true;
  }
  if (rawViolations <= 0) {
    console.error('❌ FAIL: raw edges have 0 triangle-inequality violations (shortestPaths.test.js:138 requires > 0)');
    failed = true;
  }
  if (spViolations !== 0) {
    console.error(`❌ FAIL: shortest-path edges still have ${spViolations} triangle-inequality violations`);
    failed = true;
  }
  if (totalMs >= 5000) {
    console.error(`❌ FAIL: Total time ${totalMs.toFixed(1)} ms >= 5000 ms vitest timeout!`);
    failed = true;
  } else if (totalMs >= 3000) {
    console.warn(`⚠️ WARN: Total time ${totalMs.toFixed(1)} ms exceeds 3000 ms safety target (< 5000 ms limit)`);
  } else {
    console.log('✅ PASS: All shortestPaths invariants & < 3000 ms target satisfied!');
  }

  if (failed) process.exit(1);
}

main();
