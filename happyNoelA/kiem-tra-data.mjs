// Chấm điểm bộ dữ liệu VietNamTrip theo plan v4. Chỉ đọc, không sửa gì.
//   node kiem-tra-data.mjs <thư-mục-repo> [--tinh=da_nang,hue] [--chi-tiet]
// Thoát mã 1 nếu còn chỉ tiêu bắt buộc chưa đạt. Cần Node 20 trở lên, không cần cài thêm gì.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const args = process.argv.slice(2);
const repo = path.resolve(args.find((a) => !a.startsWith("--")) ?? ".");
const only = args.find((a) => a.startsWith("--tinh="))?.slice(7).split(",").filter(Boolean) ?? null;
const verbose = args.includes("--chi-tiet");
const read = (f) => JSON.parse(fs.readFileSync(path.join(repo, f), "utf8"));
const core = (f) => import(pathToFileURL(path.join(repo, "src/VietNamTrip.Core", f)).href);

const { areSimilarPois } = await core("knapsackSelector.js");
const { TripPlannerFacade } = await core("facade.js");
const { planWithRelaxation } = await core("relaxation.js");
const { buildShortestPathEdges } = await core("shortestPaths.js");
const { edgePairKey, haversineKm } = await core("travelGraph.js");
const { isPureCafe } = await core("attachSections.js");
const { parseOpeningRanges } = await core("openingHours.js");
const repoMod = await core("repository.js");

const allPois = read("data/pois.json");
const edges = read("data/edges.json");
const score = read("config/score.json");
const allProvinces = read("data/provinces.json");
const provinces = allProvinces.filter((v) => !only || only.includes(v.id));
const inScope = new Set(provinces.map((v) => v.id));
const pois = allPois.filter((p) => inScope.has(p.province_id));

// ---------- định mức sở thích (plan v4, mục 3) ----------
const FLAGSHIP = new Set(["ha_noi", "ho_chi_minh_city", "da_nang", "khanh_hoa", "lam_dong", "quang_ninh", "hue", "ninh_binh", "lao_cai", "can_tho", "an_giang"]);
const BEACH_MAIN = new Set(["quang_ninh", "hai_phong", "thanh_hoa", "nghe_an", "ha_tinh", "quang_tri", "hue", "da_nang", "quang_ngai", "gia_lai", "dak_lak", "khanh_hoa", "lam_dong", "ho_chi_minh_city", "an_giang"]);
const BEACH_MINOR = new Set(["hung_yen", "ninh_binh", "dong_thap", "vinh_long", "can_tho", "ca_mau"]);
const DELTA = new Set(["hung_yen", "bac_ninh", "dong_thap", "vinh_long", "can_tho", "ca_mau", "ha_noi"]);
const quota = (id) => ({
    nature: DELTA.has(id) ? 3 : 5,
    culture: 5,
    food: 4,
    beach: BEACH_MAIN.has(id) ? 4 : BEACH_MINOR.has(id) ? 1 : 0,
    adventure: DELTA.has(id) ? 2 : 4,
    spiritual: 3,
    photography: 4,
    wellness: 2,
    nightlife: FLAGSHIP.has(id) ? 1 : 0,
    shopping: 3
});
const MAX_MARKETS = 3;

const plain = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase();
const isVisit = (p) => p.type === "attraction" || p.type === "experience";
const has = (p, i) => score.interestTags[i].some((t) => p.tags.includes(t));
const of = (id, f) => pois.filter((p) => p.province_id === id && f(p));
const rows = [];
const check = (name, bad, goal, { warn = false } = {}) => rows.push({ name, bad, goal, warn });
const topShare = (list) => {
    const m = new Map();
    for (const x of list) m.set(x, (m.get(x) ?? 0) + 1);
    const [value, n] = [...m].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
    return { value, share: list.length ? n / list.length : 0 };
};
const pct = (x) => `${Math.round(100 * x)}%`;

// ---------- A. Đồ thị ----------
const edgeMap = new Map();
let doubled = 0;
for (const e of edges) {
    const k = edgePairKey(e.from, e.to);
    if (edgeMap.has(k)) doubled++;
    edgeMap.set(k, e);
}
const missing = [];
for (const v of provinces) {
    const ids = of(v.id, () => true).map((p) => p.id);
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) if (!edgeMap.has(edgePairKey(ids[i], ids[j]))) missing.push(`${v.id}: ${ids[i]} - ${ids[j]}`);
}
check("Cặp điểm cùng tỉnh thiếu cạnh", missing, "0");
check("Cạnh bị lưu hai lần", Array(doubled).fill("trùng"), "0");

