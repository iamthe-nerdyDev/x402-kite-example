import { accepts, x402ResourceServer } from "@kite-01/x402";
import { declareDiscoveryExtension } from "@x402/extensions/bazaar";
import { paymentMiddleware } from "@x402/hono";
import { createPaywall } from "@kite-01/paywall";
import { urlToMarkdown } from "./routes/url-to-markdown.js";
import { zValidator } from "@hono/zod-validator";
import { HttpError } from "./lib/http.js";
import { ZodError } from "zod";
import { Hono } from "hono";
import { z } from "zod";
import config from "./config.js";

// schemas
const urlToMarkdownQuerySchema = z.object({
  url: z.url("Must be a valid URL"),
});

const app = new Hono();

app.get("/", (ctx) => ctx.body("WAGMI!"));
app.onError((err, ctx) => {
  if (err instanceof ZodError) {
    return ctx.json(
      {
        error: {
          code: "ValidationError",
          message: err.message,
          details: err.issues,
        },
      },
      422,
    );
  }

  if (err instanceof HttpError) {
    return ctx.json(
      {
        error: {
          code: err.code,
          message: err.message,
          details: err.details,
        },
      },
      err.status,
    );
  }

  console.error("unhandled error", err);

  return ctx.json(
    {
      error: {
        code: "InternalError",
        message: "Internal server error",
      },
    },
    500,
  );
});

app.notFound((ctx) => {
  return ctx.json(
    {
      error: {
        code: "NotFound",
        message: "Path not found",
      },
    },
    404,
  );
});

app.get("/health", (ctx) => ctx.json({ ok: true }));

const server = await x402ResourceServer({
  baseUrl: config.KITE_URL,
  auth: {
    apiKeyId: config.KITE_API_KEY_ID,
    privateKey: config.KITE_PRIVATE_KEY,
  },
});

const paywall = createPaywall().build();

// validators
app.get("/url-to-markdown", zValidator("query", urlToMarkdownQuerySchema));

app.use(
  paymentMiddleware(
    {
      "GET /url-to-markdown": {
        accepts: accepts(server, { price: 0.01, currency: "USD" }),
        serviceName: "URL to Markdown Converter",
        tags: ["web-scraping", "markdown", "extraction", "nerdydev"],
        description: "Fetches and converts webpage content into clean markdown",
        mimeType: "text/markdown",
        extensions: {
          ...declareDiscoveryExtension({
            input: {
              url: "https://example.com",
            },
            inputSchema: {
              properties: {
                url: {
                  type: "string",
                  description:
                    "The target URL to fetch and convert to markdown",
                },
              },
              required: ["url"],
            },
          }),
        },
      },
    },
    server,
    undefined,
    paywall,
  ),
);

// implementation
app.get("/url-to-markdown", urlToMarkdown);

export default app;
