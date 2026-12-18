import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const derive = promisify(scrypt);
export const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
export const secret = (prefix: string) =>
  prefix + "_" + randomBytes(32).toString("base64url");

export async function passwordHash(value: string) {
  const salt = randomBytes(16).toString("hex");
  const key = (await derive(value, salt, 64)) as Buffer;
  return salt + ":" + key.toString("hex");
}

export async function passwordMatches(value: string, stored?: string) {
  const [salt, hex] = (stored ?? "0:").split(":");
  const candidate = (await derive(value, salt, 64)) as Buffer;
  const expected = Buffer.from(hex, "hex");
  return (
    expected.length === candidate.length && timingSafeEqual(candidate, expected)
  );
}

export function minutes(name: string, fallback: number) {
  const n = Number(process.env[name] ?? fallback);
  if (!Number.isSafeInteger(n) || n < 1 || n > 525600)
    throw new Error("Konfigurasi interval tidak valid.");
  return n;
}
