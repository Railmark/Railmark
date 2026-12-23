package railmark

import (
	"fmt"
	"golang.org/x/sys/windows"
	"os"

	"railmark/lib/i18n"
)

// FILE_ID_INFO contains a 64-bit volume serial and a 128-bit file ID.
// Never substitute a path (or a truncated ReFS identifier) on failure.
func physicalID(path string) (string, error) {
	dir, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer dir.Close()
	var info [24]byte
	if err = windows.GetFileInformationByHandleEx(windows.Handle(dir.Fd()), windows.FileIdInfo, &info[0], uint32(len(info))); err != nil {
		return "", err
	}
	if [16]byte(info[8:]) == [16]byte{} {
		return "", i18n.New("目录缺少文件标识")
	}
	return fmt.Sprintf("%x:%x", info[:8], info[8:]), nil
}
