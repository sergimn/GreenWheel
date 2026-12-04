// Which commit this copy of the app comes from, for the top bar.

export const REPO_URL = 'https://github.com/sergimn/GreenWheel';
const API_URL = 'https://api.github.com/repos/sergimn/GreenWheel';

const SHA = /^[0-9a-f]{7,40}$/;
// PR previews on raw.githack serve one commit's files: /<owner>/<repo>/<sha>/public/index.html
const GITHACK = /^\/[^/]+\/[^/]+\/([0-9a-f]{40})\//;

/**
 * The commit to show: the one public/version.js names (written from git locally and by the Pages deploy),
 * else the one in a raw.githack preview URL, where that file is not served. null when neither is known.
 * With the number of the PR the commit belongs to, the label names it too, as in 0123456-PR30.
 * @param {string | undefined} written window.GW_VERSION
 * @param {string} href location.href
 * @param {number | null} [pr] see prOfCommit
 * @returns {{ sha: string, short: string, label: string, preview: boolean, url: string } | null}
 */
export function appVersion(written, href, pr = null) {
  let sha = written && SHA.test(written) ? written : null;
  let preview = false;
  if (!sha) {
    try {
      const url = new URL(href);
      if (/(^|\.)githack\.com$/.test(url.hostname)) sha = url.pathname.match(GITHACK)?.[1] ?? null;
    } catch {
      // not a URL
    }
    preview = Boolean(sha);
  }
  if (!sha) return null;
  const short = sha.slice(0, 7);
  return { sha, short, label: pr ? `${short}-PR${pr}` : short, preview, url: `${REPO_URL}/commit/${sha}` };
}

/**
 * GitHub's list of the PRs that contain a commit. Public repository: no token needed.
 * @param {string} sha
 */
export function commitPullsUrl(sha) {
  return `${API_URL}/commits/${sha}/pulls`;
}

/**
 * The PR a preview's commit belongs to, from commitPullsUrl's answer: the one whose head it is, else an
 * open one. A closed PR that only contains the commit (a main commit merged by it) names none.
 * null when there is none or the answer is not a list.
 * @param {unknown} pulls
 * @param {string} sha
 * @returns {number | null}
 */
export function prOfCommit(pulls, sha) {
  if (!Array.isArray(pulls)) return null;
  /** @type {{ number: number, state?: string, head?: { sha?: string } }[]} */
  const prs = pulls.filter((p) => Number.isInteger(p?.number) && p.number > 0);
  const pr = prs.find((p) => p.head?.sha === sha) ?? prs.find((p) => p.state === 'open');
  return pr?.number ?? null;
}
