import 'dotenv/config';
import mysql from 'mysql2/promise';
import { poolPorBanco } from './banco.js';

// Credenciais só pelo ambiente (.env): nunca no código, que vai para o GitHub
for (const nome of ['MYSQL_HOST', 'MYSQL_USER', 'MYSQL_PASSWORD', 'MYSQL_DATABASE']) {
  if (!process.env[nome]) throw new Error(`${nome} não definido no .env.`);
}

// O banco é o do usuário da requisição (server/banco.ts); fora dela, o MYSQL_DATABASE
export const pool = poolPorBanco((database) => {
  const p = mysql.createPool({
    host: process.env.MYSQL_HOST,
    port: Number(process.env.MYSQL_PORT) || 3306,
    user: process.env.MYSQL_USER,
    password: process.env.MYSQL_PASSWORD,
    database,
    waitForConnections: true,
    connectionLimit: 10,
    connectTimeout: 20000,
    enableKeepAlive: true,
    keepAliveInitialDelay: 10000,
    // O MySQL derruba conexão parada (ECONNRESET): fecha as ociosas antes de serem reaproveitadas
    maxIdle: 0,
    idleTimeout: 20000,
    dateStrings: true,
  });
  // O sistema opera no horário de Brasília: NOW() e CURDATE() saem em UTC-3, qualquer que seja o fuso do servidor MySQL
  p.pool.on('connection', (conn) => {
    conn.query("SET time_zone = '-03:00'");
  });
  return p;
});
