import React, { useState, useEffect } from 'react';
import { CyberIcon } from './CyberIcon';
import { Engagement, EngagementCustomField, EngagementMode, TargetRange } from '../types/pentest';

export function deriveAdCustomFields(
  domain: string,
  hostLabel?: string
): Array<{ key: string; value: string }> {
  const out: Array<{ key: string; value: string }> = [];
  const d = domain.trim().replace(/^\.+|\.+$/g, '');
  const h = (hostLabel || '').trim();
  const isIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(h);
  const cleanHost = h && !isIp ? h.split(/\s+/)[0] : '';

  if (cleanHost) {
    out.push({ key: 'HOSTNAME', value: cleanHost });
  }
  if (d) {
    const parts = d.split('.').map((p) => p.trim()).filter(Boolean);
    if (parts.length > 0) {
      out.push({ key: 'NETBIOS', value: parts[0].toUpperCase() });
    }
    if (parts.length >= 2) {
      out.push({ key: 'BASE_DN', value: parts.map((p) => `DC=${p}`).join(',') });
    }
    if (cleanHost && !cleanHost.includes('.')) {
      out.push({ key: 'FQDN', value: `${cleanHost.toLowerCase()}.${d}` });
    }
  }
  return out;
}

export interface PrimaryTargetInput {
  address: string;
  label: string;
}

interface NewEngagementModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (engagement: Engagement, primaryTarget?: PrimaryTargetInput) => Promise<void>;
  existingEngagement?: Engagement | null;
  initialMode?: EngagementMode;
  existingPrimaryHost?: { id: string; label: string; address: string } | null;
  onParseScopeRanges?: (scopeText: string) => Promise<TargetRange[]>;
  onPromoteToMulti?: (engagementId: string) => Promise<void>;
}

