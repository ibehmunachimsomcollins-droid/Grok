import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { agentsApi } from "@/api/agents";
import { adaptersApi } from "@/api/adapters";
import { aiConnectionsApi } from "@/api/ai-connections";
import { AiProviderSetup } from "@/components/ai-connections/AiProviderSetup";
import { useCompany } from "@/context/CompanyContext";
import { useToastActions } from "@/context/ToastContext";
import { useTheme } from "@/context/ThemeContext";
import { describeError } from "@/api/errors";
import { queryKeys } from "@/lib/queryKeys";
import { AgentAvatar } from "@/components/AgentAvatar";
import type { Agent, AiConnectionBinding } from "@paperclipai/shared";

type Section = "model" | "connections" | "integrations" | "appearance" | "agent";

const SECTIONS: Array<{ id: Section; label: string }> = [
  { id: "appearance", label: "Appearance" },
  { id: "model", label: "AI Model" },
  { id: "connections", label: "Connections" },
  { id: "integrations", label: "Integrations" },
  { id: "agent", label: "Agent Design" },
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
          {section === "connections" && <ConnectionsSection />}
          {section === "integrations" && <IntegrationsSection />}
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
  return { selectedCompanyId, agents, adapters };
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

/* ---------- Real AI account connection ---------- */

function ConnectionsSection() {
  const { selectedCompanyId } = useCompany();
  const queryClient = useQueryClient();
  const { pushToast } = useToastActions();
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!selectedCompanyId) return <p className="nexus-settings-hint">Select a workspace first.</p>;

  const finishConnection = async (binding: Exclude<AiConnectionBinding, { mode: "responsible_user" }>) => {
    try {
      if (binding.mode !== "delegated") throw new Error("A private personal connection is required for this agent.");
      await aiConnectionsApi.setDefault(selectedCompanyId, binding.grantId);
      await queryClient.invalidateQueries({ queryKey: ["ai-connections", selectedCompanyId] });
      await queryClient.invalidateQueries({ queryKey: ["agents"] });
      setConnecting(false);
      setError(null);
      pushToast({ title: "AI account connected", body: "Your personal provider default is saved. The agent can now use this account.", tone: "success" });
    } catch (cause) {
      const message = describeError(cause).body;
      setError(message);
      pushToast({ title: "Connection saved, but default was not set", body: message, tone: "error" });
    }
  };

  return (
    <div className="nexus-settings-stack">
      {connecting ? (
        <div className="nexus-settings-card">
          <div className="nexus-settings-card-head">
            <h3 className="nexus-settings-card-title">Connect an AI provider</h3>
            <button type="button" className="nexus-button nexus-button--subtle" onClick={() => { setConnecting(false); setError(null); }}>Cancel</button>
          </div>
          <AiProviderSetup
            companyId={selectedCompanyId}
            personalOnly
            onCancel={() => { setConnecting(false); setError(null); }}
            onComplete={finishConnection}
          />
          {error && <p className="nexus-settings-error" role="alert">{error}</p>}
        </div>
      ) : (
        <div className="nexus-settings-card">
          <h3 className="nexus-settings-card-title">Your AI account</h3>
          <p className="nexus-settings-hint">
            Add your provider account here and make it your personal default. This is the credential the agent's “Responsible user's default” setting actually reads.
          </p>
          <button type="button" className="nexus-button" onClick={() => { setConnecting(true); setError(null); }}>
            Connect AI provider
          </button>
          <p className="nexus-settings-hint">
            Important: the old API Keys field stored generic workspace secrets. It did not connect a model provider, so adding a key there alone could not authenticate Dan. Existing saved secrets have not been deleted.
          </p>
        </div>
      )}
    </div>
  );
}

/* ---------- Integrations ---------- */

function IntegrationsSection() {
  return (
    <div className="nexus-settings-stack">
      <div className="nexus-settings-card">
        <h3 className="nexus-settings-card-title">Tools and integrations</h3>
        <p className="nexus-settings-hint">
          Connect the external tools and services your agent is allowed to use.
        </p>
        <a className="nexus-button" href="/apps">Open integrations</a>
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
