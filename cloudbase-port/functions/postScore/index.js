'use strict';

const cloudbase = require('@cloudbase/js-sdk');
const security = require('./security');

const ENV_ID = 'doubao-base01-d5gnw3pljae742898';
const REGION = 'ap-shanghai';
process.env.TENCENTCLOUD_REGION = REGION;
const app = cloudbase.init({ env: ENV_ID, region: REGION, accessKey: process.env.CLOUDBASE_APIKEY || undefined });
const rdb = app.rdb();
const scoreTable = rdb.from('score_records');
const bestTable = rdb.from('score_best_summary');
const ALL_SCOPE = 'ALL';

function normalizeScoreInput(event) {
  const difficulty = security.pickEnum(event && event.difficulty, security.DIFFICULTIES, 'medium');
  const score = Math.floor(Number(event && event.score) || 0);
  const duration = Math.max(0, Number(event && event.duration) || 0);
  const distance = Math.max(0, Number(event && event.distance) || 0);
  const hits = Math.max(0, Math.floor(Number(event && event.hits) || 0));
  const code = security.normalizeCode(event && event.code);
  const cleared = event && event.cleared === true;
  return { code, difficulty, score, duration, distance, hits, cleared };
}

function summaryRow(row) {
  if (!row || row.score === null || row.score === undefined) return null;
  return { score: Number(row.score || 0) };
}

async function readSummary(scopeKey) {
  // The SDK PostgreSQL adapter does not return the fixed ALL scope row with
  // its eq filter, so read the code summary by scope and the global summary
  // directly from the score detail table.
  if (scopeKey === ALL_SCOPE) {
    const { data, error } = await scoreTable
      .select('score')
      .order('score', { ascending: false })
      .limit(1);
    if (error) throw error;
    const rows = Array.isArray(data) ? data : (data ? [data] : []);
    return summaryRow(rows[0]);
  }

  const { data, error } = await bestTable.select('score').eq('scope_key', scopeKey).limit(1);
  if (error) throw error;
  const rows = Array.isArray(data) ? data : (data ? [data] : []);
  return summaryRow(rows[0]);
}

async function refreshSummary(scopeKey, record, recordId) {
  const existing = await readSummary(scopeKey);
  const shouldInsert = !existing;
  const shouldUpdate = existing && record.score > existing.score;
  if (!shouldInsert && !shouldUpdate) return existing;

  const row = {
    scope_key: scopeKey,
    score: record.score,
    difficulty: record.difficulty,
    code: record.code,
    record_id: recordId,
    updated_at: new Date().toISOString()
  };

  const { data, error } = shouldInsert
    ? await bestTable.insert(row)
    : await bestTable.update(row).eq('scope_key', scopeKey);

  if (error) {
    // The row can be created by another concurrent postScore after this
    // function read it. In that case the existing summary row is still
    // the authoritative stored best; reread it instead of failing the
    // whole score submission.
    const duplicateKey = error.code === '23505' || /unique constraint/i.test(error.message || '');
    if (shouldInsert && duplicateKey) return readSummary(scopeKey);
    throw error;
  }
  return summaryRow(row);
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

  let codeBest = null;
  let globalBest = null;
  let clears = null;
  try {
    codeBest = await refreshSummary(record.code, record, id);
    globalBest = await refreshSummary(ALL_SCOPE, record, id);
  } catch (summaryError) {
    console.warn('postScore summary update error', { message: summaryError.message || summaryError.code, code: record.code });
  }
  if (!codeBest) codeBest = await readSummary(record.code).catch(() => null);
  if (!globalBest) globalBest = await readSummary(ALL_SCOPE).catch(() => null);

  if (record.cleared) {
    const clearResult = await rdb.rpc('increment_game_clear', { p_code: record.code });
    if (clearResult.error) {
      console.warn('postScore clear count rpc error', { message: clearResult.error.message || clearResult.error.code, code: record.code });
    } else {
      clears = clearResult.data === null || clearResult.data === undefined ? null : Number(clearResult.data);
    }
  }

  return { ok: true, id: id || null, score: record.score, best: codeBest, globalBest, clears };
};
