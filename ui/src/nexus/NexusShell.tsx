import type { ReactNode } from "react";
import { Link, useLocation } from "@/lib/router";
import { NexusModelSelector } from "./NexusModelSelector";
import { NexusChatHeader } from "./NexusChatHeader";
import type { Agent } from "@paperclipai/shared";

const SIDEBAR_LINKS: Array<{ to: string; label: string; icon: string }> = [
  { to: "/chats", label: "Chat History", icon: "⏱" },
  { to: "/company/settings", label: "Settings", icon: "⚙" },
];

export interface NexusShellProps {
  /** Bold title shown in the header when no agent is provided. */
  title: string;
  /** The agent driving this conversation; swaps the plain title for the
   * identity header (avatar + name + model selector). */
  agent?: Agent;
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

/**
 * The Nexus app frame — Orbit-inspired dark luxury layout.
 * Full screen on mobile with a desktop sidebar at >= 768px.
 */
export function NexusShell({ title, agent, children, input }: NexusShellProps) {
  const { pathname } = useLocation();

  return (
    <div className="nexus-root">
      <aside className="nexus-sidebar" aria-label="Nexus navigation">
        <div className="nexus-sidebar-brand">
          <div className="nexus-sidebar-logo" aria-hidden="true">◎</div>
          <div className="nexus-sidebar-brand-text">
            <span className="nexus-sidebar-brand-name">Nexus</span>
            <span className="nexus-sidebar-brand-sub">AI Agent</span>
          </div>
        </div>

        <Link to="/chats" className="nexus-sidebar-new">
          <span aria-hidden="true">□</span>
          New Chat
        </Link>

        {SIDEBAR_LINKS.map(link => (
          <Link
            key={link.to}
            to={link.to}
            className={`nexus-sidebar-item${isLinkActive(pathname, link.to) ? " nexus-sidebar-item--active" : ""}`}
          >
            <span className="nexus-sidebar-item-icon" aria-hidden="true">{link.icon}</span>
            {link.label}
          </Link>
        ))}

        <div className="nexus-sidebar-spacer" />

        <div className="nexus-sidebar-status">
          <span className="nexus-sidebar-status-dot" aria-hidden="true" />
          <div className="nexus-sidebar-status-text">
            <span className="nexus-sidebar-status-label">Agent Online</span>
            <span className="nexus-sidebar-status-sub">Ready to help you</span>
          </div>
        </div>
      </aside>

      <div className="nexus-shell-column">
        {agent ? (
          <NexusChatHeader agent={agent} />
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
