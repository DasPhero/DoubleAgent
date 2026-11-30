import React, { useState } from 'react';
import { CyberIcon } from './CyberIcon';

export interface SudoPromptModalProps {
  isOpen: boolean;
  title?: string;
  description: string;
  busy?: boolean;
  error?: string;
  onSubmit: (password: string) => Promise<void> | void;
  onCancel: () => void;
}

/**
 * Styleguide §6.1 A modal prompting for a remote sudo password strictly when binding
 * a privileged port (<1024) on a remote agent cannot elevate via NOPASSWD or Vault credentials.
 */
export const SudoPromptModal: React.FC<SudoPromptModalProps> = ({
  isOpen,
  title = 'SUDO ELEVATION REQUIRED',
  description,
  busy = false,
  error = '',
  onSubmit,
  onCancel,
}) => {
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  if (!isOpen) return null;

  const handleConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!password || busy) return;
    void onSubmit(password);
  };

  return (
    <div className="cyber-modal-overlay" onClick={onCancel}>
      <div
        className="cyber-dialog-card"
        role="dialog"
        aria-modal="true"
        aria-label="Sudo Elevation Password"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: '480px' }}
      >
        <div className="dialog-header">
          <div className="dialog-title">
            <span className="cyber-hazard-stripes">///</span>
            <CyberIcon name="lock" size={15} />
            <h3>{title}</h3>
          </div>
          <button
            type="button"
            className="cyber-btn-close"
            aria-label="Close"
            onClick={onCancel}
            disabled={busy}
          >
            <CyberIcon name="close" size={14} />
          </button>
        </div>
        <form onSubmit={handleConfirm}>
          <div className="dialog-body">
            <div className="dialog-warning-banner">
              <CyberIcon name="warning" size={14} />
              <span>{description}</span>
            </div>
            {error && <div className="cyber-banner cyber-banner-error">{error}</div>}
            <div className="cyber-field-group">
              <label className="cyber-label" htmlFor="sudo-elevate-password">
                REMOTE SUDO PASSWORD <span className="req">*</span>
              </label>
              <div className="cyber-secret-wrapper">
                <input
                  id="sudo-elevate-password"
                  type={showPassword ? 'text' : 'password'}
                  className="cyber-hud-input"
                  autoFocus
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter remote sudo password..."
                  disabled={busy}
                />
                <button
                  type="button"
                  className="cyber-btn-icon"
                  aria-label={showPassword ? 'Hide Password' : 'Show Password'}
                  onClick={() => setShowPassword((v) => !v)}
                >
                  <CyberIcon name={showPassword ? 'eye-off' : 'eye'} size={14} />
                </button>
              </div>
              <div className="cyber-form-hint">
                Sent directly to Go memory for <code>sudo -S</code> socket binding via <code>SCM_RIGHTS</code>. Cached in RAM for this SSH session only.
              </div>
            </div>
          </div>
          <div className="dialog-footer">
            <button
              type="button"
              className="cyber-btn cyber-btn-danger"
              onClick={onCancel}
              disabled={busy}
            >
              <span>CANCEL</span>
            </button>
            <button
              type="submit"
              className="cyber-btn cyber-btn-primary"
              disabled={!password || busy}
            >
              <CyberIcon name="bolt" size={13} />
              <span>{busy ? 'ELEVATING...' : 'ELEVATE & BIND'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
