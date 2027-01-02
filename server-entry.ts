import 'dotenv/config';
import { startServer } from './server';

startServer({
  createDevServer: async (config) => (await import('vite')).createServer(config),
}).catch((error) => {
  console.error(error instanceof Error ? error.message : 'Server failed to start.');
  process.exit(1);
});
