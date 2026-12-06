'use strict';

const cloudbase = require('@cloudbase/js-sdk');
const security = require('./security');

const ENV_ID = 'doubao-base01-d5gnw3pljae742898';
const REGION = 'ap-shanghai';
process.env.TENCENTCLOUD_REGION = REGION;
const app = cloudbase.init({ env: ENV_ID, region: REGION, accessKey: process.env.CLOUDBASE_APIKEY || undefined });
const scoreTable = app.rdb().from('score_records');

function normalizeScoreInput(event) {
  const difficulty = security.pickEnum(event && event.difficulty, security.DIFFICULTIES, 'medium');
  const score = Math.floor(Number(event && event.score) || 0);
  const duration = Math.max(0, Number(event && event.duration) || 0);
  const distance = Math.max(0, Number(event && event.distance) || 0);
  const hits = Math.max(0, Math.floor(Number(event && event.hits) || 0));
  const code = security.normalizeCode(event && event.code);
  return { code, difficulty, score, duration, distance, hits };
}

async function queryBestScore(code) {
  let query = scoreTable.select('score');
  if (code) query = query.eq('code', code);
  const { data, error } = await query.order('score', { ascending: false }).limit(1);
  if (error) throw error;
  const rows = Array.isArray(data) ? data : (data ? [data] : []);
  const row = rows[0];
  if (!row || row.score === null || row.score === undefined) return null;
  return { score: Number(row.score || 0) };
}

exports.main = async (event, context) => {
  if (!security.isAllowedOrigin(event, context)) {
    console.warn('postScore blocked origin');
    return security.reject('origin_not_allowed');
  }

  const record = normalizeScoreInput(event);
  if (!security.isValidScoreCode(record.code)) return security.reject('invalid_code');
  if (record.score <= 0 || record.score > security.MAX_SCORE) return security.reject('invalid_score');
  if (record.duration > security.MAX_DURATION || record.distance > security.MAX_DISTANCE) return security.reject('invalid_score');
  if (record.hits > security.MAX_HITS) return security.reject('invalid_score');

  const { data, error } = await scoreTable.insert({
    code: record.code,
    difficulty: record.difficulty,
    score: record.score,
    duration_seconds: record.duration,
    distance: record.distance,
    hits: record.hits
  });

  if (error) {
    console.warn('postScore insert error', { message: error.message || error.code });
    return security.reject('network_error');
  }

  const row = Array.isArray(data) ? data[0] : data;
  const id = row && row.id !== null && row.id !== undefined ? Number(row.id) : null;

  let best = null;
  try {
    best = await queryBestScore(record.code);
  } catch (queryError) {
    console.warn('postScore best-score query error', { message: queryError.message || queryError.code, code: record.code });
  }

  return { ok: true, id: id || null, score: record.score, best };
};
