// ============================================================
//  HYGIENE v4.0 - Honest safety, junk, beverage, seafood & tag rules
//  Aligned with happyNoelA/plan-cao-data-34-tinh-v4.md & kiem-tra-data.mjs
// ============================================================

import { readFileSync } from 'node:fs';
import { PATHS, CODE_READ_TAGS } from '../config.js';
import { normalizeName } from '../utils.js';

export const HIGH_RISK_TAGS = ['high-risk', 'cliff', 'deep-water', 'diving', 'rafting', 'trekking'];
export const ROUGH_TERRAIN_TAGS = ['steep', 'stairs'];
export const CAFE_BEVERAGE_TAGS = new Set(['cafe', 'coffee', 'tea', 'drinks', 'beverage', 'bar']);

export const NON_LATIN_SCRIPT_RE = /[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af\u0400-\u04ff\u0e00-\u0e7f]/;

// Matches kiem-tra-data.mjs line 108 JUNK + additional OSM non-tourist noise
export const JUNK_NAME_RE = new RegExp(
  [
    '^(san van dong|thanh pho |truong dai hoc|cong ty|showroom|football field|temple$|market$|orchard$|homestay$|mini$|guesthouse$|container$)',
    '\\(pop |closed\\?|name tbc|correct location',
    'on small side street|aucune|rien\\s*[àa]\\s*voir|nothing to see|unnamed|no name|\\btest\\b',
    'nha ve sinh|toilet|\\bwc\\b|bai do xe|parking|dien luc|tap hoa|nha rieng',
    'dang uy|ubnd|uy ban|ngan hang|\\batm\\b|cay xang|tram xang|petrol',
    'truong mam non|truong tieu hoc|truong trung hoc|truong cao dang|thcs|thpt|nha tre',
    'vat lieu xay dung|phu tung|sua xe|rua xe|karaoke|cam do|cat toc|bach hoa xanh|circle k|familymart|gs25|7-eleven',
    'the gioi di dong|fpt shop|viettel store|tram y te|cong an|buu dien|toa an|chi cuc|nghia trang',
    '^km\\s*\\d+$|^\\d+$',
  ].join('|'),
  'i'
);

export const HISTORIC_SCHOOL_ALLOW_RE = /(văn miếu|quốc tử giám|quốc học huế|trường dục thanh)/i;
export const HISTORIC_BRIDGE_ALLOW_RE = /(chùa cầu|cầu ngói|cầu trường tiền|cầu hiền lương|cầu hàm rồng|cầu long biên|cầu rồng|cầu vàng)/i;

// Matches seafood/shellfish/fish/mam restaurants (aligned with kiem-tra-data.mjs line 113)
export const SEAFOOD_NAME_RE = /\b(hai san|seafood|oc|cua|tom|muc|ghe|hau|ngheu|so huyet|so diep|ca hoi|ca tam|ca ro|ca loc|ca kho|ca nuong|cha ca|bun ca|banh canh ca|lau ca|lau mam|bun mam|mam tom|bun rieu cua|banh da cua|mien luon|chao luon|luon|goi ca|nhum|bao ngu|tom hum|be be)\b/i;

export const VEGETARIAN_NAME_RE = /\b(chay|vegetarian|vegan|thuan chay)\b/i;

// Matches pure cafes / juice / milk tea / beer halls / bars (aligned with attachSections.js + Plan v4 Section 3)
export const PURE_BEVERAGE_NAME_RE = /\b(ca phe|cafe|coffee|capuchino|cappuccino|espresso|tra sua|milk tea|sinh to|nuoc ep|juice|smoothie|tea house|tra dao|tra chanh|bia hoi|beer|pub|bar|lounge|bida|mixue|highlands|trung nguyen|phuc long|starbucks|katinat|gong cha|tocotoco|phuc long)\b/i;

