import { json } from "./_cloud.js";
export function GET(): Response {
  const key = process.env.VAPID_PUBLIC_KEY ?? "";
  return json({ configured: Boolean(key), publicKey: key });
}
