import type { ReactNode } from "react";
import { useState } from "react";
import { Link, useLocation } from "@/lib/router";
import { NexusChatHeader } from "./NexusChatHeader";
import { NexusSettingsPanel } from "./NexusSettingsPanel";
import { NexusMobileNav } from "./NexusMobileNav";
import type { Agent, Issue } from "@paperclipai/shared";

export interface NexusShellProps {
  /** Bold title shown in the header when no agent is provided. */
  title: string;
  /** The agent driving this conversation; swaps the plain title for the
   * identity header (avatar + name + status + model selector + menu). */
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
  const target = to.split("/").filter(Boolean);
  const segments = pathname.split("/").filter(Boolean);
  const start = segments.length > target.length ? segments.length - target.length : 0;
  return target.every((segment, index) => segments[start + index]?.toLowerCase() === segment.toLowerCase());
}

/** Plain-English status lines for the sidebar widget. */
function statusLines(agent?: Agent): { title: string; sub: string } {
  switch (agent?.status) {
    case "running":
      return { title: "Agent Working", sub: "Thinking about your request" };
    case "paused":
      return { title: "Agent Paused", sub: "Waiting to be resumed" };
    case "error":
      return { title: "Agent Error", sub: "Needs attention" };
    case "terminated":
      return { title: "Agent Off", sub: "No longer active" };
    case undefined:
      return { title: "Agent Online", sub: "Ready to help you" };
    default:
      return { title: "Agent Online", sub: "Ready to help you" };
  }
}

/**
 * The Grok app frame: brand, New Chat pill, Chat History and Settings
 * in the desktop sidebar, a real agent status widget at the bottom, and the
 * chat surface on the right. Full screen on mobile with a bottom nav.
 */
export function NexusShell({ title, agent, conversationIssue, ensureIssue, children, input }: NexusShellProps) {
  const { pathname } = useLocation();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const status = statusLines(agent);

  return (
    <div className="nexus-root">
      <aside className="nexus-sidebar" aria-label="Grok navigation">
        <div className="nexus-sidebar-brand">
          <div className="nexus-sidebar-brand-icon" aria-hidden="true"><svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="18" fill="none" stroke="currentColor" strokeWidth="3"/><ellipse cx="32" cy="32" rx="29" ry="9" transform="rotate(-27 32 32)" fill="none" stroke="currentColor" strokeWidth="4"/><circle cx="32" cy="32" r="4" fill="currentColor"/></svg></div>
          <div>
            <span className="nexus-sidebar-brand-name">Grok</span>
            <span className="nexus-sidebar-brand-sub">AI Agent</span>
          </div>
        </div>

        <button
          type="button"
          className="nexus-sidebar-newchat"
          aria-label="Start a new chat"
          onClick={() => {
            // The chat header owns the /new reset for the active conversation;
            // from the sidebar it navigates to the agent picker so the next
            // conversation starts clean.
            window.location.assign("/chats");
          }}
        >
          <span aria-hidden="true">＋</span>
          New Chat
        </button>

        <Link
          to="/chats"
          className={`nexus-sidebar-item${isLinkActive(pathname, "/chats") ? " nexus-sidebar-item--active" : ""}`}
        >
          <span aria-hidden="true">◷</span>
          Chat History
        </Link>
        <button
          type="button"
          className="nexus-sidebar-item nexus-sidebar-item--button"
          onClick={() => setSettingsOpen(true)}
        >
          <span aria-hidden="true">⚙</span>
          Settings
        </button>

        <div className="nexus-sidebar-spacer" />

        <div className="nexus-sidebar-status">
          <span
            className={`nexus-status-dot${agent?.status === "running" ? " nexus-status-dot--running" : ""}${agent?.status === "error" ? " nexus-status-dot--error" : ""}${agent?.status === "paused" ? " nexus-status-dot--paused" : ""}`}
            aria-hidden="true"
          />
          <div className="nexus-sidebar-status-text">
            <span className="nexus-sidebar-status-title">{status.title}</span>
            <span className="nexus-sidebar-status-sub">{status.sub}</span>
          </div>
        </div>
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
      <NexusMobileNav />
    </div>
  );
}
