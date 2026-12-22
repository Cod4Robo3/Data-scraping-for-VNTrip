#!/usr/bin/env node
/**
 * VietNamTrip 34-Province Verification & Integration Gate Harness (Bot v3.2)
 *
 * Dynamically imports VietNamTrip.Core (TripPlannerFacade, buildShortestPathEdges,
 * estimateMinFeasibleBudget, repositories, etc.) and runs:
 *   1. Edge/Graph audit (shortestPaths.test.js 3 traps + strict undirected dedupe + O(n^3) timing & 34-prov extrapolation)
 *   2. Static POI quality audit (inventory floors, allergy safety, S6 intersections, visit_minutes.short, hygiene/junk, regional themes)
 *   3. Budget floor audit (estimateMinFeasibleBudget)
 *   4. Single-province empirical matrix (S1..S6 + Flagship S7/S8)
 *   5. Multi-province 5-day empirical matrix (MP1..MP10 incl. MP2a shellfish & MP2b seafood)
 *
 * Usage:
 *   node scripts/verify-vntrip-matrix.mjs
 *   node scripts/verify-vntrip-matrix.mjs --provinces=lai_chau,dong_nai,phu_tho,an_giang,gia_lai,quang_ngai,hung_yen,quang_tri,thanh_hoa
 *   node scripts/verify-vntrip-matrix.mjs --data-dir="C:\...\data" --pois="output/final/pois.json" --edges="output/final/edges.json"
 *   node scripts/verify-vntrip-matrix.mjs --with-mp --json="report.json"
 */

import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";

const DEFAULT_VNTRIP_DIR = "C:\\Users\\User\\Documents\\DSA vntrip prj\\VietNamTrip-main-2026-12-22";

const FLAGSHIP_PROVINCES = new Set([
    "ha_noi",
    "ho_chi_minh_city",
    "da_nang",
    "khanh_hoa",
    "lam_dong",
    "quang_ninh",
    "hue",
    "ninh_binh",
    "lao_cai",
    "can_tho",
    "an_giang"
]);

const COASTAL_PROVINCES = new Set([
    "da_nang",
    "khanh_hoa",
    "hue",
    "hai_phong",
    "ha_tinh",
    "quang_tri",
    "quang_ngai",
    "ho_chi_minh_city",
    "vinh_long",
    "ca_mau",
    "quang_ninh"
]);

const MEKONG_PROVINCES = new Set([
    "can_tho",
    "an_giang",
    "ca_mau",
    "dong_thap",
    "vinh_long"
]);

const START_DATE = "2026-12-25";

// Seafood / shellfish keyword check (normalized ASCII) for allergy contradiction detection
const SEAFOOD_NAME_RE =
    /\b(hai san|seafood|shellfish|bun oc|bun cua|canh ca|cha ca|lau ca|ca kho|ca nuong|ca loc|ca keo|ca linh|ca ro|ca hoi|ca ngu|ca thu|lau mam|bun mam|banh canh ca|banh canh cua|cua bien|cua hoang de|tom hum|tom su|tom cang|ghe hap|ghe bien|muc nuong|muc mot nang|so diep|so huyet|hau nuong|ngao hap|ngheu|oc huong|oc len|sushi|sashimi|crab|shrimp|prawn|lobster|oyster|clam|squid|octopus|mussel|scallop)\b/i;

const PURE_BEVERAGE_TAG_SET = new Set(["cafe", "coffee", "tea", "drinks", "beverage", "bar", "pub", "beer"]);
const PURE_BEVERAGE_NAME_RE =
    /\b(ca phe|cafe|coffee|capuchino|cappuccino|espresso|tra sua|milk tea|tra chanh|sinh to|nuoc ep|bia hoi|beer club|pub|lounge|bar)\b/i;
const MAIN_FOOD_NAME_RE =
    /\b(nha hang|quan an|com|pho|bun|mi|my|chay|lau|nuong|pizza|bbq|buffet|banh mi|banh xeo|banh cuon|chao|xoi|cuon|hai san|hotpot|hu tieu|cao lau|mi quang|nem|bo ne|ga tan)\b/i;

// OSM junk patterns known from Audit Spec §7.1 & Plan v3.2 §3.2
const JUNK_NAME_PATTERNS = [
    /^showroom\b/i,
    /^truong dai hoc\b/i,
    /\bmarket\s*2\s*\(produce and fish\)/i,
    /^(thuan an|binh my),\s*thanh pho ho chi minh$/i,
    /^diem phung thi$/i,
    /^(bin|xing|omg|ngan|sinh to)$/i,
    /\b(van phong|cong ty tnhh|chi nhanh|ngan hang|atm|cay xang|tram xang|tiem cat toc|salon|spa nail)\b/i
];

const BEACH_TAGS = new Set(["beach", "swimming", "island", "bay", "coastal", "snorkeling", "diving"]);
const DELTA_TAGS = new Set(["floating-market", "boat-tour", "orchard", "mangrove", "ecological-tourism", "river", "mekong", "delta-food"]);
const MOUNTAIN_TAGS = new Set(["mountain", "trekking", "hiking", "waterfall", "viewpoint", "ethnic-culture", "pass", "cave", "karst", "cloud-hunting", "highland-food"]);

function parseArgs(argv) {
    const opts = {
        vntripDir: DEFAULT_VNTRIP_DIR,
        dataDir: null,
        poisPath: null,
        edgesPath: null,
        provinces: null,
        withMp: null,
        jsonOut: null,
        verbose: false
    };
    for (const raw of argv) {
        if (raw === "--with-mp") opts.withMp = true;
        else if (raw === "--skip-mp") opts.withMp = false;
        else if (raw === "--verbose") opts.verbose = true;
        else if (raw.startsWith("--vntrip-dir=")) opts.vntripDir = raw.slice("--vntrip-dir=".length);
        else if (raw.startsWith("--data-dir=")) opts.dataDir = raw.slice("--data-dir=".length);
        else if (raw.startsWith("--pois=")) opts.poisPath = raw.slice("--pois=".length);
        else if (raw.startsWith("--edges=")) opts.edgesPath = raw.slice("--edges=".length);
        else if (raw.startsWith("--provinces=")) {
            opts.provinces = raw
                .slice("--provinces=".length)
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean);
        } else if (raw.startsWith("--json=")) opts.jsonOut = raw.slice("--json=".length);
    }
    if (!opts.dataDir) opts.dataDir = path.join(opts.vntripDir, "data");
    if (opts.withMp === null) opts.withMp = !opts.provinces;
    return opts;
}