// ---------- B. Phong phú ----------
const interests = Object.keys(score.interestTags);
const short = [];
for (const v of provinces) {
    const q = quota(v.id);
    for (const i of interests) {
        const n = of(v.id, (p) => isVisit(p) && has(p, i)).length;
        if (n < q[i]) short.push(`${v.id}: ${i} ${n}/${q[i]}`);
    }
}
check("Ô (tỉnh x sở thích) dưới định mức", short, "0");
check("Tỉnh thiếu điểm chơi (thường 24, trọng điểm 34)", provinces.filter((v) => of(v.id, isVisit).length < (FLAGSHIP.has(v.id) ? 34 : 24)).map((v) => `${v.id} ${of(v.id, isVisit).length}`), "0");
check(`Tỉnh có quá ${MAX_MARKETS} chợ trong nhóm điểm chơi`, provinces.filter((v) => of(v.id, (p) => isVisit(p) && p.tags.includes("market")).length > MAX_MARKETS).map((v) => v.id), "0");
const kinds = provinces.map((v) => {
    const list = of(v.id, isVisit);
    const seen = [];
    for (const p of list) if (!seen.some((s) => areSimilarPois(s, p))) seen.push(p);
    return { id: v.id, n: list.length, kinds: seen.length };
});
check("Tỉnh có số 'kiểu' điểm khác nhau dưới 60%", kinds.filter((k) => k.kinds < 0.6 * k.n).map((k) => `${k.id} ${k.kinds}/${k.n}`), "0");

// ---------- C. Trung thực ----------
const visits = pois.filter(isVisit);
for (const [name, get, max] of [["popularity", (p) => p.popularity ?? null, 0.25], ["visit_minutes.short", (p) => p.visit_minutes?.short, 0.45], ["price_vnd", (p) => (p.price_vnd === 1000 ? null : p.price_vnd), 0.25]]) {
    const { value, share } = topShare(visits.map(get).filter((x) => x != null));
    check(`${name}: một giá trị chiếm quá ${pct(max)} (đang là ${value}: ${pct(share)})`, share > max ? [String(value)] : [], "0");
}
const JUNK = /^(san van dong|thanh pho |truong dai hoc|cong ty|showroom|football field|temple$|market$|orchard$|homestay$|mini$|guesthouse$|container$)|\(pop |closed\?|name tbc|correct location/;
const cleanup = JSON.parse(fs.readFileSync(new URL("./don-dep.json", import.meta.url), "utf8"));
const toDrop = new Set([...cleanup.bo.ids, ...cleanup.trung.cap.map((c) => c.bo), ...cleanup.bo_khi_da_co_thay_the.ids]);
check("POI trong don-dep.json vẫn còn", pois.filter((p) => toDrop.has(p.id)).map((p) => p.id), "0");
check("Tên rác", pois.filter((p) => (JUNK.test(plain(p.name))) || plain(p.name).length < 4).map((p) => `${p.id} (${p.name})`), "0");
const SEA = /\b(hai san|oc|cua|tom|muc|seafood|cha ca|bun ca|ca ro)\b/;
check("Quán hải sản mà ghi an toàn hải sản", pois.filter((p) => p.type === "restaurant" && !isPureCafe(p) && p.tags.some((t) => /^allergy-safe:(shellfish|seafood)$/.test(t)) && (p.tags.includes("seafood") || SEA.test(plain(p.name)))).map((p) => p.id), "0");
const food = pois.filter((p) => p.type === "restaurant");
const safe = food.filter((p) => p.tags.some((t) => t.startsWith("allergy-safe:"))).length;
check(`Nhãn allergy-safe gắn hàng loạt (${safe}/${food.length} quán)`, safe > 0.3 * food.length ? [`${safe}/${food.length}`] : [], "tối đa 30%");
const near = [];
for (const v of provinces) {
    const list = of(v.id, isVisit);
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) if (haversineKm(list[i], list[j]) < 0.15) near.push(`${list[i].id} ~ ${list[j].id}`);
}
check("Cặp điểm chơi cách nhau dưới 150 m (xem bằng mắt)", near, "đã xem hết", { warn: true });

