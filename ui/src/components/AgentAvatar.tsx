import { agentAvatarUrl } from "@/lib/agent-avatar-url";
import { resolveAgentAppearance, type AgentAppearance, type AgentAvatarSize, type AgentAvatarView, type CharacterState } from "@paperclipai/shared";
import { useAvatarInitials } from "./ui/avatar-initials";
import { cn } from "@/lib/utils";

export type AvatarAgent = { id?: string; name?: string; appearance?: AgentAppearance | null; avatarUrl?: string | null };
export const avatarSizeClasses: Record<AgentAvatarSize, string> = {
  16: "size-4", 20: "size-5", 24: "size-6", 28: "size-7", 32: "size-8",
  40: "size-10", 48: "size-12", 64: "size-16", 96: "size-24", 128: "size-32",
};

export interface AgentAvatarProps {
  agent?: AvatarAgent | null;
  appearance?: AgentAppearance | null;
  size?: AgentAvatarSize;
  name?: string;
  label?: string;
  pose?: CharacterState;
  view?: AgentAvatarView;
  muted?: boolean;
  className?: string;
}

function OrbitalMark({ className }: { className?: string }) {
  return (
    <span className={cn("grid place-items-center rounded-full border border-white/25 bg-[radial-gradient(circle_at_32%_26%,#aeb2b8_0%,#686d75_32%,#30343a_70%,#202327_100%)] shadow-[inset_0_1px_2px_rgba(255,255,255,.22),0_2px_7px_rgba(0,0,0,.18)]", className)}>
      <svg viewBox="0 0 64 64" className="size-[82%]" aria-hidden="true">
        <circle cx="32" cy="32" r="18" fill="none" stroke="#E5E7EB" strokeOpacity=".78" strokeWidth="2.2" />
        <ellipse cx="32" cy="32" rx="29" ry="9" transform="rotate(-27 32 32)" fill="none" stroke="#F4F4F5" strokeOpacity=".9" strokeWidth="3.2" />
        <circle cx="32" cy="32" r="4" fill="#F8FAFC" />
      </svg>
    </span>
  );
}

/**
 * Default agents use a lightweight monochrome orbital mark instead of asking
 * the API to rasterize a new generated image for every palette/size. Custom
 * uploaded portraits still use the existing private asset endpoint.
 */
export function AgentAvatar({ agent, appearance, size = 24, name, label, pose = "rest", view = "front", muted = false, className }: AgentAvatarProps) {
  const identity = resolveAgentAppearance(appearance ?? agent?.appearance, agent?.id);
  const hasCustomAvatar = Boolean(identity.customAvatarAssetId);
  const src = hasCustomAvatar ? agentAvatarUrl(identity, size, 1, pose, muted, "transparent", view) : null;
  const initials = useAvatarInitials((name ?? agent?.name ?? "Agent").trim().slice(0, 2).toUpperCase());
  return (
    <span
      data-slot="agent-avatar"
      className={cn("relative inline-flex shrink-0 items-center justify-center align-middle overflow-hidden rounded-full", avatarSizeClasses[size], className)}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {src ? (
        <img src={src} alt="" width={size} height={size} decoding="async" loading="lazy"
          className="size-full rounded-full object-cover"
          onError={(event) => {
            const img = event.currentTarget;
            img.style.display = "none";
            const fallback = img.nextElementSibling as HTMLElement | null;
            if (fallback) fallback.style.display = "grid";
          }}
        />
      ) : null}
      <OrbitalMark className={cn("absolute inset-0", src ? "hidden" : "")} />
      {!hasCustomAvatar ? <span className="sr-only">{initials}</span> : null}
    </span>
  );
}
