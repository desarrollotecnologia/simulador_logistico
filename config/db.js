import pg from 'pg';
import dotenv from 'dotenv';

dotenv.config({ quiet: true });

const { Pool } = pg;

export const pool = new Pool({
  host: process.env.POSTGRES_HOST,
  database: process.env.POSTGRES_DB,
  user: process.env.POSTGRES_USER,
  password: process.env.POSTGRES_PASSWORD,
  port: Number(process.env.POSTGRES_PORT) || 5432,
  ssl: false,
  max: 6,
  connectionTimeoutMillis: 8000,
  idleTimeoutMillis: 30000,
  statement_timeout: 120000,
  query_timeout: 120000,
});

function avisarCorte(err) {
  console.error('Error de conexión con SIRT:', err.message);
}

pool.on('error', avisarCorte);
pool.on('connect', (client) => {
  client.on('error', avisarCorte);
});
