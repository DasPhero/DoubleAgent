package main

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"doubleagent/backend/core"
	"doubleagent/backend/webrecon"
)

func (a *App) ensureWebReconEngine() *webrecon.Engine {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.webReconEngine == nil {
		a.webReconEngine = webrecon.NewEngine()
	}
	return a.webReconEngine
}

// ListWebReconWordlists returns built-in starter wordlists plus auto-discovered system wordlists on the execution host (F-51, F-49).
func (a *App) ListWebReconWordlists() []core.WebReconWordlistInfo {
	return webrecon.ListWordlists()
}

// BrowseWebReconWordlistFile opens a native file picker for local wordlist selection (F-51).
// In headless F-49 Remote Daemon mode, returns a clear error guiding the operator to enter a remote path or pick an auto-discovered list.
func (a *App) BrowseWebReconWordlistFile() (string, error) {
	if a.ctx == nil {
		return "", errors.New("application context not initialized")
	}
	path, err := a.getUIHost().OpenFileDialog(a.ctx, "Select Wordlist File (.txt / .lst / .dic)", []UIFileFilter{
		{DisplayName: "Wordlist Files (*.txt, *.lst, *.dic)", Pattern: "*.txt;*.lst;*.dic"},
		{DisplayName: "All Files (*.*)", Pattern: "*.*"},
	})
	if err != nil {
		if errors.Is(err, errHeadlessDialogUnavailable) {
			return "", errors.New("file browser is unavailable in Remote Daemon mode — select an auto-discovered remote wordlist or enter the remote file path directly")
		}
		return "", err
	}
	return strings.TrimSpace(path), nil
}

// GetWebReconVaultCredSummary returns non-secret counts and lockout policy for the active engagement credential pool (F-51, F-36, F-49).
func (a *App) GetWebReconVaultCredSummary(engagementID string) core.WebReconVaultCredSummary {
	engID := strings.TrimSpace(engagementID)
	if a.vaultStore == nil || a.vaultStore.IsLocked() {
		return core.SummarizeWebReconCreds(engID, true, nil, core.LockoutPolicy{})
	}
	payload, err := a.vaultStore.GetPayload()
	if err != nil {
		return core.SummarizeWebReconCreds(engID, true, nil, core.LockoutPolicy{})
	}
	var policy core.LockoutPolicy
	if engID != "" {
		for _, eng := range payload.Engagements {
			if eng.ID == engID {
				policy = eng.LockoutPolicy
				break
			}
		}
	}
	filtered := make([]core.CredentialEntry, 0, len(payload.Credentials))
	for _, c := range payload.Credentials {
		if engID == "" || c.EngagementID == engID {
			filtered = append(filtered, c)
		}
	}
	return core.SummarizeWebReconCreds(engID, false, filtered, policy)
}

func (a *App) buildWebReconVaultCredsResolver() webrecon.VaultCredsResolver {
	return func(engagementID string, mode core.WebReconCredListMode) ([]core.WebReconCredCandidate, string, error) {
		if a.vaultStore == nil || a.vaultStore.IsLocked() {
			return nil, "", errors.New("vault is locked — unlock Vault to use Engagement Credentials")
		}
		engID := strings.TrimSpace(engagementID)
		if engID == "" {
			return nil, "", errors.New("engagement credentials wordlist requires an active engagement")
		}
		payload, err := a.vaultStore.GetPayload()
		if err != nil {
			return nil, "", err
		}
		filtered := make([]core.CredentialEntry, 0, len(payload.Credentials))
		for _, c := range payload.Credentials {
			if c.EngagementID == engID {
				filtered = append(filtered, c)
			}
		}
		cands := core.BuildWebReconCredCandidates(filtered, mode)
		var label string
		switch mode {
		case core.WebReconCredModePasswords:
			label = fmt.Sprintf("Engagement Creds: Passwords (%d, masked)", len(cands))
		case core.WebReconCredModeUserPass:
			label = fmt.Sprintf("Engagement Creds: User:Pass (%d, masked)", len(cands))
		default:
			label = fmt.Sprintf("Engagement Creds: Usernames (%d)", len(cands))
		}
		return cands, label, nil
	}
}

