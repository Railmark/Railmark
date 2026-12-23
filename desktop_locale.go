package main

import (
	"strings"

	"github.com/egoist/mygo"

	"railmark/lib/i18n"
)

var desktopLanguages = []string{"en", "zh-Hans", "zh-Hant"}

func primaryChinese(tags []string) bool {
	if len(tags) == 0 {
		return false
	}
	tag := strings.ToLower(strings.TrimSpace(tags[0]))
	return tag == "zh" || strings.HasPrefix(tag, "zh-") || strings.HasPrefix(tag, "zh_")
}

func updateDesktopLanguage(tag string) {
	i18n.SetChinese(primaryChinese([]string{tag}))
}

func initDesktopLanguage() {
	// MyGo normally matches the full preference list. Railmark follows only the primary language.
	if mygo.App.ChosenLocale() == "" && !primaryChinese(mygo.App.PreferredLanguages()) &&
		primaryChinese([]string{mygo.App.Locale()}) {
		mygo.App.SetLanguages("en")
		mygo.App.SetLocale("")
	}
	updateDesktopLanguage(mygo.App.Locale())
	mygo.App.OnLocaleChanged(updateDesktopLanguage)
}

func desktopText(zh, en string) string {
	if i18n.Chinese() {
		return zh
	}
	return en
}

func (d *Desk) LanguagePreference() string {
	chosen := mygo.App.ChosenLocale()
	if primaryChinese([]string{chosen}) {
		return "zh-CN"
	}
	if chosen == "en" || strings.HasPrefix(chosen, "en-") {
		return "en-US"
	}
	return "system"
}

func (d *Desk) SetLanguagePreference(preference string) (string, error) {
	var tag string
	switch preference {
	case "system":
	case "zh-CN":
		tag = "zh-Hans"
	case "en-US":
		tag = "en"
	default:
		return "", i18n.Display(i18n.New("无效的界面语言"))
	}
	var applied string
	mygo.RunOnMain(func() {
		if tag == "" && !primaryChinese(mygo.App.PreferredLanguages()) {
			mygo.App.SetLanguages("en")
		} else {
			mygo.App.SetLanguages(desktopLanguages...)
		}
		mygo.App.SetLocale(tag)
		applied = mygo.App.Locale()
		updateDesktopLanguage(applied)
	})
	return applied, nil
}
