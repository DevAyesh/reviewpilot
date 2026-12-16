import type { RequestHandler } from "express";

export function requireWebOrigin(webUrl: string): RequestHandler {
  const origin = new URL(webUrl).origin;
  return (req, res, next) => {
    if (req.get("origin") !== origin) {
      res.sendStatus(403);
      return;
    }
    next();
  };
}
