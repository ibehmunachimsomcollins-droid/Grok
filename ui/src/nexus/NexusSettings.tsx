import { useState } from "react";

type SettingsTab =
  | "general"
  | "ai-model"
  | "connections"
  | "integrations"
  | "appearance"
  | "agent-design";

const NAV_ITEMS: Array<{ id: SettingsTab; label: string; icon: string }> = [
  { id: "general", label: "General", icon: "⚙" },
  { id: "ai-model", label: "AI Model", icon: "▦" },
  { id: "connections", label: "Connections", icon: "⧉" },
  { id: "integrations", label: "Integrations", icon: "⚡" },
  { id: "appearance", label: "Appearance", icon: "◐" },
  { id: "agent-design", label: "Agent Design", icon: "☺" },
];

const THEMES = [
  { id: "dark", label: "Dark" },
  { id: "light", label: "Light" },
  { id: "mono", label: "Monochrome" },
] as const;

const SHAPES = [
  { id: "circle", label: "Circle", symbol: "●" },
  { id: "square", label: "Square", symbol: "■" },
  { id: "rounded", label: "Rounded", symbol: "▣" },
  { id: "hex", label: "Hex", symbol: "⬢" },
  { id: "star", label: "Star", symbol: "★" },
] as const;

const STYLES = [
  { id: "robot", label: "Robot", symbol: "🤖" },
  { id: "orb", label: "Orb", symbol: "◎" },
  { id: "spark", label: "Spark", symbol: "✦" },
  { id: "cube", label: "Cube", symbol: "▧" },
  { id: "cloud", label: "Cloud", symbol: "☁" },
] as const;

export interface NexusSettingsProps {
  /** Optional agent name to prefill. */
  initialAgentName?: string;
  /** Called when user saves appearance changes. */
  onSaveAppearance?: (payload: {
    agentName: string;
    shape: string;
    style: string;
  }) => void;
  /** Navigate back. */
  onBack?: () => void;
}

