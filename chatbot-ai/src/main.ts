import { loadConfig } from './config.js';
import { buildServer } from './server.js';

// Local dev: read ./.env if present. Real env vars win; in Docker there is no file.
try {
  process.loadEnvFile();
} catch {
  /* no .env file */
}

const config = loadConfig();
const app = buildServer(config);

const shutdown = async (signal: string) => {
  app.log.info({ signal }, 'shutting down');
  await app.close();
  process.exit(0);
};
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

await app.listen({ port: config.PORT, host: '0.0.0.0' });
app.log.info({ provider: config.AI_PROVIDER }, 'AI service ready');
