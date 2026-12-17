//go:build unix

package main

import "github.com/egoist/mygo"

func desktopData() (string, error) { return mygo.App.Path(mygo.PathUserData) }