// StartWebReconScan launches an active pure-Go Web Recon scan (subdir, subdomain, vhost, or fuzz) with live event streaming (F-51, F-49).
func (a *App) StartWebReconScan(cfg core.WebReconScanConfig) (*core.WebReconScanStatus, error) {
	if a.vaultStore != nil {
		a.vaultStore.Touch()
	}
	cfg.Variables = a.mergeEnvVariables(cfg.EnvID, cfg.Variables)

	lockoutThreshold := 0
	if strings.TrimSpace(cfg.EngagementID) != "" && a.vaultStore != nil {
		if payload, err := a.vaultStore.GetPayload(); err == nil {
			for _, eng := range payload.Engagements {
				if eng.ID == cfg.EngagementID && eng.LockoutPolicy.MaxAttemptsPerUser > 0 {
					lockoutThreshold = eng.LockoutPolicy.MaxAttemptsPerUser
					break
				}
			}
		}
	}

	baseCtx := a.ctx
	if baseCtx == nil {
		baseCtx = context.Background()
	}

	return a.ensureWebReconEngine().StartScan(baseCtx, cfg, webrecon.RunOptions{
		ResolveSecret:      a.buildApiSecretResolver(),
		LookupAuth:         a.buildApiAuthLookup(),
		ResolveRoute:       a.buildApiRouteResolver(),
		ResolveVaultCreds:  a.buildWebReconVaultCredsResolver(),
		LockoutMaxAttempts: lockoutThreshold,
		Callbacks: webrecon.Callbacks{
			OnFinding: func(finding core.WebReconFinding) {
				a.emit(a.ctx, "webrecon:finding", finding)
			},
			OnProgress: func(status core.WebReconScanStatus) {
				a.emit(a.ctx, "webrecon:progress", status)
			},
			OnStatus: func(status core.WebReconScanStatus) {
				a.emit(a.ctx, "webrecon:status", status)
			},
		},
	})
}

// PauseWebReconScan pauses worker execution for an active Web Recon scan (F-51, F-49).
func (a *App) PauseWebReconScan(scanID string) (*core.WebReconScanStatus, error) {
	st, err := a.ensureWebReconEngine().PauseScan(scanID)
	if err != nil {
		return nil, err
	}
	a.emit(a.ctx, "webrecon:status", *st)
	return st, nil
}

// ResumeWebReconScan resumes a paused Web Recon scan (F-51, F-49).
func (a *App) ResumeWebReconScan(scanID string) (*core.WebReconScanStatus, error) {
	st, err := a.ensureWebReconEngine().ResumeScan(scanID)
	if err != nil {
		return nil, err
	}
	a.emit(a.ctx, "webrecon:status", *st)
	return st, nil
}

// StopWebReconScan stops an active Web Recon scan (F-51, F-49).
func (a *App) StopWebReconScan(scanID string) (*core.WebReconScanStatus, error) {
	st, err := a.ensureWebReconEngine().StopScan(scanID)
	if err != nil {
		return nil, err
	}
	a.emit(a.ctx, "webrecon:status", *st)
	return st, nil
}

// GetWebReconScan returns the full snapshot (status, redacted config, findings) of a scan (F-51, F-49).
func (a *App) GetWebReconScan(scanID string) (*core.WebReconScanSnapshot, error) {
	return a.ensureWebReconEngine().GetScan(scanID)
}

// ListWebReconScans returns status summaries for all active and recent scans (F-51, F-49).
func (a *App) ListWebReconScans() []core.WebReconScanStatus {
	return a.ensureWebReconEngine().ListScans()
}

// DeleteWebReconScan stops (if running) and deletes a scan from memory (F-51, F-49).
func (a *App) DeleteWebReconScan(scanID string) bool {
	return a.ensureWebReconEngine().DeleteScan(scanID)
}

// ExportWebReconCommand generates a copy-ready ffuf or curl/dig command with secrets redacted (F-51, F-49).
func (a *App) ExportWebReconCommand(cfg core.WebReconScanConfig, format string) (string, error) {
	return core.BuildWebReconCommandExport(cfg, format)
}
