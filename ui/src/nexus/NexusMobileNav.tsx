import { useEffect, useState } from "react";
import { NavLink } from "@/lib/router";
import type { ReactNode } from "react";
import { NexusSettingsPanel } from "./NexusSettingsPanel";

/**
 * Tabs for the fixed bottom bar. `to` values are company-relative; the router's
 * Link/NavLink wrappers apply the active company prefix automatically.
 * Settings opens a slide-over panel instead of navigating away.
 */
const TABS: Array<{ to: string; label: string; icon: ReactNode; matchEnd: boolean }> = [
  { to: "/chats", label: "Chats", icon: "💬", matchEnd: false },
  { to: "/agents/all", label: "Agents", icon: "🤖", matchEnd: false },
  { to: "/activity", label: "Activity", icon: "⚡", matchEnd: false },
];

/**
 * Mobile-only bottom navigation (hidden at >= 768px via nexus.css). Uses the
 * existing company-aware router helpers so hrefs inherit the company prefix.
 */
export function NexusMobileNav() {
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Close the panel on Escape for accessibility.
  useEffect(() => {
    if (!settingsOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSettingsOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [settingsOpen]);

  return (
    <>
      {settingsOpen && <NexusSettingsPanel onClose={() => setSettingsOpen(false)} />}
      <nav className="nexus-mobilenav" aria-label="Primary">
        {TABS.map(tab => (
          <NavLink
            key={tab.to}
            to={tab.to}
            end={tab.matchEnd}
            className={({ isActive }) =>
              `nexus-mobilenav-item${isActive ? " nexus-mobilenav-item--active" : ""}`
            }
          >
            <span className="nexus-mobilenav-icon" aria-hidden>{tab.icon}</span>
            <span>{tab.label}</span>
          </NavLink>
        ))}
        <button
          type="button"
          className="nexus-mobilenav-item nexus-mobilenav-item--button"
          aria-expanded={settingsOpen}
          onClick={() => setSettingsOpen(open => !open)}
        >
          <span className="nexus-mobilenav-icon" aria-hidden>⚙</span>
          <span>Settings</span>
        </button>
      </nav>
    </>
  );
}
