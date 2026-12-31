package drivers

import (
	"github.com/ebitengine/purego"
	"github.com/ebitengine/purego/objc"
	"railmark/internal/automation/capability/contract"
	"runtime"
	"sync"
)

var appKitLoaded = sync.OnceValue(func() bool {
	_, err := purego.Dlopen("/System/Library/Frameworks/AppKit.framework/AppKit", purego.RTLD_LAZY|purego.RTLD_GLOBAL)
	return err == nil
})

// Match the live process independently before requesting a grant limited to
// its one CGWindowID. A pid alone is insufficient after the target is relaunched.
func matchesNativeApp(b contract.Binding) bool {
	c, e := desktopBinding(b)
	if e != nil || c.PID > 2147483647 || !appKitLoaded() {
		return false
	}
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	pool := objc.ID(objc.GetClass("NSAutoreleasePool")).Send(objc.RegisterName("new"))
	defer pool.Send(objc.RegisterName("drain"))
	app := objc.ID(objc.GetClass("NSRunningApplication")).Send(objc.RegisterName("runningApplicationWithProcessIdentifier:"), int32(c.PID))
	if app == 0 || objc.Send[bool](app, objc.RegisterName("isTerminated")) {
		return false
	}
	actual := app.Send(objc.RegisterName("bundleIdentifier"))
	expected := objc.ID(objc.GetClass("NSString")).Send(objc.RegisterName("stringWithUTF8String:"), b.Endpoint)
	return actual != 0 && expected != 0 && objc.Send[bool](actual, objc.RegisterName("isEqualToString:"), expected)
}
