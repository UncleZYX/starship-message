'use strict';

const cloudbase = require('@cloudbase/js-sdk');
const security = require('./security');

const ENV_ID = 'doubao-base01-d5gnw3pljae742898';
const REGION = 'ap-shanghai';
process.env.TENCENTCLOUD_REGION = REGION;
const app = cloudbase.init({ env: ENV_ID, region: REGION, accessKey: process.env.CLOUDBASE_APIKEY || undefined });
const rdb = app.rdb();

async function checkRateLimit(action, fingerprint, limit) {
  const result = await rdb.rpc('check_rate_limit', {
    p_key: `${action}:${fingerprint}`,
    p_limit: limit,
    p_window_seconds: 60
  });
  if (result.error) {
    console.warn('postScore rate limit counter error', { message: result.error.message || result.error.code });
    return true;
  }
  return result.data !== false;
}

function normalizeScoreInput(event) {
  const difficulty = security.pickEnum(event && event.difficulty, security.DIFFICULTIES, 'medium');
  const score = Math.floor(Number(event && event.score) || 0);
  const duration = Math.max(0, Number(event && event.duration) || 0);
  const distance = Math.max(0, Number(event && event.distance) || 0);
  const code = security.normalizeCode(event && event.code);
  return { code, difficulty, score, duration, distance };
}

exports.main = async (event, context) => {
  if (!security.isAllowedOrigin(event, context)) {
    console.warn('postScore blocked origin');
    return security.reject('origin_not_allowed');
  }

  const fingerprint = security.getFingerprint(event, context);
  const allowed = await checkRateLimit('post-score', fingerprint, 12);
  if (!allowed) {
    console.warn('postScore rate limited', { fingerprint });
    return security.reject('rate_limited');
  }

  const record = normalizeScoreInput(event);
  if (record.score <= 0 || record.score > security.MAX_SCORE) return security.reject('invalid_score');
  if (record.duration > security.MAX_DURATION || record.distance > security.MAX_DISTANCE) return security.reject('invalid_score');

  const result = await rdb.rpc('save_score_record', {
    p_code: record.code,
    p_difficulty: record.difficulty,
    p_score: record.score,
    p_duration: record.duration,
    p_distance: record.distance
  });

  if (result.error) {
    console.warn('postScore rpc error', { message: result.error.message || result.error.code });
    return security.reject('network_error');
  }

  const id = result.data === null || result.data === undefined ? null : Number(result.data);
  if (id === null || Number.isNaN(id)) return security.reject('network_error');

  return { ok: true, id, score: record.score };
};
