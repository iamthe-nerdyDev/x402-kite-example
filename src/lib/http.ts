import { BlockedHostError, isPrivateAddress, userUrlAgent } from "./ssrf.js";
import { type ContentfulStatusCode } from "hono/utils/http-status";
import { fetch } from "undici";
import config from "../config.js";
import net from "node:net";

export class HttpError extends Error {
  constructor(
    public status: ContentfulStatusCode,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export class Http {
  static assertFetchableUrl(raw: string) {
    let url: URL;

    try {
      url = new URL(raw);
    } catch {
      throw new HttpError(
        400,
        "InvalidUrl",
        "The url parameter is not a valid URL",
      );
    }

    if (url.protocol !== "http:" && url.protocol !== "https:") {
      throw new HttpError(400, "InvalidUrl", "Only http(s) URLs are supported");
    }

    if (url.username || url.password) {
      throw new HttpError(
        400,
        "InvalidUrl",
        "URLs with embedded credentials are not allowed",
      );
    }

    if (config.NODE_ENV !== "development") {
      const h = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
      const blockedName =
        h === "localhost" ||
        h.endsWith(".localhost") ||
        h.endsWith(".local") ||
        h.endsWith(".internal");

      const swarmName =
        h.startsWith("srv-captain--") ||
        (!h.includes(".") && net.isIP(h) === 0);

      if (
        blockedName ||
        swarmName ||
        (net.isIP(h) !== 0 && isPrivateAddress(h))
      ) {
        throw new HttpError(400, "BlockedHost", "That host is not allowed");
      }
    }

    return url;
  }

  static async fetchBytes(
    url: URL,
    opts: {
      maxBytes: number;
      timeoutMs: number;
      accept?: string;
    },
  ) {
    try {
      const res = await fetch(url, {
        dispatcher: userUrlAgent(),
        redirect: "follow",
        signal: AbortSignal.timeout(opts.timeoutMs),
        headers: {
          "user-agent": "Mozilla/5.0 (compatible; Bot/1.0)",
          accept: opts.accept ?? "*/*",
        },
      });

      const finalUrl = res.url || url.href;

      if (!res.ok) {
        await res.body?.cancel();
        throw new HttpError(
          502,
          "UpstreamStatus",
          `The URL responded with HTTP ${res.status}`,
          { status: res.status },
        );
      }

      const declared = Number(res.headers.get("content-length") ?? 0);
      if (declared > opts.maxBytes) {
        await res.body?.cancel();
        throw new HttpError(
          413,
          "TooLarge",
          `The file is larger than the ${opts.maxBytes} byte limit`,
        );
      }

      let total = 0;
      const chunks: Uint8Array[] = [];

      if (res.body) {
        for await (const chunk of res.body) {
          total += chunk.byteLength;
          if (total > opts.maxBytes) {
            throw new HttpError(
              413,
              "TooLarge",
              `The file is larger than the ${opts.maxBytes} byte limit`,
            );
          }

          chunks.push(chunk);
        }
      }

      return {
        bytes: Buffer.concat(chunks),
        contentType: res.headers.get("content-type") ?? "",
        finalUrl,
      };
    } catch (e) {
      if (e instanceof HttpError) {
        throw e;
      }

      const cause = (e as { cause?: unknown })?.cause;
      if (cause instanceof BlockedHostError || e instanceof BlockedHostError) {
        throw new HttpError(400, "BlockedHost", "That host is not allowed");
      }

      if (
        e instanceof Error &&
        (e.name === "TimeoutError" || e.name === "AbortError")
      ) {
        throw new HttpError(504, "FetchTimeout", "Timed out fetching the URL");
      }

      const detail =
        cause instanceof Error
          ? cause.message
          : e instanceof Error
            ? e.message
            : String(e);

      throw new HttpError(
        502,
        "FetchFailed",
        `Could not fetch the URL: ${detail}`,
      );
    }
  }
}
