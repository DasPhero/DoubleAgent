package main

import (
	"context"
	"testing"

	"doubleagent/backend/core"
)

func TestGlobalOpsOverview_AggregatesAndStopsEndpoints_F37(t *testing.T) {
	app := NewAppWithDependencies(nil, nil, nil, nil)
	defer app.shutdown(context.Background())

	localInfo, err := app.StartManagedListener(core.ListenerProfile{
		Name:        "Local Catcher",
		Kind:        "reverse",
		Tool:        "builtin",
		BindAddress: "127.0.0.1",
		BindPort:    19441,
	})
	if err != nil {
		t.Fatalf("start local listener failed: %v", err)
	}

	overview := app.GetGlobalOpsOverview()
	if overview.ActiveMode != "local" {
		t.Fatalf("expected ActiveMode=local, got %q", overview.ActiveMode)
	}
	if len(overview.Local.Listeners) != 1 || overview.Local.Listeners[0].ID != localInfo.ID {
		t.Fatalf("expected 1 listener, got %+v", overview.Local.Listeners)
	}

	if err := app.StopOpsEndpoint("", "shell-listener", localInfo.ID); err != nil {
		t.Fatalf("StopOpsEndpoint failed: %v", err)
	}
	after := app.GetGlobalOpsOverview()
	if len(after.Local.Listeners) != 0 {
		t.Fatalf("expected listener stopped, got %+v", after.Local.Listeners)
	}
}
