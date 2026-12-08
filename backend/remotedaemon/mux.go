package remotedaemon

import (
	"bufio"
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"sync"
	"sync/atomic"
	"time"
)

const (
	frameHeaderSize     = 9
	maxControlFrameSize = 32 * 1024 * 1024 // 32 MiB for RPC payloads / file transfers
	maxDataChunkSize    = 32 * 1024        // 32 KiB per tunnel data frame
	initialStreamWindow = 256 * 1024       // 256 KiB per-stream credit window
)

const (
	frameAuthReq       uint8 = 1
	frameAuthResp      uint8 = 2
	frameRPCReq        uint8 = 3
	frameRPCResp       uint8 = 4
	frameEvent         uint8 = 5
	framePing          uint8 = 6
	framePong          uint8 = 7
	frameStreamOpen    uint8 = 10
	frameStreamOpenOK  uint8 = 11
	frameStreamOpenErr uint8 = 12
	frameStreamData    uint8 = 13
	frameStreamWindow  uint8 = 14
	frameStreamClose   uint8 = 15
	frameStreamReset   uint8 = 16
	frameStreamEOF     uint8 = 17
)

type muxFrame struct {
	Type     uint8
	StreamID uint32
	Payload  []byte
}

func writeFrame(w io.Writer, mu *sync.Mutex, f muxFrame) error {
	if len(f.Payload) > maxControlFrameSize {
		return fmt.Errorf("frame payload too large: %d", len(f.Payload))
	}
	var hdr [frameHeaderSize]byte
	hdr[0] = f.Type
	binary.BigEndian.PutUint32(hdr[1:5], f.StreamID)
	binary.BigEndian.PutUint32(hdr[5:9], uint32(len(f.Payload)))

	mu.Lock()
	defer mu.Unlock()
	if _, err := w.Write(hdr[:]); err != nil {
		return err
	}
	if len(f.Payload) > 0 {
		if _, err := w.Write(f.Payload); err != nil {
			return err
		}
	}
	return nil
}

func readFrame(r io.Reader) (muxFrame, error) {
	var hdr [frameHeaderSize]byte
	if _, err := io.ReadFull(r, hdr[:]); err != nil {
		return muxFrame{}, err
	}
	typ := hdr[0]
	sid := binary.BigEndian.Uint32(hdr[1:5])
	length := binary.BigEndian.Uint32(hdr[5:9])
	if int(length) > maxControlFrameSize {
		return muxFrame{}, fmt.Errorf("incoming frame exceeds cap: %d", length)
	}
	var payload []byte
	if length > 0 {
		payload = make([]byte, length)
		if _, err := io.ReadFull(r, payload); err != nil {
			return muxFrame{}, err
		}
	}
	return muxFrame{Type: typ, StreamID: sid, Payload: payload}, nil
}

// StreamOpenMeta carries destination routing metadata when opening a multiplexed tunnel stream.
type StreamOpenMeta struct {
	Kind     string `json:"kind"` // "tcp" (client->server dial) | "reverse" (server->client dial)
	Target   string `json:"target"`
	TunnelID string `json:"tunnelId,omitempty"`
}

// MuxSession multiplexes control RPC/event frames (StreamID 0) and credit-flow-controlled
// bidirectional TCP streams (StreamID > 0) over a single underlying io.ReadWriteCloser (F-49).
type MuxSession struct {
	rwc    io.ReadWriteCloser
	reader *bufio.Reader

	writeMu sync.Mutex
	mu      sync.Mutex
	closed  bool
	closeCh chan struct{}

	nextStreamID uint32 // odd for client, even for server
	streams      map[uint32]*MuxStream
	pendingOpen  map[uint32]chan error

	onControlFrame func(f muxFrame)
	onStreamOpen   func(stream *MuxStream, meta StreamOpenMeta) error
	onClose        func(reason string)
}

// NewMuxSession constructs a multiplexer on rwc. isClient selects odd (1,3,5,...) vs even (2,4,6,...) stream IDs.
func NewMuxSession(
	rwc io.ReadWriteCloser,
	isClient bool,
	onControlFrame func(f muxFrame),
	onStreamOpen func(stream *MuxStream, meta StreamOpenMeta) error,
	onClose func(reason string),
) *MuxSession {
	startID := uint32(2)
	if isClient {
		startID = 1
	}
	return &MuxSession{
		rwc:            rwc,
		reader:         bufio.NewReaderSize(rwc, 64*1024),
		closeCh:        make(chan struct{}),
		nextStreamID:   startID,
		streams:        make(map[uint32]*MuxStream),
		pendingOpen:    make(map[uint32]chan error),
		onControlFrame: onControlFrame,
		onStreamOpen:   onStreamOpen,
		onClose:        onClose,
	}
}

