/** The few Brevo API calls the newsletter needs. Each returns false on failure and never throws. */
export interface EmailContent { subject: string; html: string; text: string }

const isLive = () => process.env.VERCEL_ENV === "production";

/** Outside the live site only BREVO_STAGING_LIST_ID is used, so tests never touch the real list. */
function listId(): number | null {
  const id = Number(isLive() ? process.env.BREVO_LIST_ID : process.env.BREVO_STAGING_LIST_ID);
  return Number.isInteger(id) && id > 0 ? id : null;
}

/** Sign-up needs a key, and on the live site a list to add people to. */
export function brevoReady(): boolean {
  return Boolean(process.env.BREVO_API_KEY) && (!isLive() || listId() !== null);
}

async function call(method: string, path: string, body: unknown, okStatuses: number[] = []): Promise<boolean> {
  const key = process.env.BREVO_API_KEY;
  if (!key) return false;
  try {
    const res = await fetch(`https://api.brevo.com/v3${path}`, {
      method,
      headers: { "Content-Type": "application/json", "api-key": key },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok || okStatuses.includes(res.status)) return true;
    // Brevo's error code only: its messages can repeat the email address.
    const code = await res.json().then((d: { code?: unknown }) => d?.code, () => undefined);
    console.error(`Brevo ${method} failed:`, res.status, code ?? "");
    return false;
  } catch (err) {
    console.error(`Brevo ${method} error:`, err instanceof Error ? err.name : "unknown");
    return false;
  }
}

export function sendEmail(to: string, { subject, html, text }: EmailContent): Promise<boolean> {
  return call("POST", "/smtp/email", {
    sender: { name: "Edge Analysts", email: process.env.BREVO_SENDER_EMAIL || "contactus@edgeanalysts.com" },
    to: [{ email: to }],
    subject, htmlContent: html, textContent: text,
  });
}

/** Also lifts Brevo's block on someone who unsubscribed before and has now confirmed again. */
export async function addToList(email: string): Promise<boolean> {
  const id = listId();
  if (id === null) return !isLive();
  return call("POST", "/contacts", { email, listIds: [id], updateEnabled: true, emailBlacklisted: false });
}

export async function removeFromList(email: string): Promise<boolean> {
  const id = listId();
  if (id === null) return !isLive();
  // 404: Brevo has never heard of them, which is the result we want.
  return call("PUT", `/contacts/${encodeURIComponent(email)}`, { unlinkListIds: [id] }, [404]);
}
