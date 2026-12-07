'use strict';

const cloudbase = require('@cloudbase/js-sdk');
const security = require('./security');

const ENV_ID = 'doubao-base01-d5gnw3pljae742898';
const REGION = 'ap-shanghai';
process.env.TENCENTCLOUD_REGION = REGION;
console.info('runtime credential presence', {
  tcbEnv: Boolean(process.env.TCB_ENV),
  secretIdPresent: Boolean(process.env.TENCENTCLOUD_SECRETID),
  apiKeyPresent: Boolean(process.env.CLOUDBASE_APIKEY)
});
const app = cloudbase.init({ env: ENV_ID, region: REGION, accessKey: process.env.CLOUDBASE_APIKEY || undefined });
const rdb = app.rdb();
const games = rdb.from('games');
const bestTable = rdb.from('score_best_summary');

function summaryRow(row) {
  if (!row || row.score === null || row.score === undefined) return null;
  return { score: Number(row.score || 0) };
}

async function readCodeBest(code) {
  const { data, error } = await bestTable.select('score').eq('scope_key', code).limit(1);
  if (error) {
    console.warn('getGame best summary query error', { message: error.message || error.code, code });
    return null;
  }
  const rows = Array.isArray(data) ? data : (data ? [data] : []);
  return summaryRow(rows[0]);
}

async function checkRateLimit(action, fingerprint, limit) {
  const result = await rdb.rpc('check_rate_limit', {
    p_key: `${action}:${fingerprint}`,
    p_limit: limit,
    p_window_seconds: 60
  });
  if (result.error) {
    console.warn('getGame rate limit counter error', { message: result.error.message || result.error.code });
    return true;
  }
  return result.data !== false;
}

exports.main = async (event, context) => {
  if (!security.isAllowedOrigin(event, context)) {
    console.warn('getGame blocked origin');
    return security.reject('origin_not_allowed');
  }

  const code = security.normalizeCode(event && event.code);
  const fingerprint = `${security.getFingerprint(event, context)}:${code}`;

  if (!security.isValidCode(code)) {
    return security.reject('not_found');
  }

  const allowed = await checkRateLimit('get-game', fingerprint, 24);
  if (!allowed) {
    console.warn('getGame rate limited', { code });
    return security.reject('rate_limited');
  }

  const { data, error } = await games.select('*').eq('code', code).limit(1);

  if (error) {
    console.warn('getGame database error', { message: error.message || error.code, code });
    return security.reject('network_error');
  }

  const row = Array.isArray(data) ? data[0] : data;
  const game = security.mapGameRow(row);

  if (!game) {
    return security.reject('not_found');
  }

  game.best = await readCodeBest(code);

  return { ok: true, game };
};