// Start launches the background frame read loop.
func (m *MuxSession) Start() {
	go m.readLoop()
}

// SendControl writes a StreamID=0 control frame.
func (m *MuxSession) SendControl(typ uint8, payload []byte) error {
	if m.IsClosed() {
		return errors.New("mux session closed")
	}
	return writeFrame(m.rwc, &m.writeMu, muxFrame{
		Type:     typ,
		StreamID: 0,
		Payload:  payload,
	})
}

// IsClosed reports whether the multiplexer has closed.
func (m *MuxSession) IsClosed() bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.closed
}

// Done returns a channel closed when the multiplexer shuts down.
func (m *MuxSession) Done() <-chan struct{} {
	return m.closeCh
}

// Close terminates the multiplexer and all active streams.
func (m *MuxSession) Close() error {
	return m.closeWithReason("closed locally", true)
}

func (m *MuxSession) closeWithReason(reason string, local bool) error {
	m.mu.Lock()
	if m.closed {
		m.mu.Unlock()
		return nil
	}
	m.closed = true
	close(m.closeCh)

	streams := make([]*MuxStream, 0, len(m.streams))
	for _, s := range m.streams {
		streams = append(streams, s)
	}
	m.streams = make(map[uint32]*MuxStream)

	for id, ch := range m.pendingOpen {
		ch <- errors.New(reason)
		close(ch)
		delete(m.pendingOpen, id)
	}
	m.mu.Unlock()

	for _, s := range streams {
		s.remoteClose(errors.New(reason))
	}
	err := m.rwc.Close()
	if !local && m.onClose != nil {
		m.onClose(reason)
	}
	return err
}

// OpenStream opens a new multiplexed bidirectional stream to the remote peer.
func (m *MuxSession) OpenStream(ctx context.Context, meta StreamOpenMeta) (*MuxStream, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	payload, err := json.Marshal(meta)
	if err != nil {
		return nil, err
	}

	m.mu.Lock()
	if m.closed {
		m.mu.Unlock()
		return nil, errors.New("mux session closed")
	}
	sid := m.nextStreamID
	m.nextStreamID += 2
	stream := newMuxStream(m, sid)
	openCh := make(chan error, 1)
	m.streams[sid] = stream
	m.pendingOpen[sid] = openCh
	m.mu.Unlock()

	if err := writeFrame(m.rwc, &m.writeMu, muxFrame{
		Type:     frameStreamOpen,
		StreamID: sid,
		Payload:  payload,
	}); err != nil {
		m.removeStream(sid)
		return nil, err
	}

	select {
	case <-ctx.Done():
		m.removeStream(sid)
		_ = writeFrame(m.rwc, &m.writeMu, muxFrame{Type: frameStreamReset, StreamID: sid})
		return nil, ctx.Err()
	case <-m.closeCh:
		m.removeStream(sid)
		return nil, errors.New("mux session closed")
	case openErr := <-openCh:
		if openErr != nil {
			m.removeStream(sid)
			return nil, openErr
		}
		return stream, nil
	}
}

func (m *MuxSession) removeStream(sid uint32) {
	m.mu.Lock()
	delete(m.streams, sid)
	delete(m.pendingOpen, sid)
	m.mu.Unlock()
}

