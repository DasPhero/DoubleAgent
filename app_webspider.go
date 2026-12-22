package main

import (
	"context"
	"fmt"

	"doubleagent/backend/core"
	"doubleagent/backend/webspider"
)

func (a *App) ensureWebSpiderEngine() *webspider.Engine {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.webSpiderEngine == nil {
		a.webSpiderEngine = webspider.NewEngine()
	}
	return a.webSpiderEngine
}

// StartWebSpiderCrawl launches an authorized BFS crawl and wordlist harvest with live event streaming (F-52, F-49).
func (a *App) StartWebSpiderCrawl(cfg core.WebSpiderConfig) (*core.WebSpiderStatus, error) {
	if a.vaultStore != nil {
		a.vaultStore.Touch()
	}
	cfg.Variables = a.mergeEnvVariables(cfg.EnvID, cfg.Variables)

	baseCtx := a.ctx
	if baseCtx == nil {
		baseCtx = context.Background()
	}

	return a.ensureWebSpiderEngine().StartCrawl(baseCtx, cfg, webspider.RunOptions{
		ResolveSecret: a.buildApiSecretResolver(),
		LookupAuth:    a.buildApiAuthLookup(),
		ResolveRoute:  a.buildApiRouteResolver(),
		Callbacks: webspider.Callbacks{
			OnPage: func(crawlID string, page core.WebSpiderPage) {
				a.emit(a.ctx, "webspider:page", map[string]any{
					"crawlId": crawlID,
					"page":    page,
				})
			},
			OnProgress: func(status core.WebSpiderStatus) {
				a.emit(a.ctx, "webspider:progress", status)
			},
			OnStatus: func(status core.WebSpiderStatus) {
				a.emit(a.ctx, "webspider:status", status)
			},
		},
	})
}

// PauseWebSpiderCrawl pauses worker execution for an active Web Spider crawl (F-52, F-49).
func (a *App) PauseWebSpiderCrawl(crawlID string) (*core.WebSpiderStatus, error) {
	st, err := a.ensureWebSpiderEngine().PauseCrawl(crawlID)
	if err != nil {
		return nil, err
	}
	a.emit(a.ctx, "webspider:status", *st)
	return st, nil
}

// ResumeWebSpiderCrawl resumes a paused Web Spider crawl (F-52, F-49).
func (a *App) ResumeWebSpiderCrawl(crawlID string) (*core.WebSpiderStatus, error) {
	st, err := a.ensureWebSpiderEngine().ResumeCrawl(crawlID)
	if err != nil {
		return nil, err
	}
	a.emit(a.ctx, "webspider:status", *st)
	return st, nil
}

// StopWebSpiderCrawl stops an active Web Spider crawl (F-52, F-49).
func (a *App) StopWebSpiderCrawl(crawlID string) (*core.WebSpiderStatus, error) {
	st, err := a.ensureWebSpiderEngine().StopCrawl(crawlID)
	if err != nil {
		return nil, err
	}
	a.emit(a.ctx, "webspider:status", *st)
	return st, nil
}

// GetWebSpiderCrawl returns the full snapshot (status, redacted config, pages, harvest buckets) (F-52, F-49).
func (a *App) GetWebSpiderCrawl(crawlID string) (*core.WebSpiderSnapshot, error) {
	return a.ensureWebSpiderEngine().GetCrawl(crawlID)
}

// ListWebSpiderCrawls returns statuses of all active and recent spider crawls (F-52, F-49).
func (a *App) ListWebSpiderCrawls() []core.WebSpiderStatus {
	return a.ensureWebSpiderEngine().ListCrawls()
}

// DeleteWebSpiderCrawl stops (if running) and removes a crawl from memory (F-52, F-49).
func (a *App) DeleteWebSpiderCrawl(crawlID string) bool {
	return a.ensureWebSpiderEngine().DeleteCrawl(crawlID)
}

// SaveSpiderHarvestAsWordlist converts a harvested bucket from crawlID into a Vault-persisted WebReconWordlistRecord
// tagged with Source="spider" so it appears immediately in Web Recon & Fuzzer (F-52, F-51, F-49).
func (a *App) SaveSpiderHarvestAsWordlist(crawlID string, bucket string, name string, engagementID string, maxEntries int) (core.WebReconWordlistRecord, error) {
	snap, err := a.ensureWebSpiderEngine().GetCrawl(crawlID)
	if err != nil {
		return core.WebReconWordlistRecord{}, err
	}
	words, category, err := core.BuildSpiderWordlistEntries(snap.Harvest, bucket, maxEntries)
	if err != nil {
		return core.WebReconWordlistRecord{}, err
	}
	rec := core.WebReconWordlistRecord{
		EngagementID: engagementID,
		Name:         name,
		Category:     category,
		Source:       "spider",
		Description:  fmt.Sprintf("Harvested %s from %s", bucket, snap.Status.StartURL),
		Words:        words,
	}
	return a.SaveWebReconWordlist(rec)
}
