import { isIP } from "node:net";
import { createHash } from "node:crypto";
import type { RequestHandler } from "express";
import { z } from "zod";
import type { Env } from "../../../packages/shared/src/env.js";
import { session } from "./auth.js";

const limits = { webhooks: 600, auth: 30, dashboard: 240 };
export type Counter = (key: string) => Promise<[number, number]>;
const increment = `
local n = redis.call('INCR', KEYS[1])
if n == 1 then redis.call('EXPIRE', KEYS[1], 60) end
return {n, redis.call('TTL', KEYS[1])}`;
const result = z.tuple([
  z.number().int().positive(),
  z.number().int().nonnegative(),
]);
export function redisCounter(redis: {
  eval(script: string, numKeys: number, key: string): Promise<unknown>;
}): Counter {
  return async (key) => result.parse(await redis.eval(increment, 1, key));
}

function normalize(ip: string) {
  const v4 = ip.replace(/^::ffff:/i, "");
  return isIP(v4) === 4 ? v4 : ip;
}
export function clientIp(
  peer: string,
  forwarded: string | undefined,
  env: Pick<Env, "TRUST_PROXY_HOPS" | "TRUSTED_PROXY_IPS">,
) {
  const socket = normalize(peer);
  if (!env.TRUST_PROXY_HOPS || !forwarded) return socket;
  const chain = forwarded.split(",").map((ip) => normalize(ip.trim()));
  if (chain.length !== env.TRUST_PROXY_HOPS || chain.some((ip) => !isIP(ip)))
    return socket;
  // Require a sanitizing ingress and every intervening proxy to be allowlisted.
  return [socket, ...chain.slice(1)].every((ip) =>
    env.TRUSTED_PROXY_IPS.includes(ip),
  )
    ? chain[0]!
    : socket;
}
export function limit(
  env: Env,
  count: Counter,
  group: keyof typeof limits,
): RequestHandler {
  return async (req, res, next) => {
    const user = group === "dashboard" && session(req)?.id;
    const identity = user
      ? "user:" + user
      : "ip:" +
        clientIp(
          req.socket.remoteAddress ?? "unknown",
          req.get("x-forwarded-for"),
          env,
        );
    const key =
      "rp:limit:" +
      group +
      ":" +
      createHash("sha256").update(identity).digest("hex");
    try {
      const [n, ttl] = await count(key);
      const max = limits[group],
        reset = Math.max(1, ttl);
      res.set(
        "RateLimit",
        `limit=${max}, remaining=${Math.max(0, max - n)}, reset=${reset}`,
      );
      if (n > max) {
        res
          .set("Retry-After", String(reset))
          .status(429)
          .json({ error: "Too many requests" });
        return;
      }
    } catch {
      res
        .set("Retry-After", "5")
        .status(503)
        .json({ error: "Rate limiter unavailable" });
      return;
    }
    next();
  };
}
