import { useEffect, useState } from "react";
import { NavLink } from "@/lib/router";
import { Activity, Bot, MessageCircle, Settings } from "lucide-react";
import { NexusSettingsPanel } from "./NexusSettingsPanel";

/** Mobile navigation remains consistent across chats, agent pages and activity. */
const TABS = [
  { to: "/chats", label: "Chats", Icon: MessageCircle, matchEnd: false },
  { to: "/agents/all", label: "Agents", Icon: Bot, matchEnd: false },
  { to: "/activity", label: "Activity", Icon: Activity, matchEnd: false },
];

export function NexusMobileNav() {
  const [settingsOpen, setSettingsOpen] = useState(false);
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
        {TABS.map(({ to, label, Icon, matchEnd }) => (
          <NavLink
            key={to}
            to={to}
            end={matchEnd}
            className={({ isActive }) => `nexus-mobilenav-item${isActive ? " nexus-mobilenav-item--active" : ""}`}
          >
            <Icon className="nexus-mobilenav-icon" aria-hidden="true" />
            <span>{label}</span>
          </NavLink>
        ))}
        <button
          type="button"
          className="nexus-mobilenav-item nexus-mobilenav-item--button"
          aria-expanded={settingsOpen}
          onClick={() => setSettingsOpen(open => !open)}
        >
          <Settings className="nexus-mobilenav-icon" aria-hidden="true" />
          <span>Settings</span>
        </button>
      </nav>
    </>
  );
}
