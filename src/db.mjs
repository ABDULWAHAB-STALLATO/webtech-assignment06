// Small SQL helpers compatible with D1 and the local SQLite adapter.
export const q = (db, sql, ...args) => db.prepare(sql).bind(...args);
export const all = async (db,sql,...args) => (await q(db,sql,...args).all()).results;
export const one = (db,sql,...args) => q(db,sql,...args).first();
export const run = (db,sql,...args) => q(db,sql,...args).run();
