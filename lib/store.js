// 작업 상태 저장소: Upstash Redis (Vercel Marketplace 에서 연결하면 환경변수가 자동으로 들어옵니다).
// 로컬에서 Redis 가 없으면 .data/store.json 파일에 저장합니다 (운영에서는 Redis 가 꼭 있어야 합니다).
import { Redis } from '@upstash/redis';
import { FileStore } from './filestore.js';

let redis;
export function db() {
  if (redis) return redis;
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (url && token) {
    redis = new Redis({ url, token, automaticDeserialization: true });
    return redis;
  }
  const deployed = ['production', 'preview'].includes(process.env.VERCEL_ENV);
  if (deployed) throw new Error('Redis 환경변수가 없습니다 (UPSTASH_REDIS_REST_URL / _TOKEN)');
  const file = process.env.DESK_LOCAL_STORE || '.data/store.json';
  console.warn(`[store] Redis 환경변수가 없어 로컬 파일(${file})에 저장합니다`);
  redis = new FileStore(file);
  return redis;
}

const K = {
  demo: (id) => `dd:demo:${id}`,
  screen: (id, sid) => `dd:demo:${id}:screen:${sid}`,
  version: (id, n) => `dd:demo:${id}:v${n}`,
  lock: (id) => `dd:lock:${id}`,
  list: 'dd:demos',
  projects: 'dd:projects',
};
export { K };

export async function getDemo(id) {
  return (await db().get(K.demo(id))) || null;
}

export async function saveDemo(demo) {
  demo.updatedAt = Date.now();
  await db().set(K.demo(demo.id), demo);
  return demo;
}

export async function patchDemo(id, patch) {
  const demo = await getDemo(id);
  if (!demo) throw new Error('데모를 찾을 수 없습니다');
  Object.assign(demo, typeof patch === 'function' ? patch(demo) || {} : patch);
  return saveDemo(demo);
}

export async function createDemo(demo) {
  await saveDemo(demo);
  await db().zadd(K.list, { score: demo.createdAt, member: demo.id });
}

export async function listDemos(limit = 30) {
  const ids = await db().zrange(K.list, 0, limit - 1, { rev: true });
  if (!ids.length) return [];
  const docs = await db().mget(...ids.map(K.demo));
  return docs.filter(Boolean);
}

export async function getScreen(id, sid) {
  return (await db().get(K.screen(id, sid))) || null;
}
export async function setScreen(id, sid, data) {
  await db().set(K.screen(id, sid), data);
}
export async function delScreen(id, sid) {
  await db().del(K.screen(id, sid));
}
export async function getScreens(id, sids) {
  if (!sids.length) return {};
  const docs = await db().mget(...sids.map((s) => K.screen(id, s)));
  return Object.fromEntries(sids.map((s, i) => [s, docs[i] || null]));
}

export async function saveVersionHtml(id, n, html) {
  await db().set(K.version(id, n), html);
}
export async function getVersionHtml(id, n) {
  return db().get(K.version(id, n));
}

// 같은 데모의 단계가 두 번 동시에 돌지 않게 잠급니다.
export async function takeLock(id, seconds) {
  const token = Math.random().toString(36).slice(2);
  const ok = await db().set(K.lock(id), token, { nx: true, ex: seconds });
  return ok ? token : null;
}
export async function releaseLock(id, token) {
  const cur = await db().get(K.lock(id));
  if (cur === token) await db().del(K.lock(id));
}
export async function hasLock(id) {
  return Boolean(await db().exists(K.lock(id)));
}

export async function markOurProject(name) {
  await db().sadd(K.projects, name);
}
export async function isOurProject(name) {
  return Boolean(await db().sismember(K.projects, name));
}
