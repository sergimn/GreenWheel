// Which commit this copy of the app comes from, for the top bar.

// This repository. A preview names its own, so a fork's previews link to and ask about the fork.
export const REPO = 'sergimn/GreenWheel';
export const REPO_URL = `https://github.com/${REPO}`;

const SHA = /^[0-9a-f]{7,40}$/;
// PR previews on raw.githack serve one commit's files: /<owner>/<repo>/<sha>/public/index.html
const GITHACK = /^\/([\w.-]+\/[\w.-]+)\/([0-9a-f]{40})\//;

/**
 * The commit to show: the one public/version.js names (written from git locally and by the Pages deploy),
 * else the one in a raw.githack preview URL, where that file is not served. null when neither is known.
 * With the number of the PR the commit belongs to, the label names it too, as in 0123456-PR30.
 * @param {string | undefined} written window.GW_VERSION
 * @param {string} href location.href
 * @param {number | null} [pr] see prOfCommit
 * On a preview, repo is the owner/name in its URL, so a fork's previews name the fork.
 * @returns {{ sha: string, short: string, label: string, preview: boolean, repo: string, url: string } | null}
 */
export function appVersion(written, href, pr = null) {
  let sha = written && SHA.test(written) ? written : null;
  let repo = REPO;
  let preview = false;
  if (!sha) {
    try {
      const url = new URL(href);
      const m = /(^|\.)githack\.com$/.test(url.hostname) ? url.pathname.match(GITHACK) : null;
      if (m) [, repo, sha] = m;
    } catch {
      // not a URL
    }
    preview = Boolean(sha);
  }
  if (!sha) return null;
  const short = sha.slice(0, 7);
  const label = pr ? `${short}-PR${pr}` : short;
  return { sha, short, label, preview, repo, url: `https://github.com/${repo}/commit/${sha}` };
}

/**
 * GitHub's list of the PRs that contain a commit. Public repository: no token needed.
 * @param {string} repo owner/name, as appVersion gives it
 * @param {string} sha
 */
export function commitPullsUrl(repo, sha) {
  return `https://api.github.com/repos/${repo}/commits/${sha}/pulls`;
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
