import { Request, Response, NextFunction } from 'express';
import { log } from '../../logger';

export interface AppError extends Error {
  statusCode?: number;
}

export function errorHandler(
  err: AppError,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  const statusCode = err.statusCode || 500;
  const message = err.message || 'Internal server error';

  log('error', message, { statusCode, requestId: _req.header('x-request-id') });

  // In production, server errors never expose their internal message; the
  // real message is only logged above. Client errors (4xx) keep theirs.
  const clientMessage =
    process.env.NODE_ENV === 'production' && statusCode >= 500 ? 'Internal server error' : message;

  res.status(statusCode).json({
    error: clientMessage,
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack }),
  });
}
