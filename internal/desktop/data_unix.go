//go:build unix

package desktop

import "github.com/egoist/mygo"

func DataDir() (string, error) { return mygo.App.Path(mygo.PathUserData) }
