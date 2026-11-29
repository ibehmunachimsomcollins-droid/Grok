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
  issue?: Issue | null;
  ensureIssue: () => Promise<Issue>;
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
  const [starting, setStarting] = useState(false);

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
    },
    onError: cause => {
      pushToast({ title: "Couldn't start a new chat", body: describeError(cause).body, tone: "error" });
    },
  });

  return (
    <div className="nexus-chat-header">
      <div className="nexus-chat-header-identity">
        <AgentAvatar agent={agent} size={32} className="nexus-chat-header-avatar" />
        <span className="nexus-chat-header-name">{agent.name}</span>
      </div>
      <div className="nexus-chat-header-actions">
        <button
          type="button"
          className="nexus-new-chat-button"
          title="Start a fresh conversation with this agent"
          aria-label="Start a new chat"
          disabled={startNewChat.isPending || starting}
          onClick={() => {
            setStarting(true);
            startNewChat.mutate(undefined, { onSettled: () => setStarting(false) });
          }}
        >
          ＋ New chat
        </button>
        <NexusModelSelector agent={agent} />
      </div>
    </div>
  );
}
