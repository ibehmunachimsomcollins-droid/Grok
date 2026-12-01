import { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { issuesApi } from "@/api/issues";
import { useToastActions } from "@/context/ToastContext";
import { describeError } from "@/api/errors";
import { queryKeys } from "@/lib/queryKeys";
import { useNavigate } from "@/lib/router";
import type { Agent, Issue } from "@paperclipai/shared";
import { AgentAvatar } from "@/components/AgentAvatar";

interface Props {
  agent: Agent;
  /** The persisted conversation for this agent, when one already exists. */
  issue?: Issue | null;
  /** Resolves the conversation id, creating the chat on first use. */
  ensureIssue: () => Promise<Issue>;
  /**
   * Opens the shell's navigation drawer (mobile-first Grok shell). Optional:
   * a header rendered outside the shell shows no hamburger.
   */
  onOpenMenu?: () => void;
}

/** Simple English labels for the real agent status values. */
function statusLabel(status: string | null | undefined): string {
  switch (status) {
    case "running":
      return "Working";
    case "paused":
      return "Paused";
    case "error":
      return "Error";
    case "terminated":
      return "Off";
    case "idle":
      return "Online";
    default:
      return "Online";
  }
}

/**
 * The chat header: hamburger (opens the shell drawer) + agent identity +
 * status + a compact one-tap New chat + the options menu (search / history /
 * rename / delete) behind the three-dot button. The model selector is
 * intentionally absent — the model is backend-configured (GROK_MODEL),
 * never a frontend control.
 */
export function NexusChatHeader({ agent, issue, ensureIssue, onOpenMenu }: Props) {
  const { pushToast } = useToastActions();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const menuRef = useRef<HTMLDivElement>(null);

  const issueId = issue?.id ?? null;

  // Close the three-dot menu on outside click or Escape.
  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  const startNewChat = useMutation({
    mutationFn: async () => {
      const chat = await ensureIssue();
      return issuesApi.addComment(chat.id, "/new");
    },
    onSuccess: () => {
      if (!issueId) return;
      void queryClient.invalidateQueries({ queryKey: queryKeys.issues.detail(issueId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.issues.comments(issueId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.issues.activity(issueId) });
      setMenuOpen(false);
      pushToast({ title: "New chat started", body: "This agent now has a fresh conversation.", tone: "success" });
    },
    onError: cause => {
      pushToast({ title: "Couldn't start a new chat", body: describeError(cause).body, tone: "error" });
    },
  });

  const renameChat = useMutation({
    mutationFn: async () => {
      if (!issue) throw new Error("Open a conversation first");
      if (!renameValue.trim()) throw new Error("Enter a name");
      return issuesApi.setTitle(issue.id, { title: renameValue.trim() });
    },
    onSuccess: () => {
      if (issueId) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.issues.detail(issueId) });
        void queryClient.invalidateQueries({ queryKey: queryKeys.agentChats.list(agent.companyId, null) });
      }
      setRenaming(false);
      setRenameValue("");
      setMenuOpen(false);
      pushToast({ title: "Chat renamed", body: "The conversation has a new name.", tone: "success" });
    },
    onError: cause => {
      pushToast({ title: "Couldn't rename the chat", body: describeError(cause).body, tone: "error" });
    },
  });

  const deleteChat = useMutation({
    mutationFn: async () => {
      if (!issue) throw new Error("Open a conversation first");
      return issuesApi.remove(issue.id);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.agentChats.list(agent.companyId, null) });
      setMenuOpen(false);
      pushToast({ title: "Chat deleted", body: "The conversation was deleted.", tone: "success" });
      navigate("/chats");
    },
    onError: cause => {
      pushToast({ title: "Couldn't delete the chat", body: describeError(cause).body, tone: "error" });
    },
  });

  return (
    <div className="nexus-chat-header">
      <div className="nexus-chat-header-identity">
        {onOpenMenu && (
          <button
            type="button"
            className="grok-hamburger"
            aria-label="Open menu"
            onClick={onOpenMenu}
          >
            <span aria-hidden="true">☰</span>
          </button>
        )}
        <AgentAvatar agent={agent} size={32} className="nexus-chat-header-avatar" />
        <span className="nexus-chat-header-name">{issue?.title?.trim() || agent.name}</span>
        <span
          className={`nexus-status-dot${agent.status === "running" ? " nexus-status-dot--running" : ""}${agent.status === "error" ? " nexus-status-dot--error" : ""}${agent.status === "paused" ? " nexus-status-dot--paused" : ""}`}
          title={`Agent status: ${statusLabel(agent.status)}`}
        />
        <span className="nexus-status-label">{statusLabel(agent.status)}</span>
      </div>
      <div className="nexus-chat-header-actions">
        <button
          type="button"
          className="nexus-new-chat-button"
          title="Start a fresh conversation with this agent"
          aria-label="Start a new chat"
          disabled={startNewChat.isPending}
          onClick={() => startNewChat.mutate()}
        >
          ＋
        </button>
        <div ref={menuRef} style={{ position: "relative" }}>
          <button
            type="button"
            className="nexus-menu-button"
            aria-label="Chat options"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen(open => !open)}
          >
            •••
          </button>
          {menuOpen && (
            <div className="nexus-menu" role="menu">
              {renaming ? (
                <div className="nexus-menu-rename">
                  <input
                    className="nexus-input-field nexus-input-field--block"
                    value={renameValue}
                    onChange={event => setRenameValue(event.target.value)}
                    placeholder="New chat name"
                    autoFocus
                  />
                  <button
                    type="button"
                    className="nexus-button"
                    disabled={renameChat.isPending || !renameValue.trim()}
                    onClick={() => renameChat.mutate()}
                  >
                    Save name
                  </button>
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    className="nexus-menu-item"
                    onClick={() => {
                      setMenuOpen(false);
                      navigate("/search");
                    }}
                  >
                    <span aria-hidden="true">🔍</span>
                    Search Chats
                  </button>
                  <button
                    type="button"
                    className="nexus-menu-item"
                    onClick={() => {
                      setMenuOpen(false);
                      navigate("/chats");
                    }}
                  >
                    <span aria-hidden="true">⏱</span>
                    View History
                  </button>
                  <button
                    type="button"
                    className="nexus-menu-item"
                    disabled={!issue}
                    onClick={() => setRenaming(true)}
                  >
                    <span aria-hidden="true">✏️</span>
                    Rename Chat
                  </button>
                  <button
                    type="button"
                    className="nexus-menu-item nexus-menu-item--danger"
                    disabled={!issue || deleteChat.isPending}
                    onClick={() => deleteChat.mutate()}
                  >
                    <span aria-hidden="true">🗑</span>
                    Delete Chat
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