function normalizeAscii(text) {
    return String(text ?? "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/đ/g, "d")
        .replace(/Đ/g, "d")
        .toLowerCase()
        .replace(/\s+/g, " ")
        .trim();
}

function normTags(poi) {
    return (poi?.tags ?? []).map((t) => String(t).trim().toLowerCase());
}

function isPureBeverage(poi, coreIsPureCafe) {
    if (coreIsPureCafe(poi)) return true;
    const tags = normTags(poi);
    if (tags.some((t) => PURE_BEVERAGE_TAG_SET.has(t))) return true;
    const norm = normalizeAscii(`${poi?.name ?? ""}`);
    return PURE_BEVERAGE_NAME_RE.test(norm) && !MAIN_FOOD_NAME_RE.test(norm);
}

function looksLikeSeafood(poi) {
    const tags = normTags(poi);
    if (tags.includes("seafood") || tags.includes("shellfish")) return true;
    const norm = normalizeAscii(`${poi?.name ?? ""} ${poi?.id ?? ""}`);
    return SEAFOOD_NAME_RE.test(norm);
}

function isJunkPoi(poi) {
    const norm = normalizeAscii(poi?.name ?? "");
    if (!norm) return "empty_name";
    if (poi?.id === "khu_trung_bay_may_bay") {
        const tags = normTags(poi);
        if (tags.includes("beach") || tags.includes("swimming")) return "mistagged_khu_trung_bay_may_bay";
    }
    // Exact duplicate misspelled Diem Phung Thi check (only flag if misspelled ascii variant exists alongside proper name)
    if (poi?.name && /Điêm Phùng Thį/i.test(poi.name)) return "misspelled_duplicate_diem_phung_thi";
    for (const re of JUNK_NAME_PATTERNS) {
        if (re.test(norm)) {
            // Allow proper "Trung tâm Nghệ thuật Điềm Phùng Thị" (won't match ^diem phung thi$)
            return `junk_pattern:${re.source}`;
        }
    }
    return null;
}

function isOpenForWindow(poi, parseOpeningRanges, startMin, endMin, day = "fri") {
    const raw = poi?.opening_hours?.[day];
    const ranges = parseOpeningRanges(raw);
    if (!ranges || ranges.length === 0) return false;
    return ranges.some((r) => r.start < endMin && r.end > startMin);
}

function opensBy(poi, parseOpeningRanges, maxStartMin, day = "fri") {
    const raw = poi?.opening_hours?.[day];
    const ranges = parseOpeningRanges(raw);
    if (!ranges || ranges.length === 0) return false;
    return ranges.some((r) => r.start <= maxStartMin && r.end > maxStartMin);
}

function fmtTable(headers, rows) {
    const widths = headers.map((h, i) =>
        Math.max(String(h).length, ...rows.map((r) => String(r[i] ?? "").length))
    );
    const sep = widths.map((w) => "-".repeat(w)).join("-+-");
    const fmtRow = (r) => r.map((c, i) => String(c ?? "").padEnd(widths[i])).join(" | ");
    return [fmtRow(headers), sep, ...rows.map(fmtRow)].join("\n");
}

function countTriangleViolations(pois, edges, edgePairKey) {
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
                    if (ab !== undefined && bc !== undefined && ac !== undefined && ab + bc < ac) {
                        count++;
                    }
                }
            }
        }
    }
    return count;
}

function auditEdgesAndGraph(pois, rawEdges, targetProvinceSet, { buildShortestPathEdges, edgePairKey }) {
    const failures = [];
    const warnings = [];
    const poiById = new Map(pois.map((p) => [p.id, p]));
    const byProvince = new Map();
    for (const p of pois) {
        if (!byProvince.has(p.province_id)) byProvince.set(p.province_id, []);
        byProvince.get(p.province_id).push(p.id);
    }

    // 1. Undirected / dedupe / schema checks
    let selfEdges = 0;
    let unknownPoiEdges = 0;
    let duplicateDirected = 0;
    let bothDirections = 0;
    let crossProvinceEdges = 0;
    const directedSeen = new Set();
    const adjByProv = new Map();

    for (const e of rawEdges) {
        if (!e || typeof e.from !== "string" || typeof e.to !== "string") continue;
        if (e.from === e.to) {
            selfEdges++;
            continue;
        }
        const pa = poiById.get(e.from);
        const pb = poiById.get(e.to);
        if (!pa || !pb) {
            unknownPoiEdges++;
            continue;
        }
        const dKey = `${e.from}>${e.to}`;
        if (directedSeen.has(dKey)) duplicateDirected++;
        directedSeen.add(dKey);
        if (directedSeen.has(`${e.to}>${e.from}`)) bothDirections++;

        if (pa.province_id !== pb.province_id) {
            crossProvinceEdges++;
            continue;
        }
        if (typeof e.minutes !== "number" || !Number.isFinite(e.minutes)) continue;
        const prov = pa.province_id;
        if (!adjByProv.has(prov)) adjByProv.set(prov, new Map());
        const adj = adjByProv.get(prov);
        if (!adj.has(e.from)) adj.set(e.from, []);
        if (!adj.has(e.to)) adj.set(e.to, []);
        adj.get(e.from).push(e.to);
        adj.get(e.to).push(e.from);
    }

    if (selfEdges > 0) failures.push(`EDGE_SELF_LOOP: ${selfEdges}`);
    if (unknownPoiEdges > 0) failures.push(`EDGE_UNKNOWN_POI: ${unknownPoiEdges}`);
    if (duplicateDirected > 0) failures.push(`EDGE_DUPLICATE: ${duplicateDirected}`);
    if (bothDirections > 0) failures.push(`EDGE_BOTH_DIRECTIONS: ${bothDirections} (fails validate:data:strict)`);

    // 2. Exact 1 connected component per province (shortestPaths.test.js:109 trap)
    const disconnectedProvinces = [];
    for (const [prov, ids] of byProvince.entries()) {
        if (targetProvinceSet && !targetProvinceSet.has(prov)) continue;
        const adj = adjByProv.get(prov) ?? new Map();
        const visited = new Set();
        const components = [];
        for (const id of ids) {
            if (visited.has(id)) continue;
            const comp = [];
            const queue = [id];
            visited.add(id);
            while (queue.length > 0) {
                const cur = queue.shift();
                comp.push(cur);
                for (const nxt of adj.get(cur) ?? []) {
                    if (!visited.has(nxt)) {
                        visited.add(nxt);
                        queue.push(nxt);
                    }
                }
            }
            components.push(comp);
        }
        if (components.length !== 1) {
            disconnectedProvinces.push({
                province: prov,
                components: components.length,
                sizes: components.map((c) => c.length),
                sampleIsolated: components
                    .slice(1)
                    .flat()
                    .slice(0, 5)
            });
        }
    }
    if (disconnectedProvinces.length > 0) {
        failures.push(
            `DISCONNECTED_PROVINCE_GRAPH: ${disconnectedProvinces
                .map((d) => `${d.province}(${d.components} comps: ${d.sizes.join("+")})`)
                .join(", ")}`
        );
    }

    // 3. Exact shortestPaths.test.js timing + triangle inequality traps (ALL 34 provinces)
    const t0 = performance.now();
    const rawViolations = countTriangleViolations(pois, rawEdges, edgePairKey);
    const t1 = performance.now();
    const shortestEdges = buildShortestPathEdges(rawEdges, pois);
    const t2 = performance.now();
    const postViolations = countTriangleViolations(pois, shortestEdges, edgePairKey);
    const t3 = performance.now();

    const rawViolMs = t1 - t0;
    const dijkstraMs = t2 - t1;
    const postViolMs = t3 - t2;
    const totalMs = t3 - t0;

    if (rawViolations <= 0) {
        failures.push("ZERO_TRIANGLE_VIOLATIONS: countViolations(raw) === 0 (fails shortestPaths.test.js:138)");
    }
    if (postViolations !== 0) {
        failures.push(`POST_DIJKSTRA_VIOLATIONS: countViolations(postDijkstra) === ${postViolations} (expected 0)`);
    }

    // Check lam_dong exact C(n,2) count (shortestPaths.test.js:109)
    const lamDongIds = byProvince.get("lam_dong") ?? [];
    const lamDongSet = new Set(lamDongIds);
    const lamDongShortestCount = shortestEdges.filter((e) => lamDongSet.has(e.from) && lamDongSet.has(e.to)).length;
    const lamDongExpected = (lamDongIds.length * (lamDongIds.length - 1)) / 2;
    if (lamDongIds.length > 0 && lamDongShortestCount !== lamDongExpected) {
        failures.push(`LAM_DONG_INCOMPLETE_PAIRS: got ${lamDongShortestCount}, expected ${lamDongExpected}`);
    }

    // Extrapolation to full 34 provinces (23 standard + 11 flagship)
    let sumN3Current = 0;
    for (const ids of byProvince.values()) sumN3Current += ids.length ** 3;
    const sumN3MidTarget = 23 * 54 ** 3 + 11 * 66 ** 3; // 6,784,128
    const sumN3MaxTarget = 23 * 58 ** 3 + 11 * 70 ** 3; // 8,260,576
    const scaleMid = sumN3Current > 0 ? sumN3MidTarget / sumN3Current : 1;
    const scaleMax = sumN3Current > 0 ? sumN3MaxTarget / sumN3Current : 1;
    const estMidMs = totalMs * scaleMid;
    const estMaxMs = totalMs * scaleMax;
    const maxSafeN3At4500ms = totalMs > 0 ? Math.floor(sumN3Current * (4500 / totalMs)) : 0;
    const maxSafeAvgPois = maxSafeN3At4500ms > 0 ? Number(Math.cbrt(maxSafeN3At4500ms / 34).toFixed(1)) : 0;

    if (totalMs >= 5000) {
        failures.push(`SHORTEST_PATHS_TIMEOUT: actual ${totalMs.toFixed(0)}ms >= 5000ms vitest timeout`);
    } else if (totalMs >= 3500) {
        warnings.push(`SHORTEST_PATHS_SLOW: actual ${totalMs.toFixed(0)}ms (>= 3500ms safety margin)`);
    }
    if (estMaxMs >= 4500) {
        warnings.push(
            `EXTRAPOLATED_34P_TIMEOUT_RISK: max-quota 34p est ${estMaxMs.toFixed(0)}ms (mid ${estMidMs.toFixed(0)}ms) — consider tightening max_total in config.js`
        );
    }

    return {
        shortestEdges,
        metrics: {
            rawEdgeCount: rawEdges.length,
            shortestEdgeCount: shortestEdges.length,
            selfEdges,
            unknownPoiEdges,
            duplicateDirected,
            bothDirections,
            crossProvinceEdges,
            disconnectedCount: disconnectedProvinces.length,
            disconnectedProvinces,
            rawViolations,
            postViolations,
            lamDongPairs: `${lamDongShortestCount}/${lamDongExpected}`,
            rawViolMs: Number(rawViolMs.toFixed(1)),
            dijkstraMs: Number(dijkstraMs.toFixed(1)),
            postViolMs: Number(postViolMs.toFixed(1)),
            totalMs: Number(totalMs.toFixed(1)),
            sumN3Current,
            estMid34pMs: Number(estMidMs.toFixed(1)),
            estMax34pMs: Number(estMaxMs.toFixed(1)),
            maxSafeAvgPoisAt4500ms: maxSafeAvgPois
        },
        failures,
        warnings
    };
}

