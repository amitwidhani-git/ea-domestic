/**
 * Newsletter subscribers.
 *
 * Someone joins in two steps: they ask (status "pending"), then press a button
 * reached from an email we send them (status "subscribed"). Only the second
 * step adds them to the Brevo list. Asking again never changes an existing
 * status, so nobody else can re-subscribe a person who left.
 *
 * Kept apart from the game's `users` collection. Staging shares the live
 * database, so anything that isn't the live site uses its own collection and
 * its own Brevo list, and test sign-ups can never receive a real newsletter.
 */
import { createHash, createHmac, randomBytes } from "node:crypto";
import type { Collection } from "mongodb";
import { addToList, removeFromList, sendEmail } from "./brevo";
import { getDb } from "./data";
import { confirmEmail, welcomeEmail } from "./newsletterEmails";
import { CONSENT_TEXT } from "./subscribeFlag";

export type SubscriberStatus = "pending" | "subscribed" | "unsubscribed" | "bounced";

export interface Subscriber {
  /** The email address, trimmed and lower-cased. */
  _id: string;
  status: SubscriberStatus;
  source: string;
  /** Proof of consent: the wording they ticked, when, and when they confirmed. */
  consentText: string;
  consentAt: Date;
  confirmedAt?: Date;
  /** SHA-256 of the token in the latest confirmation email. */
  confirmHash?: string;
  confirmExpiresAt?: Date;
  confirmSentAt?: Date;
  /** Random value in this person's unsubscribe link. */
  unsubscribeToken?: string;
  unsubscribedAt?: Date;
  unsubscribeSource?: string;
  /** Brevo does not yet match `status`; retried by syncPending(). */
  brevoPending?: boolean;
  /** Never-confirmed requests are deleted at this time (TTL index). */
  purgeAt?: Date;
}

const HOUR = 3_600_000;
const CONFIRM_TTL = 48 * HOUR;
const RESEND_AFTER = 10 * 60_000;
const PURGE_AFTER = 30 * 24 * HOUR;
const MAX_REQUESTS_PER_HOUR = 10;

const EMAIL_RE = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/;

export function cleanEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && EMAIL_RE.test(email) ? email : null;
}

const isLive = () => process.env.VERCEL_ENV === "production";
const suffix = () => (isLive() ? "" : "_staging");
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const isDuplicate = (err: unknown) => (err as { code?: unknown } | null)?.code === 11000;

declare global {
  // eslint-disable-next-line no-var
  var _eaNewsletterIndexes: Promise<unknown> | undefined;
}

async function subscribers(): Promise<Collection<Subscriber>> {
  const d = await getDb();
  const col = d.collection<Subscriber>(`newsletter_subscribers${suffix()}`);
  if (!global._eaNewsletterIndexes) {
    global._eaNewsletterIndexes = Promise.all([
      col.createIndex({ purgeAt: 1 }, { expireAfterSeconds: 0 }),
      col.createIndex({ confirmHash: 1 }, { sparse: true }),
      col.createIndex({ unsubscribeToken: 1 }, { sparse: true }),
      d.collection(`newsletter_attempts${suffix()}`).createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    ]);
    global._eaNewsletterIndexes.catch(() => { global._eaNewsletterIndexes = undefined; });
  }
  await global._eaNewsletterIndexes;
  return col;
}

/** False once an address has made too many requests this hour. Stores a keyed hash, never the IP. */
export async function allowRequest(ip: string, now = new Date()): Promise<boolean> {
  const hour = Math.floor(now.getTime() / HOUR);
  const key = createHmac("sha256", process.env.BREVO_API_KEY ?? "").update(ip).digest("hex").slice(0, 32);
  const d = await getDb();
  const doc = await d.collection<{ _id: string; count: number; expiresAt: Date }>(`newsletter_attempts${suffix()}`)
    .findOneAndUpdate(
      { _id: `${key}:${hour}` },
      { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date((hour + 2) * HOUR) } },
      { upsert: true, returnDocument: "after" },
    );
  return (doc?.count ?? 1) <= MAX_REQUESTS_PER_HOUR;
}

/**
 * Step 1. Emails a confirmation link, unless this person is already subscribed
 * or was sent one in the last few minutes. Callers must not reveal which.
 * Returns false only if the email could not be sent.
 */
