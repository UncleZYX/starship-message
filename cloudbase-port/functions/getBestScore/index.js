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
    console.warn('getBestScore rate limit counter error', { message: result.error.message || result.error.code });
    return true;
  }
  return result.data !== false;
}

exports.main = async (event, context) => {
  if (!security.isAllowedOrigin(event, context)) {
    console.warn('getBestScore blocked origin');
    return security.reject('origin_not_allowed');
  }

  const fingerprint = security.getFingerprint(event, context);
  const allowed = await checkRateLimit('best-score', fingerprint, 30);
  if (!allowed) {
    console.warn('getBestScore rate limited', { fingerprint });
    return security.reject('rate_limited');
  }

  const result = await rdb.rpc('get_top_score_record', {});
  if (result.error) {
    console.warn('getBestScore rpc error', { message: result.error.message || result.error.code });
    return security.reject('network_error');
  }

  const rows = Array.isArray(result.data) ? result.data : (result.data ? [result.data] : []);
  const row = rows[0];
  if (!row || row.score === null || row.score === undefined) return { ok: true, record: null };

  return {
    ok: true,
    record: {
      score: Number(row.score || 0),
      difficulty: row.difficulty || 'medium',
      createdAt: row.created_at || null
    }
  };
};