// ---------- D. Đi nổi, ăn được, ngủ được ----------
const far = [];
for (const p of visits) {
    const beds = of(p.province_id, (x) => x.type === "lodging");
    const min = Math.min(...beds.map((b) => edgeMap.get(edgePairKey(b.id, p.id))?.minutes ?? haversineKm(b, p) * 2));
    if (min > 60) far.push(`${p.id} ${Number.isFinite(min) ? Math.round(min) + " phút" : "tỉnh không có chỗ ngủ"}`);
}
check("Điểm chơi cách mọi chỗ ngủ hơn 60 phút", far.length > 0.05 * visits.length ? far : [], "tối đa 5%");
const openIn = (p, a, b) => (parseOpeningRanges(p.opening_hours?.sat) ?? []).some((r) => r.start <= a && r.end >= b);
const meals = [];
for (const v of provinces) {
    const real = of(v.id, (p) => p.type === "restaurant" && !isPureCafe(p) && !p.tags.some((t) => ["cafe", "beverage", "bar"].includes(t)));
    for (const [m, a, b] of [["sáng", 450, 480], ["trưa", 690, 750], ["tối", 1080, 1140]]) {
        const n = real.filter((p) => openIn(p, a, b)).length;
        if (n < 4) meals.push(`${v.id}: bữa ${m} ${n}/4`);
    }
}
check("Bữa có dưới 4 quán ăn thật đang mở", meals, "0");
const cheap = provinces.filter((v) => !of(v.id, (p) => p.type === "lodging").some((p) => p.price_vnd <= 300000)).map((v) => v.id);
check("Tỉnh không có chỗ ngủ nào từ 300.000 đ trở xuống", cheap, "0", { warn: true });

// ---------- E. Người dùng nhận được gì: chạy đúng tám bước ----------
const planner = new TripPlannerFacade({
    provinceRepo: new repoMod.JsonProvinceRepository(allProvinces),
    poiRepo: new repoMod.JsonPoiRepository(allPois),
    contextRepo: new repoMod.JsonContextRepository(read("data/context.json")),
    edgeRepo: new repoMod.JsonEdgeRepository(buildShortestPathEdges(edges, allPois))
});
const byId = new Map(allPois.map((p) => [p.id, p]));
const hit = [];
const refused = new Set();
for (const i of interests) {
    let match = 0, total = 0, plans = 0;
    const zero = [];
    for (const v of provinces.filter((x) => quota(x.id)[i] > 0)) {
        const r = planWithRelaxation((p) => planner.plan(p), {
            days: 3, startDate: "2027-03-12", budgetVnd: 15e6, provinceIds: [v.id], groupTypes: ["friends"], headcount: 2,
            interests: [i], pace: "balanced", accessibility: ["none"], landmarks: "few", mustVisit: [], mustAvoid: [], wishlist: []
        }, { pois: allPois });
        if (!r.ok) { refused.add(v.id); continue; }
        const stops = r.plan.activities.flatMap((d) => d.stops.map((s) => byId.get(s.poiId)));
        const n = stops.filter((p) => has(p, i)).length;
        match += n; total += stops.length; plans++;
        if (n === 0) zero.push(v.id);
    }
    hit.push({ i, share: total ? match / total : 0, plans, zero });
}
check("Chuyến 3 ngày bị từ chối", [...refused], "0");
check("Lịch không có nổi một điểm đúng sở thích", hit.filter((h) => h.i !== "nightlife").flatMap((h) => h.zero.map((z) => `${z}: ${h.i}`)), "0");

// ---------- in ----------
console.log(`${pois.length} POI, ${visits.length} điểm chơi, ${provinces.length} tỉnh, ${edges.length} cạnh\n`);
console.log("Sở thích      số điểm   tỉnh thiếu   tỉ lệ điểm đúng ý trong lịch   lịch trật hoàn toàn");
for (const h of hit) {
    const n = visits.filter((p) => has(p, h.i)).length;
    console.log(h.i.padEnd(14), String(n).padStart(6), String(short.filter((s) => s.includes(`: ${h.i} `)).length).padStart(12), pct(h.share).padStart(20), `${h.zero.length}/${h.plans}`.padStart(26));
}
console.log("");
for (const r of rows) {
    const mark = r.bad.length === 0 ? "ĐẠT " : r.warn ? "XEM " : "CHƯA";
    console.log(`${mark}  ${r.name}: ${r.bad.length} (đích: ${r.goal})`);
    if (r.bad.length && verbose) console.log("        " + r.bad.join("\n        "));
    else if (r.bad.length) console.log("        " + r.bad.slice(0, 5).join("; ") + (r.bad.length > 5 ? "; ..." : ""));
}
const fail = rows.filter((r) => r.bad.length > 0 && !r.warn).length;
console.log(`\n${fail === 0 ? "ĐẠT HẾT" : `Còn ${fail} chỉ tiêu bắt buộc chưa đạt`}`);
process.exitCode = fail === 0 ? 0 : 1;
