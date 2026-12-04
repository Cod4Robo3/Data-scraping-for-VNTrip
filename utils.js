// ============================================================
//  UTILS - Shared helpers, fetch with retry, ID normalization
// ============================================================

import { DELAY, USER_AGENT } from './config.js';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function toSnakeId(name) {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function normalizeName(name) {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function log(level, msg) {
  const ts = new Date().toISOString().replace('T', ' ').substring(0, 19);
  const icon = { INFO: '✅', WARN: '⚠️', ERROR: '❌', SKIP: '⏭️', STEP: '🔹' }[level] || '•';
  console.log(`[${ts}] ${icon} [${level}] ${msg}`);
}

export async function fetchJsonWithRetry(url, options = {}, retries = DELAY.max_retries) {
  let lastErr = null;
  for (let attempt = 1; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? DELAY.request_timeout_ms);
    try {
      const res = await fetch(url, {
        ...options,
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/json',
          ...(options.headers || {}),
        },
        signal: controller.signal,
      });
      clearTimeout(timer);
      const text = await res.text();
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${text.slice(0, 140).replace(/\s+/g, ' ')}`);
      }
      const trimmed = text.trim();
      if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) {
        throw new Error(`Non-JSON response: ${trimmed.slice(0, 120).replace(/\s+/g, ' ')}`);
      }
      return JSON.parse(trimmed);
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      if (attempt < retries) {
        await sleep(DELAY.retry_wait_ms * attempt);
      }
    }
  }
  throw lastErr;
}

export function makeOpeningHours(value) {
  return {
    mon: value,
    tue: value,
    wed: value,
    thu: value,
    fri: value,
    sat: value,
    sun: value,
  };
}
