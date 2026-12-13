import { z } from "zod";

export const urlToMarkdownQuerySchema = z.object({
  url: z.url("Must be a valid URL"),
});
