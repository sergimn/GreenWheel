// Which commit this copy of the app comes from, for the top bar.

export const REPO_URL = 'https://github.com/sergimn/GreenWheel';

const SHA = /^[0-9a-f]{7,40}$/;
// PR previews on raw.githack serve one commit's files: /<owner>/<repo>/<sha>/public/index.html
const GITHACK = /^\/[^/]+\/[^/]+\/([0-9a-f]{40})\//;
// The preview link the PR preview workflow posts ends in ?pr=<number>.
const PR = /^[1-9][0-9]{0,5}$/;

/**
 * The commit to show: the one public/version.js names (written from git locally and by the Pages deploy),
 * else the one in a raw.githack preview URL, where that file is not served. null when neither is known.
 * On raw.githack the label also names the PR from the link's ?pr=<number>, as in 0123456-PR30.
 * @param {string | undefined} written window.GW_VERSION
 * @param {string} href location.href
 * @returns {{ sha: string, short: string, label: string, pr: number | null, url: string } | null}
 */
export function appVersion(written, href) {
  let sha = written && SHA.test(written) ? written : null;
  /** @type {number | null} */
  let pr = null;
  try {
    const url = new URL(href);
    if (/(^|\.)githack\.com$/.test(url.hostname)) {
      sha ??= url.pathname.match(GITHACK)?.[1] ?? null;
      const number = url.searchParams.get('pr');
      if (number && PR.test(number)) pr = Number(number);
    }
  } catch {
    // not a URL
  }
  if (!sha) return null;
  const short = sha.slice(0, 7);
  return { sha, short, label: pr ? `${short}-PR${pr}` : short, pr, url: `${REPO_URL}/commit/${sha}` };
}
