import { z } from "zod";
import { CommentEvent, InstallationEvent, PullEvent } from "./types.js";
const delivery = z.string().regex(/^[a-z0-9-]{1,100}$/i);
export const EventJob = z.discriminatedUnion("event", [
  z.object({ delivery, event: z.literal("pull_request"), payload: PullEvent }),
  z.object({
    delivery,
    event: z.literal("installation"),
    payload: InstallationEvent,
  }),
  z.object({
    delivery,
    event: z.literal("installation_repositories"),
    payload: InstallationEvent,
  }),
  z.object({
    delivery,
    event: z.literal("pull_request_review_comment"),
    payload: CommentEvent,
  }),
]);
export type EventJob = z.infer<typeof EventJob>;
export const Actions = new Set([
  "opened",
  "synchronize",
  "reopened",
  "ready_for_review",
]);
