// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import rateLimit from 'express-rate-limit';
import type { Request, Response, NextFunction } from 'express';
export const rateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 600,
  message: 'Too many requests from this IP, please try again later.',
  standardHeaders: true,
  legacyHeaders: false,
  validate: { trustProxy: true },
  skip: (req) => isAuthCheck(req),
});
/** The session check the apps poll. This limiter is mounted on the whole app,
 *  where the path is /api/auth/check (the old '/auth/check' never matched). */
export function isAuthCheck(req: Pick<Request, 'path'>): boolean {
  return req.path === '/api/auth/check' || req.path === '/auth/check';
}
/** Wrong passwords: 5 per 15 minutes per address. Right ones don't count. */
export const loginRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  message: 'Too many login attempts, please try again later.',
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  validate: { trustProxy: true },
});
export function securityHeaders(req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  // geolocation=(self): Weather and Portals ask for her position (Portals only while the app is open);
  // an empty list refused them before Chrome could ever prompt.
  res.setHeader('Permissions-Policy', 'geolocation=(self), microphone=(self), camera=()');
  next();
}
