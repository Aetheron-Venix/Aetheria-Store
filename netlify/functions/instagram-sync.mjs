import { runInstagramSync } from "../lib/instagram.mjs";

// Runs by itself every hour. It looks at the latest posts only; the "Import" button
// in the owner page reads further back.
export default async () => {
  const result = await runInstagramSync({ pages: 1 });
  console.log("Instagram sync:", JSON.stringify(result));
  return new Response(JSON.stringify({ ok: result.ok }), { headers: { "content-type": "application/json" } });
};

export const config = { schedule: "@hourly" };
