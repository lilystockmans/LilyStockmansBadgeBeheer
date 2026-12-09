// Defines the custom HttpError class, positive-integer ID parser, 404 fallback, and global Express error handler.
export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Parse and validate positive integer route/query IDs consistently.
export function parsePositiveInt(value, fieldName = 'id') {
  const num = Number(value);
  if (!Number.isInteger(num) || num <= 0) {
    throw new HttpError(400, `${fieldName} moet een geldig positief geheel getal zijn`);
  }
  return num;
}

export function notFoundHandler(req, res) {
  res.status(404).json({ error: `Route niet gevonden: ${req.method} ${req.originalUrl}` });
}

// Global error middleware must keep 4 parameters so Express 5 recognizes it as an error handler.
export function errorHandler(err, req, res, next) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message });
  }

  // Catch invalid JSON payloads from express.json().
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({ error: 'Ongeldige JSON in request body' });
  }

  // Translate common MySQL constraint errors into meaningful HTTP status codes.
  if (err && err.code === 'ER_DUP_ENTRY') {
    return res.status(409).json({ error: 'Waarde bestaat al en moet uniek zijn' });
  }

  if (err && (err.code === 'ER_NO_REFERENCED_ROW_2' || err.code === 'ER_NO_REFERENCED_ROW')) {
    return res.status(400).json({ error: 'Verwezen record bestaat niet' });
  }

  if (err && (err.code === 'ER_ROW_IS_REFERENCED_2' || err.code === 'ER_ROW_IS_REFERENCED')) {
    return res.status(409).json({ error: 'Record kan niet verwijderd worden omdat andere gegevens ernaar verwijzen' });
  }

  console.error(err);
  return res.status(500).json({ error: 'Er liep iets mis op de server' });
}
