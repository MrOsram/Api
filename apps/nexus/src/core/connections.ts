// Connection records & the honest service catalog.
//
// A "connection" is a verified external account (GitHub today). The credential
// lives in `secrets` (vault-aware); the record below is the public half: who the
// account is, what kind of token it is, what it was proven able to do, and when
// it was last verified. Records are per project, so two projects can use two
// different GitHub accounts without leaking into each other.
import type { Connection, ConnectionService } from "./types";

export const connId = (service: ConnectionService, projectId: string) => `${service}:${projectId}` as const;

/** The credential name inside `secrets` for a service in a project. */
export const secretName = (service: ConnectionService, projectId: string) =>
  service === "github" && !projectId ? "github" : `provider:${service}:${projectId}`;

export type ServiceState = "supported" | "needs-relay";
export interface ServiceInfo {
  id: ConnectionService;
  name: string;
  /** What the connection would let agents do, in one line. */
  gives: string;
  state: ServiceState;
  /** Why it cannot be connected from a browser-only page, when that is the case. */
  why?: string;
}

/**
 * Only services whose API answers with CORS headers *from a browser* can be
 * connected by a static page: the token is useless if every request from the
 * page is blocked. Measured 2026-12: api.github.com replies
 * `Access-Control-Allow-Origin: *`; gitlab.com, api.bitbucket.org, api.notion.com,
 * slack.com, api.linear.app and api.vercel.com reply without it.
 * They stay listed — with the reason and what would unblock them — instead of
 * being hidden or offered as a button that fails halfway.
 */
export const SERVICES: ServiceInfo[] = [
  {
    id: "github", name: "GitHub",
    gives: "Repositories, code search, pull requests — what the Repository view and the repo_* tools already use.",
    state: "supported",
  },
  {
    id: "gitlab", name: "GitLab",
    gives: "Repositories, merge requests, pipelines.",
    state: "needs-relay",
    why: "gitlab.com does not send CORS headers, so a page cannot call it even with a token. Connecting it needs a tiny OAuth relay (or GitHub Actions proxy) — a backend decision, not a frontend one.",
  },
  {
    id: "bitbucket", name: "Bitbucket",
    gives: "Repositories and pull requests.",
    state: "needs-relay",
    why: "api.bitbucket.org does not allow browser origins (no CORS headers). Same relay requirement as GitLab.",
  },
  {
    id: "notion", name: "Notion",
    gives: "Pages and databases as agent memory.",
    state: "needs-relay",
    why: "api.notion.com blocks browser origins. Notion's public integration needs a server-side token exchange.",
  },
  {
    id: "slack", name: "Slack",
    gives: "Channels and messages for notifications.",
    state: "needs-relay",
    why: "slack.com does not expose CORS headers; an app-level token would also have to be minted server-side.",
  },
  {
    id: "linear", name: "Linear",
    gives: "Issues and projects.",
    state: "needs-relay",
    why: "api.linear.app blocks browser origins; OAuth requires a token exchange with a secret.",
  },
  {
    id: "vercel", name: "Vercel",
    gives: "Deployments and logs.",
    state: "needs-relay",
    why: "api.vercel.com sends no CORS headers, so deploys cannot be read or triggered from the page.",
  },
];

export const findConnection = (conns: Record<string, Connection>, service: ConnectionService, projectId: string) =>
  conns[connId(service, projectId)];

/** Capability labels shown as chips; they describe what was *proven*, not hoped for. */
export function capabilityChips(c: Connection): { read: string[]; write: string[]; unknown: string[] } {
  const read = ["repository contents · read"];
  const write: string[] = [];
  if (c.service === "github") {
    if (c.tokenKind === "classic") {
      if (c.scopes.includes("repo") || c.scopes.includes("public_repo")) write.push("repository contents · write");
      if (c.scopes.includes("pull_requests") || c.scopes.includes("repo")) write.push("pull requests · open");
    } else if (c.tokenKind === "fine-grained") {
      // Fine-grained permissions are not reported by headers; they are proven
      // per repository by the probe in the connect flow and by the approval
      // gate on every write — never assumed here.
      read.push("permissions verified per repository");
    }
  }
  return { read, write, unknown: write.length || c.tokenKind !== "fine-grained" ? [] : ["write access · checked at each write"] };
}

export const rateLine = (c: Connection) =>
  c.rateLimit ? `${c.rateLimit.remaining.toLocaleString()} / ${c.rateLimit.limit.toLocaleString()} req left this hour` : "";
