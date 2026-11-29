import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { agentsApi } from "@/api/agents";
import { adaptersApi } from "@/api/adapters";
import { secretsApi } from "@/api/secrets";
import { useCompany } from "@/context/CompanyContext";
import { useToastActions } from "@/context/ToastContext";
import { useTheme } from "@/context/ThemeContext";
import { describeError } from "@/api/errors";
import { queryKeys } from "@/lib/queryKeys";
import { AgentAvatar } from "@/components/AgentAvatar";
import type { Agent } from "@paperclipai/shared";

type Section = "model" | "keys" | "connections" | "appearance" | "agent";

const SECTIONS: Array<{ id: Section; label: string; hint: string }> = [
  { id: "model", label: "AI Model", hint: "See and change the model your agent uses." },
  { id: "keys", label: "API Keys", hint: "Add and manage your API keys. Saved keys are never shown again." },
  { id: "connections", label: "Connections", hint: "Connect external services and tools." },
  { id: "appearance", label: "Appearance", hint: "Choose how Nexus looks." },
  { id: "agent", label: "Agent Look", hint: "Design how your AI agent appears." },
];

export function NexusSettings() {
  const { selectedCompanyId } = useCompany();
  const { pushToast } = useToastActions();
  const queryClient = useQueryClient();
  const [section, setSection] = useState<Section>("model");

  const agents = useQuery({
    queryKey: queryKeys.agents.list(selectedCompanyId!),
    queryFn: () => agentsApi.list(selectedCompanyId!),
    enabled: !!selectedCompanyId,
  });
  const adapters = useQuery({
    queryKey: ["nexus", "adapters", selectedCompanyId],
    queryFn: () => adaptersApi.list({ companyId: selectedCompanyId! }),
    enabled: !!selectedCompanyId,
  });
  const secrets = useQuery({
    queryKey: ["nexus", "secrets", selectedCompanyId],
    queryFn: () => secretsApi.list(selectedCompanyId!),
    enabled: !!selectedCompanyId,
  });

  const activeAgents = (agents.data ?? []).filter(agent => agent.status !== "terminated");

  return (
    <div className="nexus-root">
      <aside className="nexus-sidebar" aria-label="Settings navigation">
        <p className="nexus-sidebar-title">Settings</p>
        {SECTIONS.map(item => (
          <button
            key={item.id}
            type="button"
            className={`nexus-sidebar-item nexus-sidebar-item--button${section === item.id ? " nexus-sidebar-item--active" : ""}`}
            onClick={() => setSection(item.id)}
          >
            {item.label}
          </button>
        ))}
      </aside>
      <div className="nexus-shell-column">
        <header className="nexus-header">
          <h1 className="nexus-header-title">Settings</h1>
        </header>
        <main className="nexus-main nexus-settings-main">
          {section === "model" && (
            <ModelSection
              agents={activeAgents}
              adapters={adapters.data ?? []}
              loading={agents.isPending || adapters.isPending}
              error={agents.isError || adapters.isError ? describeError(agents.error ?? adapters.error).body : null}
            />
          )}
          {section === "keys" && (
            <KeysSection
              companyId={selectedCompanyId}
              secrets={secrets.data ?? []}
              loading={secrets.isPending}
            />
          )}
          {section === "connections" && <ConnectionsSection />}
          {section === "appearance" && <AppearanceSection />}
          {section === "agent" && (
            <AgentDesignerSection
              agents={activeAgents}
              loading={agents.isPending}
              onSaved={() => {
                void queryClient.invalidateQueries({ queryKey: ["agents"] });
              }}
            />
          )}
        </main>
      </div>
    </div>
  );
}

/* ---------- AI Model ---------- */

