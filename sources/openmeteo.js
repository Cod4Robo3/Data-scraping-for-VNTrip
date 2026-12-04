// ============================================================
//  OPEN-METEO - 12-month climate & context builder (34 provinces)
// ============================================================

import { ENDPOINTS, DELAY } from '../config.js';
import { fetchJsonWithRetry, sleep, log } from '../utils.js';

function getClimateRegion(province) {
  const lat = province.center?.[0] ?? 16;
  if (lat >= 19.5) return 'north';
  if (lat >= 15.0) return 'central_coast';
  if (province.id === 'lam_dong' || province.id === 'gia_lai' || province.id === 'dak_lak' || (province.id === 'quang_ngai' && province.terrain_primary === 'mountain')) {
    return 'highlands';
  }
  if (lat >= 11.5) return 'south_central';
  return 'south';
}

function deriveContextFlags(province, month, avgTempC, rainMm) {
  const region = getClimateRegion(province);

  let season = 'dry';
  if (region === 'north') {
    if (month >= 5 && month <= 9) season = rainMm >= 180 ? 'rainy' : 'wet';
    else if (month === 10 || month === 4) season = rainMm >= 120 ? 'wet' : 'dry';
  } else if (region === 'central_coast') {
    if (month >= 9 && month <= 12) season = rainMm >= 180 ? 'rainy' : 'wet';
    else if (month === 8) season = 'wet';
  } else {
    // highlands, south_central, south
    if (month >= 5 && month <= 10) season = rainMm >= 160 ? 'rainy' : 'wet';
    else if (month === 11 && rainMm >= 130) season = 'wet';
  }

  let storm_flood_risk = 'low';
  if (rainMm >= 280) storm_flood_risk = 'high';
  else if (rainMm >= 160 || (region === 'central_coast' && month >= 9 && month <= 11)) storm_flood_risk = 'medium';
  if (region === 'north' && (month === 7 || month === 8 || month === 9) && province.terrain_primary === 'coast') {
    storm_flood_risk = rainMm >= 250 ? 'high' : 'medium';
  }

  // Peak tourism months: Tet/Spring (1-2), Summer (6-7), plus dry peak in South/Highlands (12-2)
  let crowd_level = 'medium';
  let price_level = 'normal';
  if ([1, 2, 6, 7].includes(month) || (month === 12 && (region === 'highlands' || region === 'south'))) {
    crowd_level = 'high';
    price_level = 'peak';
  } else if (storm_flood_risk === 'high' || (season === 'rainy' && rainMm >= 220)) {
    crowd_level = 'low';
    price_level = 'low';
  }

  return { season, storm_flood_risk, crowd_level, price_level };
}

export async function buildContextForProvince(province, seedContextMap) {
  const existingMonths = seedContextMap.get(province.id);
  if (existingMonths && existingMonths.length === 12) {
    const allComplete = existingMonths.every(
      (r) => r.avg_temp_c != null && r.rain_mm != null && r.season && r.storm_flood_risk && r.crowd_level && r.price_level
    );
    if (allComplete) {
      return existingMonths.sort((a, b) => a.month - b.month);
    }
  }

  const [lat, lon] = province.center;
  const url = `${ENDPOINTS.openMeteoArchive}?latitude=${lat}&longitude=${lon}&start_date=2025-01-01&end_date=2025-12-31&daily=temperature_2m_mean,precipitation_sum&timezone=Asia/Ho_Chi_Minh`;

  const tempsByMonth = Array.from({ length: 12 }, () => []);
  const rainByMonth = Array.from({ length: 12 }, () => 0);

  try {
    const data = await fetchJsonWithRetry(url, { timeoutMs: 20000 }, 2);
    const dates = data?.daily?.time || [];
    const temps = data?.daily?.temperature_2m_mean || [];
    const rains = data?.daily?.precipitation_sum || [];

    for (let i = 0; i < dates.length; i++) {
      const m = parseInt(dates[i].slice(5, 7), 10) - 1;
      if (m < 0 || m > 11) continue;
      if (typeof temps[i] === 'number' && Number.isFinite(temps[i])) tempsByMonth[m].push(temps[i]);
      if (typeof rains[i] === 'number' && Number.isFinite(rains[i])) rainByMonth[m] += rains[i];
    }
  } catch (err) {
    log('WARN', `  Open-Meteo failed for ${province.id}, using regional fallback: ${err.message}`);
  }

  const records = [];
  for (let m = 1; m <= 12; m++) {
    const tList = tempsByMonth[m - 1];
    const avg_temp_c = tList.length > 0
      ? Number((tList.reduce((s, v) => s + v, 0) / tList.length).toFixed(1))
      : Number((22 + Math.sin(((m - 4) / 12) * Math.PI * 2) * 5).toFixed(1));
    const rain_mm = tList.length > 0 ? Math.round(rainByMonth[m - 1]) : 110;
    const flags = deriveContextFlags(province, m, avg_temp_c, rain_mm);

    records.push({
      province_id: province.id,
      month: m,
      avg_temp_c,
      rain_mm,
      ...flags,
    });
  }

  await sleep(DELAY.between_requests_ms / 2);
  return records;
}
