import "dotenv/config";
import {db} from "../../../packages/shared/src/db.js";
import {loadEnv} from "../../../packages/shared/src/env.js";
import {http} from "./http.js";
const env=loadEnv();
const app=http(env,()=>db.$queryRaw`SELECT 1`);
app.listen(env.PORT,()=>console.log("ReviewPilot API listening"));
