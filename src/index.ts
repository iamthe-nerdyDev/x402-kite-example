import { serve } from "@hono/node-server";
import { app } from "./app.js";
import config from "./config.js";

const server = serve(
  {
    fetch: app.fetch,
    port: config.PORT,
  },
  (info) => console.log(`Server listening on :${info.port}`),
);

for (const sig of ["SIGTERM", "SIGINT"] as const) {
  process.on(sig, () => {
    console.log(`${sig} received, shutting down`);
    server.close(() => process.exit(0));
    process.exit(1);
  });
}