function auditPoisStatic(pois, provinces, targetProvinceIds, { coreIsPureCafe, parseOpeningRanges, HIGH_RISK_TAGS, ROUGH_TERRAIN_TAGS }) {
    const highRiskSet = new Set(HIGH_RISK_TAGS);
    const roughSet = new Set(ROUGH_TERRAIN_TAGS);
    const provMap = new Map(provinces.map((p) => [p.id, p]));
    const byProv = new Map();
    for (const id of targetProvinceIds) byProv.set(id, []);
    for (const p of pois) {
        if (byProv.has(p.province_id)) byProv.get(p.province_id).push(p);
    }

    const perProvince = [];
    const failures = [];
    const warnings = [];
    const allergyContradictions = [];
    const junkFindings = [];

    for (const provId of targetProvinceIds) {
        const list = byProv.get(provId) ?? [];
        const provInfo = provMap.get(provId);
        const isFlagship = FLAGSHIP_PROVINCES.has(provId);
        const isCoastal = COASTAL_PROVINCES.has(provId);
        const isMekong = MEKONG_PROVINCES.has(provId);
        const isMountain = provInfo?.terrain_primary === "mountain" || provInfo?.terrain_primary === "karst";

        const byType = {
            attraction: [],
            experience: [],
            restaurant: [],
            lodging: [],
            hospital: [],
            pharmacy: [],
            shop: [],
            transport_hub: []
        };
        for (const p of list) {
            if (byType[p.type]) byType[p.type].push(p);
            const junk = isJunkPoi(p);
            if (junk) junkFindings.push({ province: provId, id: p.id, name: p.name, reason: junk });
        }

        const selectable = [...byType.attraction, ...byType.experience];
        const restaurants = byType.restaurant;
        const lodgings = byType.lodging;

        // Allergy contradictions
        for (const r of restaurants) {
            const tags = normTags(r);
            const hasSeafood = looksLikeSeafood(r);
            const badClaims = [];
            if (hasSeafood && tags.includes("allergy-safe:shellfish")) badClaims.push("allergy-safe:shellfish");
            if (hasSeafood && tags.includes("allergy-safe:seafood")) badClaims.push("allergy-safe:seafood");
            if (hasSeafood && tags.includes("vegetarian-friendly")) badClaims.push("vegetarian-friendly");
            if (badClaims.length > 0) {
                allergyContradictions.push({
                    province: provId,
                    id: r.id,
                    name: r.name,
                    tags: r.tags,
                    badClaims
                });
            }
        }

        const nonBevRestaurants = restaurants.filter((r) => !isPureBeverage(r, coreIsPureCafe));
        const realBreakfast = nonBevRestaurants.filter((r) => opensBy(r, parseOpeningRanges, 7 * 60));

        const shellfishSafe = nonBevRestaurants.filter((r) => normTags(r).includes("allergy-safe:shellfish") && !looksLikeSeafood(r));
        const seafoodSafe = nonBevRestaurants.filter((r) => normTags(r).includes("allergy-safe:seafood") && !looksLikeSeafood(r));
        const peanutSafe = nonBevRestaurants.filter((r) => normTags(r).includes("allergy-safe:peanut"));
        const vegRestaurants = nonBevRestaurants.filter((r) => normTags(r).includes("vegetarian-friendly"));

        // S6 intersections
        const petSel = selectable.filter((p) => normTags(p).includes("pet-friendly"));
        const petLodg = lodgings.filter((p) => normTags(p).includes("pet-friendly"));
        const petRest = nonBevRestaurants.filter((r) => normTags(r).includes("pet-friendly"));
        const petAndVegRest = nonBevRestaurants.filter((r) => {
            const t = normTags(r);
            return t.includes("pet-friendly") && t.includes("vegetarian-friendly");
        });
        const petVegBreakfast = petAndVegRest.filter((r) => opensBy(r, parseOpeningRanges, 7 * 60 + 30));
        const petVegLunch = petAndVegRest.filter((r) => isOpenForWindow(r, parseOpeningRanges, 11 * 60 + 30, 13 * 60 + 30));
        const petVegDinner = petAndVegRest.filter((r) => isOpenForWindow(r, parseOpeningRanges, 18 * 60, 20 * 60));

        const indoorSel = selectable.filter((p) => normTags(p).includes("indoor"));
        const petAndIndoorSel = selectable.filter((p) => {
            const t = normTags(p);
            return t.includes("pet-friendly") && t.includes("indoor");
        });

        const accessibleSafe = selectable.filter((p) => {
            if (p.difficulty === "hard") return false;
            const t = normTags(p);
            return !t.some((x) => highRiskSet.has(x) || roughSet.has(x));
        });

        // visit_minutes.short check
        const withVisit = selectable.filter((p) => p.visit_minutes && typeof p.visit_minutes.short === "number");
        const shortLe90 = withVisit.filter((p) => p.visit_minutes.short <= 90).length;
        const short45to75 = withVisit.filter((p) => p.visit_minutes.short >= 45 && p.visit_minutes.short <= 75).length;
        const shortLe90Pct = withVisit.length > 0 ? Math.round((shortLe90 / withVisit.length) * 100) : 0;

        // Regional themes & experience de-homogenization
        const beachSel = selectable.filter((p) => normTags(p).some((t) => BEACH_TAGS.has(t))).length;
        const seafoodRest = restaurants.filter((r) => normTags(r).includes("seafood")).length;
        const deltaSel = selectable.filter((p) => normTags(p).some((t) => DELTA_TAGS.has(t))).length;
        const mountainSel = selectable.filter((p) => normTags(p).some((t) => MOUNTAIN_TAGS.has(t))).length;
        const marketExp = byType.experience.filter((p) => normTags(p).includes("market")).length;

        const provIssues = [];
        const minSel = isFlagship ? 35 : 26;
        const minRest = isFlagship ? 10 : 8;
        const minLodg = isFlagship ? 6 : 5;
        if (selectable.length < minSel) provIssues.push(`sel:${selectable.length}<${minSel}`);
        if (restaurants.length < minRest) provIssues.push(`rest:${restaurants.length}<${minRest}`);
        if (lodgings.length < minLodg) provIssues.push(`lodg:${lodgings.length}<${minLodg}`);
        if (byType.hospital.length < 2) provIssues.push(`hosp:${byType.hospital.length}<2`);
        if (byType.pharmacy.length < 2) provIssues.push(`phar:${byType.pharmacy.length}<2`);
        if (realBreakfast.length < 3) provIssues.push(`brk:${realBreakfast.length}<3`);
        if (shellfishSafe.length < 3) provIssues.push(`safeShell:${shellfishSafe.length}<3`);
        if (seafoodSafe.length < 3) provIssues.push(`safeSea:${seafoodSafe.length}<3`);
        if (peanutSafe.length < 3) provIssues.push(`safePnut:${peanutSafe.length}<3`);
        if (vegRestaurants.length < 3) provIssues.push(`veg:${vegRestaurants.length}<3`);
        if (petSel.length < 6) provIssues.push(`petSel:${petSel.length}<6`);
        if (petLodg.length < 2) provIssues.push(`petLodg:${petLodg.length}<2`);
        if (petRest.length < 3) provIssues.push(`petRest:${petRest.length}<3`);
        if (petAndVegRest.length < 3) provIssues.push(`pet∩veg:${petAndVegRest.length}<3`);
        if (petVegBreakfast.length === 0 || petVegLunch.length === 0 || petVegDinner.length === 0) {
            provIssues.push(`pet∩vegMeals(B${petVegBreakfast.length}/L${petVegLunch.length}/D${petVegDinner.length})`);
        }
        if (indoorSel.length < 4) provIssues.push(`indoor:${indoorSel.length}<4`);
        if (petAndIndoorSel.length < 2) provIssues.push(`pet∩in:${petAndIndoorSel.length}<2`);
        if (accessibleSafe.length < 10) provIssues.push(`access:${accessibleSafe.length}<10`);
        if (shortLe90Pct < 75) provIssues.push(`short<=90:${shortLe90Pct}%<75%`);
        if (isCoastal && beachSel < 3) provIssues.push(`beach:${beachSel}<3`);
        if (isCoastal && seafoodRest < 3) provIssues.push(`seafoodR:${seafoodRest}<3`);
        if (isMekong && deltaSel < 4) provIssues.push(`delta:${deltaSel}<4`);
        if (isMountain && mountainSel < 3) provIssues.push(`mtn:${mountainSel}<3`);

        if (provIssues.length > 0) {
            failures.push(`STATIC[${provId}]: ${provIssues.join(", ")}`);
        }
        const totalMin = isFlagship ? 62 : 50;
        const totalMax = isFlagship ? 70 : 58;
        if (list.length < totalMin || list.length > totalMax) {
            warnings.push(`TOTAL_RANGE[${provId}]: ${list.length} (target ${totalMin}-${totalMax}${isFlagship ? " flagship" : ""})`);
        }
        if (marketExp > 2) {
            warnings.push(`EXP_MARKET_HEAVY[${provId}]: ${marketExp}/${byType.experience.length} experiences are markets`);
        }

        perProvince.push({
            province: provId,
            tier: isFlagship ? "FLG" : "STD",
            total: list.length,
            sel: `${byType.attraction.length}+${byType.experience.length}=${selectable.length}`,
            aux: `${restaurants.length}R/${lodgings.length}L/${byType.hospital.length}H/${byType.pharmacy.length}P`,
            safe: `Sh${shellfishSafe.length}/Se${seafoodSafe.length}/Pn${peanutSafe.length}`,
            s6: `PV${petAndVegRest.length}(${petVegBreakfast.length}/${petVegLunch.length}/${petVegDinner.length}) PI${petAndIndoorSel.length}`,
            shortPct: `${shortLe90Pct}%(${short45to75}/${withVisit.length})`,
            brk: realBreakfast.length,
            issues: provIssues.length
        });
    }

    if (allergyContradictions.length > 0) {
        failures.push(
            `ALLERGY_CONTRADICTION (${allergyContradictions.length}): ${allergyContradictions
                .slice(0, 8)
                .map((c) => `${c.province}/${c.id}[${c.badClaims.join("+")}]`)
                .join(", ")}`
        );
    }
    if (junkFindings.length > 0) {
        failures.push(
            `OSM_JUNK_POIS (${junkFindings.length}): ${junkFindings
                .slice(0, 8)
                .map((j) => `${j.province}/${j.id}("${j.name}")`)
                .join(", ")}`
        );
    }

    return { perProvince, allergyContradictions, junkFindings, failures, warnings };
}

