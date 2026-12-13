import { NodeHtmlMarkdown } from "node-html-markdown";
import { Http, HttpError } from "../lib/http";
import { type Encoding } from "bun";
import { type Context } from "hono";
import * as cheerio from "cheerio";

const converter = new NodeHtmlMarkdown({
  useInlineLinks: true,
  maxConsecutiveNewlines: 2,
});

function htmlToMarkdown(html: string, baseUrl: string) {
  const $ = cheerio.load(html);
  const title = $("title").first().text().replace(/\s+/g, " ").trim();

  $("script,style,noscript,svg,iframe,canvas,template,object,embed").remove();

  const absolutize = (selector: string, attr: string) => {
    return $(selector).each((_, el) => {
      const v = $(el).attr(attr);
      if (!v) {
        return;
      }

      try {
        $(el).attr(attr, new URL(v, baseUrl).href);
      } catch {
        // leave as is
      }
    });
  };

  absolutize("a[href]", "href");
  absolutize("img[src]", "src");

  const body = $("body").html() ?? $.root().html() ?? "";

  return {
    title,
    markdown: converter.translate(body).trim(),
  };
}

function decode(bytes: Uint8Array, contentType: string) {
  const label = /charset=["']?([^;"'\s]+)/i.exec(contentType)?.[1] ?? "utf-8";

  try {
    return new TextDecoder(label as unknown as Encoding).decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

export const urlToMarkdown = async (ctx: Context) => {
  const url = Http.assertFetchableUrl(ctx.req.query("url")!);

  let { bytes, contentType, finalUrl } = await Http.fetchBytes(url, {
    maxBytes: 5 * 1024 * 1024,
    timeoutMs: 20000,
    accept:
      "text/html,application/xhtml+xml,text/markdown,text/plain;q=0.9,*/*;q=0.5",
  });

  contentType = contentType.toLowerCase();
  const text = decode(bytes, contentType);

  let markdown: string;

  if (
    contentType.startsWith("text/markdown") ||
    contentType.startsWith("text/plain")
  ) {
    markdown = text.trim();
  } else if (
    contentType.includes("html") ||
    (contentType === "" && text.trimStart().startsWith("<"))
  ) {
    ({ markdown } = htmlToMarkdown(text, finalUrl));
  } else {
    throw new HttpError(
      415,
      "UnsupportedContentType",
      `Cannot convert content of type "${contentType || "unknown"}"`,
    );
  }

  return ctx.body(markdown, 200, {
    "content-type": "text/markdown; charset=utf-8",
    "x-source-url": finalUrl,
  });
};
