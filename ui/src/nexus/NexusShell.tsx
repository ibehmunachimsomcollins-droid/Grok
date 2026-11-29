import type { ReactNode } from "react";
import { useState } from "react";
import { Link, useLocation } from "@/lib/router";
import { NexusChatHeader } from "./NexusChatHeader";
import { NexusSettingsPanel } from "./NexusSettingsPanel";
import type { Agent, Issue } from "@paperclipai/shared";

const SIDEBAR_LINKS: Array<{ to: string; label: string }> = [
  { to: "/chats", label: "Chats" },
  { to: "/agents/all", label: "Agents" },
  { to: "/activity", label: "Activity" },
];

export interface NexusShellProps {
  /** Bold title shown in the header when no agent is provided. */
  title: string;
  /** The agent driving this conversation; swaps the plain title for the
   * identity header (avatar + name + status + model selector). */
  agent?: Agent;
  /** The persisted conversation for this agent, when one already exists. */
  conversationIssue?: Issue | null;
  /** Resolves the conversation id for the agent chat, creating it on first use. */
  ensureIssue?: () => Promise<Issue>;
  /** Main chat area content. */
  children?: ReactNode;
  /** Bottom input bar, e.g. <NexusChatInput />. */
  input?: ReactNode;
}

function isLinkActive(pathname: string, to: string): boolean {
  // Compare the company-relative tail of the current path against the target
  // route, tolerating the optional leading company-prefix segment.
  const target = to.split("/").filter(Boolean);
  const segments = pathname.split("/").filter(Boolean);
  const start = segments.length > target.length ? segments.length - target.length : 0;
  return target.every((segment, index) => segments[start + index]?.toLowerCase() === segment.toLowerCase());
}

/**
 * The Nexus app frame: full screen on mobile with a desktop sidebar at
 * >= 768px. The header carries the agent identity, status, model selector,
 * and New chat action. Settings opens a slide-over panel from the sidebar
 * (desktop) or the bottom nav (mobile), so there is exactly one obvious
 * Settings place everywhere.
 */
export function NexusShell({ title, agent, conversationIssue, ensureIssue, children, input }: NexusShellProps) {
  const { pathname } = useLocation();
  const [settingsOpen, setSettingsOpen] = useState(false);

  return (
    <div className="nexus-root">
      <aside className="nexus-sidebar" aria-label="Nexus navigation">
        <p className="nexus-sidebar-title">Nexus</p>
        {SIDEBAR_LINKS.map(link => (
          <Link
            key={link.to}
            to={link.to}
            className={`nexus-sidebar-item${isLinkActive(pathname, link.to) ? " nexus-sidebar-item--active" : ""}`}
          >
            {link.label}
          </Link>
        ))}
        <button
          type="button"
          className="nexus-sidebar-item nexus-sidebar-item--button"
          onClick={() => setSettingsOpen(true)}
        >
          Settings
        </button>
      </aside>
      {settingsOpen && <NexusSettingsPanel onClose={() => setSettingsOpen(false)} />}
      <div className="nexus-shell-column">
        {agent ? (
          <NexusChatHeader
            agent={agent}
            issue={conversationIssue}
            ensureIssue={ensureIssue ?? (async () => { throw new Error("No conversation resolver"); })}
          />
        ) : (
          <header className="nexus-header">
            <h1 className="nexus-header-title">{title}</h1>
          </header>
        )}
        <main className="nexus-main">
          {children}
        </main>
        {input}
      </div>
    </div>
  );
}
