import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scryptAsync = promisify<string, string, number, Buffer>(scrypt);
const keyLength = 64;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const key = await scryptAsync(password, salt, keyLength);
  return `${salt}:${key.toString("hex")}`;
}

export async function verifyPassword(password: string, passwordHash?: string): Promise<boolean> {
  const [salt = "", hash = ""] = passwordHash?.split(":") ?? [];
  const storedKey = Buffer.from(hash, "hex");
  const key = await scryptAsync(password, salt || "sed-mini-no-user", keyLength);
  const matched = timingSafeEqual(key, storedKey.length === keyLength ? storedKey : Buffer.alloc(keyLength));
  return storedKey.length === keyLength && matched;
}
