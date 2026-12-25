import 'dotenv/config';
import { startServer } from './server';

void startServer({
  createDevServer: async (config) => (await import('vite')).createServer(config),
});
