package desktoptest

import (
	"net/http"
	"testing"
)

func Check(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

type Transport func(*http.Request) (*http.Response, error)

func (f Transport) RoundTrip(req *http.Request) (*http.Response, error) { return f(req) }
