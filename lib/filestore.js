// 로컬 개발용 저장소: Redis 환경변수가 없을 때 파일 하나(JSON)에 저장합니다.
// vercel dev 는 함수마다 다른 프로세스로 돌 수 있어서 메모리가 아니라 파일에 둡니다.
// 운영(Vercel production/preview)에서는 쓰지 않습니다. store.js 가 Redis 를 씁니다.
import fs from 'node:fs';
import path from 'node:path';

export class FileStore {
  constructor(file) {
    this.file = path.resolve(file);
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
  }

  #load() {
    try {
      return JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch {
      return { kv: {}, exp: {} };
    }
  }

  #save(data) {
    const tmp = `${this.file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data));
    fs.renameSync(tmp, this.file);
  }

  // 읽고 바꾸고 저장을 한 번에. 만료된 키는 먼저 지웁니다.
  #tx(fn) {
    const data = this.#load();
    const now = Date.now();
    for (const [k, t] of Object.entries(data.exp)) {
      if (t <= now) {
        delete data.kv[k];
        delete data.exp[k];
      }
    }
    const before = JSON.stringify(data);
    const out = fn(data);
    if (JSON.stringify(data) !== before) this.#save(data);
    return out;
  }

  async get(key) {
    return this.#tx((d) => (key in d.kv ? structuredClone(d.kv[key]) : null));
  }

  async set(key, value, opts = {}) {
    return this.#tx((d) => {
      if (opts.nx && key in d.kv) return null;
      d.kv[key] = structuredClone(value);
      if (opts.ex) d.exp[key] = Date.now() + opts.ex * 1000;
      else delete d.exp[key];
      return 'OK';
    });
  }

  async del(...keys) {
    return this.#tx((d) => keys.filter((k) => {
      const had = k in d.kv;
      delete d.kv[k];
      delete d.exp[k];
      return had;
    }).length);
  }

  async exists(...keys) {
    return this.#tx((d) => keys.filter((k) => k in d.kv).length);
  }

  async mget(...keys) {
    return this.#tx((d) => keys.map((k) => (k in d.kv ? structuredClone(d.kv[k]) : null)));
  }

  async zadd(key, ...items) {
    return this.#tx((d) => {
      const z = (d.kv[key] ||= {});
      let added = 0;
      for (const { score, member } of items) {
        if (!(member in z)) added++;
        z[member] = score;
      }
      return added;
    });
  }

  async zrange(key, start, stop, opts = {}) {
    return this.#tx((d) => {
      const z = d.kv[key] || {};
      const sorted = Object.entries(z).sort((a, b) => a[1] - b[1]).map(([m]) => m);
      if (opts.rev) sorted.reverse();
      return sorted.slice(start, stop < 0 ? sorted.length + stop + 1 : stop + 1);
    });
  }

  async sadd(key, ...members) {
    return this.#tx((d) => {
      const s = new Set(d.kv[key] || []);
      const n = s.size;
      members.forEach((m) => s.add(m));
      d.kv[key] = [...s];
      return s.size - n;
    });
  }

  async sismember(key, member) {
    return this.#tx((d) => ((d.kv[key] || []).includes(member) ? 1 : 0));
  }
}
