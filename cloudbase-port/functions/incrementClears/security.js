'use strict';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_REGEX = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/;
const DIFFICULTIES = ['easy', 'medium', 'hard', 'challenge'];
const ROCKET_TYPES = ['classic', 'cartoon', 'future'];
const BACKGROUND_TYPES = ['nebula', 'aurora', 'cloud'];
const PLANET_TYPES = ['earth', 'pink', 'crystal'];
const MUSIC_STYLES = ['lively', 'romantic', 'epic'];

const RATE_WINDOW_MS = 60 * 1000;
const rateBuckets = new Map();

function normalizeText(value, maxLength) {
  if (typeof value !== 'string') return '';
  const cleaned = value.replace(/\s+/g, ' ').trim();
  return cleaned.length > maxLength ? cleaned.slice(0, maxLength) : cleaned;
}

function pickEnum(value, allowed, fallback) {
  return allowed.includes(value) ? value : fallback;
}

function getHeaders(event, context) {
  const source = [event, context, event && event.requestContext, context && context.requestContext]
    .filter(Boolean);
  const headers = {};
  source.forEach((item) => {
    const itemHeaders = item.headers || item.header || item.headersMap;
    if (itemHeaders && typeof itemHeaders === 'object') {
      Object.keys(itemHeaders).forEach((key) => {
        headers[String(key).toLowerCase()] = itemHeaders[key];
      });
    }
  });
  return headers;
}

function hostFromUrl(url) {
  if (!url || typeof url !== 'string') return '';
  try {
    return new URL(url).hostname;
  } catch (error) {
    return '';
  }
}

function getAllowedHosts() {
  const defaults = [
    'unclezyx.github.io',
    'doubao-base01-d5gnw3pljae742898-1551886799.tcloudbaseapp.com'
  ];
  const configured = (process.env.ALLOWED_HOSTS || '')
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  return Array.from(new Set(defaults.concat(configured)));
}

function isAllowedOrigin(event, context) {
  const headers = getHeaders(event, context);
  const source = headers.origin || headers.referer;
  if (!source) return true; // CLI / 控制台 / 内部调用通常不带浏览器 Origin
  const host = hostFromUrl(source).toLowerCase();
  if (!host) return false;
  return getAllowedHosts().some((allowed) => host === allowed || host.endsWith('.' + allowed));
}

function getFingerprint(event, context) {
  const headers = getHeaders(event, context);
  const forwarded = String(headers['x-forwarded-for'] || '').split(',')[0].trim();
  const ip = forwarded || headers['x-real-ip'] || headers.sourceIp || headers.remoteIp || 'anonymous';
  const host = hostFromUrl(headers.referer || headers.origin);
  return `${ip}|${host}`;
}

function rateLimited(action, fingerprint, limit) {
  const key = `${action}:${fingerprint}`;
  const now = Date.now();
  const entry = rateBuckets.get(key);

  if (!entry || entry.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + RATE_WINDOW_MS });
    if (rateBuckets.size > 10000) {
      Array.from(rateBuckets.keys()).slice(0, 500).forEach((oldKey) => rateBuckets.delete(oldKey));
    }
    return false;
  }

  entry.count += 1;
  return entry.count > limit;
}

function normalizeGameInput(source) {
  return {
    message: normalizeText(source.message, 2000),
    recipient: normalizeText(source.recipient, 32),
    author: normalizeText(source.author, 32),
    difficulty: pickEnum(source.difficulty, DIFFICULTIES, 'medium'),
    rocketType: pickEnum(source.rocketType, ROCKET_TYPES, 'classic'),
    backgroundType: pickEnum(source.backgroundType, BACKGROUND_TYPES, 'nebula'),
    planetType: pickEnum(source.planetType, PLANET_TYPES, 'earth'),
    musicStyle: pickEnum(source.musicStyle, MUSIC_STYLES, 'lively'),
    assistMode: source.assistMode === true,
    clears: 0
  };
}

function validateGameInput(doc) {
  if (!doc.message) return 'message_required';
  if (doc.message.length > 2000) return 'message_too_long';
  if (doc.recipient.length > 32 || doc.author.length > 32) return 'name_too_long';
  return null;
}

function normalizeCode(value) {
  return typeof value === 'string' ? value.trim().toUpperCase() : '';
}

function isValidCode(code) {
  return CODE_REGEX.test(code);
}

function makeCode() {
  let code = '';
  for (let i = 0; i < 6; i += 1) {
    code += CODE_ALPHABET.charAt(Math.floor(Math.random() * CODE_ALPHABET.length));
  }
  return code;
}

function mapGameRow(row) {
  if (!row) return null;
  return {
    code: row.code,
    message: row.message || '',
    recipient: row.recipient || '',
    author: row.author || '',
    difficulty: row.difficulty || 'medium',
    rocketType: row.rocket_type || 'classic',
    backgroundType: row.background_type || 'nebula',
    planetType: row.planet_type || 'earth',
    musicStyle: row.music_style || 'lively',
    assistMode: row.assist_mode === true,
    clears: Number(row.clears || 0)
  };
}

function reject(error) {
  return { ok: false, error };
}

module.exports = {
  CODE_REGEX,
  DIFFICULTIES,
  normalizeText,
  pickEnum,
  isAllowedOrigin,
  getFingerprint,
  rateLimited,
  normalizeGameInput,
  validateGameInput,
  normalizeCode,
  isValidCode,
  makeCode,
  mapGameRow,
  reject
};