function parseScopeRangesClient(scopeText: string): TargetRange[] {
  if (!scopeText.trim()) return [];
  const rawLines = scopeText.split(/[\n\r,;]+/);
  const seen = new Set<string>();
  const out: TargetRange[] = [];
  let idx = 0;

  for (const raw of rawLines) {
    let line = raw.trim();
    if (!line || line.startsWith('#')) continue;

    let excluded = false;
    const lower = line.toLowerCase();
    if (line.startsWith('!')) {
      excluded = true;
      line = line.slice(1).trim();
    } else if (lower.startsWith('exclude:')) {
      excluded = true;
      line = line.slice('exclude:'.length).trim();
    } else if (lower.startsWith('out-of-scope:')) {
      excluded = true;
      line = line.slice('out-of-scope:'.length).trim();
    } else if (lower.startsWith('oos:')) {
      excluded = true;
      line = line.slice('oos:'.length).trim();
    }

    let label = '';
    let candidate = line;
    const colonIdx = line.indexOf(':');
    if (colonIdx > 0) {
      const left = line.slice(0, colonIdx).trim();
      const right = line.slice(colonIdx + 1).trim();
      if (right && /^\d{1,3}(\.\d{1,3}){3}(\/\d{1,2}|-\d{1,3}|-\d{1,3}(\.\d{1,3}){3})?$/.test(right)) {
        label = left;
        candidate = right;
      }
    }

    let notes = '';
    const parenMatch = candidate.match(/^(\S+)\s*\(([^)]+)\)$/);
    if (parenMatch) {
      candidate = parenMatch[1].trim();
      notes = parenMatch[2].trim();
    }

    if (!/^\d{1,3}(\.\d{1,3}){3}(\/\d{1,2}|-\d{1,3}|-\d{1,3}(\.\d{1,3}){3})?$/.test(candidate)) {
      continue;
    }

    const key = `${excluded}|${candidate.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    idx += 1;

    out.push({
      id: `range-${Date.now()}-${idx}`,
      label: label || notes || candidate,
      cidr: candidate,
      notes: notes || undefined,
      excluded,
    });
  }
  return out;
}

export const NewEngagementModal: React.FC<NewEngagementModalProps> = ({
  isOpen,
  onClose,
  onSave,
  existingEngagement,
  initialMode = 'multi',
  existingPrimaryHost,
  onParseScopeRanges,
  onPromoteToMulti,
}) => {
  const [mode, setMode] = useState<EngagementMode>(initialMode);
  const [name, setName] = useState('');
  const [defaultDomain, setDefaultDomain] = useState('');
  const [primaryTargetAddress, setPrimaryTargetAddress] = useState('');
  const [primaryTargetLabel, setPrimaryTargetLabel] = useState('');
  const [scope, setScope] = useState('');
  const [scopeRanges, setScopeRanges] = useState<TargetRange[]>([]);
  const [newRangeLabel, setNewRangeLabel] = useState('');
  const [newRangeCidr, setNewRangeCidr] = useState('');
  const [newRangeExcluded, setNewRangeExcluded] = useState(false);
  const [customFields, setCustomFields] = useState<EngagementCustomField[]>([]);
  const [newFieldKey, setNewFieldKey] = useState('');
  const [newFieldValue, setNewFieldValue] = useState('');
  const [timeframe, setTimeframe] = useState('');
  const [maxAttempts, setMaxAttempts] = useState(3);
  const [lockoutWindow, setLockoutWindow] = useState(30);
  const [enforceDelay, setEnforceDelay] = useState(5);
  const [warningThreshold, setWarningThreshold] = useState(80);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (existingEngagement) {
      setMode(existingEngagement.mode === 'single' ? 'single' : 'multi');
      setName(existingEngagement.name);
      setDefaultDomain(existingEngagement.defaultDomain || '');
      setPrimaryTargetAddress(existingPrimaryHost?.address || '');
      setPrimaryTargetLabel(existingPrimaryHost?.label || '');
      setScope(existingEngagement.scope || '');
      setScopeRanges(existingEngagement.scopeRanges ? [...existingEngagement.scopeRanges] : []);
      setCustomFields(existingEngagement.customFields ? [...existingEngagement.customFields] : []);
      setTimeframe(existingEngagement.timeframe || '');
      setMaxAttempts(existingEngagement.lockoutPolicy?.maxAttemptsPerUser ?? 3);
      setLockoutWindow(existingEngagement.lockoutPolicy?.lockoutWindowMinutes ?? 30);
      setEnforceDelay(existingEngagement.lockoutPolicy?.enforceDelaySeconds ?? 5);
      setWarningThreshold(existingEngagement.lockoutPolicy?.warningThresholdPercent ?? 80);
    } else {
      setMode(initialMode);
      setName('');
      setDefaultDomain('');
      setPrimaryTargetAddress('');
      setPrimaryTargetLabel('');
      setScope('');
      setScopeRanges([]);
      setCustomFields([]);
      setTimeframe('');
      setMaxAttempts(3);
      setLockoutWindow(30);
      setEnforceDelay(5);
      setWarningThreshold(80);
    }
    setNewRangeLabel('');
    setNewRangeCidr('');
    setNewRangeExcluded(false);
    setNewFieldKey('');
    setNewFieldValue('');
    setErrorMsg(null);
  }, [existingEngagement, existingPrimaryHost, initialMode, isOpen]);

  if (!isOpen) return null;

  const handleAddRange = () => {
    const cidr = newRangeCidr.trim();
    if (!cidr) return;
    const label = newRangeLabel.trim() || cidr;
    setScopeRanges((prev) => [
      ...prev,
      {
        id: `range-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label,
        cidr,
        excluded: newRangeExcluded,
      },
    ]);
    setNewRangeLabel('');
    setNewRangeCidr('');
    setNewRangeExcluded(false);
  };

  const handleParseFromScopeText = async () => {
    if (!scope.trim()) return;
    try {
      const parsed = onParseScopeRanges
        ? await onParseScopeRanges(scope)
        : parseScopeRangesClient(scope);
      if (!parsed || parsed.length === 0) {
        setErrorMsg('No IPv4/IPv6 CIDRs, IP ranges, or single IPs detected in Scope text.');
        return;
      }
      setErrorMsg(null);
      setScopeRanges((prev) => {
        const existingKeys = new Set(prev.map((r) => `${Boolean(r.excluded)}|${r.cidr.toLowerCase()}`));
        const merged = [...prev];
        for (const r of parsed) {
          const key = `${Boolean(r.excluded)}|${r.cidr.toLowerCase()}`;
          if (!existingKeys.has(key)) {
            existingKeys.add(key);
            merged.push({
              ...r,
              id: r.id || `range-${Date.now()}-${merged.length + 1}`,
            });
          }
        }
        return merged;
      });
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleAddCustomField = () => {
    const k = newFieldKey.trim();
    const v = newFieldValue.trim();
    if (!k && !v) return;
    const keyName = k || `FIELD_${customFields.length + 1}`;
    setCustomFields((prev) => [
      ...prev,
      {
        id: `cf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        key: keyName,
        value: v,
      },
    ]);
    setNewFieldKey('');
    setNewFieldValue('');
  };

  const handleDeriveAdFields = () => {
    const derived = deriveAdCustomFields(defaultDomain, primaryTargetLabel || name);
    if (derived.length === 0) return;
    setCustomFields((prev) => {
      const existingKeys = new Set(prev.map((f) => f.key.trim().toUpperCase()));
      const next = [...prev];
      for (const item of derived) {
        if (!existingKeys.has(item.key.toUpperCase())) {
          existingKeys.add(item.key.toUpperCase());
          next.push({
            id: `cf-${Date.now()}-${next.length + 1}`,
            key: item.key,
            value: item.value,
          });
        }
      }
      return next;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setErrorMsg('Engagement name is required.');
      return;
    }

    const trimmedPrimaryAddr = primaryTargetAddress.trim();
    if (mode === 'single' && !trimmedPrimaryAddr) {
      setErrorMsg('Target IP or hostname is required for Single Target mode.');
      return;
    }

    setIsSaving(true);
    setErrorMsg(null);
    try {
      const engId = existingEngagement ? existingEngagement.id : `eng-${Date.now()}`;
      const effectiveScope =
        mode === 'single'
          ? scope.trim() || trimmedPrimaryAddr
          : scope.trim();

      const cleanedRanges = scopeRanges
        .filter((r) => r.cidr.trim() !== '')
        .map((r, i) => ({
          ...r,
          id: r.id || `range-${i + 1}`,
          label: r.label.trim() || r.cidr.trim(),
          cidr: r.cidr.trim(),
        }));

      const cleanedFields = customFields
        .map((f, i) => ({
          id: f.id || `cf-${i + 1}`,
          key: f.key.trim(),
          value: f.value.trim(),
        }))
        .filter((f) => f.key !== '' || f.value !== '');
      if (newFieldKey.trim() || newFieldValue.trim()) {
        cleanedFields.push({
          id: `cf-${Date.now()}-pending`,
          key: newFieldKey.trim() || `FIELD_${cleanedFields.length + 1}`,
          value: newFieldValue.trim(),
        });
      }

      const eng: Engagement = {
        id: engId,
        name: trimmedName,
        mode,
        scope: effectiveScope,
        primaryHostId: existingEngagement?.primaryHostId,
        defaultDomain: defaultDomain.trim() || undefined,
        scopeRanges: cleanedRanges.length > 0 ? cleanedRanges : undefined,
        customFields: cleanedFields.length > 0 ? cleanedFields : undefined,
        activeTargetHostId: existingEngagement?.activeTargetHostId,
        activeRangeId: existingEngagement?.activeRangeId,
        timeframe: timeframe.trim(),
        lockoutPolicy: {
          maxAttemptsPerUser: Number(maxAttempts) || 3,
          lockoutWindowMinutes: Number(lockoutWindow) || 30,
          enforceDelaySeconds: Number(enforceDelay) || 5,
          warningThresholdPercent: Number(warningThreshold) || 80,
        },
        customCategories: existingEngagement?.customCategories,
        isActive: true,
        createdAt: existingEngagement ? existingEngagement.createdAt : new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      const primaryTarget: PrimaryTargetInput | undefined =
        mode === 'single' && trimmedPrimaryAddr
          ? {
              address: trimmedPrimaryAddr,
              label: primaryTargetLabel.trim() || trimmedName,
            }
          : undefined;

      await onSave(eng, primaryTarget);
      onClose();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="cyber-modal-overlay"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-engagement-title"
    >
      <div
        className="cyber-dialog-card"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: '680px', width: '94%' }}
      >
        {/* Reticles */}
        <div className="cyber-corner-reticle cyber-corner-tl" />
        <div className="cyber-corner-reticle cyber-corner-tr" />
        <div className="cyber-corner-reticle cyber-corner-bl" />
        <div className="cyber-corner-reticle cyber-corner-br" />

        {/* Header */}
        <div className="dialog-header">
          <div className="dialog-title">
            <span className="cyber-hazard-stripes">///</span>
            <div>
              <h3 id="new-engagement-title" style={{ margin: 0, fontSize: '0.98rem', color: 'var(--accent-bright)', letterSpacing: '0.06em' }}>
                {existingEngagement ? (
                  <><CyberIcon name="gear" size={14} /> Edit Pentest Engagement</>
                ) : (
                  <><CyberIcon name="target" size={14} /> New Pentest Engagement</>
                )}
              </h3>
              <div style={{ fontSize: '0.7rem', color: 'var(--accent-bright)', fontFamily: 'JetBrains Mono, monospace', marginTop: '2px' }}>
                CUSTOMER SEGREGATION // ENCLOSED OPERATIONAL BOUNDARY &amp; TARGET CONTEXT
              </div>
            </div>
          </div>
          <button
            type="button"
            className="cyber-btn-close"
            onClick={onClose}
            aria-label="Close dialog"
          >
            <CyberIcon name="close" size={14} />
          </button>
        </div>

        {/* Body Form */}
        <form onSubmit={handleSubmit} className="dialog-body" style={{ maxHeight: '78vh', overflowY: 'auto' }}>
          {errorMsg && (
            <div
              style={{
                background: 'rgba(239, 68, 68, 0.15)',
                border: '1px solid rgba(239, 68, 68, 0.45)',
                color: '#fca5a5',
                padding: '0.65rem 0.85rem',
                fontSize: '0.78rem',
                fontFamily: 'JetBrains Mono, monospace',
                borderRadius: '2px',
              }}
              role="alert"
            >
              <CyberIcon name="warning" size={14} /> {errorMsg}
            </div>
          )}

          {/* Mode Toggle: Single Target vs Multi-Target Engagement */}
          <div>
            <label className="cyber-label">Engagement Mode</label>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
              <button
                type="button"
                className={`cyber-hud-btn btn-sm ${mode === 'single' ? 'btn-primary' : ''}`}
                onClick={() => setMode('single')}
                style={{ justifyContent: 'center', padding: '0.55rem 0.75rem' }}
              >
                <CyberIcon name="target" size={14} />
                <span>Single Target (Host / Server)</span>
              </button>
              <button
                type="button"
                className={`cyber-hud-btn btn-sm ${mode === 'multi' ? 'btn-primary' : ''}`}
                onClick={() => setMode('multi')}
                style={{ justifyContent: 'center', padding: '0.55rem 0.75rem' }}
              >
                <CyberIcon name="network" size={14} />
                <span>Multi-Target Engagement</span>
              </button>
            </div>
            <div style={{ fontSize: '0.7rem', color: '#94a3b8', marginTop: '4px' }}>
              {mode === 'single'
                ? 'Dedicated Notes, Scratchpad, Credentials, Evidence, Findings & Reports bound to 1 primary target — auto-selected for local shells. Can be promoted to Multi-Target anytime.'
                : 'Encapsulates multiple target hosts, selectable IP ranges/CIDRs, Notes, Credentials, Evidence, Findings & Reports into an isolated boundary.'}
            </div>
          </div>

          {existingEngagement && existingEngagement.mode === 'single' && onPromoteToMulti && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.75rem',
                background: 'color-mix(in srgb, var(--accent-bright) 8%, transparent)',
                border: '1px solid color-mix(in srgb, var(--accent-bright) 30%, transparent)',
                padding: '0.55rem 0.8rem',
                borderRadius: '3px',
              }}
            >
              <span style={{ fontSize: '0.74rem', color: '#cbd5e1' }}>
                Discovered additional hosts or subnets? Upgrade without losing notes, evidence, or findings.
              </span>
              <button
                type="button"
                className="cyber-hud-btn btn-sm btn-primary"
                onClick={() => {
                  setMode('multi');
                  void onPromoteToMulti(existingEngagement.id);
                }}
              >
                <CyberIcon name="network" size={13} />
                <span>Promote to Multi-Target</span>
              </button>
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr', gap: '0.75rem' }}>
            <div>
              <label htmlFor="eng-name-input" className="cyber-label">
                {mode === 'single' ? 'Target / Host Name *' : 'Engagement Name *'}
              </label>
              <input
                id="eng-name-input"
                type="text"
                className="cyber-hud-input"
                placeholder={
                  mode === 'single'
                    ? 'e.g. Internal DC01'
                    : 'e.g. External Security Assessment'
                }
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                autoFocus
              />
            </div>

            <div>
              <label htmlFor="eng-domain-input" className="cyber-label">
                Default Domain (for {'{{DOMAIN}}'})
              </label>
              <input
                id="eng-domain-input"
                type="text"
                className="cyber-hud-input"
                placeholder="e.g. corp.internal"
                value={defaultDomain}
                onChange={(e) => setDefaultDomain(e.target.value)}
              />
            </div>
          </div>

          {mode === 'single' && (
            <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: '0.75rem' }}>
              <div>
                <label htmlFor="eng-primary-ip-input" className="cyber-label">
                  Primary Target IP / Hostname *
                </label>
                <input
                  id="eng-primary-ip-input"
                  type="text"
                  className="cyber-hud-input"
                  style={{ fontFamily: 'JetBrains Mono, monospace' }}
                  placeholder="e.g. 10.0.10.25"
                  value={primaryTargetAddress}
                  onChange={(e) => setPrimaryTargetAddress(e.target.value)}
                  required={mode === 'single'}
                />
              </div>
              <div>
                <label htmlFor="eng-primary-label-input" className="cyber-label">
                  Target Host Label (optional)
                </label>
                <input
                  id="eng-primary-label-input"
                  type="text"
                  className="cyber-hud-input"
                  placeholder={name.trim() || 'e.g. DC01'}
                  value={primaryTargetLabel}
                  onChange={(e) => setPrimaryTargetLabel(e.target.value)}
                />
              </div>
            </div>
          )}

          {mode === 'multi' && (
            <>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.25rem' }}>
                  <label htmlFor="eng-scope-input" className="cyber-label" style={{ marginBottom: 0 }}>
                    In-Scope Targets &amp; CIDRs (Scope)
                  </label>
                  <button
                    type="button"
                    className="cyber-hud-btn btn-sm"
                    onClick={() => void handleParseFromScopeText()}
                    disabled={!scope.trim()}
                    title="Extract CIDRs, IP ranges, and !excluded lines into selectable scope ranges below"
                  >
                    <CyberIcon name="bolt" size={12} />
                    <span>Parse Ranges</span>
                  </button>
                </div>
                <textarea
                  id="eng-scope-input"
                  className="cyber-hud-input"
                  style={{ minHeight: '72px', resize: 'vertical', fontFamily: 'JetBrains Mono, monospace' }}
                  placeholder="Target subnets, IPs, hostnames (e.g. 10.10.0.0/16, 192.168.1.50, api.acme.com; prefix with ! to exclude)"
                  value={scope}
                  onChange={(e) => setScope(e.target.value)}
                />
              </div>

              {/* Structured IP Ranges / Subnets */}
              <div
                style={{
                  border: '1px solid color-mix(in srgb, var(--accent-bright) 22%, transparent)',
                  borderRadius: '4px',
                  padding: '0.65rem 0.75rem',
                  background: 'rgba(10, 18, 30, 0.5)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.5rem',
                }}
              >
                <div style={{ fontSize: '0.73rem', fontWeight: 700, color: 'var(--accent-bright)', letterSpacing: '0.05em', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                  <CyberIcon name="globe" size={13} />
                  <span>SELECTABLE IP RANGES &amp; SUBNETS ({scopeRanges.length})</span>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.2fr auto auto', gap: '0.45rem', alignItems: 'center' }}>
                  <input
                    type="text"
                    className="cyber-hud-input"
                    placeholder="Label (e.g. Internal AD)"
                    value={newRangeLabel}
                    onChange={(e) => setNewRangeLabel(e.target.value)}
                    aria-label="New Scope Range Label"
                  />
                  <input
                    type="text"
                    className="cyber-hud-input"
                    style={{ fontFamily: 'JetBrains Mono, monospace' }}
                    placeholder="CIDR / Range (e.g. 10.0.10.0/24)"
                    value={newRangeCidr}
                    onChange={(e) => setNewRangeCidr(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddRange();
                      }
                    }}
                    aria-label="New Scope Range CIDR"
                  />
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.72rem', color: newRangeExcluded ? '#f87171' : '#94a3b8', whiteSpace: 'nowrap', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={newRangeExcluded}
                      onChange={(e) => setNewRangeExcluded(e.target.checked)}
                    />
                    <span>Out of Scope</span>
                  </label>
                  <button
                    type="button"
                    className="cyber-hud-btn btn-sm btn-primary"
                    onClick={handleAddRange}
                    disabled={!newRangeCidr.trim()}
                  >
                    <CyberIcon name="plus" size={12} />
                    <span>Add</span>
                  </button>
                </div>

                {scopeRanges.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem', maxHeight: '140px', overflowY: 'auto' }}>
                    {scopeRanges.map((r) => (
                      <div
                        key={r.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '0.5rem',
                          padding: '0.35rem 0.55rem',
                          borderRadius: '3px',
                          background: r.excluded ? 'rgba(239, 68, 68, 0.1)' : 'rgba(15, 23, 42, 0.7)',
                          border: r.excluded
                            ? '1px solid rgba(239, 68, 68, 0.35)'
                            : '1px solid color-mix(in srgb, var(--accent-bright) 20%, transparent)',
                          fontSize: '0.76rem',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', minWidth: 0 }}>
                          <span
                            style={{
                              fontSize: '0.64rem',
                              fontWeight: 700,
                              padding: '0.1rem 0.35rem',
                              borderRadius: '2px',
                              background: r.excluded ? 'rgba(239, 68, 68, 0.25)' : 'rgba(16, 185, 129, 0.2)',
                              color: r.excluded ? '#fca5a5' : '#6ee7b7',
                              flexShrink: 0,
                            }}
                          >
                            {r.excluded ? 'OUT OF SCOPE' : 'IN SCOPE'}
                          </span>
                          <code style={{ color: r.excluded ? '#fca5a5' : 'var(--accent-text)', textDecoration: r.excluded ? 'line-through' : 'none' }}>
                            {r.cidr}
                          </code>
                          {r.label && r.label !== r.cidr && (
                            <span style={{ color: '#94a3b8', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              ({r.label})
                            </span>
                          )}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexShrink: 0 }}>
                          <button
                            type="button"
                            className="cyber-hud-btn btn-sm"
                            onClick={() =>
                              setScopeRanges((prev) =>
                                prev.map((item) => (item.id === r.id ? { ...item, excluded: !item.excluded } : item))
                              )
                            }
                            title={r.excluded ? 'Mark In-Scope' : 'Mark Out-of-Scope / Excluded'}
                          >
                            {r.excluded ? 'Include' : 'Exclude'}
                          </button>
                          <button
                            type="button"
                            className="cyber-hud-btn btn-sm btn-danger"
                            onClick={() => setScopeRanges((prev) => prev.filter((item) => item.id !== r.id))}
                            aria-label={`Remove range ${r.cidr}`}
                          >
                            <CyberIcon name="close" size={11} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {/* Custom Quick-Insert Fields (Terminal Insert & {{KEY}} Variables) */}
          <div
            style={{
              border: '1px solid color-mix(in srgb, var(--accent-bright) 22%, transparent)',
              borderRadius: '4px',
              padding: '0.65rem 0.75rem',
              background: 'rgba(10, 18, 30, 0.5)',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.5rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
              <div style={{ fontSize: '0.73rem', fontWeight: 700, color: 'var(--accent-bright)', letterSpacing: '0.05em', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <CyberIcon name="bolt" size={13} />
                <span>CUSTOM INSERT FIELDS ({customFields.length})</span>
              </div>
              <button
                type="button"
                className="cyber-hud-btn btn-sm"
                onClick={handleDeriveAdFields}
                disabled={!defaultDomain.trim() && !primaryTargetLabel.trim() && !name.trim()}
                title="Auto-derive common Active Directory / DNS formats (HOSTNAME, NETBIOS, BASE_DN, FQDN) from Domain & Target"
              >
                <CyberIcon name="globe" size={11} />
                <span>+ Derive AD Formats</span>
              </button>
            </div>
            <div style={{ fontSize: '0.7rem', color: '#94a3b8' }}>
              Add custom values (e.g. <code>HOSTNAME</code>, <code>NETBIOS</code>, <code>BASE_DN</code>, <code>DC_FQDN</code>) for 1-click terminal insertion, <code>Ctrl+K</code> palette, and <code>{'{{KEY}}'}</code> snippets.
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '0.9fr 1.5fr auto', gap: '0.45rem', alignItems: 'center' }}>
              <input
                type="text"
                className="cyber-hud-input"
                style={{ fontFamily: 'JetBrains Mono, monospace' }}
                placeholder="Key (e.g. BASE_DN)"
                value={newFieldKey}
                onChange={(e) => setNewFieldKey(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddCustomField();
                  }
                }}
                aria-label="New Custom Field Key"
              />
              <input
                type="text"
                className="cyber-hud-input"
                style={{ fontFamily: 'JetBrains Mono, monospace' }}
                placeholder="Value (e.g. DC=corp,DC=internal)"
                value={newFieldValue}
                onChange={(e) => setNewFieldValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddCustomField();
                  }
                }}
                aria-label="New Custom Field Value"
              />
              <button
                type="button"
                className="cyber-hud-btn btn-sm btn-primary"
                aria-label="Add Custom Field"
                onClick={handleAddCustomField}
                disabled={!newFieldKey.trim() && !newFieldValue.trim()}
              >
                <CyberIcon name="plus" size={12} />
                <span>Add Field</span>
              </button>
            </div>

            {customFields.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', maxHeight: '150px', overflowY: 'auto' }}>
                {customFields.map((cf) => (
                  <div
                    key={cf.id}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '0.9fr 1.5fr auto',
                      gap: '0.4rem',
                      alignItems: 'center',
                      padding: '0.25rem 0.45rem',
                      borderRadius: '3px',
                      border: '1px solid rgba(148, 163, 184, 0.2)',
                      background: 'rgba(15, 23, 42, 0.55)',
                    }}
                  >
                    <input
                      type="text"
                      className="cyber-hud-input"
                      style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: '0.73rem', padding: '0.25rem 0.4rem' }}
                      value={cf.key}
                      aria-label={`Custom Field Key ${cf.key}`}
                      onChange={(e) =>
                        setCustomFields((prev) =>
                          prev.map((item) => (item.id === cf.id ? { ...item, key: e.target.value } : item))
                        )
                      }
                    />
                    <input
                      type="text"
                      className="cyber-hud-input"
                      style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: '0.73rem', padding: '0.25rem 0.4rem' }}
                      value={cf.value}
                      aria-label={`Custom Field Value ${cf.key}`}
                      onChange={(e) =>
                        setCustomFields((prev) =>
                          prev.map((item) => (item.id === cf.id ? { ...item, value: e.target.value } : item))
                        )
                      }
                    />
                    <button
                      type="button"
                      className="cyber-hud-btn btn-sm btn-danger"
                      onClick={() => setCustomFields((prev) => prev.filter((item) => item.id !== cf.id))}
                      aria-label={`Remove custom field ${cf.key}`}
                    >
                      <CyberIcon name="close" size={11} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div>
            <label htmlFor="eng-timeframe-input" className="cyber-label">
              Testing Window &amp; Timeframe
            </label>
            <input
              id="eng-timeframe-input"
              type="text"
              className="cyber-hud-input"
              placeholder="e.g. 2026-11-15 – 2026-11-30 (09:00 - 18:00 CET)"
              value={timeframe}
              onChange={(e) => setTimeframe(e.target.value)}
            />
          </div>

          {/* Lockout Defaults */}
          <div
            style={{
              borderTop: '1px solid rgba(255, 255, 255, 0.08)',
              paddingTop: '0.75rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.75rem',
            }}
          >
            <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--accent-bright)', letterSpacing: '0.04em' }}>
              <CyberIcon name="shield" size={14} /> DEFENSIVE LOCKOUT POLICY DEFAULTS
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
              <div>
                <label htmlFor="eng-max-att" className="cyber-label">
                  Max Attempts / Account
                </label>
                <input
                  id="eng-max-att"
                  type="number"
                  className="cyber-hud-input"
                  min={1}
                  max={20}
                  value={maxAttempts}
                  onChange={(e) => setMaxAttempts(parseInt(e.target.value, 10) || 1)}
                />
              </div>
              <div>
                <label htmlFor="eng-lockout-win" className="cyber-label">
                  Lockout Window (min)
                </label>
                <input
                  id="eng-lockout-win"
                  type="number"
                  className="cyber-hud-input"
                  min={1}
                  max={1440}
                  value={lockoutWindow}
                  onChange={(e) => setLockoutWindow(parseInt(e.target.value, 10) || 1)}
                />
              </div>
              <div>
                <label htmlFor="eng-enforce-delay" className="cyber-label">
                  Enforce Delay (sec)
                </label>
                <input
                  id="eng-enforce-delay"
                  type="number"
                  className="cyber-hud-input"
                  min={0}
                  max={3600}
                  value={enforceDelay}
                  onChange={(e) => setEnforceDelay(parseInt(e.target.value, 10) || 0)}
                />
              </div>
              <div>
                <label htmlFor="eng-warn-thresh" className="cyber-label">
                  Warning Threshold (%)
                </label>
                <input
                  id="eng-warn-thresh"
                  type="number"
                  className="cyber-hud-input"
                  min={10}
                  max={100}
                  value={warningThreshold}
                  onChange={(e) => setWarningThreshold(parseInt(e.target.value, 10) || 80)}
                />
              </div>
            </div>
          </div>

          {/* Footer Actions */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'flex-end',
              gap: '0.75rem',
              marginTop: '0.5rem',
              borderTop: '1px solid rgba(255, 255, 255, 0.08)',
              paddingTop: '0.75rem',
            }}
          >
            <button
              type="button"
              className="cyber-btn cyber-btn-secondary"
              onClick={onClose}
              disabled={isSaving}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="cyber-btn cyber-btn-primary"
              disabled={isSaving}
            >
              <span>
                {isSaving ? (
                  'SAVING...'
                ) : existingEngagement ? (
                  <><CyberIcon name="check" size={14} /> UPDATE ENGAGEMENT</>
                ) : mode === 'single' ? (
                  <><CyberIcon name="target" size={14} /> CREATE SINGLE TARGET</>
                ) : (
                  <><CyberIcon name="target" size={14} /> CREATE ENGAGEMENT</>
                )}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
