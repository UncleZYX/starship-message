'use strict';

const cloudbase = require('@cloudbase/js-sdk');
const security = require('./security');

const ENV_ID = 'doubao-base01-d5gnw3pljae742898';
const REGION = 'ap-shanghai';
process.env.TENCENTCLOUD_REGION = REGION;
const app = cloudbase.init({ env: ENV_ID, region: REGION, accessKey: process.env.CLOUDBASE_APIKEY || undefined });
const scoreTable = app.rdb().from('score_records');

exports.main = async (event, context) => {
  if (!security.isAllowedOrigin(event, context)) {
    console.warn('getBestScore blocked origin');
    return security.reject('origin_not_allowed');
  }

  const code = security.normalizeCode(event && event.code);
  if (code && !security.isValidCode(code)) return security.reject('invalid_code');
  let query = scoreTable.select('score');
  if (code) query = query.eq('code', code);

  const { data, error } = await query
    .order('score', { ascending: false })
    .limit(1);

  if (error) {
    console.warn('getBestScore table query error', { message: error.message || error.code });
    return security.reject('network_error');
  }

  const rows = Array.isArray(data) ? data : (data ? [data] : []);
  const row = rows[0];
  if (!row || row.score === null || row.score === undefined) return { ok: true, record: null };

  return {
    ok: true,
    record: {
      score: Number(row.score || 0)
    }
  };
};
