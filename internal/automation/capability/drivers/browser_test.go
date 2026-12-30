package drivers

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"sync/atomic"
	"testing"

	"railmark/internal/automation/capability/contract"
)

func target() contract.Binding {
	return contract.Binding{ID: "orders-page", Endpoint: "https://orders.example.test/orders/{orderId}", Environment: "test",
		Provider: "ego", Capability: "web.interact", Verified: true, Revision: 1, Config: `{"view":"order-status","selector":"#status","values":{"draft":"paid"}}`}
}

func readRequest(b contract.Binding) contract.Request {
	return contract.Request{Version: 1, RunID: "test-run", Target: b.ID, Capability: "web.read", Input: json.RawMessage(`{"view":"order-status","params":{"orderId":"O-42"}}`)}
}

func TestBinding(t *testing.T) {
	b := target()
	c, err := webBinding(b)
	if err != nil {
		t.Fatal(err)
	}
	if u, err := resolveURL(b, c, readRequest(b).Input); err != nil || u != "https://orders.example.test/orders/O-42" {
		t.Fatal(u, err)
	}
	for _, web := range []string{"http://remote.test/", "file:///tmp/index.html", "https://bad.test/login", "https://name@site.com/",
		"https://{orderId}.example/", "https://x.test/../admin", "https://x.test/%2fadmin", "https://x.test/abc?access_token=123", "https://x.test/{orderId}.js"} {
		b := b
		b.Endpoint = web
		if _, err := webBinding(b); err == nil {
			t.Error(web)
		}
	}
	for _, raw := range []string{`{"view":"foo","params":{"orderId":"O-42"}}`, `{"view":"order-status","params":{"orderId":".."}}`,
		`{"view":"order-status","params":{"orderId":"O-42","raw":"foo"}}`, `{"view":"order-status","params":{"orderId":"O-42"},"js":""}`} {
		if _, err := resolveURL(b, c, []byte(raw)); err == nil {
			t.Error(raw)
		}
	}
	for _, conf := range []string{`{"view":"foo","selector":"*"}`, `{"view":"foo","selector":"#id","script":"x"}`, `{"view":"foo","selector":"input[type=password]"}`} {
		b := b
		b.Config = conf
		if _, err := webBinding(b); err == nil {
			t.Error(conf)
		}
	}
	b.Environment = "production"
	if err := New("ego").Verify(t.Context(), b); err != denied {
		t.Fatal(err)
	}
}

func TestSessionBoundReference(t *testing.T) {
	b := target()
	req := readRequest(b)
	_, cancel := context.WithCancel(t.Context())
	defer cancel()
	defer Close(req.RunID)
	s, finish, err := reserve(b, req, action{}, "/example", cancel)
	if err != nil {
		t.Fatal(err)
	}
	s.rotate()
	a := action{Action: "click", Snapshot: s.snapshot, Ref: s.ref}
	if _, _, err := reserve(b, req, a, "/example", cancel); err != contract.Error("BUSY") {
		t.Fatal(err)
	}
	finish(true)
	b.Revision++
	if _, _, err := reserve(b, req, a, "/example", cancel); err != stale {
		t.Fatal(err)
	}
	b.Revision--
	other := req
	other.RunID = "other"
	if _, _, err := reserve(b, other, a, "/example", cancel); err != stale {
		t.Fatal(err)
	}
	s, finish, err = reserve(b, req, a, "/example", cancel)
	if err != nil {
		t.Fatal(err)
	}
	s.rotate()
	finish(true)
	if _, _, err := reserve(b, req, a, "/example", cancel); err != stale {
		t.Fatal(err)
	}
	Close(req.RunID)
	a.Snapshot, a.Ref = s.snapshot, s.ref
	if _, _, err := reserve(b, req, a, "/example", cancel); err != stale {
		t.Fatal(err)
	}
}

func TestPlaywrightLiveLoopback(t *testing.T) {
	if os.Getenv("RAILMARK_PLAYWRIGHT_E2E") != "1" {
		t.Skip("requires local Chrome/Edge and RAILMARK_PLAYWRIGHT_DIR")
	}
	var blocked atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		switch r.URL.Path {
		case "/orders/O-42":
			w.Write([]byte(`<input id="status" value="pending"><script>
    document.querySelector('#status').oninput=()=>{fetch('/outside').catch(()=>{})}
    </script>`))
		case "/toggle/O-42":
			w.Write([]byte(`<button id="status" type="button" onclick="this.innerText='done'">Check</button>`))
		case "/redirect/O-42":
			http.Redirect(w, r, "/outside", 302)
		default:
			blocked.Add(1)
		}
	}))
	defer server.Close()
	b := target()
	b.Provider = "playwright"
	b.Endpoint = server.URL + "/orders/{orderId}"
	req := readRequest(b)
	defer Close(req.RunID)
	adapter := New("playwright")
	if e := adapter.Verify(t.Context(), b); e != nil {
		t.Fatal("verify", e)
	}
	for _, test := range []struct{ view, act, expect string }{{"orders", "fill", "paid"}, {"toggle", "click", "done"}} {
		b.Endpoint = server.URL + "/" + test.view + "/{orderId}"
		first, e := adapter.Execute(t.Context(), b, req)
		if e != nil || first.Ref == "" {
			t.Fatal(test.view, "read", first, e)
		}
		act := req
		act.Capability = b.Capability
		in := action{Action: test.act, Snapshot: first.Snapshot, Ref: first.Ref}
		if test.act == "fill" {
			in.ValueRef = "draft"
			act.Value = "paid"
		}
		act.Input, _ = json.Marshal(in)
		second, e := adapter.Execute(t.Context(), b, act)
		var data field
		if e != nil || second.Ref == first.Ref || json.Unmarshal([]byte(second.Value), &data) != nil || data.Status != test.expect {
			t.Fatal(test.view, "act", second, e)
		}
		if _, e = adapter.Execute(t.Context(), b, act); e != stale {
			t.Fatal("replay", e)
		}
	}
	b.Endpoint = server.URL + "/redirect/{orderId}"
	if _, e := adapter.Execute(t.Context(), b, req); e != denied {
		t.Fatal("redirect", e)
	}
	if blocked.Load() != 0 {
		t.Fatal("external request attempted")
	}
}
