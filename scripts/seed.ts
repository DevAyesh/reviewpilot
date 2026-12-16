import "dotenv/config";
import { db } from "../packages/shared/src/db.js";
try {
  if (
    process.env.GITHUB_MODE !== "mock" ||
    process.env.NODE_ENV === "production"
  )
    throw new Error("Seed only runs with local mock GitHub");
  await db.installation.upsert({
    where: { id: "101" },
    create: { id: "101", account: "demo" },
    update: {},
  });
  await db.repository.upsert({
    where: { id: "102" },
    create: {
      id: "102",
      fullName: "demo/reviewpilot-example",
      installationId: "101",
    },
    update: {},
  });
} finally {
  await db.$disconnect();
}
