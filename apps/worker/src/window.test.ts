import { describe, expect, it, vi } from "vitest";
import { DelayedError } from "bullmq";
import { reviewWindow } from "./window.js";

describe("review processing windows", () => {
  it("continues productive reviews after more than five windows", async () => {
    const job = {
      progress: 6,
      updateProgress: vi.fn(),
      moveToDelayed: vi.fn(),
    };
    const now = vi
      .spyOn(Date, "now")
      .mockReturnValueOnce(0)
      .mockReturnValue(110000);
    try {
      await expect(
        reviewWindow(job, "lock", 120000, async (signal, progress) => {
          progress();
          signal.throwIfAborted();
        }),
      ).rejects.toBeInstanceOf(DelayedError);
      expect(job.updateProgress).toHaveBeenCalledWith(7);
      expect(job.moveToDelayed).toHaveBeenCalledWith(111000, "lock");
    } finally {
      now.mockRestore();
    }
  });
  it.each([0, 32])(
    "leaves stalled or exhausted windows to normal retries (%i)",
    async (count) => {
      const job = {
        progress: count,
        updateProgress: vi.fn(),
        moveToDelayed: vi.fn(),
      };
      await expect(
        reviewWindow(job, "lock", 1, async (signal, progress) => {
          if (count) progress();
          await new Promise((resolve) => setTimeout(resolve, 10));
          signal.throwIfAborted();
        }),
      ).rejects.toMatchObject({ name: "TimeoutError" });
      expect(job.moveToDelayed).not.toHaveBeenCalled();
    },
  );
});
