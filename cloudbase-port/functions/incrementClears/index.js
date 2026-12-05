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
    console.warn('incrementClears blocked origin');
    return security.reject('origin_not_allowed');
  }

  const code = security.normalizeCode(event && event.code);
  const fingerprint = `${security.getFingerprint(event, context)}:${code}`;

  if (!security.isValidCode(code)) {
    return security.reject('not_found');
  }

  if (security.rateLimited('clear-game', fingerprint, 8)) {
    console.warn('incrementClears rate limited', { code });
    return security.reject('rate_limited');
  }

  const existing = await games.select('*').eq('code', code).limit(1);
  if (existing.error) {
    console.warn('incrementClears read error', { message: existing.error.message || existing.error.code, code });
    return security.reject('network_error');
  }

  const currentRow = Array.isArray(existing.data) ? existing.data[0] : existing.data;
  if (!currentRow) {
    return security.reject('not_found');
  }

  const nextClears = Number(currentRow.clears || 0) + 1;
  const updated = await games.update({ clears: nextClears }).eq('code', code).select('clears').limit(1);

  if (updated.error) {
    console.warn('incrementClears update error', { message: updated.error.message || updated.error.code, code });
    return security.reject('clear_failed');
  }

  const updatedRow = Array.isArray(updated.data) ? updated.data[0] : updated.data;
  return { ok: true, clears: Number((updatedRow && updatedRow.clears) || nextClears) };
};
