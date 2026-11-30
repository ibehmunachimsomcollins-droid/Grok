import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation } from "@/lib/router";
import { issuesApi } from "@/api/issues";
import { useToastActions } from "@/context/ToastContext";
import { describeError } from "@/api/errors";
import { queryKeys } from "@/lib/queryKeys";
import { NexusChatHeader } from "./NexusChatHeader";
import { NexusSettingsPanel } from "./NexusSettingsPanel";
import type { Agent, Issue } from "@paperclipai/shared";
import "./grok-drawer.css";

export interface NexusShellProps {
  /** Bold title shown in the header when no agent is provided. */
  title: string;
  /** The agent driving this conversation; swaps the plain title for the
   * identity header (avatar + name + status + menu). */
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

/** Plain-English status lines for the drawer's agent widget. */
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
 * The Grok app frame, mobile-first: one clean header (hamburger + identity)
 * and a slide-over drawer that holds ALL navigation — New chat, Chats,
 * Agents, Activity, Search, Settings — plus the agent status widget. The
 * chat surface fills the screen; the bottom input keeps its safe-area pad.
 * No bottom tab bar, no desktop sidebar: everything is the drawer.
 */
export function NexusShell({ title, agent, conversationIssue, ensureIssue, children, input }: NexusShellProps) {
  const { pathname } = useLocation();
  const { pushToast } = useToastActions();
  const queryClient = useQueryClient();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const status = statusLines(agent);

  // Close the drawer on Escape for accessibility and one-handed use.
  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDrawerOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen]);

  const issueId = conversationIssue?.id ?? null;

  const startNewChat = useMutation({
    mutationFn: async () => {
      if (!ensureIssue) throw new Error("No conversation resolver");
      const chat = await ensureIssue();
      return issuesApi.addComment(chat.id, "/new");
    },
    onSuccess: () => {
      if (issueId) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.issues.detail(issueId) });
        void queryClient.invalidateQueries({ queryKey: queryKeys.issues.comments(issueId) });
        void queryClient.invalidateQueries({ queryKey: queryKeys.issues.activity(issueId) });
      }
      setDrawerOpen(false);
      pushToast({ title: "New chat started", body: "This agent now has a fresh conversation.", tone: "success" });
    },
    onError: cause => {
      pushToast({ title: "Couldn't start a new chat", body: describeError(cause).body, tone: "error" });
    },
  });

  return (
    <div className="nexus-root">
      {drawerOpen && (
        <>
          <button
            type="button"
            className="grok-drawer-overlay"
            aria-label="Close menu"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="grok-drawer" aria-label="Grok navigation">
            <div className="grok-drawer-brand">
              <div className="grok-drawer-brand-icon" aria-hidden="true">🤖</div>
              <div>
                <span className="grok-drawer-brand-name">Grok</span>
                <span className="grok-drawer-brand-sub">AI Agent</span>
              </div>
            </div>

            <button
              type="button"
              className="grok-drawer-newchat"
              disabled={startNewChat.isPending || (!ensureIssue)}
              onClick={() => {
                if (ensureIssue) startNewChat.mutate();
                else setDrawerOpen(false);
              }}
            >
              <span aria-hidden="true">💬</span>
              New Chat
            </button>

            <nav className="grok-drawer-nav">
              <Link
                to="/chats"
                className={`grok-drawer-item${isLinkActive(pathname, "/chats") ? " grok-drawer-item--active" : ""}`}
                onClick={() => setDrawerOpen(false)}
              >
                <span aria-hidden="true">⏱</span>
                Chats
              </Link>
              <Link
                to="/agents/all"
                className={`grok-drawer-item${isLinkActive(pathname, "/agents/all") ? " grok-drawer-item--active" : ""}`}
                onClick={() => setDrawerOpen(false)}
              >
                <span aria-hidden="true">🤖</span>
                Agents
              </Link>
              <Link
                to="/activity"
                className={`grok-drawer-item${isLinkActive(pathname, "/activity") ? " grok-drawer-item--active" : ""}`}
                onClick={() => setDrawerOpen(false)}
              >
                <span aria-hidden="true">⚡</span>
                Activity
              </Link>
              <Link
                to="/search"
                className={`grok-drawer-item${isLinkActive(pathname, "/search") ? " grok-drawer-item--active" : ""}`}
                onClick={() => setDrawerOpen(false)}
              >
                <span aria-hidden="true">🔍</span>
                Search
              </Link>
              <button
                type="button"
                className="grok-drawer-item grok-drawer-item--button"
                onClick={() => {
                  setDrawerOpen(false);
                  setSettingsOpen(true);
                }}
              >
                <span aria-hidden="true">⚙</span>
                Settings
              </button>
            </nav>

            <div className="grok-drawer-spacer" />

            <div className="grok-drawer-status">
              <span
                className={`nexus-status-dot${agent?.status === "running" ? " nexus-status-dot--running" : ""}${agent?.status === "error" ? " nexus-status-dot--error" : ""}${agent?.status === "paused" ? " nexus-status-dot--paused" : ""}`}
                aria-hidden="true"
              />
              <div className="grok-drawer-status-text">
                <span className="grok-drawer-status-title">{status.title}</span>
                <span className="grok-drawer-status-sub">{status.sub}</span>
              </div>
            </div>
          </aside>
        </>
      )}

      {settingsOpen && <NexusSettingsPanel onClose={() => setSettingsOpen(false)} />}

      <div className="nexus-shell-column">
        {agent ? (
          <NexusChatHeader
            agent={agent}
            issue={conversationIssue}
            ensureIssue={ensureIssue ?? (async () => { throw new Error("No conversation resolver"); })}
            onOpenMenu={() => setDrawerOpen(true)}
          />
        ) : (
          <header className="nexus-header">
            <button
              type="button"
              className="grok-hamburger"
              aria-label="Open menu"
              onClick={() => setDrawerOpen(true)}
            >
              <span aria-hidden="true">☰</span>
            </button>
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
