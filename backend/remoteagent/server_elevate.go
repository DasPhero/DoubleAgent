package remoteagent

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"time"

	"doubleagent/backend/core"
)

// PrepareBindResult returns the token and temporary Unix socket path for SCM_RIGHTS FD passing (F-46).
type PrepareBindResult struct {
	BindToken string `json:"bindToken"`
	SockPath  string `json:"sockPath"`
}

// StartListenerWithBindParams starts a remote listener using a pre-bound elevated socket token (F-46).
type StartListenerWithBindParams struct {
	Profile   core.ListenerProfile `json:"profile"`
	BindToken string               `json:"bindToken"`
}

// StartFileServerWithBindParams starts a remote HTTP staging server using a pre-bound elevated socket token (F-46).
type StartFileServerWithBindParams struct {
	Config    core.FileTransferServerConfig `json:"config"`
	BindToken string                        `json:"bindToken"`
}

type pendingBindFD struct {
	readyCh chan bindFDResult
	cancel  context.CancelFunc
}

type bindFDResult struct {
	ln  net.Listener
	err error
}

func (s *Server) handlePrepareBindFD() (*PrepareBindResult, error) {
	sockPath, acceptFn, cleanup, err := PrepareBindFDSocket()
	if err != nil {
		return nil, err
	}

	token := fmt.Sprintf("bind-%d", time.Now().UnixNano())
	waitCtx, cancel := context.WithTimeout(context.Background(), 25*time.Second)
	entry := &pendingBindFD{
		readyCh: make(chan bindFDResult, 1),
		cancel: func() {
			cancel()
			cleanup()
		},
	}

	s.mu.Lock()
	if s.pendingBinds == nil {
		s.pendingBinds = make(map[string]*pendingBindFD)
	}
	s.pendingBinds[token] = entry
	s.mu.Unlock()

	go func() {
		ln, aErr := acceptFn(waitCtx)
		entry.readyCh <- bindFDResult{ln: ln, err: aErr}
		close(entry.readyCh)
		// Auto-expire unclaimed listeners after 15 seconds so no orphan FD leaks.
		time.AfterFunc(15*time.Second, func() {
			s.mu.Lock()
			cur, exists := s.pendingBinds[token]
			if exists && cur == entry {
				delete(s.pendingBinds, token)
				s.mu.Unlock()
				if ln != nil {
					_ = ln.Close()
				}
				return
			}
			s.mu.Unlock()
		})
	}()

	return &PrepareBindResult{
		BindToken: token,
		SockPath:  sockPath,
	}, nil
}

func (s *Server) takeBoundListener(ctx context.Context, token string) (net.Listener, error) {
	s.mu.Lock()
	entry, ok := s.pendingBinds[token]
	delete(s.pendingBinds, token)
	s.mu.Unlock()
	if !ok || entry == nil {
		return nil, fmt.Errorf("elevated bind token %q not found or expired", token)
	}

	select {
	case res, open := <-entry.readyCh:
		if !open {
			return nil, errors.New("elevated bind channel closed before delivering socket")
		}
		if res.err != nil {
			return nil, res.err
		}
		if res.ln == nil {
			return nil, errors.New("elevated bind returned nil listener")
		}
		return res.ln, nil
	case <-ctx.Done():
		entry.cancel()
		return nil, ctx.Err()
	}
}

func (s *Server) cancelPendingBindsLocked() {
	for tok, entry := range s.pendingBinds {
		if entry != nil && entry.cancel != nil {
			entry.cancel()
		}
		delete(s.pendingBinds, tok)
	}
}

func (s *Server) dispatchElevatedBindRPC(ctx context.Context, method string, params json.RawMessage) (interface{}, bool, error) {
	switch method {
	case "bind_prepare":
		res, err := s.handlePrepareBindFD()
		return res, true, err

	case "listener_start_bound":
		var p StartListenerWithBindParams
		if err := json.Unmarshal(params, &p); err != nil {
			return nil, true, fmt.Errorf("invalid listener_start_bound params: %w", err)
		}
		ln, err := s.takeBoundListener(ctx, p.BindToken)
		if err != nil {
			return nil, true, err
		}
		info, err := s.handleStartListenerWithConn(ctx, p.Profile, ln)
		if err != nil {
			_ = ln.Close()
		}
		return info, true, err

	case "fileserver_start_bound":
		var p StartFileServerWithBindParams
		if err := json.Unmarshal(params, &p); err != nil {
			return nil, true, fmt.Errorf("invalid fileserver_start_bound params: %w", err)
		}
		ln, err := s.takeBoundListener(ctx, p.BindToken)
		if err != nil {
			return nil, true, err
		}
		info, err := s.handleStartFileServerWithListener(p.Config, ln)
		if err != nil {
			_ = ln.Close()
		}
		return info, true, err

	default:
		return nil, false, nil
	}
}

// --- Client RPC wrappers for elevated port binding ---

func (c *Client) PrepareElevatedBind(ctx context.Context) (*PrepareBindResult, error) {
	var res PrepareBindResult
	if err := c.Call(ctx, "bind_prepare", nil, &res); err != nil {
		return nil, err
	}
	return &res, nil
}

func (c *Client) StartListenerWithBindToken(ctx context.Context, profile core.ListenerProfile, bindToken string) (*core.ManagedListenerInfo, error) {
	var info core.ManagedListenerInfo
	if err := c.Call(ctx, "listener_start_bound", StartListenerWithBindParams{
		Profile:   profile,
		BindToken: bindToken,
	}, &info); err != nil {
		return nil, err
	}
	return &info, nil
}

func (c *Client) StartFileServerWithBindToken(ctx context.Context, cfg core.FileTransferServerConfig, bindToken string) (*core.FileTransferServerInfo, error) {
	var info core.FileTransferServerInfo
	if err := c.Call(ctx, "fileserver_start_bound", StartFileServerWithBindParams{
		Config:    cfg,
		BindToken: bindToken,
	}, &info); err != nil {
		return nil, err
	}
	return &info, nil
}
