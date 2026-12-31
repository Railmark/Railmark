//go:build !darwin

package drivers

import "railmark/internal/automation/capability/contract"

// Other platforms use the runtime's executable-bound grant.
func matchesNativeApp(contract.Binding) bool { return false }