function buildSingleProvinceScenarios(provinceId) {
    const scenarios = [
        {
            id: "S1_3d_balanced",
            targetMin: 9,
            targetMax: 12,
            profile: {
                provinceIds: [provinceId],
                days: 3,
                startDate: START_DATE,
                budgetVnd: 15_000_000,
                pace: "balanced",
                groupTypes: ["couple"],
                headcount: 2,
                interests: ["culture", "food", "nature"]
            }
        },
        {
            id: "S2_5d_balanced",
            targetMin: 15,
            targetMax: 20,
            profile: {
                provinceIds: [provinceId],
                days: 5,
                startDate: START_DATE,
                budgetVnd: 25_000_000,
                pace: "balanced",
                groupTypes: ["couple"],
                headcount: 2,
                interests: ["culture", "food", "nature"]
            }
        },
        {
            id: "S3_3d_packed",
            targetMin: 15,
            targetMax: 18,
            profile: {
                provinceIds: [provinceId],
                days: 3,
                startDate: START_DATE,
                budgetVnd: 20_000_000,
                pace: "packed",
                groupTypes: ["friends"],
                headcount: 4,
                interests: ["culture", "food", "nature", "adventure"]
            }
        },
        {
            id: "S4_5d_packed",
            targetMin: 25,
            targetMax: 30,
            profile: {
                provinceIds: [provinceId],
                days: 5,
                startDate: START_DATE,
                budgetVnd: 30_000_000,
                pace: "packed",
                groupTypes: ["friends"],
                headcount: 4,
                interests: ["culture", "food", "nature", "adventure"]
            }
        },
        {
            id: "S5_3d_family_wheelchair",
            targetMin: 6,
            targetMax: 9,
            profile: {
                provinceIds: [provinceId],
                days: 3,
                startDate: START_DATE,
                budgetVnd: 20_000_000,
                pace: "relaxed",
                groupTypes: ["seniors", "children"],
                headcount: 4,
                accessibility: ["wheelchair"],
                interests: ["culture", "nature", "food"]
            }
        },
        {
            id: "S6_3d_pet_vegetarian",
            targetMin: 9,
            targetMax: 12,
            profile: {
                provinceIds: [provinceId],
                days: 3,
                startDate: START_DATE,
                budgetVnd: 18_000_000,
                pace: "balanced",
                groupTypes: ["pets"],
                headcount: 2,
                dietary: ["vegetarian"],
                interests: ["nature", "culture", "food"]
            }
        }
    ];

    if (FLAGSHIP_PROVINCES.has(provinceId)) {
        scenarios.push(
            {
                id: "S7_7d_balanced",
                targetMin: 21,
                targetMax: 28,
                profile: {
                    provinceIds: [provinceId],
                    days: 7,
                    startDate: START_DATE,
                    budgetVnd: 35_000_000,
                    pace: "balanced",
                    groupTypes: ["couple"],
                    headcount: 2,
                    interests: ["culture", "food", "nature"]
                }
            },
            {
                id: "S8_7d_packed",
                targetMin: 35,
                targetMax: 42,
                profile: {
                    provinceIds: [provinceId],
                    days: 7,
                    startDate: START_DATE,
                    budgetVnd: 45_000_000,
                    pace: "packed",
                    groupTypes: ["friends"],
                    headcount: 4,
                    interests: ["culture", "food", "nature", "adventure"]
                }
            }
        );
    }
    return scenarios;
}

