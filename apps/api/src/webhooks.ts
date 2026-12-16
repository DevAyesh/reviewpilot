import { createHmac, timingSafeEqual } from "node:crypto";
import { Router, raw } from "express";
import { Actions, EventJob } from "../../../packages/shared/src/events.js";
export function signature(secret: string, body: Buffer) {
  return "sha256=" + createHmac("sha256", secret).update(body).digest("hex");
}
export function validSignature(
  secret: string,
  body: Buffer,
  header: string | undefined,
) {
  if (!header || !/^sha256=[0-9a-f]{64}$/.test(header)) return false;
  return timingSafeEqual(
    Buffer.from(signature(secret, body)),
    Buffer.from(header),
  );
}
export function webhooks(
  secret: string,
  enqueue: (event: EventJob) => Promise<unknown>,
) {
  const route = Router();
  route.post(
    "/",
    raw({ type: "application/json", limit: "2mb", inflate: false }),
    async (req, res) => {
      if (
        !Buffer.isBuffer(req.body) ||
        !validSignature(secret, req.body, req.get("x-hub-signature-256"))
      ) {
        res.status(401).json({ error: "Invalid webhook signature" });
        return;
      }
      const event = req.get("x-github-event");
      if (
        !event ||
        ![
          "pull_request",
          "installation",
          "installation_repositories",
          "pull_request_review_comment",
        ].includes(event)
      ) {
        res.status(202).json({ ignored: true });
        return;
      }
      let payload: unknown;
      try {
        payload = JSON.parse(req.body.toString("utf8"));
      } catch {
        res.status(400).json({ error: "Invalid JSON" });
        return;
      }
      const parsed = EventJob.safeParse({
        delivery: req.get("x-github-delivery"),
        event,
        payload,
      });
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid event" });
        return;
      }
      const e = parsed.data;
      if (
        e.event === "pull_request" &&
        (!Actions.has(e.payload.action) ||
          e.payload.pull_request.draft ||
          e.payload.pull_request.user.type === "Bot" ||
          e.payload.pull_request.user.login.endsWith("[bot]"))
      ) {
        res.status(202).json({ ignored: true });
        return;
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          enqueue(e),
          new Promise<never>((_, reject) => {
            timer = setTimeout(
              () => reject(new Error("queue unavailable")),
              800,
            );
          }),
        ]);
        res.status(202).json({ accepted: true });
      } catch {
        res.status(503).json({ error: "Queue unavailable" });
      } finally {
        clearTimeout(timer);
      }
    },
  );
  return route;
}
