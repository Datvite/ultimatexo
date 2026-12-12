import './src/server/polyfillAls';
import http from 'http';
import next from 'next';
import { Server as SocketIOServer } from 'socket.io';
import { getDb } from './src/server/db';
import { registerLiveGamesHandlers } from './src/server/realtime/liveGames';
import { registerPuzzleBattleHandlers } from './src/server/realtime/puzzleBattle';

const isProd = process.argv.includes('--prod') || process.env.NODE_ENV === 'production';
const dev = !isProd;
const hostname = process.env.HOSTNAME || 'localhost';
const port = Number(process.env.PORT || 3000);

async function bootstrap() {
  // Initialize SQLite database & seed puzzles snapshot if empty
  const db = getDb();
  const puzzleCount = db.prepare('SELECT COUNT(*) AS cnt FROM puzzles').get();
  console.log(`[UltimateXO] SQLite ready (${puzzleCount?.cnt ?? 0} verified puzzles loaded)`);

  const app = next({ dev, hostname, port });
  const handle = app.getRequestHandler();

  await app.prepare();

  const httpServer = http.createServer((req, res) => {
    handle(req, res);
  });

  const io = new SocketIOServer(httpServer, {
    path: '/socket.io',
    cors: {
      origin: true,
      credentials: true,
    },
  });

  registerLiveGamesHandlers(io);
  registerPuzzleBattleHandlers(io);

  httpServer.listen(port, () => {
    console.log(`[UltimateXO] Server listening on http://${hostname}:${port} (${dev ? 'dev' : 'prod'})`);
  });
}

bootstrap().catch((err) => {
  console.error('[UltimateXO] Fatal startup error:', err);
  process.exit(1);
});
