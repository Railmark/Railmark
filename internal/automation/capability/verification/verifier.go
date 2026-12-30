// Package verification evaluates frozen, host-owned assertions. Do not expose
// Authority, Check or the ledger as a MyGo tool. Consumers get receipts only.
package verification

import (
	"context"
	"errors"
	"regexp"
	"slices"
	"time"
)

var (
	ErrUnverified = errors.New("独立验证器未配置或证据不完整")
	ErrStale      = errors.New("签署版本、交付目标或验证器已变化")
	token         = regexp.MustCompile("^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$")
	key           = regexp.MustCompile("^[a-z][a-z0-9-]{0,63}$")
	digest        = regexp.MustCompile("^[0-9a-f]{64}$")
	gitID         = regexp.MustCompile("^([0-9a-f]{40}|[0-9a-f]{64})$")
	artifact      = regexp.MustCompile("^[0-9]{8}-[0-9]{1,91}$")
	tag           = regexp.MustCompile("^AC[1-9][0-9]{0,5}(V[1-9][0-9]{0,5})?$")
)

const (
	Passed       = "passed"
	Failed       = "failed"
	Inconclusive = "inconclusive"
)

type Scope struct {
	ScopeID       string `json:"scopeId"`
	RequirementID int64  `json:"requirementId"`
	RunID         string `json:"runId"`
	StepID        string `json:"stepId"`
	Round         int64  `json:"round"`
	FreezeDigest  string `json:"freezeDigest"`
	Environment   string `json:"environment"`
}

type Product struct {
	Project  string `json:"project"`
	Group    string `json:"group"`
	Artifact string `json:"artifact"`
	Base     string `json:"base"`
	Digest   string `json:"digest"`
	Revision int64  `json:"revision"`
}

type Rule struct {
	Tag               string `json:"tag"`
	AssertionID       string `json:"assertionId"`
	AssertionRevision int64  `json:"assertionRevision"`
	VerifierID        string `json:"verifierId"`
	VerifierRevision  int64  `json:"verifierRevision"`
}

type Receipt struct {
	Scope
	Rule
	Version        int       `json:"version"`
	ReceiptID      string    `json:"receiptId"`
	BuildDigest    string    `json:"buildDigest"`
	Products       []Product `json:"products"`
	ObservationIDs []string  `json:"observationIds"`
	ObservedAt     time.Time `json:"observedAt"`
	Status         string    `json:"status"`
	expiresAt      time.Time
}

// Source represents the complete authority-approved binding, including its
// revision. Values and lookup keys remain private to this evaluation.
type Source struct {
	Kind, Target string
	Revision     int64
}
type Assertion struct {
	Rule
	Sources         []Source
	MaxAge, MaxSkew time.Duration
	ObjectID        string
	Expected        *string // nil means all canonical values must agree
}
type Plan struct {
	Scope
	BuildDigest string
	Products    []Product
	Assertions  []Assertion
}
type Observation struct {
	Source
	ID, BuildDigest, ObjectID, Value string
	ObservedAt, BusinessAt           time.Time
	Empty, Truncated                 bool
}

// Authority must resolve the authenticated operator and active lease, a
// preapproved immutable plan, and an independently attested build mapping.
// A model's output or a browser URL cannot implement this interface.
type Authority interface {
	Current(context.Context) (Plan, error)
	Read(context.Context, Plan, Rule, Source) (Observation, error)
}

func uniqueProducts(products []Product) bool {
	seen := make(map[[2]string]bool)
	for _, p := range products {
		k := [2]string{p.Project, p.Group}
		if seen[k] || !token.MatchString(p.Project) || !token.MatchString(p.Group) || !artifact.MatchString(p.Artifact) ||
			!gitID.MatchString(p.Base) || !digest.MatchString(p.Digest) || p.Revision < 1 {
			return false
		}
		seen[k] = true
	}
	return len(products) > 0
}

func validPlan(p Plan) bool {
	if p.RequirementID < 1 || p.Round < 1 || !token.MatchString(p.ScopeID) || !token.MatchString(p.RunID) ||
		!token.MatchString(p.StepID) || !key.MatchString(p.Environment) || !digest.MatchString(p.FreezeDigest) ||
		!digest.MatchString(p.BuildDigest) || !uniqueProducts(p.Products) || len(p.Assertions) == 0 {
		return false
	}
	seen := make(map[[2]string]bool)
	for _, a := range p.Assertions {
		id := [2]string{a.Tag, a.AssertionID}
		if seen[id] || !tag.MatchString(a.Tag) || !key.MatchString(a.AssertionID) || !key.MatchString(a.VerifierID) ||
			a.AssertionRevision < 1 || a.VerifierRevision < 1 || len(a.Sources) == 0 || a.ObjectID == "" || a.MaxAge <= 0 || a.MaxSkew < 0 ||
			(a.Expected == nil && len(a.Sources) < 2) {
			return false
		}
		seen[id] = true
		for i, s := range a.Sources {
			if s.Revision < 1 || !key.MatchString(s.Target) || !slices.Contains([]string{"web", "database", "window", "repository"}, s.Kind) ||
				slices.Contains(a.Sources[:i], s) {
				return false
			}
		}
	}
	return true
}

func evaluate(ctx context.Context, auth Authority, plan Plan, a Assertion, clock func() time.Time) (Receipt, error) {
	r := Receipt{Version: 1, Scope: plan.Scope, Rule: a.Rule, BuildDigest: plan.BuildDigest,
		Products: plan.Products, Status: Passed}
	var expected string
	var first, last time.Time
	for i, s := range a.Sources {
		if err := ctx.Err(); err != nil {
			return Receipt{}, err
		}
		obs, err := auth.Read(ctx, plan, a.Rule, s)
		now := clock()
		if err != nil || obs.Source != s || !token.MatchString(obs.ID) || slices.Contains(r.ObservationIDs, obs.ID) ||
			obs.BuildDigest != plan.BuildDigest || obs.ObjectID != a.ObjectID || obs.Empty || obs.Truncated || obs.Value == "" ||
			obs.BusinessAt.IsZero() || obs.ObservedAt.After(now) || obs.BusinessAt.After(obs.ObservedAt) ||
			now.Sub(obs.BusinessAt) > a.MaxAge {
			return Receipt{}, ErrUnverified
		}
		if i == 0 || obs.BusinessAt.Before(first) {
			first = obs.BusinessAt
		}
		r.expiresAt = first.Add(a.MaxAge)
		if obs.BusinessAt.After(last) {
			last = obs.BusinessAt
		}
		if last.Sub(first) > a.MaxSkew {
			return Receipt{}, ErrUnverified
		}
		if i == 0 {
			expected = obs.Value
			if a.Expected != nil {
				expected = *a.Expected
			}
			r.ObservedAt = obs.ObservedAt.UTC()
		}
		if obs.ObservedAt.Before(r.ObservedAt) {
			r.ObservedAt = obs.ObservedAt.UTC()
		}
		if obs.Value != expected {
			r.Status = Failed
		}
		r.ObservationIDs = append(r.ObservationIDs, obs.ID)
	}
	return r, nil
}