function ModelSection({ agents, adapters, loading, error }: {
  agents: Agent[];
  adapters: Array<{ type: string; label: string; disabled: boolean; modelsCount: number }>;
  loading: boolean;
  error: string | null;
}) {
  const { pushToast } = useToastActions();
  const queryClient = useQueryClient();

  const updateAgent = useMutation({
    mutationFn: async ({ agentId, adapterType }: { agentId: string; adapterType: string }) =>
      agentsApi.update(agentId, { adapterType }, undefined),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["agents"] });
      pushToast({ title: "Model changed", body: "The agent now uses the new model.", tone: "success" });
    },
    onError: cause => {
      pushToast({ title: "Model change failed", body: describeError(cause).body, tone: "error" });
    },
  });

  if (loading) return <p className="nexus-settings-hint">Loading models…</p>;
  if (error) return <p className="nexus-settings-hint" role="alert">{error}</p>;
  if (agents.length === 0)
    return <p className="nexus-settings-hint">No agents yet. Create an agent first, then choose its model here.</p>;

  const enabledAdapters = adapters.filter(adapter => !adapter.disabled);

  return (
    <div className="nexus-settings-stack">
      {agents.map(agent => (
        <div key={agent.id} className="nexus-settings-card">
          <div className="nexus-settings-card-head">
            <AgentAvatar agent={agent} size={28} />
            <span className="nexus-settings-title">{agent.name}</span>
            <span className="nexus-settings-current">Current: {agent.adapterType}</span>
          </div>
          <div className="nexus-settings-grid">
            {enabledAdapters.map(adapter => {
              const selected = adapter.type === agent.adapterType;
              return (
                <button
                  key={adapter.type}
                  type="button"
                  className={`nexus-option-card${selected ? " nexus-option-card--selected" : ""}`}
                  disabled={selected || updateAgent.isPending}
                  onClick={() => updateAgent.mutate({ agentId: agent.id, adapterType: adapter.type })}
                >
                  <span className="nexus-option-card-title">{adapter.label}</span>
                  <span className="nexus-option-card-sub">
                    {adapter.modelsCount > 0 ? `${adapter.modelsCount} models` : "Available"}
                  </span>
                  {selected && <span className="nexus-option-card-mark">✓ Active</span>}
                </button>
              );
            })}
            {enabledAdapters.length === 0 && (
              <p className="nexus-settings-hint">No models are currently available. Check the API keys section.</p>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

/* ---------- API Keys ---------- */

function KeysSection({ companyId, secrets, loading }: {
  companyId: string | null;
  secrets: Array<{ id: string; name: string; key: string; status: string }>;
  loading: boolean;
}) {
  const { pushToast } = useToastActions();
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [value, setValue] = useState("");
  const valueRef = useRef<HTMLInputElement>(null);

  const createSecret = useMutation({
    mutationFn: async () => {
      if (!companyId) throw new Error("No company selected");
      if (!name.trim() || !value.trim()) throw new Error("Give the key a name and a value.");
      return secretsApi.create(companyId, { name: name.trim(), value: value.trim() });
    },
    onSuccess: () => {
      setName("");
      setValue("");
      void queryClient.invalidateQueries({ queryKey: ["nexus", "secrets"] });
      pushToast({ title: "Key saved", body: "The API key was saved securely. It will not be shown again.", tone: "success" });
    },
    onError: cause => {
      pushToast({ title: "Couldn't save the key", body: describeError(cause).body, tone: "error" });
    },
  });

  const disableSecret = useMutation({
    mutationFn: (id: string) => secretsApi.disable(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["nexus", "secrets"] });
      pushToast({ title: "Key turned off", body: "The key is disabled.", tone: "success" });
    },
    onError: cause => {
      pushToast({ title: "Couldn't update the key", body: describeError(cause).body, tone: "error" });
    },
  });

  if (!companyId) return <p className="nexus-settings-hint">Select a workspace first.</p>;
  if (loading) return <p className="nexus-settings-hint">Loading keys…</p>;

  return (
    <div className="nexus-settings-stack">
      <div className="nexus-settings-card">
        <h2 className="nexus-settings-card-title">Add an API key</h2>
        <label className="nexus-field">
          <span className="nexus-field-label">Key name</span>
          <input
            className="nexus-input-field nexus-input-field--block"
            value={name}
            onChange={event => setName(event.target.value)}
            placeholder="e.g. OpenRouter"
          />
        </label>
        <label className="nexus-field">
          <span className="nexus-field-label">Key value</span>
          <input
            ref={valueRef}
            className="nexus-input-field nexus-input-field--block"
            type="password"
            value={value}
            onChange={event => setValue(event.target.value)}
            placeholder="Paste the key here"
          />
        </label>
        <button
          type="button"
          className="nexus-button"
          disabled={createSecret.isPending}
          onClick={() => createSecret.mutate()}
        >
          Save key
        </button>
        <p className="nexus-settings-hint">For security, a saved key is never displayed again.</p>
      </div>

      <div className="nexus-settings-card">
        <h2 className="nexus-settings-card-title">Saved keys</h2>
        {secrets.length === 0 && <p className="nexus-settings-hint">No keys saved yet.</p>}
        {secrets.map(secret => (
          <div key={secret.id} className="nexus-list-row">
            <span className="nexus-list-row-title">{secret.name}</span>
            <span className="nexus-list-row-sub">{secret.status === "active" ? "Active" : "Off"}</span>
            {secret.status === "active" ? (
              <button
                type="button"
                className="nexus-button nexus-button--subtle"
                disabled={disableSecret.isPending}
                onClick={() => disableSecret.mutate(secret.id)}
              >
                Turn off
              </button>
            ) : (
              <span className="nexus-list-row-note">••••••••</span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/* ---------- Connections (Connectors & integrations) ---------- */

function ConnectionsSection() {
  return (
    <div className="nexus-settings-stack">
      <div className="nexus-settings-card">
        <h2 className="nexus-settings-card-title">Connections</h2>
        <p className="nexus-settings-hint">
          Tools and integrations are managed in the Tools &amp; integrations catalog. The button below opens it.
        </p>
        <a className="nexus-button" href="/apps">Open Tools &amp; integrations</a>
      </div>
    </div>
  );
}

/* ---------- Appearance ---------- */

function AppearanceSection() {
  const { theme, setTheme } = useTheme();
  const OPTIONS: Array<{ id: "dark" | "light" | "mono"; label: string; hint: string }> = [
    { id: "dark", label: "Dark graphite", hint: "The premium default." },
    { id: "light", label: "Light", hint: "Soft off-white." },
    { id: "mono", label: "Black & white", hint: "Pure monochrome." },
  ];
  return (
    <div className="nexus-settings-stack">
      <div className="nexus-settings-card">
        <h2 className="nexus-settings-card-title">Theme</h2>
        <div className="nexus-settings-grid">
          {OPTIONS.map(option => {
            const selected = theme === option.id;
            return (
              <button
                key={option.id}
                type="button"
                className={`nexus-option-card${selected ? " nexus-option-card--selected" : ""}`}
                onClick={() => setTheme(option.id)}
              >
                <span className="nexus-option-card-title">{option.label}</span>
                <span className="nexus-option-card-sub">{option.hint}</span>
                {selected && <span className="nexus-option-card-mark">✓ Active</span>}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/* ---------- Agent Appearance Designer ---------- */

function AgentDesignerSection({ agents, loading, onSaved }: {
  agents: Agent[];
  loading: boolean;
  onSaved: () => void;
}) {
  const { pushToast } = useToastActions();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const agent = useMemo(
    () => agents.find(item => item.id === selectedId) ?? agents[0],
    [agents, selectedId],
  );

  const saveName = useMutation({
    mutationFn: async () => {
      if (!agent) throw new Error("Select an agent first");
      if (!name.trim()) throw new Error("Enter a name.");
      return agentsApi.update(agent.id, { name: name.trim() }, undefined);
    },
    onSuccess: () => {
      onSaved();
      pushToast({ title: "Name saved", body: "The agent's name was updated.", tone: "success" });
    },
    onError: cause => {
      pushToast({ title: "Couldn't save the name", body: describeError(cause).body, tone: "error" });
    },
  });

  const uploadAvatar = useMutation({
    mutationFn: async (file: File) => {
      if (!agent) throw new Error("Select an agent first");
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error("Couldn't read the image"));
        reader.readAsDataURL(file);
      });
      const base64 = dataUrl.split(",")[1] ?? "";
      return agentsApi.setAvatar(agent.companyId, agent.id, base64);
    },
    onSuccess: () => {
      onSaved();
      pushToast({ title: "Picture saved", body: "The agent's picture was updated.", tone: "success" });
    },
    onError: cause => {
      pushToast({ title: "Couldn't save the picture", body: describeError(cause).body, tone: "error" });
    },
  });

  if (loading) return <p className="nexus-settings-hint">Loading agents…</p>;
  if (agents.length === 0)
    return <p className="nexus-settings-hint">No agents yet. Create an agent first to design its look.</p>;

  return (
    <div className="nexus-settings-stack">
      <div className="nexus-settings-card">
        <h2 className="nexus-settings-card-title">Choose an agent</h2>
        <div className="nexus-agent-picker">
          {agents.map(item => {
            const selected = agent?.id === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`nexus-agent-chip${selected ? " nexus-agent-chip--selected" : ""}`}
                onClick={() => {
                  setSelectedId(item.id);
                  setName("");
                }}
              >
                <AgentAvatar agent={item} size={28} />
                <span>{item.name}</span>
              </button>
            );
          })}
        </div>
      </div>

      {agent && (
        <>
          <div className="nexus-settings-card">
            <h2 className="nexus-settings-card-title">Live preview</h2>
            <div className="nexus-preview-row">
              <AgentAvatar agent={agent} size={96} />
              <div className="nexus-preview-meta">
                <span className="nexus-preview-name">{name.trim() || agent.name}</span>
                <span className="nexus-preview-status">{agent.status}</span>
              </div>
            </div>
          </div>

          <div className="nexus-settings-card">
            <h2 className="nexus-settings-card-title">Name</h2>
            <input
              className="nexus-input-field nexus-input-field--block"
              value={name}
              onChange={event => setName(event.target.value)}
              placeholder={agent.name}
            />
            <button
              type="button"
              className="nexus-button"
              disabled={saveName.isPending || !name.trim()}
              onClick={() => saveName.mutate()}
            >
              Save name
            </button>
          </div>

          <div className="nexus-settings-card">
            <h2 className="nexus-settings-card-title">Profile picture</h2>
            <p className="nexus-settings-hint">Upload a square image. You can see it in the preview above before it saves.</p>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="nexus-file-input"
              onChange={event => {
                const file = event.target.files?.[0];
                if (file) uploadAvatar.mutate(file);
              }}
            />
            <button
              type="button"
              className="nexus-button"
              disabled={uploadAvatar.isPending}
              onClick={() => fileRef.current?.click()}
            >
              {uploadAvatar.isPending ? "Uploading…" : "Choose picture"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
