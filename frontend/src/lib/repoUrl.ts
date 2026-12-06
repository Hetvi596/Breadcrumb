/**
 * Accepts the ways people paste a repository link (with or without https://, a /tree/<branch> page, a trailing .git)
 * and returns the clone URL the API expects, or null when it is not a repository link.
 */
export function parseRepoUrl(input: string): { url: string; branch: string | null; name: string } | null {
  const m = /^(?:https?:\/\/)?(?:www\.)?(github\.com|gitlab\.com|bitbucket\.org)\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/(?:-\/)?tree\/([\w./-]+?))?\/?(?:[?#].*)?$/i.exec(input.trim());
  if (!m) return null;
  return { url: `https://${m[1].toLowerCase()}/${m[2]}/${m[3]}`, branch: m[4] ?? null, name: m[3] };
}