const MP_SCENARIOS = [
    {
        id: "MP1",
        targetMin: 15,
        targetMax: 20,
        profile: {
            provinceIds: ["hue", "da_nang", "khanh_hoa"],
            days: 5,
            startDate: START_DATE,
            budgetVnd: 30_000_000,
            pace: "balanced",
            groupTypes: ["friends"],
            headcount: 4,
            interests: ["beach", "food"]
        }
    },
    {
        id: "MP2a",
        targetMin: 15,
        targetMax: 20,
        profile: {
            provinceIds: ["hue", "da_nang", "khanh_hoa"],
            days: 5,
            startDate: START_DATE,
            budgetVnd: 30_000_000,
            pace: "balanced",
            groupTypes: ["friends"],
            headcount: 4,
            interests: ["beach", "food"],
            allergies: ["shellfish"]
        }
    },
    {
        id: "MP2b",
        targetMin: 15,
        targetMax: 20,
        profile: {
            provinceIds: ["hue", "da_nang", "khanh_hoa"],
            days: 5,
            startDate: START_DATE,
            budgetVnd: 30_000_000,
            pace: "balanced",
            groupTypes: ["friends"],
            headcount: 4,
            interests: ["beach", "food"],
            allergies: ["seafood"]
        }
    },
    {
        id: "MP3",
        targetMin: 15,
        targetMax: 20,
        profile: {
            provinceIds: ["hai_phong", "quang_ninh"],
            days: 5,
            startDate: START_DATE,
            budgetVnd: 25_000_000,
            pace: "balanced",
            groupTypes: ["friends"],
            headcount: 4,
            interests: ["beach", "nature", "food"]
        }
    },
    {
        id: "MP4",
        targetMin: 15,
        targetMax: 20,
        profile: {
            provinceIds: ["can_tho", "an_giang", "ca_mau"],
            days: 5,
            startDate: START_DATE,
            budgetVnd: 25_000_000,
            pace: "balanced",
            groupTypes: ["friends"],
            headcount: 4,
            interests: ["nature", "food", "culture"]
        }
    },
    {
        id: "MP5",
        targetMin: 15,
        targetMax: 20,
        profile: {
            provinceIds: ["dong_thap", "vinh_long", "can_tho"],
            days: 5,
            startDate: START_DATE,
            budgetVnd: 20_000_000,
            pace: "balanced",
            groupTypes: ["couple"],
            headcount: 2,
            interests: ["nature", "food", "adventure"]
        }
    },
    {
        id: "MP6",
        targetMin: 15,
        targetMax: 20,
        profile: {
            provinceIds: ["lao_cai", "lai_chau", "dien_bien"],
            days: 5,
            startDate: START_DATE,
            budgetVnd: 25_000_000,
            pace: "balanced",
            groupTypes: ["friends"],
            headcount: 4,
            interests: ["nature", "adventure", "culture"]
        }
    },
    {
        id: "MP7",
        targetMin: 15,
        targetMax: 20,
        profile: {
            provinceIds: ["tuyen_quang", "cao_bang", "lang_son"],
            days: 5,
            startDate: START_DATE,
            budgetVnd: 25_000_000,
            pace: "balanced",
            groupTypes: ["friends"],
            headcount: 4,
            interests: ["nature", "adventure", "photography"]
        }
    },
    {
        id: "MP8",
        targetMin: 15,
        targetMax: 20,
        profile: {
            provinceIds: ["gia_lai", "dak_lak", "lam_dong"],
            days: 5,
            startDate: START_DATE,
            budgetVnd: 25_000_000,
            pace: "balanced",
            groupTypes: ["couple"],
            headcount: 2,
            interests: ["nature", "culture", "food"]
        }
    },
    {
        id: "MP9",
        targetMin: 15,
        targetMax: 20,
        profile: {
            provinceIds: ["ha_noi", "da_nang", "ho_chi_minh_city"],
            days: 5,
            startDate: START_DATE,
            budgetVnd: 35_000_000,
            pace: "balanced",
            groupTypes: ["couple"],
            headcount: 2,
            interests: ["culture", "food", "beach"]
        }
    },
    {
        id: "MP10",
        targetMin: 25,
        targetMax: 30,
        profile: {
            provinceIds: ["ha_noi", "ninh_binh", "quang_ninh", "hai_phong"],
            days: 5,
            startDate: START_DATE,
            budgetVnd: 35_000_000,
            pace: "packed",
            groupTypes: ["friends"],
            headcount: 4,
            interests: ["culture", "beach", "food"]
        }
    }
];