func (m *MuxSession) readLoop() {
	reason := "connection closed"
	for {
		f, err := readFrame(m.reader)
		if err != nil {
			if err != io.EOF {
				reason = err.Error()
			}
			break
		}
		switch f.Type {
		case framePing:
			_ = m.SendControl(framePong, f.Payload)
		case framePong:
			// keepalive ack
		case frameRPCReq, frameRPCResp, frameEvent, frameAuthReq, frameAuthResp:
			if m.onControlFrame != nil {
				// Invoke synchronously on the readLoop so the handler preserves strict wire FIFO
				// ordering for auth handshakes, terminal:data events, and ordered input RPCs;
				// the handler itself dispatches slow/blocking work onto goroutines or queues.
				m.onControlFrame(f)
			}
		case frameStreamOpen:
			go m.handleIncomingStreamOpen(f)
		case frameStreamOpenOK:
			m.mu.Lock()
			ch, ok := m.pendingOpen[f.StreamID]
			delete(m.pendingOpen, f.StreamID)
			m.mu.Unlock()
			if ok {
				ch <- nil
				close(ch)
			}
		case frameStreamOpenErr:
			m.mu.Lock()
			ch, ok := m.pendingOpen[f.StreamID]
			delete(m.pendingOpen, f.StreamID)
			m.mu.Unlock()
			if ok {
				msg := string(f.Payload)
				if msg == "" {
					msg = "remote stream open rejected"
				}
				ch <- errors.New(msg)
				close(ch)
			}
		case frameStreamData:
			m.mu.Lock()
			s := m.streams[f.StreamID]
			m.mu.Unlock()
			if s != nil {
				s.pushData(f.Payload)
			}
		case frameStreamWindow:
			if len(f.Payload) == 4 {
				delta := binary.BigEndian.Uint32(f.Payload)
				m.mu.Lock()
				s := m.streams[f.StreamID]
				m.mu.Unlock()
				if s != nil {
					s.addSendWindow(int64(delta))
				}
			}
		case frameStreamEOF:
			m.mu.Lock()
			s := m.streams[f.StreamID]
			m.mu.Unlock()
			if s != nil {
				s.remoteEOF()
			}
		case frameStreamClose:
			m.mu.Lock()
			s := m.streams[f.StreamID]
			m.mu.Unlock()
			if s != nil {
				s.remoteClose(io.EOF)
			}
		case frameStreamReset:
			m.mu.Lock()
			s := m.streams[f.StreamID]
			delete(m.streams, f.StreamID)
			m.mu.Unlock()
			if s != nil {
				s.remoteClose(errors.New("stream reset by peer"))
			}
		}
	}
	_ = m.closeWithReason(reason, false)
}

func (m *MuxSession) handleIncomingStreamOpen(f muxFrame) {
	var meta StreamOpenMeta
	if err := json.Unmarshal(f.Payload, &meta); err != nil {
		_ = writeFrame(m.rwc, &m.writeMu, muxFrame{
			Type:     frameStreamOpenErr,
			StreamID: f.StreamID,
			Payload:  []byte("invalid stream open payload"),
		})
		return
	}
	if m.onStreamOpen == nil {
		_ = writeFrame(m.rwc, &m.writeMu, muxFrame{
			Type:     frameStreamOpenErr,
			StreamID: f.StreamID,
			Payload:  []byte("stream open not supported"),
		})
		return
	}

	stream := newMuxStream(m, f.StreamID)
	m.mu.Lock()
	if m.closed {
		m.mu.Unlock()
		return
	}
	m.streams[f.StreamID] = stream
	m.mu.Unlock()

	if err := m.onStreamOpen(stream, meta); err != nil {
		m.removeStream(f.StreamID)
		_ = writeFrame(m.rwc, &m.writeMu, muxFrame{
			Type:     frameStreamOpenErr,
			StreamID: f.StreamID,
			Payload:  []byte(err.Error()),
		})
		return
	}
	_ = writeFrame(m.rwc, &m.writeMu, muxFrame{
		Type:     frameStreamOpenOK,
		StreamID: f.StreamID,
	})
}

// MuxStream implements net.Conn over a single multiplexed logical channel with credit-based flow control.
type MuxStream struct {
	session *MuxSession
	id      uint32

	readMu      sync.Mutex
	readCond    *sync.Cond
	readBuf     []byte
	readEOF     bool
	readErr     error
	unackedRead int64

	sendMu      sync.Mutex
	sendCond    *sync.Cond
	sendWindow  int64
	writeClosed atomic.Bool
	closed      atomic.Bool
}

func newMuxStream(session *MuxSession, id uint32) *MuxStream {
	s := &MuxStream{
		session:    session,
		id:         id,
		sendWindow: initialStreamWindow,
	}
	s.readCond = sync.NewCond(&s.readMu)
	s.sendCond = sync.NewCond(&s.sendMu)
	return s
}

func (s *MuxStream) pushData(data []byte) {
	if len(data) == 0 {
		return
	}
	s.readMu.Lock()
	if !s.readEOF {
		s.readBuf = append(s.readBuf, data...)
		s.readCond.Signal()
	}
	s.readMu.Unlock()
}

func (s *MuxStream) remoteEOF() {
	s.readMu.Lock()
	if !s.readEOF {
		s.readEOF = true
		s.readCond.Broadcast()
	}
	s.readMu.Unlock()
}

func (s *MuxStream) remoteClose(err error) {
	s.readMu.Lock()
	if !s.readEOF {
		s.readEOF = true
		if err != nil && err != io.EOF {
			s.readErr = err
		}
		s.readCond.Broadcast()
	}
	s.readMu.Unlock()

	s.sendMu.Lock()
	s.sendCond.Broadcast()
	s.sendMu.Unlock()
}