export function NexusSettings({
  initialAgentName = "Orbit Assistant",
  onSaveAppearance,
  onBack,
}: NexusSettingsProps) {
  const [tab, setTab] = useState<SettingsTab>("general");
  const [theme, setTheme] = useState<"dark" | "light" | "mono">("dark");
  const [notifications, setNotifications] = useState(true);
  const [agentName, setAgentName] = useState(initialAgentName);
  const [shape, setShape] = useState<string>("circle");
  const [style, setStyle] = useState<string>("robot");

  return (
    <div className="nexus-settings">
      {/* Left nav */}
      <aside className="nexus-settings-nav">
        <div className="nexus-settings-nav-header">
          <button
            type="button"
            className="nexus-settings-back"
            onClick={onBack}
            aria-label="Back"
          >
            ←
          </button>
          <h1 className="nexus-settings-title">Settings</h1>
        </div>

        <nav className="nexus-settings-nav-list">
          {NAV_ITEMS.map(item => (
            <button
              key={item.id}
              type="button"
              className={`nexus-settings-nav-item${tab === item.id ? " nexus-settings-nav-item--active" : ""}`}
              onClick={() => setTab(item.id)}
            >
              <span className="nexus-settings-nav-icon" aria-hidden="true">{item.icon}</span>
              {item.label}
            </button>
          ))}
        </nav>
      </aside>

      {/* Main content */}
      <div className="nexus-settings-main">
        {tab === "general" && (
          <section className="nexus-settings-panel">
            <header className="nexus-settings-panel-header">
              <h2>General Settings</h2>
              <p>Manage your AI agent preferences</p>
            </header>

            <div className="nexus-settings-group">
              <label className="nexus-settings-label">Theme</label>
              <p className="nexus-settings-hint">Choose your preferred theme</p>
              <div className="nexus-theme-row">
                {THEMES.map(t => (
                  <button
                    key={t.id}
                    type="button"
                    className={`nexus-theme-swatch nexus-theme-swatch--${t.id}${theme === t.id ? " nexus-theme-swatch--active" : ""}`}
                    onClick={() => setTheme(t.id)}
                    aria-pressed={theme === t.id}
                  >
                    <span className="nexus-theme-swatch-preview" />
                    <span className="nexus-theme-swatch-label">{t.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="nexus-settings-group">
              <label className="nexus-settings-label">Language</label>
              <p className="nexus-settings-hint">Select your language</p>
              <div className="nexus-select">
                <span className="nexus-select-flag">🇺🇸</span>
                <span>English</span>
                <span className="nexus-select-chevron">▾</span>
              </div>
            </div>

            <div className="nexus-settings-group nexus-settings-row">
              <div>
                <label className="nexus-settings-label">Notifications</label>
                <p className="nexus-settings-hint">Get notified about updates</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={notifications}
                className={`nexus-toggle${notifications ? " nexus-toggle--on" : ""}`}
                onClick={() => setNotifications(v => !v)}
              >
                <span className="nexus-toggle-thumb" />
              </button>
            </div>
          </section>
        )}

        {tab === "agent-design" && (
          <section className="nexus-settings-panel">
            <header className="nexus-settings-panel-header nexus-settings-panel-header--row">
              <div>
                <button
                  type="button"
                  className="nexus-settings-back nexus-settings-back--inline"
                  onClick={() => setTab("appearance")}
                  aria-label="Back"
                >
                  ←
                </button>
                <h2>Agent Appearance</h2>
                <p>Customize how your AI agent looks</p>
              </div>
              <button
                type="button"
                className="nexus-btn-primary"
                onClick={() =>
                  onSaveAppearance?.({ agentName, shape, style })
                }
              >
                Save Changes
              </button>
            </header>

            <div className="nexus-appearance-layout">
              <div className="nexus-appearance-preview">
                <div className={`nexus-agent-preview nexus-agent-preview--${shape}`}>
                  <div className="nexus-agent-face">
                    <span className="nexus-agent-eye" />
                    <span className="nexus-agent-eye" />
                  </div>
                </div>
                <button type="button" className="nexus-btn-secondary">
                  Change Avatar
                </button>
              </div>

              <div className="nexus-appearance-controls">
                <div className="nexus-settings-group">
                  <label className="nexus-settings-label">Choose a Shape</label>
                  <div className="nexus-shape-row">
                    {SHAPES.map(s => (
                      <button
                        key={s.id}
                        type="button"
                        className={`nexus-shape-btn${shape === s.id ? " nexus-shape-btn--active" : ""}`}
                        onClick={() => setShape(s.id)}
                        title={s.label}
                        aria-pressed={shape === s.id}
                      >
                        {s.symbol}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="nexus-settings-group">
                  <label className="nexus-settings-label">Choose a Style</label>
                  <div className="nexus-style-row">
                    {STYLES.map(s => (
                      <button
                        key={s.id}
                        type="button"
                        className={`nexus-style-btn${style === s.id ? " nexus-style-btn--active" : ""}`}
                        onClick={() => setStyle(s.id)}
                        title={s.label}
                        aria-pressed={style === s.id}
                      >
                        {s.symbol}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="nexus-settings-group">
                  <label className="nexus-settings-label" htmlFor="agent-name">
                    Agent Name
                  </label>
                  <input
                    id="agent-name"
                    className="nexus-input-field-standalone"
                    value={agentName}
                    onChange={e => setAgentName(e.target.value)}
                    maxLength={48}
                    placeholder="Orbit Assistant"
                  />
                </div>

                <div className="nexus-settings-group">
                  <div className="nexus-preview-card">
                    <div className="nexus-preview-card-avatar">
                      <div className="nexus-agent-face nexus-agent-face--sm">
                        <span className="nexus-agent-eye" />
                        <span className="nexus-agent-eye" />
                      </div>
                    </div>
                    <span className="nexus-preview-card-text">
                      Your agent will look like this
                    </span>
                    <span className="nexus-preview-card-chevron">›</span>
                  </div>
                </div>
              </div>
            </div>
          </section>
        )}

        {(tab === "ai-model" ||
          tab === "connections" ||
          tab === "integrations" ||
          tab === "appearance") && (
          <section className="nexus-settings-panel">
            <header className="nexus-settings-panel-header">
              <h2>
                {NAV_ITEMS.find(n => n.id === tab)?.label}
              </h2>
              <p>
                {tab === "appearance"
                  ? "Theme and display preferences"
                  : "Coming soon — configure this section next."}
              </p>
            </header>
            {tab === "appearance" && (
              <button
                type="button"
                className="nexus-btn-secondary"
                onClick={() => setTab("agent-design")}
              >
                Open Agent Design →
              </button>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
