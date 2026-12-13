import { config } from "dotenv";
import { z } from "zod";

config();

const schema = z.object({
  NODE_ENV: z.enum(["production", "development"]).default("development"),
  PORT: z.coerce.number().int().positive().default(8080),
  KITE_URL: z.url().default("https://testnet.usekite.tech"),
  KITE_API_KEY_ID: z.uuidv4(),
  KITE_PRIVATE_KEY: z.string(),
});

export default schema.parse(process.env);
