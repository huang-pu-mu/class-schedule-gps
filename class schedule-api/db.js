require("dotenv").config();

let poolPromise = null;

async function getPool() {
  if (!poolPromise) {
    poolPromise = import("mariadb/promise.js").then((mariadb) => {
      const db = mariadb.default || mariadb;

      return db.createPool({
        host: process.env.DB_HOST,
        port: Number(process.env.DB_PORT),
        user: process.env.DB_USER,
        password: process.env.DB_PASSWORD,
        database: process.env.DB_NAME,
        connectionLimit: 5,
        connectTimeout: 10000
      });
    });
  }

  return poolPromise;
}

async function query(sql, params = []) {
  let conn;

  try {
    const pool = await getPool();
    conn = await pool.getConnection();

    const rows = await conn.query(sql, params);
    return rows;
  } finally {
    if (conn) conn.release();
  }
}

module.exports = {
  query
};