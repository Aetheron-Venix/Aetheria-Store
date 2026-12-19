import { publicConfig } from "../lib/config.mjs";
import { json } from "../lib/util.mjs";

export default async () => json(publicConfig(), 200, { "cache-control": "public, max-age=60", "x-robots-tag": "all" });

export const config = { path: "/api/config" };
