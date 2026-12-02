// Which commit this copy of the app comes from, for the top bar.

export const REPO_URL = 'https://github.com/sergimn/GreenWheel';

const SHA = /^[0-9a-f]{7,40}$/;
// PR previews on raw.githack serve one commit's files: /<owner>/<repo>/<sha>/public/index.html
const GITHACK = /^\/[^/]+\/[^/]+\/([0-9a-f]{40})\//;

/**
 * The commit to show: the one public/version.js names (written from git locally and by the Pages deploy),
 * else the one in a raw.githack preview URL, where that file is not served. null when neither is known.
 * @param {string | undefined} written window.GW_VERSION
 * @param {string} href location.href
 * @returns {{ sha: string, short: string, url: string } | null}
 */
export function appVersion(written, href) {
  let sha = written && SHA.test(written) ? written : null;
  if (!sha) {
    try {
      const url = new URL(href);
      if (/(^|\.)githack\.com$/.test(url.hostname)) sha = url.pathname.match(GITHACK)?.[1] ?? null;
    } catch {
      // not a URL
    }
  }
  return sha ? { sha, short: sha.slice(0, 7), url: `${REPO_URL}/commit/${sha}` } : null;
}
