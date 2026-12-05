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
const games = app.rdb().from('games');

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

  if (security.rateLimited('get-game', fingerprint, 24)) {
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

  return { ok: true, game };
};
