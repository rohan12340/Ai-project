// Loads secrets once per Lambda cold start from AWS Secrets Manager (APP_SECRET_ID).
// Locally, values come from .env.local via vite.config.js instead.
import { SecretsManagerClient, GetSecretValueCommand } from "@aws-sdk/client-secrets-manager";
import { randomBytes } from "node:crypto";

let loaded = null;

export function loadConfig() {
  loaded ??= (async () => {
    const id = process.env.APP_SECRET_ID;
    if (id) {
      const out = await new SecretsManagerClient({}).send(new GetSecretValueCommand({ SecretId: id }));
      const values = JSON.parse(out.SecretString || "{}");
      for (const [key, value] of Object.entries(values)) {
        if (value !== "" && value != null) process.env[key] = String(value);
      }
    }
    if (!process.env.SESSION_SECRET) {
      if (isProd()) throw new Error("SESSION_SECRET is not configured.");
      process.env.SESSION_SECRET = randomBytes(32).toString("hex"); // dev only: sessions reset on restart
    }
  })().catch((e) => { loaded = null; throw e; });
  return loaded;
}

export const isProd = () => process.env.NODE_ENV === "production";