function evaluatePlanResult(result, scenario, poiById, coreIsPureCafe) {
    const warnings = result.warnings ?? [];
    const warningCounts = {};
    for (const w of warnings) {
        warningCounts[w.code] = (warningCounts[w.code] ?? 0) + 1;
    }

    if (!result.ok) {
        return {
            ok: false,
            error: `${result.failedAt ?? "Unknown"}:${result.error ?? "FAIL"}`,
            stops: 0,
            perDay: [],
            emptyDays: scenario.profile.days,
            mealsFilled: 0,
            totalMeals: scenario.profile.days * 3,
            nullMeals: scenario.profile.days * 3,
            pureCafeBreakfasts: 0,
            allergyViolations: [],
            junkScheduled: [],
            beachStops: 0,
            seafoodMeals: 0,
            deltaStops: 0,
            mountainStops: 0,
            transfers: [],
            warningCounts,
            underfilled: true
        };
    }

    const activities = result.plan?.activities ?? [];
    const perDay = activities.map((d) => (d.stops ?? []).length);
    const stops = perDay.reduce((a, b) => a + b, 0);
    const emptyDays = perDay.filter((n) => n === 0).length;

    const foodDays = result.plan?.food ?? [];
    let mealsFilled = 0;
    let totalMeals = 0;
    let nullMeals = 0;
    let pureCafeBreakfasts = 0;
    let seafoodMeals = 0;
    const allergyViolations = [];
    const junkScheduled = [];
    const allergies = new Set((scenario.profile.allergies ?? []).map((a) => String(a).toLowerCase()));
    const hasSeafoodAllergy = allergies.has("seafood") || allergies.has("shellfish");

    for (const fd of foodDays) {
        for (const m of fd.meals ?? []) {
            totalMeals++;
            if (!m.chosen) {
                nullMeals++;
                continue;
            }
            mealsFilled++;
            const poi = poiById.get(m.chosen.id);
            if (poi) {
                if (m.meal === "breakfast" && isPureBeverage(poi, coreIsPureCafe)) {
                    pureCafeBreakfasts++;
                }
                if (looksLikeSeafood(poi)) {
                    seafoodMeals++;
                    if (hasSeafoodAllergy) {
                        allergyViolations.push(`D${fd.day}/${m.meal}:${poi.id}("${poi.name}")`);
                    }
                }
                const junk = isJunkPoi(poi);
                if (junk) junkScheduled.push(`meal:${poi.id}`);
            }
        }
    }

    let beachStops = 0;
    let deltaStops = 0;
    let mountainStops = 0;
    for (const day of activities) {
        for (const st of day.stops ?? []) {
            const poi = poiById.get(st.poiId);
            const tags = normTags(poi ?? st);
            if (tags.some((t) => BEACH_TAGS.has(t))) beachStops++;
            if (tags.some((t) => DELTA_TAGS.has(t))) deltaStops++;
            if (tags.some((t) => MOUNTAIN_TAGS.has(t))) mountainStops++;
            if (poi) {
                const junk = isJunkPoi(poi);
                if (junk) junkScheduled.push(`stop:${poi.id}`);
            }
        }
    }

    const transfers = (result.plan?.route ?? [])
        .filter((r) => r.interProvinceTransfer)
        .map((r) => {
            const tr = r.interProvinceTransfer;
            return `D${r.day}:${tr.fromProvinceId ?? "?"}->${tr.toProvinceId ?? "?"}(${tr.mode},${Math.round(tr.km)}km,${Math.round(tr.minutes)}m)`;
        });

    return {
        ok: true,
        error: null,
        stops,
        perDay,
        emptyDays,
        mealsFilled,
        totalMeals,
        nullMeals,
        pureCafeBreakfasts,
        allergyViolations,
        junkScheduled,
        beachStops,
        seafoodMeals,
        deltaStops,
        mountainStops,
        transfers,
        warningCounts,
        underfilled: stops < scenario.targetMin
    };
}

