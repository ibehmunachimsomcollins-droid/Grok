import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { issuesApi } from "@/api/issues";
import { useToastActions } from "@/context/ToastContext";
import { describeError } from "@/api/errors";
import { queryKeys } from "@/lib/queryKeys";
import type { Agent, Issue } from "@paperclipai/shared";
import { NexusModelSelector } from "./NexusModelSelector";
import { AgentAvatar } from "@/components/AgentAvatar";

interface Props {
  agent: Agent;
  /** The persisted conversation for this agent, when one already exists. */
  issue?: Issue | null;
  /** Resolves the conversation id, creating the chat on first use. */
  ensureIssue: () => Promise<Issue>;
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
      return "Ready";
    default:
      return "Ready";
  }
}

/**
 * The server treats a literal `/new` comment as a conversation reset
 * (agent-conversations.ts `isConversationReset`): everything before it is
 * excluded from the agent's replay context via the conversation boundary,
 * so the next turn starts a fresh context in the same thread.
 */
export function NexusChatHeader({ agent, issue, ensureIssue }: Props) {
  const { pushToast } = useToastActions();
  const queryClient = useQueryClient();

  const issueId = issue?.id ?? null;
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
      pushToast({ title: "New chat started", body: "This agent now has a fresh conversation.", tone: "success" });
    },
    onError: cause => {
      pushToast({ title: "Couldn't start a new chat", body: describeError(cause).body, tone: "error" });
    },
  });

  const running = agent.status === "running";

  return (
    <div className="nexus-chat-header">
      <div className="nexus-chat-header-identity">
        <AgentAvatar agent={agent} size={32} className="nexus-chat-header-avatar" />
        <span className="nexus-chat-header-name">{agent.name}</span>
        <span
          className={`nexus-status-dot${running ? " nexus-status-dot--running" : ""}`}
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
          ＋ New chat
        </button>
        <NexusModelSelector agent={agent} />
      </div>
    </div>
  );
}