export const MAIN_FOOD_NAME_RE = /\b(nha hang|nhahang|quan an|com|pho|bun|mi|my|chay|vegetarian|lau|nuong|pizza|bbq|buffet|banh mi|banh xeo|banh cuon|banh canh|chao|xoi|cuon|hai san|seafood|hotpot|hu tieu|cao lau|mi quang|nem nuong|bo to|vit quay|de nui|dim sum|cuisine|bistro|kitchen|che\b)\b/i;

export const MARKET_NAME_RE = /(\bchợ\b|\bmarket\b)/i;

let cachedAllowedTags = null;

export function getAllowedTagSet() {
  if (cachedAllowedTags) return cachedAllowedTags;
  const score = JSON.parse(readFileSync(PATHS.scoreJson, 'utf8'));
  const set = new Set(CODE_READ_TAGS);
  for (const list of Object.values(score.interestTags || {})) {
    for (const t of list) set.add(t);
  }
  for (const list of Object.values(score.groupTags || {})) {
    for (const t of list) set.add(t);
  }
  cachedAllowedTags = set;
  return set;
}

export function isAllowedTag(tag) {
  const t = String(tag || '').trim().toLowerCase();
  if (!t) return false;
  if (t.startsWith('allergy-safe:')) return true;
  return getAllowedTagSet().has(t);
}

export function filterToAllowedTags(tags) {
  const out = [];
  const seen = new Set();
  for (const raw of tags || []) {
    const t = String(raw || '').trim().toLowerCase();
    if (!t || seen.has(t)) continue;
    if (isAllowedTag(t)) {
      seen.add(t);
      out.push(t);
    }
  }
  return out;
}

export function isJunkName(name, provinceName = '') {
  const raw = String(name || '').normalize('NFC').trim();
  const plain = normalizeName(raw);
  if (!raw || plain.length < 4) return true;
  if (NON_LATIN_SCRIPT_RE.test(raw)) return true;
  if (provinceName && raw.toLowerCase() === provinceName.normalize('NFC').toLowerCase()) return true;
  if (HISTORIC_SCHOOL_ALLOW_RE.test(raw)) return false;
  if (JUNK_NAME_RE.test(plain)) return true;
  return false;
}

export function isSeafoodRestaurant(poi) {
  if (!poi || poi.type !== 'restaurant') return false;
  const norm = normalizeName(`${poi.name || ''} ${poi.id || ''}`);
  if (VEGETARIAN_NAME_RE.test(norm)) return false;
  const tags = (poi.tags || []).map((t) => String(t).toLowerCase());
  if (tags.includes('seafood')) return true;
  return SEAFOOD_NAME_RE.test(norm);
}

export function isPureBeverage(poi) {
  if (!poi || poi.type !== 'restaurant') return false;
  const tags = (poi.tags || []).map((t) => String(t).toLowerCase());
  if (tags.some((t) => CAFE_BEVERAGE_TAGS.has(t))) return true;
  const norm = normalizeName(`${poi.name || ''} ${poi.id || ''}`);
  if (/\bbia hoi\b/.test(norm)) return true;
  return PURE_BEVERAGE_NAME_RE.test(norm) && !MAIN_FOOD_NAME_RE.test(norm);
}

export function parseTimeToMin(hhmm) {
  const [h, m] = String(hhmm).split(':').map(Number);
  return h * 60 + m;
}

export function isOpenCoveringSat(poi, startMin, endMin) {
  const raw = poi?.opening_hours?.sat;
  if (!raw || raw === 'closed' || typeof raw !== 'string') return false;
  return raw.split(',').some((seg) => {
    const [a, b] = seg.trim().split('-');
    if (!a || !b) return false;
    return parseTimeToMin(a) <= startMin && parseTimeToMin(b) >= endMin;
  });
}

export function tagJaccard(tagsA, tagsB) {
  const a = new Set((tagsA || []).map((t) => String(t).toLowerCase()));
  const b = new Set((tagsB || []).map((t) => String(t).toLowerCase()));
  if (a.size === 0 && b.size === 0) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  const union = a.size + b.size - inter;
  return union === 0 ? 0 : inter / union;
}
