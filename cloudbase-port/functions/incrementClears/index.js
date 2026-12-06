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

async function checkRateLimit(action, fingerprint, limit) {
  const result = await rdb.rpc('check_rate_limit', {
    p_key: `${action}:${fingerprint}`,
    p_limit: limit,
    p_window_seconds: 60
  });
  if (result.error) {
    console.warn('incrementClears rate limit counter error', { message: result.error.message || result.error.code });
    return true;
  }
  return result.data !== false;
}

exports.main = async (event, context) => {
  if (!security.isAllowedOrigin(event, context)) {
    console.warn('incrementClears blocked origin');
    return security.reject('origin_not_allowed');
  }

  const code = security.normalizeCode(event && event.code);
  const fingerprint = `${security.getFingerprint(event, context)}:${code}`;

  if (!security.isValidCode(code)) {
    return security.reject('not_found');
  }

  const allowed = await checkRateLimit('clear-game', fingerprint, 8);
  if (!allowed) {
    console.warn('incrementClears rate limited', { code });
    return security.reject('rate_limited');
  }

  const result = await rdb.rpc('increment_game_clear', { p_code: code });
  if (result.error) {
    console.warn('incrementClears rpc error', { message: result.error.message || result.error.code, code });
    return security.reject('network_error');
  }

  const clears = result.data === null || result.data === undefined ? null : Number(result.data);
  if (clears === null || Number.isNaN(clears)) {
    return security.reject('not_found');
  }

  return { ok: true, clears };
};
