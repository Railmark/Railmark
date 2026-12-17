package direct

import (
	"golang.org/x/sys/windows"
	"testing"
)

func checkPrivacy(t *testing.T, path string) {
	t.Helper()
	u, err := windows.GetCurrentProcessToken().GetTokenUser()
	if err != nil {
		t.Fatal(err)
	}
	sd, err := windows.GetNamedSecurityInfo(path, windows.SE_FILE_OBJECT, windows.DACL_SECURITY_INFORMATION)
	if err != nil {
		t.Fatal(err)
	}
	if got := sd.String(); got != "D:P(A;;FA;;;"+u.User.Sid.String()+")" {
		t.Fatalf("expected a private DACL, got %s", got)
	}
}
