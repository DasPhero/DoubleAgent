import React from 'react';
import { CyberIcon } from './CyberIcon';

export interface ExecOriginBadgeProps {
  mode: 'local' | 'agent' | string;
  agentLabel?: string;
  compact?: boolean;
}

/**
 * Unified styleguide-compliant execution host indicator (Local Workstation vs Remote Companion Agent).
 * Helps operators immediately see where an action or tool executes.
 */
export const ExecOriginBadge: React.FC<ExecOriginBadgeProps> = ({
  mode,
  agentLabel,
  compact = false,
}) => {
  const isAgent = mode === 'agent' && Boolean(agentLabel);
  if (isAgent) {
    return (
      <span
        className={`exec-origin-badge is-agent ${compact ? 'is-compact' : ''}`}
        title={`Executing on Remote Companion Agent: ${agentLabel}`}
      >
        <span className="status-led led-sm led-active" aria-hidden="true" />
        <span>{compact ? `AGENT: ${agentLabel}` : `EXEC: AGENT · ${agentLabel}`}</span>
      </span>
    );
  }
  return (
    <span
      className={`exec-origin-badge is-local ${compact ? 'is-compact' : ''}`}
      title="Executing on Local Workstation"
    >
      <CyberIcon name="desktop" size={compact ? 10 : 11} />
      <span>{compact ? 'LOCAL' : 'EXEC: LOCAL'}</span>
    </span>
  );
};
