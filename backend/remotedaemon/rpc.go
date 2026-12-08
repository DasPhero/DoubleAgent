package remotedaemon

import (
	"encoding/json"
	"errors"
	"fmt"
	"reflect"
)

// RPCRequest is sent on control channel (StreamID 0) using frameRPCReq.
type RPCRequest struct {
	ID     uint64            `json:"id"`
	Method string            `json:"method"`
	Args   []json.RawMessage `json:"args,omitempty"`
}

// RPCResponse is returned on control channel (StreamID 0) using frameRPCResp.
type RPCResponse struct {
	ID     uint64          `json:"id"`
	Result json.RawMessage `json:"result,omitempty"`
	Error  string          `json:"error,omitempty"`
}

// EventEnvelope carries an App backend event over control channel (StreamID 0) using frameEvent.
type EventEnvelope struct {
	Name string            `json:"name"`
	Data []json.RawMessage `json:"data,omitempty"`
}

// AuthRequest is sent on StreamID 0 via frameAuthReq immediately after transport connect.
type AuthRequest struct {
	Token string `json:"token,omitempty"`
}

// AuthResponse is returned via frameAuthResp.
type AuthResponse struct {
	OK    bool   `json:"ok"`
	Error string `json:"error,omitempty"`
}

// RPCDispatcher reflects over an exported Go struct (such as *App) so all bound methods
// can be invoked remotely over JSON-RPC without manual per-method boilerplate (F-49).
type RPCDispatcher struct {
	methods map[string]reflect.Value
}

var errorInterfaceType = reflect.TypeOf((*error)(nil)).Elem()

// NewRPCDispatcher builds a method dispatch table for target, skipping any method names in blocklist.
func NewRPCDispatcher(target interface{}, blocklist map[string]bool) *RPCDispatcher {
	d := &RPCDispatcher{
		methods: make(map[string]reflect.Value),
	}
	if target == nil {
		return d
	}
	val := reflect.ValueOf(target)
	typ := val.Type()
	for i := 0; i < typ.NumMethod(); i++ {
		m := typ.Method(i)
		if !m.IsExported() {
			continue
		}
		if blocklist != nil && blocklist[m.Name] {
			continue
		}
		d.methods[m.Name] = val.Method(i)
	}
	return d
}

// HasMethod reports whether methodName is exposed by the dispatcher.
func (d *RPCDispatcher) HasMethod(methodName string) bool {
	_, ok := d.methods[methodName]
	return ok
}

// MethodCount returns the number of registered RPC methods.
func (d *RPCDispatcher) MethodCount() int {
	return len(d.methods)
}

// Dispatch invokes methodName with JSON-encoded positional arguments and returns the JSON-encoded result.
func (d *RPCDispatcher) Dispatch(methodName string, rawArgs []json.RawMessage) (res json.RawMessage, err error) {
	fn, ok := d.methods[methodName]
	if !ok {
		return nil, fmt.Errorf("unknown remote daemon RPC method: %s", methodName)
	}

	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("remote method %s panicked: %v", methodName, r)
		}
	}()

	fnType := fn.Type()
	numIn := fnType.NumIn()
	if len(rawArgs) > numIn {
		return nil, fmt.Errorf("method %s expects %d argument(s), got %d", methodName, numIn, len(rawArgs))
	}

	callArgs := make([]reflect.Value, numIn)
	for i := 0; i < numIn; i++ {
		paramType := fnType.In(i)
		argPtr := reflect.New(paramType)
		if i < len(rawArgs) && len(rawArgs[i]) > 0 && string(rawArgs[i]) != "null" && string(rawArgs[i]) != "undefined" {
			if uErr := json.Unmarshal(rawArgs[i], argPtr.Interface()); uErr != nil {
				return nil, fmt.Errorf("decode arg %d for %s (%s): %w", i, methodName, paramType.String(), uErr)
			}
		}
		callArgs[i] = argPtr.Elem()
	}

	outs := fn.Call(callArgs)
	switch len(outs) {
	case 0:
		return json.RawMessage("null"), nil
	case 1:
		if fnType.Out(0).Implements(errorInterfaceType) {
			if !outs[0].IsNil() {
				return nil, outs[0].Interface().(error)
			}
			return json.RawMessage("null"), nil
		}
		b, mErr := json.Marshal(outs[0].Interface())
		if mErr != nil {
			return nil, fmt.Errorf("encode result for %s: %w", methodName, mErr)
		}
		return b, nil
	case 2:
		if !fnType.Out(1).Implements(errorInterfaceType) {
			return nil, errors.New("unsupported multi-value return signature")
		}
		if !outs[1].IsNil() {
			return nil, outs[1].Interface().(error)
		}
		b, mErr := json.Marshal(outs[0].Interface())
		if mErr != nil {
			return nil, fmt.Errorf("encode result for %s: %w", methodName, mErr)
		}
		return b, nil
	default:
		return nil, fmt.Errorf("unsupported return count (%d) for method %s", len(outs), methodName)
	}
}
