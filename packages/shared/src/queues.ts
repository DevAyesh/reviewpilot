import { Queue, type JobsOptions } from "bullmq";
import { Redis } from "ioredis";
import type { EventJob } from "./events.js";
import type { ReviewJob } from "./types.js";
export const queueNames = {
  events: "reviewpilot-events",
  reviews: "reviewpilot-reviews",
  dead: "reviewpilot-dead",
};
export const retention = 7 * 24 * 3600;
const defaults: JobsOptions = {
  attempts: 5,
  backoff: { type: "review-delay", delay: 2000 },
  removeOnComplete: { age: retention },
  removeOnFail: { age: retention },
};
export function queues(url: string) {
  const connection = new Redis(url, {
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
  });
  const events = new Queue<EventJob>(queueNames.events, {
    connection,
    defaultJobOptions: defaults,
  });
  const reviews = new Queue<ReviewJob>(queueNames.reviews, {
    connection,
    defaultJobOptions: defaults,
  });
  const dead = new Queue(queueNames.dead, {
    connection,
    defaultJobOptions: { removeOnComplete: { age: retention } },
  });
  return {
    events,
    reviews,
    dead,
    connection,
    async close() {
      await Promise.all([events.close(), reviews.close(), dead.close()]);
      connection.disconnect();
    },
  };
}
