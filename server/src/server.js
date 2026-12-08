import http from 'node:http';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { config } from './config.js';
import { connectDatabase } from './db.js';
import { router } from './routes.js';
import { attachWebSocket } from './ws.js';

await connectDatabase();
const app = express();
app.use(helmet());
app.use(cors({ origin(origin, cb) {
  if (!origin || config.corsOrigins.includes(origin)) return cb(null, true);
  return cb(new Error('Origin not allowed'));
}, credentials: true }));
app.use(express.json({ limit: '1mb' }));
app.use('/api', router);
app.use((err, _req, res, _next) => {
  console.error(err); res.status(500).json({ error: 'Internal server error' });
});
const server = http.createServer(app);
attachWebSocket(server);
server.listen(config.port, '0.0.0.0', () => console.log(`MiyoChat listening on ${config.port}`));
