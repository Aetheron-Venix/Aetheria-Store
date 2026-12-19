import { getBinary } from "../lib/store.mjs";

export default async (req, context) => {
  const id = context?.params?.id || "";
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(id)) return new Response("Not found", { status: 404 });
  const file = await getBinary("images", id);
  if (!file) return new Response("Not found", { status: 404 });
  const type = /^image\/(jpeg|png|webp|gif|avif)$/.test(file.contentType) ? file.contentType : "application/octet-stream";
  return new Response(file.data, {
    status: 200,
    headers: {
      "content-type": type,
      "cache-control": "public, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
    },
  });
};

export const config = { path: "/img/:id" };
