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

const SECTIONS: Array<{ id: Section; label: string }> = [
  { id: "model", label: "AI Model" },
  { id: "keys", label: "API Keys" },
  { id: "connections", label: "Connections" },
  { id: "appearance", label: "Appearance" },
  { id: "agent", label: "Agent Look" },
];

/**
 * Slide-over settings panel: one obvious Settings place, five plain-English
 * categories. Every control is wired to the existing backend APIs.
 */
export function NexusSettingsPanel({ onClose }: { onClose: () => void }) {
  const [section, setSection] = useState<Section>("model");

  return (
    <div className="nexus-settings-overlay" role="dialog" aria-modal="true" aria-label="Settings">
      <button type="button" className="nexus-settings-scrim" aria-label="Close settings" onClick={onClose} />
      <div className="nexus-settings-panel">
        <div className="nexus-settings-panel-head">
          <h2 className="nexus-settings-panel-title">Settings</h2>
          <button type="button" className="nexus-settings-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <div className="nexus-settings-tabs" role="tablist">
          {SECTIONS.map(item => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={section === item.id}
              className={`nexus-settings-tab${section === item.id ? " nexus-settings-tab--active" : ""}`}
              onClick={() => setSection(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="nexus-settings-panel-body">
          {section === "model" && <ModelSection />}
          {section === "keys" && <KeysSection />}
          {section === "connections" && <ConnectionsSection />}
          {section === "appearance" && <AppearanceSection />}
          {section === "agent" && <AgentDesignerSection />}
        </div>
      </div>
    </div>
  );
}

/* ---------- Shared data hook ---------- */

function useSettingsData() {
  const { selectedCompanyId } = useCompany();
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
  return { selectedCompanyId, agents, adapters, secrets };
}

/* ---------- AI Model ---------- */

function ModelSection() {
  const { pushToast } = useToastActions();
  const queryClient = useQueryClient();
  const { agents, adapters } = useSettingsData();
  const activeAgents = (agents.data ?? []).filter(agent => agent.status !== "terminated");
  const enabledAdapters = (adapters.data ?? []).filter(adapter => !adapter.disabled);

  const updateAgent = useMutation({
    mutationFn: ({ agentId, adapterType }: { agentId: string; adapterType: string }) =>
      agentsApi.update(agentId, { adapterType }, undefined),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["agents"] });
      pushToast({ title: "Model changed", body: "The agent now uses the new model.", tone: "success" });
    },
    onError: cause => {
      pushToast({ title: "Model change failed", body: describeError(cause).body, tone: "error" });
    },
  });

  if (agents.isPending || adapters.isPending)
    return <p className="nexus-settings-hint">Loading models…</p>;
  if (agents.isError || adapters.isError)
    return <p className="nexus-settings-hint" role="alert">{describeError(agents.error ?? adapters.error).body}</p>;
  if (activeAgents.length === 0)
    return <p className="nexus-settings-hint">No agents yet. Create an agent first, then choose its model here.</p>;

  return (
    <div className="nexus-settings-stack">
      {activeAgents.map(agent => (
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
              <p className="nexus-settings-hint">No models available yet. Add an API key first.</p>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

/* ---------- API Keys ---------- */

function KeysSection() {
  const { pushToast } = useToastActions();
  const queryClient = useQueryClient();
  const { selectedCompanyId, secrets } = useSettingsData();
  const [name, setName] = useState("");
  const [value, setValue] = useState("");

  const createSecret = useMutation({
    mutationFn: async () => {
      if (!selectedCompanyId) throw new Error("No workspace selected");
      if (!name.trim() || !value.trim()) throw new Error("Give the key a name and a value.");
      return secretsApi.create(selectedCompanyId, { name: name.trim(), value: value.trim() });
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

  if (!selectedCompanyId) return <p className="nexus-settings-hint">Select a workspace first.</p>;
  if (secrets.isPending) return <p className="nexus-settings-hint">Loading keys…</p>;

  return (
    <div className="nexus-settings-stack">
      <div className="nexus-settings-card">
        <h3 className="nexus-settings-card-title">Add an API key</h3>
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
        <h3 className="nexus-settings-card-title">Saved keys</h3>
        {(secrets.data ?? []).length === 0 && <p className="nexus-settings-hint">No keys saved yet.</p>}
        {(secrets.data ?? []).map(secret => (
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

/* ---------- Connections ---------- */

function ConnectionsSection() {
  return (
    <div className="nexus-settings-stack">
      <div className="nexus-settings-card">
        <h3 className="nexus-settings-card-title">Connections</h3>
        <p className="nexus-settings-hint">
          Tools and integrations live in the Tools &amp; integrations catalog.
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
        <h3 className="nexus-settings-card-title">Theme</h3>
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

function AgentDesignerSection() {
  const { pushToast } = useToastActions();
  const queryClient = useQueryClient();
  const { agents } = useSettingsData();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const activeAgents = (agents.data ?? []).filter(agent => agent.status !== "terminated");
  const agent = useMemo(
    () => activeAgents.find(item => item.id === selectedId) ?? activeAgents[0],
    [activeAgents, selectedId],
  );

  const saveName = useMutation({
    mutationFn: async () => {
      if (!agent) throw new Error("Select an agent first");
      if (!name.trim()) throw new Error("Enter a name.");
      return agentsApi.update(agent.id, { name: name.trim() }, undefined);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["agents"] });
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
      void queryClient.invalidateQueries({ queryKey: ["agents"] });
      pushToast({ title: "Picture saved", body: "The agent's picture was updated.", tone: "success" });
    },
    onError: cause => {
      pushToast({ title: "Couldn't save the picture", body: describeError(cause).body, tone: "error" });
    },
  });

  if (agents.isPending) return <p className="nexus-settings-hint">Loading agents…</p>;
  if (activeAgents.length === 0)
    return <p className="nexus-settings-hint">No agents yet. Create an agent first to design its look.</p>;

  return (
    <div className="nexus-settings-stack">
      <div className="nexus-settings-card">
        <h3 className="nexus-settings-card-title">Choose an agent</h3>
        <div className="nexus-agent-picker">
          {activeAgents.map(item => {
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
            <h3 className="nexus-settings-card-title">Live preview</h3>
            <div className="nexus-preview-row">
              <AgentAvatar agent={agent} size={96} />
              <div className="nexus-preview-meta">
                <span className="nexus-preview-name">{name.trim() || agent.name}</span>
                <span className="nexus-preview-status">{agent.status}</span>
              </div>
            </div>
          </div>

          <div className="nexus-settings-card">
            <h3 className="nexus-settings-card-title">Name</h3>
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
            <h3 className="nexus-settings-card-title">Profile picture</h3>
            <p className="nexus-settings-hint">Upload a square image for this agent.</p>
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