func (s *MuxStream) addSendWindow(delta int64) {
	s.sendMu.Lock()
	s.sendWindow += delta
	s.sendCond.Broadcast()
	s.sendMu.Unlock()
}

func (s *MuxStream) Read(p []byte) (int, error) {
	s.readMu.Lock()
	for len(s.readBuf) == 0 && !s.readEOF && !s.closed.Load() {
		s.readCond.Wait()
	}
	if len(s.readBuf) == 0 {
		err := s.readErr
		s.readMu.Unlock()
		if err != nil {
			return 0, err
		}
		return 0, io.EOF
	}
	n := copy(p, s.readBuf)
	s.readBuf = s.readBuf[n:]
	if len(s.readBuf) == 0 {
		s.readBuf = nil
	}
	s.unackedRead += int64(n)
	var credit uint32
	if s.unackedRead >= initialStreamWindow/4 {
		credit = uint32(s.unackedRead)
		s.unackedRead = 0
	}
	s.readMu.Unlock()

	if credit > 0 && !s.closed.Load() && !s.session.IsClosed() {
		var buf [4]byte
		binary.BigEndian.PutUint32(buf[:], credit)
		_ = writeFrame(s.session.rwc, &s.session.writeMu, muxFrame{
			Type:     frameStreamWindow,
			StreamID: s.id,
			Payload:  buf[:],
		})
	}
	return n, nil
}

func (s *MuxStream) Write(p []byte) (int, error) {
	total := 0
	for len(p) > 0 {
		if s.closed.Load() || s.writeClosed.Load() || s.session.IsClosed() {
			return total, io.ErrClosedPipe
		}
		s.sendMu.Lock()
		for s.sendWindow <= 0 && !s.closed.Load() && !s.writeClosed.Load() && !s.session.IsClosed() {
			s.sendCond.Wait()
		}
		if s.closed.Load() || s.writeClosed.Load() || s.session.IsClosed() {
			s.sendMu.Unlock()
			return total, io.ErrClosedPipe
		}
		chunkLen := len(p)
		if chunkLen > maxDataChunkSize {
			chunkLen = maxDataChunkSize
		}
		if int64(chunkLen) > s.sendWindow {
			chunkLen = int(s.sendWindow)
		}
		s.sendWindow -= int64(chunkLen)
		s.sendMu.Unlock()

		chunk := p[:chunkLen]
		if err := writeFrame(s.session.rwc, &s.session.writeMu, muxFrame{
			Type:     frameStreamData,
			StreamID: s.id,
			Payload:  chunk,
		}); err != nil {
			return total, err
		}
		total += chunkLen
		p = p[chunkLen:]
	}
	return total, nil
}

// CloseWrite performs a TCP-style half-close (sending EOF to the remote reader while keeping the read side open).
func (s *MuxStream) CloseWrite() error {
	if !s.writeClosed.CompareAndSwap(false, true) {
		return nil
	}
	s.sendMu.Lock()
	s.sendCond.Broadcast()
	s.sendMu.Unlock()
	if !s.closed.Load() && !s.session.IsClosed() {
		return writeFrame(s.session.rwc, &s.session.writeMu, muxFrame{
			Type:     frameStreamEOF,
			StreamID: s.id,
		})
	}
	return nil
}

func (s *MuxStream) Close() error {
	if !s.closed.CompareAndSwap(false, true) {
		return nil
	}
	s.readMu.Lock()
	s.readEOF = true
	s.readCond.Broadcast()
	s.readMu.Unlock()

	s.sendMu.Lock()
	s.sendCond.Broadcast()
	s.sendMu.Unlock()

	s.session.removeStream(s.id)
	if !s.session.IsClosed() {
		_ = writeFrame(s.session.rwc, &s.session.writeMu, muxFrame{
			Type:     frameStreamClose,
			StreamID: s.id,
		})
	}
	return nil
}

type muxAddr struct{ label string }

func (a muxAddr) Network() string { return "mux" }
func (a muxAddr) String() string  { return a.label }

func (s *MuxStream) LocalAddr() net.Addr                { return muxAddr{fmt.Sprintf("mux:%d", s.id)} }
func (s *MuxStream) RemoteAddr() net.Addr               { return muxAddr{fmt.Sprintf("mux-remote:%d", s.id)} }
func (s *MuxStream) SetDeadline(_ time.Time) error      { return nil }
func (s *MuxStream) SetReadDeadline(_ time.Time) error  { return nil }
func (s *MuxStream) SetWriteDeadline(_ time.Time) error { return nil }
