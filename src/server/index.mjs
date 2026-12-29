import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createDatabase } from './db.mjs';
import { createRouter, APP_NAME, APP_VERSION } from './router.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const DEFAULT_HOST = '127.0.0.1';
export const DEFAULT_PORT = 8793;

export function createAppServer({
  dbPath = process.env.ACTIONSDIET_DB_PATH,
  host = process.env.HOST || DEFAULT_HOST,
  port = process.env.PORT !== undefined && process.env.PORT !== '' ? Number(process.env.PORT) : DEFAULT_PORT,
  webDir = path.resolve(__dirname, '../web'),
  samplesDir = path.resolve(__dirname, '../../samples'),
  exportDir = path.resolve(__dirname, '../../exports'),
  fetchImpl = globalThis.fetch,
} = {}) {
  const db = createDatabase(dbPath);
  const handleRequest = createRouter({
    db,
    webDir,
    samplesDir,
    exportDir,
    fetchImpl,
  });

  const server = http.createServer(handleRequest);

  server.on('close', () => {
    db.close();
  });

  const start = () =>
    new Promise((resolve, reject) => {
      const onError = (err) => {
        server.off('listening', onListening);
        reject(err);
      };
      const onListening = () => {
        server.off('error', onError);
        const addr = server.address();
        const boundPort = typeof addr === 'object' && addr ? addr.port : port;
        const boundHost = typeof addr === 'object' && addr && addr.address ? addr.address : host;
        resolve({
          server,
          db,
          host: boundHost,
          port: boundPort,
          url: `http://${boundHost}:${boundPort}`,
        });
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(port, host);
    });

  const stop = () =>
    new Promise((resolve) => {
      if (!server.listening) {
        db.close();
        resolve();
        return;
      }
      server.close(() => {
        db.close();
        resolve();
      });
    });

  // Expose convenient properties directly on the http.Server so both
  // `const server = createAppServer()` and `const { server, db, start, stop } = createAppServer()` work seamlessly.
  server.server = server;
  server.db = db;
  server.start = start;
  server.stop = stop;
  server.config = {
    host,
    port,
    dbPath: db.dbPath,
    webDir: path.resolve(webDir),
    samplesDir: path.resolve(samplesDir),
    exportDir: path.resolve(exportDir),
  };

  return server;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  const app = createAppServer();
  app
    .start()
    .then(({ url }) => {
      console.log(`${APP_NAME} v${APP_VERSION} running at ${url}`);
      console.log(`SQLite DB: ${app.db.dbPath}`);
    })
    .catch((err) => {
      console.error(`Failed to start ${APP_NAME}:`, err?.message || err);
      process.exitCode = 1;
    });

  let shuttingDown = false;
  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    app.stop().finally(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

export default createAppServer;
