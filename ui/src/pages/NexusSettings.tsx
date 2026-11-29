// The simplified Settings surface lives in NexusSettingsPanel (opened from the
// NEXUS sidebar and the mobile bottom nav). This module previously held a
// standalone settings page; it now simply re-exports the panel so any older
// import keeps resolving.
export { NexusSettingsPanel as NexusSettings } from "@/nexus/NexusSettingsPanel";
