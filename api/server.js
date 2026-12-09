// Configures and starts the Express API server with CORS, JSON parsing, route modules, and error handlers.
import express from 'express';
import cors from 'cors';
import authRouter from './routes/auth.js';
import profileRouter from './routes/profile.js';
import companiesRouter from './routes/companies.js';
import locationsRouter from './routes/locations.js';
import usersRouter from './routes/users.js';
import badgeownersRouter from './routes/badgeowners.js';
import scannerRouter from './routes/scanner.js';
import accessLogsRouter from './routes/accessLogs.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';

const app = express();

// Strict middleware order: 1) CORS, 2) JSON parser, 3) routes, 4) 404, 5) global error handler.
app.use(cors({ origin: process.env.CORS_ORIGIN || 'http://localhost:4200' }));
app.use(express.json());

// Public health check for monitoring and startup probes.
app.get('/health', (req, res) => {
  res.json({ ok: true });
});

// Register domain route modules.
app.use(authRouter);
app.use(profileRouter);
app.use(companiesRouter);
app.use(locationsRouter);
app.use(usersRouter);
app.use(badgeownersRouter);
app.use(scannerRouter);
app.use(accessLogsRouter);

app.use(notFoundHandler);
app.use(errorHandler);

const port = Number(process.env.PORT) || 3000;
app.listen(port, () => {
  console.log(`DC BadgeBeheer API draait op http://localhost:${port}`);
});

export default app;
