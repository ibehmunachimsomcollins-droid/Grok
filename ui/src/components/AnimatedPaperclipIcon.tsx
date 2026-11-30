import type { SVGProps } from "react";
import { cn } from "../lib/utils";
import { useBlockingPageGate } from "../hooks/usePageContentReady";

/**
 * The Grok robot: a simple robot head whose eyes blink on a loop.
 * Used as the app-wide loading mark, replacing the old paperclip.
 */
export function AnimatedPaperclipIcon({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 48 48"
      className={cn("grok-thinking-icon", className)}
      aria-hidden="true"
      {...props}
    >
      {/* Antenna */}
      <line x1="24" y1="4" x2="24" y2="9" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="24" cy="4" r="2" fill="currentColor" className="grok-thinking-icon-blink" />
      {/* Head */}
      <rect x="8" y="10" width="32" height="24" rx="8" fill="none" stroke="currentColor" strokeWidth="2.5" />
      {/* Eyes */}
      <circle cx="18" cy="22" r="3.5" fill="currentColor" className="grok-thinking-icon-blink" />
      <circle cx="30" cy="22" r="3.5" fill="currentColor" className="grok-thinking-icon-blink" />
      {/* Mouth */}
      <rect x="19" y="28" width="10" height="2" rx="1" fill="currentColor" />
      {/* Side ears */}
      <line x1="4" y1="18" x2="8" y2="18" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
      <line x1="40" y1="18" x2="44" y2="18" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

/** Full-page loading state: a large, centered robot with blinking eyes. */
export function PaperclipLoading({ className }: { className?: string }) {
  // While a full-page loading state is on screen the page has not loaded.
  useBlockingPageGate();
  return (
    <div
      role="status"
      className={cn("flex min-h-dvh w-full items-center justify-center", className)}
    >
      <AnimatedPaperclipIcon className="h-24 w-24 text-muted-foreground" />
      <span className="sr-only">Loading…</span>
    </div>
  );
}
