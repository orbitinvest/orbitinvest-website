import React, { useEffect, useMemo, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  FlaskConical,
  Lock,
  PauseCircle,
  PlayCircle,
  RotateCcw,
  Save,
  Send,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { getFirebaseIdToken } from '../lib/firebaseAuth';
import {
  AdminAiAssistantDoc,
  AdminAiVersionDoc,
  AdminWorkspaceSnapshot,
  GovernedAiAssistantKey,
  superAdminCreateAiDraftVersion,
  superAdminPublishAiVersion,
  superAdminToggleAiKillSwitch,
  superAdminUpdateAiPermissions,
} from '../lib/firestoreAdmin';

interface AdminAICommandCentreProps {
  adminUid: string;
  isSuperAdmin: boolean;
  assistants: AdminAiAssistantDoc[];
  versions: AdminAiVersionDoc[];
  auditLogs: AdminWorkspaceSnapshot['aiAuditLogs'];
  onRefresh: () => Promise<void>;
}

const MODEL_OPTIONS = [
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (Recommended)' },
  { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash Lite' },
  { id: 'gemini-4-neon', label: 'Gemini 4 Neon' },
  { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon' },
  { id: 'gemini-4-argon', label: 'Gemini 4 Argon' },
];

const ROLE_OPTIONS: Array<{ id: string; label: string }> = [
  { id: 'public', label: 'Public Visitors' },
  { id: 'customer', label: 'Verified Customers' },
  { id: 'admin', label: 'Administrators' },
  { id: 'super_admin', label: 'Super Admin' },
];

export function AdminAICommandCentre({
  adminUid,
  isSuperAdmin,
  assistants,
  versions,
  auditLogs,
  onRefresh,
}: AdminAICommandCentreProps) {
  const orderedAssistants = useMemo(() => {
    const order: Record<GovernedAiAssistantKey, number> = {
      orbit_ai: 1,
      orbit_intelligence: 2,
      orbit_admin_copilot: 3,
    };
    return [...assistants].sort((a, b) => (order[a.key] || 99) - (order[b.key] || 99));
  }, [assistants]);

  const [selectedKey, setSelectedKey] = useState<GovernedAiAssistantKey>(
    orderedAssistants[0]?.key || 'orbit_ai'
  );

  const activeAssistant = useMemo(
    () => orderedAssistants.find((a) => a.key === selectedKey) || orderedAssistants[0],
    [orderedAssistants, selectedKey]
  );

  const assistantVersions = useMemo(
    () =>
      activeAssistant
        ? versions.filter((v) => v.assistantKey === activeAssistant.key)
        : [],
    [versions, activeAssistant]
  );

  const [systemPrompt, setSystemPrompt] = useState('');
  const [knowledgeContent, setKnowledgeContent] = useState('');
  const [educationContent, setEducationContent] = useState('');
  const [modelAlias, setModelAlias] = useState('gemini-4-hydrogen');
  const [maxOutputTokens, setMaxOutputTokens] = useState(1000);
  const [changeNote, setChangeNote] = useState('Super Admin prompt & script refinement');

  // Permissions & capabilities fields
  const [allowedRoles, setAllowedRoles] = useState<string[]>(['super_admin']);
  const [allowedToolsText, setAllowedToolsText] = useState('');
  const [disallowedActionsText, setDisallowedActionsText] = useState('');
  const [dailyUserLimit, setDailyUserLimit] = useState(60);
  const [requireDisclaimer, setRequireDisclaimer] = useState(true);
  const [disclaimerText, setDisclaimerText] = useState('');

  const [sandboxInput, setSandboxInput] = useState('');
  const [sandboxReply, setSandboxReply] = useState('');
  const [sandboxMeta, setSandboxMeta] = useState('');

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!activeAssistant) return;
    setSystemPrompt(activeAssistant.publishedPrompt || '');
    setKnowledgeContent(activeAssistant.publishedKnowledge || '');
    setEducationContent(activeAssistant.publishedEducation || '');
    setModelAlias(activeAssistant.modelAlias || 'gemini-4-hydrogen');
    setMaxOutputTokens(activeAssistant.maxOutputTokens || 1000);
    setAllowedRoles(
      activeAssistant.allowedRoles && activeAssistant.allowedRoles.length > 0
        ? activeAssistant.allowedRoles
        : activeAssistant.key === 'orbit_admin_copilot'
          ? ['super_admin']
          : activeAssistant.key === 'orbit_intelligence'
            ? ['customer', 'admin', 'super_admin']
            : ['public', 'customer', 'admin', 'super_admin']
    );
    setAllowedToolsText((activeAssistant.allowedTools || []).join(', '));
    setDisallowedActionsText((activeAssistant.disallowedActions || []).join(', '));
    setDailyUserLimit(activeAssistant.dailyUserLimit || 60);
    setRequireDisclaimer(activeAssistant.requireDisclaimer !== false);
    setDisclaimerText(activeAssistant.disclaimerText || '');
  }, [activeAssistant?.key, activeAssistant?.activeVersionId, activeAssistant?.updatedAt]);

  const selectAssistant = (assistant: AdminAiAssistantDoc) => {
    setSelectedKey(assistant.key);
    setSandboxReply('');
    setSandboxMeta('');
    setMessage('');
    setError('');
  };

  const toggleRole = (roleId: string) => {
    if (!activeAssistant || activeAssistant.key === 'orbit_admin_copilot') return;
    setAllowedRoles((prev) => {
      if (prev.includes(roleId)) {
        const next = prev.filter((r) => r !== roleId);
        return next.length > 0 ? next : ['super_admin'];
      }
      return [...prev, roleId];
    });
  };

  const parseCsvList = (raw: string): string[] =>
    raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 30);

  const handleSaveDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin || !activeAssistant) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const maxVer = assistantVersions.reduce((m, v) => Math.max(m, v.versionNumber), 1);
      const { versionId } = await superAdminCreateAiDraftVersion({
        adminUid,
        assistantKey: activeAssistant.key,
        nextVersionNumber: maxVer + 1,
        systemPrompt,
        knowledgeContent,
        educationContent,
        allowedRoles: activeAssistant.key === 'orbit_admin_copilot' ? ['super_admin'] : allowedRoles,
        allowedTools: parseCsvList(allowedToolsText),
        disallowedActions: parseCsvList(disallowedActionsText),
        modelAlias,
        temperature: activeAssistant.temperature ?? 0.25,
        maxOutputTokens,
        changeNote,
      });
      setMessage(`Saved draft version ${versionId}. Test in Sandbox before approving & publishing live.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save draft.');
    } finally {
      setBusy(false);
    }
  };

  const handleSavePermissions = async () => {
    if (!isSuperAdmin || !activeAssistant) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await superAdminUpdateAiPermissions({
        adminUid,
        assistant: activeAssistant,
        allowedRoles: activeAssistant.key === 'orbit_admin_copilot' ? ['super_admin'] : allowedRoles,
        allowedTools: parseCsvList(allowedToolsText),
        disallowedActions: parseCsvList(disallowedActionsText),
        dailyUserLimit,
        requireDisclaimer,
        disclaimerText,
        reason: `Updated permissions & capabilities for ${activeAssistant.displayName}`,
      });
      setMessage(`Saved permissions, capabilities, and safety guardrails for ${activeAssistant.displayName}.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save AI permissions.');
    } finally {
      setBusy(false);
    }
  };

  const handleSandboxTest = async () => {
    if (!isSuperAdmin || !activeAssistant || !sandboxInput.trim()) return;
    setBusy(true);
    setError('');
    setSandboxReply('');
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 45_000);
    try {
      const token = await getFirebaseIdToken();
      if (!token) throw new Error('Firebase authentication token missing.');
      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          assistantKey: activeAssistant.key,
          message: sandboxInput.trim(),
          mode: 'sandbox',
          draftOverride: {
            model: modelAlias,
            systemPrompt,
            knowledgeContent,
            educationContent,
            disclaimerText,
            requireDisclaimer,
            maxOutputTokens,
          },
        }),
      });
      const rawText = await res.text();
      let data: { reply?: string; model?: string; latencyMs?: number; estimatedTokens?: number; error?: string } = {};
      try {
        data = rawText ? (JSON.parse(rawText) as typeof data) : {};
      } catch {
        data = { error: `Sandbox request failed (HTTP ${res.status}).` };
      }
      if (!res.ok) throw new Error(data.error || 'Sandbox request failed.');
      setSandboxReply(String(data.reply || '').trim());
      setSandboxMeta(`Sandbox Model: ${data.model} · ${data.latencyMs}ms · ~${data.estimatedTokens} tokens`);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setError('Sandbox request timed out after 45 seconds. Please retry.');
      } else {
        setError(err instanceof Error ? err.message : 'Sandbox chat error.');
      }
    } finally {
      window.clearTimeout(timeoutId);
      setBusy(false);
    }
  };

  const handlePublishVersion = async (ver: AdminAiVersionDoc) => {
    if (!isSuperAdmin || !activeAssistant) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await superAdminPublishAiVersion({
        adminUid,
        assistant: activeAssistant,
        version: ver,
        reason: `Super Admin approved & published version v${ver.versionNumber}`,
      });
      setMessage(`Approved & published ${activeAssistant.displayName} v${ver.versionNumber} live.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to publish AI version.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleKillSwitch = async (assistant: AdminAiAssistantDoc) => {
    if (!isSuperAdmin) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await superAdminToggleAiKillSwitch({
        adminUid,
        assistantKey: assistant.key,
        killSwitch: !assistant.killSwitch,
        reason: !assistant.killSwitch ? 'Emergency Super Admin AI pause' : 'Resumed by Super Admin',
      });
      setMessage(
        `${assistant.displayName} is now ${!assistant.killSwitch ? 'PAUSED (Kill-Switch Active)' : 'ACTIVE'}.`
      );
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kill-switch toggle failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-amber-500/35 bg-[#0B152C] p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-widest text-amber-400">
            Super Admin AI Command Centre
          </span>
          <h2 className="font-display text-xl font-bold text-white mt-0.5 flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-amber-400" />
            Governed AI Assistants (3 Assistants)
          </h2>
          <p className="text-xs text-slate-400 mt-1 max-w-3xl">
            Control instructions, approved knowledge, customer support scripts, role permissions, capabilities, Draft → Sandbox → Approval versioning, instant rollback, and kill-switches across all three ORBITINVEST AI assistants. Immutable safety guardrails prohibit invented policies, return guarantees, or autonomous financial execution.
          </p>
        </div>
      </div>

      {!isSuperAdmin && (
        <div className="p-3.5 rounded-lg border border-amber-500/40 bg-amber-500/10 text-xs text-amber-200 flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          Super Administrator authorization is required to edit instructions, scripts, permissions, run sandbox tests, or toggle kill-switches.
        </div>
      )}

      {error && (
        <div className="p-3 rounded-lg border border-red-500/40 bg-red-950/50 text-xs text-red-200">
          {error}
        </div>
      )}
      {message && (
        <div className="p-3 rounded-lg border border-emerald-500/40 bg-emerald-950/50 text-xs text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{message}</span>
        </div>
      )}

      {/* 3 Assistant Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {orderedAssistants.map((a) => {
          const isSelected = activeAssistant?.key === a.key;
          return (
            <div
              key={a.key}
              className={`rounded-xl border p-4 space-y-3 transition-colors ${
                isSelected
                  ? 'border-amber-400 bg-[#0D1A36]'
                  : 'border-[#1E3158] bg-[#0B152C] hover:border-amber-500/40'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <button
                  type="button"
                  onClick={() => selectAssistant(a)}
                  className="text-start cursor-pointer"
                >
                  <div className="flex items-center gap-2">
                    <Bot className="h-4 w-4 text-amber-400 shrink-0" />
                    <span className="font-display text-sm font-bold text-white">{a.displayName}</span>
                  </div>
                  <span className="font-mono text-[10px] text-slate-400 block mt-0.5">
                    {a.key} · {a.audience}
                  </span>
                </button>
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase shrink-0 ${
                    a.killSwitch
                      ? 'bg-red-500/20 text-red-300'
                      : a.status === 'published'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-amber-500/20 text-amber-300'
                  }`}
                >
                  {a.killSwitch ? 'Killed' : a.status}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#162647] text-[11px]">
                <span className="font-mono text-sky-300">{a.modelAlias}</span>
                {isSuperAdmin && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleToggleKillSwitch(a)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                      a.killSwitch
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-red-500/15 text-red-300'
                    }`}
                  >
                    {a.killSwitch ? (
                      <>
                        <PlayCircle className="h-3.5 w-3.5" /> Resume
                      </>
                    ) : (
                      <>
                        <PauseCircle className="h-3.5 w-3.5" /> Kill-Switch
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {activeAssistant && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Instructions, Knowledge, Support Scripts & Permissions */}
          <div className="lg:col-span-7 space-y-5">
            <form
              onSubmit={handleSaveDraft}
              className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-4 text-xs"
            >
              <div className="flex items-center justify-between border-b border-[#1E3158] pb-3">
                <h3 className="font-display text-sm font-bold text-white">
                  1. Instructions, Knowledge &amp; Support Scripts — {activeAssistant.displayName}
                </h3>
                <span className="font-mono text-[10px] text-amber-300">
                  Active: {activeAssistant.activeVersionId || 'default'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1">Gemini Model Alias</label>
                  <select
                    value={modelAlias}
                    onChange={(e) => setModelAlias(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#24385E] bg-[#060D1F] text-white"
                  >
                    {MODEL_OPTIONS.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Max Output Tokens</label>
                  <input
                    type="number"
                    min={256}
                    max={4096}
                    value={maxOutputTokens}
                    onChange={(e) => setMaxOutputTokens(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg border border-[#24385E] bg-[#060D1F] font-mono text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-400 mb-1">System Instructions &amp; Persona</label>
                <textarea
                  rows={4}
                  required
                  value={systemPrompt}
                  onChange={(e) => setSystemPrompt(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#24385E] bg-[#060D1F] text-white"
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Approved Knowledge Base</label>
                <textarea
                  rows={3}
                  value={knowledgeContent}
                  onChange={(e) => setKnowledgeContent(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#24385E] bg-[#060D1F] text-white"
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1">
                  AI Scripts &amp; Customer Support Explanations
                </label>
                <textarea
                  rows={3}
                  value={educationContent}
                  onChange={(e) => setEducationContent(e.target.value)}
                  placeholder="Standardized customer support responses, policy explanations, and approved scripts..."
                  className="w-full px-3 py-2 rounded-lg border border-[#24385E] bg-[#060D1F] text-white"
                />
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="text"
                  value={changeNote}
                  onChange={(e) => setChangeNote(e.target.value)}
                  placeholder="Version change note"
                  className="flex-1 min-w-[180px] px-3 py-2 rounded-lg border border-[#24385E] bg-[#060D1F] text-white"
                />
                <button
                  type="submit"
                  disabled={busy || !isSuperAdmin}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-[#060D1F] font-bold cursor-pointer"
                >
                  <Save className="h-3.5 w-3.5" />
                  Save Draft Version
                </button>
              </div>
            </form>

            {/* Permissions & Capabilities Panel */}
            <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-4 text-xs">
              <div className="flex items-center justify-between border-b border-[#1E3158] pb-3">
                <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
                  <Lock className="h-4 w-4 text-amber-400" />
                  2. Permissions, Capabilities &amp; Safety Guardrails
                </h3>
                {activeAssistant.key === 'orbit_admin_copilot' && (
                  <span className="font-mono text-[10px] text-amber-300">Locked to Super Admin</span>
                )}
              </div>

              <div>
                <span className="block text-slate-400 mb-1.5">Allowed Access Roles</span>
                <div className="flex flex-wrap gap-2">
                  {ROLE_OPTIONS.map((role) => {
                    const checked = allowedRoles.includes(role.id);
                    const locked = activeAssistant.key === 'orbit_admin_copilot';
                    return (
                      <label
                        key={role.id}
                        className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs ${
                          checked
                            ? 'border-amber-400/60 bg-amber-500/15 text-amber-200'
                            : 'border-[#24385E] bg-[#060D1F] text-slate-400'
                        } ${locked ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
                      >
                        <input
                          type="checkbox"
                          disabled={locked || !isSuperAdmin}
                          checked={checked}
                          onChange={() => toggleRole(role.id)}
                          className="accent-amber-500"
                        />
                        <span>{role.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1">
                    Allowed Capabilities / Tools (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={allowedToolsText}
                    onChange={(e) => setAllowedToolsText(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#24385E] bg-[#060D1F] font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">
                    Disallowed Actions (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={disallowedActionsText}
                    onChange={(e) => setDisallowedActionsText(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#24385E] bg-[#060D1F] font-mono text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <div>
                  <label className="block text-slate-400 mb-1">Daily Request Limit / User</label>
                  <input
                    type="number"
                    min={1}
                    max={10000}
                    value={dailyUserLimit}
                    onChange={(e) => setDailyUserLimit(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg border border-[#24385E] bg-[#060D1F] font-mono text-white"
                  />
                </div>
                <label className="sm:col-span-2 inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-[#24385E] bg-[#060D1F] text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={requireDisclaimer}
                    onChange={(e) => setRequireDisclaimer(e.target.checked)}
                    className="accent-amber-500"
                  />
                  <span>Require non-advisory compliance disclaimer on every reply</span>
                </label>
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Mandatory Disclaimer Text</label>
                <input
                  type="text"
                  value={disclaimerText}
                  onChange={(e) => setDisclaimerText(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#24385E] bg-[#060D1F] text-white"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={busy || !isSuperAdmin}
                  onClick={() => void handleSavePermissions()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-amber-400/50 bg-amber-500/15 hover:bg-amber-500/25 disabled:opacity-50 text-amber-200 font-bold cursor-pointer"
                >
                  <Save className="h-3.5 w-3.5" />
                  Save Permissions &amp; Guardrails
                </button>
              </div>
            </div>
          </div>

          {/* Live Sandbox Tester & Version Approval / Rollback */}
          <div className="lg:col-span-5 space-y-5">
            <div className="rounded-xl border border-sky-500/35 bg-[#0B152C] p-5 space-y-3 text-xs">
              <div className="flex items-center gap-2 border-b border-[#1E3158] pb-2.5">
                <FlaskConical className="h-4 w-4 text-sky-400" />
                <h3 className="font-display text-sm font-bold text-white">
                  3. Sandbox Test Harness
                </h3>
              </div>
              <p className="text-[11px] text-slate-400">
                Test unsaved draft instructions, knowledge, and scripts against the server-side Gemini gateway before approving for live users.
              </p>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={sandboxInput}
                  onChange={(e) => setSandboxInput(e.target.value)}
                  placeholder={`Ask ${activeAssistant.displayName} in sandbox mode...`}
                  className="flex-1 px-3 py-2 rounded-lg border border-[#24385E] bg-[#060D1F] text-white"
                />
                <button
                  type="button"
                  disabled={busy || !isSuperAdmin || !sandboxInput.trim()}
                  onClick={() => void handleSandboxTest()}
                  className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-[#060D1F] font-bold cursor-pointer"
                >
                  <Send className="h-3.5 w-3.5" />
                  Test
                </button>
              </div>
              {sandboxMeta && (
                <p className="font-mono text-[10px] text-amber-300">{sandboxMeta}</p>
              )}
              {sandboxReply && (
                <div className="p-3 rounded-lg border border-[#1E3158] bg-[#060D1F] text-slate-200 whitespace-pre-wrap max-h-52 overflow-y-auto leading-relaxed">
                  {sandboxReply}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-3 text-xs">
              <h3 className="font-display text-sm font-bold text-white">
                4. Versioning, Approval &amp; Instant Rollback ({assistantVersions.length})
              </h3>
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {assistantVersions.length === 0 ? (
                  <p className="text-slate-400">Save a draft on the left to create version history.</p>
                ) : (
                  assistantVersions.map((ver) => (
                    <div
                      key={ver.versionId}
                      className="p-3 rounded-lg border border-[#1E3158] bg-[#060D1F] flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <span className="font-mono font-bold text-white">
                          v{ver.versionNumber} · {ver.stage}
                        </span>
                        <p className="text-[11px] text-slate-400 truncate">{ver.changeNote}</p>
                      </div>
                      {isSuperAdmin && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handlePublishVersion(ver)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 font-semibold shrink-0 cursor-pointer"
                        >
                          <RotateCcw className="h-3 w-3" />
                          Approve &amp; Publish
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {auditLogs.length > 0 && (
        <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-3 text-xs">
          <h3 className="font-display text-sm font-bold text-white">AI Governance Audit Trail</h3>
          <div className="overflow-x-auto max-h-48">
            <table className="w-full text-start border-collapse">
              <thead>
                <tr className="border-b border-[#1E3158] text-slate-400">
                  <th className="py-2 px-3 text-start">Assistant</th>
                  <th className="py-2 px-3 text-start">Action</th>
                  <th className="py-2 px-3 text-start">Reason</th>
                  <th className="py-2 px-3 text-end">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#162647]">
                {auditLogs.slice(0, 15).map((log) => (
                  <tr key={log.id}>
                    <td className="py-2 px-3 font-mono text-amber-300">{log.assistantKey}</td>
                    <td className="py-2 px-3 font-mono text-slate-200">{log.action}</td>
                    <td className="py-2 px-3 text-slate-400">{log.reason}</td>
                    <td className="py-2 px-3 text-end font-mono text-slate-500">
                      {(log.createdAt || '').slice(0, 16)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