async function main() {
    const opts = parseArgs(process.argv.slice(2));
    const coreDir = path.join(opts.vntripDir, "src", "VietNamTrip.Core");

    const loadCore = (file) => import(pathToFileURL(path.join(coreDir, file)).href);
    const [
        { TripPlannerFacade },
        { buildShortestPathEdges },
        { estimateMinFeasibleBudget },
        { JsonProvinceRepository, JsonPoiRepository, JsonContextRepository, JsonEdgeRepository },
        { edgePairKey },
        { isPureCafe: coreIsPureCafe },
        { parseOpeningRanges },
        { HIGH_RISK_TAGS, ROUGH_TERRAIN_TAGS }
    ] = await Promise.all([
        loadCore("facade.js"),
        loadCore("shortestPaths.js"),
        loadCore("relaxation.js"),
        loadCore("repository.js"),
        loadCore("travelGraph.js"),
        loadCore("attachSections.js"),
        loadCore("openingHours.js"),
        loadCore("filter.js")
    ]);

    const provincesPath = path.join(opts.dataDir, "provinces.json");
    const contextPath = path.join(opts.dataDir, "context.json");
    const poisPath = opts.poisPath ? path.resolve(opts.poisPath) : path.join(opts.dataDir, "pois.json");
    const edgesPath = opts.edgesPath ? path.resolve(opts.edgesPath) : path.join(opts.dataDir, "edges.json");

    const provinces = JSON.parse(fs.readFileSync(provincesPath, "utf8"));
    const contextRecords = JSON.parse(fs.readFileSync(contextPath, "utf8"));
    const pois = JSON.parse(fs.readFileSync(poisPath, "utf8"));
    const rawEdges = JSON.parse(fs.readFileSync(edgesPath, "utf8"));

    const allProvinceIds = provinces.map((p) => p.id);
    const validProvSet = new Set(allProvinceIds);
    const targetProvinceIds = opts.provinces ? opts.provinces : allProvinceIds;
    const unknownTargets = targetProvinceIds.filter((id) => !validProvSet.has(id));
    if (unknownTargets.length > 0) {
        console.error(`ERROR: Unknown province IDs in --provinces: ${unknownTargets.join(", ")}`);
        process.exit(2);
    }
    const targetProvinceSet = opts.provinces ? new Set(targetProvinceIds) : null;
    const poiById = new Map(pois.map((p) => [p.id, p]));

    console.log("=".repeat(96));
    console.log("VIETNAMTRIP 34-PROVINCE VERIFICATION MATRIX (QA GATE HARNESS)");
    console.log(`  VietNamTrip dir : ${opts.vntripDir}`);
    console.log(`  POIs file       : ${poisPath} (${pois.length} POIs)`);
    console.log(`  Edges file      : ${edgesPath} (${rawEdges.length} raw edges)`);
    console.log(`  Target scope    : ${targetProvinceIds.length}/${allProvinceIds.length} provinces${opts.withMp ? " + MP1..MP10" : " (MP skipped)"}`);
    console.log("=".repeat(96));

    const gateFailures = [];
    const gateWarnings = [];

    // -------------------------------------------------------------------------
    // 1. EDGE & GRAPH AUDIT (3 TRAPS + O(n^3) TIMING)
    // -------------------------------------------------------------------------
    console.log("\n[1/5] EDGE & GRAPH AUDIT (shortestPaths.test.js 3 traps + strict dedupe)");
    const graphAudit = auditEdgesAndGraph(pois, rawEdges, targetProvinceSet, { buildShortestPathEdges, edgePairKey });
    const gm = graphAudit.metrics;
    console.log(
        fmtTable(
            ["Metric", "Value", "Status"],
            [
                ["Raw edges / Shortest edges", `${gm.rawEdgeCount} / ${gm.shortestEdgeCount}`, "INFO"],
                ["Self / Unknown / Dup / BothDir", `${gm.selfEdges} / ${gm.unknownPoiEdges} / ${gm.duplicateDirected} / ${gm.bothDirections}`, gm.selfEdges + gm.unknownPoiEdges + gm.duplicateDirected + gm.bothDirections === 0 ? "PASS" : "FAIL"],
                ["Disconnected provinces (scope)", `${gm.disconnectedCount}`, gm.disconnectedCount === 0 ? "PASS" : "FAIL"],
                ["countViolations(raw)", `${gm.rawViolations} (must be > 0)`, gm.rawViolations > 0 ? "PASS" : "FAIL"],
                ["countViolations(postDijkstra)", `${gm.postViolations} (must be === 0)`, gm.postViolations === 0 ? "PASS" : "FAIL"],
                ["lam_dong C(n,2) pairs", gm.lamDongPairs, gm.lamDongPairs.split("/")[0] === gm.lamDongPairs.split("/")[1] ? "PASS" : "FAIL"],
                ["Timing: rawViol / Dijkstra / postViol", `${gm.rawViolMs}ms / ${gm.dijkstraMs}ms / ${gm.postViolMs}ms`, "INFO"],
                ["TOTAL wall-clock (vitest limit 5000ms)", `${gm.totalMs}ms`, gm.totalMs < 3500 ? "PASS" : gm.totalMs < 5000 ? "WARN" : "FAIL"],
                ["Extrapolated 34p (mid 54/66 | max 58/70)", `${gm.estMid34pMs}ms | ${gm.estMax34pMs}ms`, gm.estMax34pMs < 4500 ? "PASS" : "WARN"],
                ["Max safe avg POIs/prov (<4500ms budget)", `~${gm.maxSafeAvgPoisAt4500ms} POIs/prov (sumN3=${gm.sumN3Current})`, "INFO"]
            ]
        )
    );
    gateFailures.push(...graphAudit.failures);
    gateWarnings.push(...graphAudit.warnings);

    // -------------------------------------------------------------------------
    // 2. STATIC POI QUALITY AUDIT
    // -------------------------------------------------------------------------
    console.log("\n[2/5] STATIC POI QUALITY AUDIT (inventory, allergy, S6 intersection, visit_minutes.short, hygiene)");
    const staticAudit = auditPoisStatic(pois, provinces, targetProvinceIds, {
        coreIsPureCafe,
        parseOpeningRanges,
        HIGH_RISK_TAGS,
        ROUGH_TERRAIN_TAGS
    });
    console.log(
        fmtTable(
            ["Province", "Tier", "Tot", "Att+Exp=Sel", "R/L/H/P", "AllergySafe", "S6(PV B/L/D, PI)", "Short<=90(45-75)", "Brk", "Issues"],
            staticAudit.perProvince.map((r) => [
                r.province,
                r.tier,
                r.total,
                r.sel,
                r.aux,
                r.safe,
                r.s6,
                r.shortPct,
                r.brk,
                r.issues === 0 ? "PASS" : `FAIL(${r.issues})`
            ])
        )
    );
    if (staticAudit.allergyContradictions.length > 0) {
        console.log("\n  Allergy Contradictions:");
        for (const c of staticAudit.allergyContradictions) {
            console.log(`    - ${c.province}/${c.id} ("${c.name}"): bad claims [${c.badClaims.join(", ")}]`);
        }
    }
    if (staticAudit.junkFindings.length > 0) {
        console.log("\n  OSM Junk / Mistagged POIs:");
        for (const j of staticAudit.junkFindings) {
            console.log(`    - ${j.province}/${j.id} ("${j.name}"): ${j.reason}`);
        }
    }
    gateFailures.push(...staticAudit.failures);
    gateWarnings.push(...staticAudit.warnings);

    // -------------------------------------------------------------------------
    // 3. BUDGET FLOOR AUDIT
    // -------------------------------------------------------------------------
    console.log("\n[3/5] BUDGET FLOOR AUDIT (estimateMinFeasibleBudget)");
    const budgetWarnRows = [];
    for (const provId of targetProvinceIds) {
        const bf = estimateMinFeasibleBudget(pois, {
            provinceIds: [provId],
            days: 3,
            budgetVnd: 15_000_000,
            headcount: 2
        });
        if (bf.warnings && bf.warnings.length > 0) {
            const codes = bf.warnings.map((w) => w.code).join(", ");
            budgetWarnRows.push([provId, bf.minBudgetVnd, codes]);
            gateFailures.push(`BUDGET_FLOOR[${provId}]: ${codes}`);
        }
    }
    if (budgetWarnRows.length === 0) {
        console.log(`  PASS: 0 budget-floor warnings across ${targetProvinceIds.length} provinces.`);
    } else {
        console.log(fmtTable(["Province", "MinBudgetVnd", "Warnings"], budgetWarnRows));
    }

    // Build TripPlannerFacade wired identically to src/VietNamTrip.Api/app.js
    const planner = new TripPlannerFacade({
        provinceRepo: new JsonProvinceRepository(provinces),
        poiRepo: new JsonPoiRepository(pois),
        contextRepo: new JsonContextRepository(contextRecords),
        edgeRepo: new JsonEdgeRepository(graphAudit.shortestEdges)
    });

    // -------------------------------------------------------------------------
    // 4. SINGLE-PROVINCE EMPIRICAL MATRIX (S1..S6 + Flagship S7/S8)
    // -------------------------------------------------------------------------
    console.log("\n[4/5] SINGLE-PROVINCE MATRIX (S1..S6 + Flagship S7/S8)");
    const scenarioAgg = new Map();
    const singleFailures = [];

    for (const provId of targetProvinceIds) {
        const scenarios = buildSingleProvinceScenarios(provId);
        for (const sc of scenarios) {
            if (!scenarioAgg.has(sc.id)) {
                scenarioAgg.set(sc.id, {
                    id: sc.id,
                    runs: 0,
                    fullPass: 0,
                    underfilled: 0,
                    emptyDayProvs: 0,
                    hardFail: 0,
                    nullMealRuns: 0,
                    pureCafeBrkRuns: 0,
                    hospOver30: 0,
                    noIndoor: 0,
                    noLodgDay: 0
                });
            }
            const agg = scenarioAgg.get(sc.id);
            agg.runs++;

            const res = planner.plan(sc.profile);
            const ev = evaluatePlanResult(res, sc, poiById, coreIsPureCafe);

            const noLodg = ev.warningCounts.NO_LODGING_FOR_DAY ?? 0;
            const noInd = ev.warningCounts.NO_INDOOR_BACKUP ?? 0;
            const hosp30 = ev.warningCounts.HOSPITAL_OVER_30_MIN ?? 0;
            if (noLodg > 0) agg.noLodgDay++;
            if (noInd > 0) agg.noIndoor++;
            if (hosp30 > 0) agg.hospOver30++;
            if (ev.nullMeals > 0) agg.nullMealRuns++;
            if (ev.pureCafeBreakfasts > 0) agg.pureCafeBrkRuns++;

            const issues = [];
            if (!ev.ok) {
                agg.hardFail++;
                issues.push(`HARD_FAIL(${ev.error})`);
            } else {
                if (ev.emptyDays > 0) {
                    agg.emptyDayProvs++;
                    issues.push(`emptyDays=${ev.emptyDays}`);
                }
                if (ev.underfilled) {
                    agg.underfilled++;
                    issues.push(`stops=${ev.stops}<${sc.targetMin}[${ev.perDay.join(",")}]`);
                }
                if (ev.nullMeals > 0) issues.push(`nullMeals=${ev.nullMeals}/${ev.totalMeals}`);
                if (noLodg > 0) issues.push(`NO_LODGING_FOR_DAY:${noLodg}`);
                if (noInd > 0) issues.push(`NO_INDOOR_BACKUP:${noInd}`);
                if (hosp30 > 0) issues.push(`HOSPITAL_OVER_30_MIN:${hosp30}`);
                if (ev.pureCafeBreakfasts > 0) issues.push(`cafeBrk=${ev.pureCafeBreakfasts}`);
                if (ev.junkScheduled.length > 0) issues.push(`junk=${ev.junkScheduled.join(",")}`);

                if (issues.length === 0) agg.fullPass++;
            }

            if (issues.length > 0) {
                singleFailures.push({ province: provId, scenario: sc.id, stops: ev.stops, target: `${sc.targetMin}-${sc.targetMax}`, issues });
                gateFailures.push(`MATRIX[${provId}/${sc.id}]: ${issues.join("; ")}`);
            }
        }
    }

    console.log(
        fmtTable(
            ["Scenario", "Runs", "FullPass", "Under", "EmptyD", "HardFail", "NullMeal", "NoInd", "Hosp>30", "NoLodg"],
            [...scenarioAgg.values()].map((a) => [
                a.id,
                a.runs,
                `${a.fullPass}/${a.runs}`,
                a.underfilled,
                a.emptyDayProvs,
                a.hardFail,
                a.nullMealRuns,
                a.noIndoor,
                a.hospOver30,
                a.noLodgDay
            ])
        )
    );

    if (singleFailures.length > 0) {
        console.log(`\n  Single-Province Failures (${singleFailures.length} runs):`);
        const shown = opts.verbose ? singleFailures : singleFailures.slice(0, 40);
        console.log(
            fmtTable(
                ["Province", "Scenario", "Stops", "Target", "Issues"],
                shown.map((f) => [f.province, f.scenario, f.stops, f.target, f.issues.join("; ")])
            )
        );
        if (shown.length < singleFailures.length) {
            console.log(`  ... and ${singleFailures.length - shown.length} more (pass --verbose to see all)`);
        }
    }

    // -------------------------------------------------------------------------
    // 5. MULTI-PROVINCE MATRIX (MP1..MP10)
    // -------------------------------------------------------------------------
    const mpResults = [];
    if (opts.withMp) {
        console.log("\n[5/5] MULTI-PROVINCE 5-DAY MATRIX (MP1..MP10 incl. MP2a & MP2b)");
        for (const sc of MP_SCENARIOS) {
            const res = planner.plan(sc.profile);
            const ev = evaluatePlanResult(res, sc, poiById, coreIsPureCafe);

            const noLodg = ev.warningCounts.NO_LODGING_FOR_DAY ?? 0;
            const noInd = ev.warningCounts.NO_INDOOR_BACKUP ?? 0;
            const hosp30 = ev.warningCounts.HOSPITAL_OVER_30_MIN ?? 0;

            const issues = [];
            if (!ev.ok) issues.push(`HARD_FAIL(${ev.error})`);
            if (ev.emptyDays > 0) issues.push(`emptyDays=${ev.emptyDays}`);
            if (ev.nullMeals > 0) issues.push(`nullMeals=${ev.nullMeals}/${ev.totalMeals}`);
            if (ev.allergyViolations.length > 0) issues.push(`ALLERGY_BREACH:${ev.allergyViolations.join(",")}`);
            if (ev.junkScheduled.length > 0) issues.push(`junk=${ev.junkScheduled.join(",")}`);
            if (ev.pureCafeBreakfasts > 0) issues.push(`cafeBrk=${ev.pureCafeBreakfasts}`);
            if (noLodg > 0) issues.push(`NO_LODGING_FOR_DAY:${noLodg}`);
            if (noInd > 0) issues.push(`NO_INDOOR_BACKUP:${noInd}`);
            if (hosp30 > 0) issues.push(`HOSPITAL_OVER_30_MIN:${hosp30}`);
            if (ev.underfilled) {
                // Report underfill as warning on MP (inter-province transfer time eats day budget in Phase 1)
                // unless emptyDays > 0 which is already a hard fail above
                gateWarnings.push(`MP_UNDERFILLED[${sc.id}]: stops=${ev.stops}<${sc.targetMin} [${ev.perDay.join(",")}]`);
            }

            if (issues.length > 0) {
                gateFailures.push(`MP[${sc.id}]: ${issues.join("; ")}`);
            }

            mpResults.push({
                id: sc.id,
                provinces: sc.profile.provinceIds.join(","),
                status: issues.length === 0 ? (ev.underfilled ? "PASS(under)" : "PASS") : "FAIL",
                stops: `${ev.stops}/${sc.targetMin}-${sc.targetMax}`,
                perDay: `[${ev.perDay.join(",")}]`,
                meals: `${ev.mealsFilled}/${ev.totalMeals}`,
                theme: `Bch:${ev.beachStops} SeaM:${ev.seafoodMeals} Dlt:${ev.deltaStops} Mtn:${ev.mountainStops}`,
                notes: issues.length > 0 ? issues.join("; ") : (ev.transfers.join("; ") || "ok")
            });
        }
        console.log(
            fmtTable(
                ["ID", "Status", "Stops", "PerDay", "Meals", "Theme(Bch/SeaM/Dlt/Mtn)", "Issues / Transfers"],
                mpResults.map((r) => [r.id, r.status, r.stops, r.perDay, r.meals, r.theme, r.notes])
            )
        );
    } else {
        console.log("\n[5/5] MULTI-PROVINCE MATRIX: skipped (--provinces subset mode; pass --with-mp to include)");
    }

    // -------------------------------------------------------------------------
    // SUMMARY & EXIT CODE
    // -------------------------------------------------------------------------
    console.log("\n" + "=".repeat(96));
    console.log(`GATE SUMMARY: ${gateFailures.length} FAILURES | ${gateWarnings.length} WARNINGS`);
    if (gateWarnings.length > 0) {
        console.log("  Warnings (first 15):");
        for (const w of gateWarnings.slice(0, 15)) console.log(`    [WARN] ${w}`);
        if (gateWarnings.length > 15) console.log(`    ... +${gateWarnings.length - 15} more warnings`);
    }
    if (gateFailures.length > 0) {
        console.log("  Failures (first 25):");
        for (const f of gateFailures.slice(0, 25)) console.log(`    [FAIL] ${f}`);
        if (gateFailures.length > 25) console.log(`    ... +${gateFailures.length - 25} more failures`);
    }
    console.log("=".repeat(96));

    if (opts.jsonOut) {
        const out = {
            timestamp: new Date().toISOString(),
            scope: targetProvinceIds,
            graph: graphAudit.metrics,
            static: {
                perProvince: staticAudit.perProvince,
                allergyContradictions: staticAudit.allergyContradictions,
                junkFindings: staticAudit.junkFindings
            },
            singleProvinceSummary: [...scenarioAgg.values()],
            singleProvinceFailures: singleFailures,
            multiProvince: mpResults,
            gateFailures,
            gateWarnings
        };
        fs.mkdirSync(path.dirname(path.resolve(opts.jsonOut)), { recursive: true });
        fs.writeFileSync(opts.jsonOut, JSON.stringify(out, null, 2), "utf8");
        console.log(`JSON report written to ${path.resolve(opts.jsonOut)}`);
    }

    process.exit(gateFailures.length === 0 ? 0 : 1);
}

main().catch((err) => {
    console.error("FATAL ERROR in verify-vntrip-matrix.mjs:", err);
    process.exit(2);
});
