package direct

import (
	"testing"
	"unsafe"

	"golang.org/x/sys/windows"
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
	if !privateDACL(t, sd, u.User.Sid) {
		t.Fatalf("expected a protected DACL granting only the current user full access, got %s", sd.String())
	}
}

// Windows may abbreviate a SID or include the auto-inheritance control bit
// when formatting SDDL. Check the actual protection and access entry.
func privateDACL(t *testing.T, sd *windows.SECURITY_DESCRIPTOR, user *windows.SID) bool {
	t.Helper()
	control, _, err := sd.Control()
	if err != nil {
		t.Fatal(err)
	}
	acl, _, err := sd.DACL()
	if err != nil {
		t.Fatal(err)
	}
	if control&windows.SE_DACL_PROTECTED == 0 || acl == nil || acl.AceCount != 1 {
		return false
	}
	var ace *windows.ACCESS_ALLOWED_ACE
	if err := windows.GetAce(acl, 0, &ace); err != nil {
		t.Fatal(err)
	}
	const fileAllAccess = windows.STANDARD_RIGHTS_ALL | 0x1ff
	return ace.Header.AceType == windows.ACCESS_ALLOWED_ACE_TYPE && ace.Header.AceFlags == 0 &&
		ace.Mask == fileAllAccess && (*windows.SID)(unsafe.Pointer(&ace.SidStart)).Equals(user)
}

func TestPrivateDACL(t *testing.T) {
	user, err := windows.StringToSid("S-1-5-18")
	if err != nil {
		t.Fatal(err)
	}
	for sddl, want := range map[string]bool{
		"D:P(A;;FA;;;S-1-5-18)":       true,
		"D:PAI(A;;FA;;;SY)":           true,
		"D:(A;;FA;;;SY)":              false,
		"D:P(A;;FA;;;WD)":             false,
		"D:P(A;;FR;;;SY)":             false,
		"D:P(A;;FA;;;SY)(A;;FR;;;WD)": false,
		"D:P(D;;FA;;;SY)":             false,
		"D:P(A;ID;FA;;;SY)":           false,
	} {
		sd, err := windows.SecurityDescriptorFromString(sddl)
		if err != nil {
			t.Fatal(err)
		}
		if got := privateDACL(t, sd, user); got != want {
			t.Errorf("%s: got %v, want %v", sddl, got, want)
		}
	}
}
