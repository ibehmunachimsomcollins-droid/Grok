import { useEffect, useRef } from "react";

export interface NexusMessage {
  id: string;
  /** Who authored the message. */
  author: "user" | "agent";
  text: string;
  /** ISO timestamp. */
  createdAt: string;
  /** True while the text is still arriving; renders the streaming caret. */
  streaming?: boolean;
}

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export interface NexusChatMessagesProps {
  messages: NexusMessage[];
  /** Optional callback when a suggestion chip is clicked. */
  onSuggestion?: (text: string) => void;
}

const SUGGESTIONS = [
  { icon: "⚡", label: "Explain something" },
  { icon: "□", label: "Create a task" },
  { icon: "▓", label: "Get insights" },
  { icon: "+", label: "More…" },
];

/**
 * Renders a Nexus conversation with Orbit-style empty state.
 */
export function NexusChatMessages({ messages, onSuggestion }: NexusChatMessagesProps) {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = scrollRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages]);

  if (!messages.length) {
    return (
      <div className="nexus-chat" ref={scrollRef}>
        <div className="nexus-empty">
          <div className="nexus-empty-logo" aria-hidden="true">◎</div>
          <h2 className="nexus-empty-title">Hello!</h2>
          <p className="nexus-empty-body">How can I help you today?</p>
          <div className="nexus-empty-actions">
            {SUGGESTIONS.map(item => (
              <button
                key={item.label}
                type="button"
                className="nexus-empty-chip"
                onClick={() => onSuggestion?.(item.label)}
              >
                <span className="nexus-empty-chip-icon" aria-hidden="true">{item.icon}</span>
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="nexus-chat" ref={scrollRef}>
      {messages.map(message => (
        <div
          key={message.id}
          className={[
            "nexus-message",
            message.author === "user" ? "nexus-message--user" : "nexus-message--agent",
            message.streaming ? "nexus-message--streaming" : "",
          ].filter(Boolean).join(" ")}
        >
          <div className="nexus-message-body">{message.text}</div>
          <time className="nexus-message-time" dateTime={message.createdAt}>
            {formatTime(message.createdAt)}
          </time>
        </div>
      ))}
    </div>
  );
}
