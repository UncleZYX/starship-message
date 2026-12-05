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
const MAX_CODE_ATTEMPTS = 20;

function toRow(code, doc) {
  return {
    code,
    message: doc.message,
    recipient: doc.recipient,
    author: doc.author,
    difficulty: doc.difficulty,
    rocket_type: doc.rocketType,
    background_type: doc.backgroundType,
    planet_type: doc.planetType,
    music_style: doc.musicStyle,
    assist_mode: doc.assistMode,
    clears: 0
  };
}

exports.main = async (event, context) => {
  if (!security.isAllowedOrigin(event, context)) {
    console.warn('createGame blocked origin');
    return security.reject('origin_not_allowed');
  }

  const fingerprint = security.getFingerprint(event, context);
  if (security.rateLimited('create-game', fingerprint, 8)) {
    console.warn('createGame rate limited', { fingerprint });
    return security.reject('rate_limited');
  }

  const doc = security.normalizeGameInput(event || {});
  const invalidReason = security.validateGameInput(doc);
  if (invalidReason) {
    return security.reject(invalidReason);
  }

  for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt += 1) {
    const code = security.makeCode();
    const { error } = await games.insert(toRow(code, doc), { count: 'exact' });

    if (!error) {
      return { ok: true, code };
    }

    const errorText = `${error.code || ''} ${error.message || ''}`;
    if (!/duplicate|unique|23505/i.test(errorText)) {
      console.warn('createGame database error', { message: error.message || error.code });
      return security.reject('create_failed');
    }
  }

  return security.reject('code_exhausted');
};
