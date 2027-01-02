const KNOWN_HOSTS = ["www.edgeanalysts.com", "staging.edgeanalysts.com"];

/** Base URL for links we email. Only known hosts are trusted, so a forged Host header can't redirect them. */
export function siteUrl(host: string | null): string {
  if (host && KNOWN_HOSTS.includes(host)) return `https://${host}`;
  if (host && process.env.NODE_ENV !== "production" && /^localhost(:\d+)?$/.test(host)) return `http://${host}`;
  return "https://www.edgeanalysts.com";
}