export async function requestSubscription(email: string, source: string, siteUrl: string, now = new Date()): Promise<boolean> {
  const col = await subscribers();
  const token = randomBytes(32).toString("hex");

  try {
    // When the address exists but doesn't match the filter, the upsert tries to
    // insert a second copy and hits the unique _id, so the check is atomic.
    await col.updateOne(
      { _id: email, status: { $ne: "subscribed" }, $or: [{ confirmSentAt: { $exists: false } }, { confirmSentAt: { $lte: new Date(now.getTime() - RESEND_AFTER) } }] },
      {
        $set: {
          source, consentText: CONSENT_TEXT, consentAt: now,
          confirmHash: sha256(token), confirmExpiresAt: new Date(now.getTime() + CONFIRM_TTL), confirmSentAt: now,
        },
        $setOnInsert: { status: "pending", purgeAt: new Date(now.getTime() + PURGE_AFTER) },
      },
      { upsert: true },
    );
  } catch (err) {
    if (isDuplicate(err)) return true;
    throw err;
  }

  const sent = await sendEmail(email, confirmEmail(`${siteUrl}/subscribe/confirm?token=${token}`));
  if (!sent) await col.updateOne({ _id: email, confirmHash: sha256(token) }, { $unset: { confirmSentAt: "" } });
  return sent;
}

/** Step 2. Safe to repeat: pressing the button twice is still a success. */
export async function confirmSubscription(token: string, siteUrl: string, now = new Date()): Promise<boolean> {
  if (!/^[0-9a-f]{64}$/.test(token)) return false;
  const col = await subscribers();
  const doc = await col.findOneAndUpdate(
    { confirmHash: sha256(token), confirmExpiresAt: { $gt: now }, status: { $ne: "subscribed" } },
    {
      $set: { status: "subscribed", confirmedAt: now, unsubscribeToken: randomBytes(32).toString("hex"), brevoPending: true },
      $unset: { purgeAt: "", unsubscribedAt: "", unsubscribeSource: "" },
    },
    { returnDocument: "after" },
  );
  if (!doc) return (await col.countDocuments({ confirmHash: sha256(token), status: "subscribed" })) > 0;

  await syncToBrevo(doc._id);
  await sendEmail(doc._id, welcomeEmail(`${siteUrl}/unsubscribe?token=${doc.unsubscribeToken}`));
  return true;
}

/** Unsubscribe link. The token survives, so repeating it is still a success. */
export async function unsubscribeByToken(token: string): Promise<boolean> {
  if (!/^[0-9a-f]{64}$/.test(token)) return false;
  const doc = await (await subscribers()).findOne({ unsubscribeToken: token });
  if (!doc) return false;
  await markInactive(doc._id, "unsubscribed", "link");
  return true;
}

/** Stops emails to an address. Also cancels any confirmation link still in their inbox. */
export async function markInactive(email: string, status: "unsubscribed" | "bounced", source: string, now = new Date()): Promise<void> {
  const col = await subscribers();
  const res = await col.updateOne(
    { _id: email, status: { $in: ["subscribed", "pending"] } },
    {
      $set: { status, unsubscribedAt: now, unsubscribeSource: source, brevoPending: true },
      $unset: { confirmHash: "", confirmExpiresAt: "", purgeAt: "" },
    },
  );
  if (res.modifiedCount > 0) await syncToBrevo(email);
}

/** Makes the Brevo list match our record. Left pending, and retried later, if Brevo fails. */
async function syncToBrevo(email: string): Promise<void> {
  const col = await subscribers();
  const doc = await col.findOne({ _id: email });
  if (!doc) return;
  const ok = doc.status === "subscribed" ? await addToList(email) : await removeFromList(email);
  // Matching on status keeps the flag if it changed while we were talking to Brevo.
  if (ok) await col.updateOne({ _id: email, status: doc.status }, { $unset: { brevoPending: "" } });
}

/**
 * Retries a few earlier Brevo failures. Runs after each newsletter request.
 * A future sending job must also check that no unsubscribe is still pending.
 */
export async function syncPending(): Promise<void> {
  try {
    const col = await subscribers();
    const docs = await col.find({ brevoPending: true }).limit(5).toArray();
    for (const doc of docs) await syncToBrevo(doc._id);
  } catch (err) {
    console.error("Newsletter sync retry failed:", err);
  }
}
