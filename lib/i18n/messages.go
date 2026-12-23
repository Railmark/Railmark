package i18n

import (
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"regexp"
	"strconv"
	"strings"
	"sync/atomic"
)

//go:embed en.json workflow*.en.json go-*.en.json
var resources embed.FS

var english atomic.Bool

var translations = loadTranslations()
var fmtVerb = regexp.MustCompile(`%%|%[0-9.+# -]*[a-zA-Z]`)
var placeholder = regexp.MustCompile(`\{([0-9]+)\}`)

func loadTranslations() map[string]string {
	catalog := make(map[string]string)
	files, err := fs.Glob(resources, "*.json")
	if err != nil {
		panic(err)
	}
	for _, file := range files {
		data, err := resources.ReadFile(file)
		if err != nil {
			panic(err)
		}
		if err := json.Unmarshal(data, &catalog); err != nil {
			panic(err)
		}
	}
	return catalog
}

// SetChinese applies the effective desktop locale, not the stored preference.
func SetChinese(chinese bool) { english.Store(!chinese) }

func Chinese() bool { return !english.Load() }

func englishFormat(source string) string {
	if translated := translations[source]; translated != "" {
		return translated
	}
	var verbs []string
	key := fmtVerb.ReplaceAllStringFunc(source, func(verb string) string {
		if verb == "%%" {
			return "%"
		}
		index := strconv.Itoa(len(verbs))
		verbs = append(verbs, strings.ReplaceAll(verb, "w", "v"))
		return "{" + index + "}"
	})
	if translated := translations[key]; translated != "" {
		return placeholder.ReplaceAllStringFunc(strings.ReplaceAll(translated, "%", "%%"), func(arg string) string {
			index, _ := strconv.Atoi(arg[1 : len(arg)-1])
			if index >= len(verbs) {
				return arg
			}
			verb := verbs[index]
			return fmt.Sprintf("%s[%d]%c", verb[:len(verb)-1], index+1, verb[len(verb)-1])
		})
	}
	return source
}

// Text renders a Railmark-owned display message. Arguments are not interpreted
// as translation keys; external diagnostics and user data pass through verbatim.
func Text(source string, args ...any) string {
	return render(english.Load(), source, args)
}

// Write formats an app-owned message directly into a display document.
func Write(w io.Writer, source string, args ...any) {
	if english.Load() {
		source = englishFormat(source)
	}
	if len(args) == 0 {
		_, _ = io.WriteString(w, source)
		return
	}
	_, _ = fmt.Fprintf(w, source, args...)
}

func render(useEnglish bool, source string, args []any) string {
	if !useEnglish {
		if len(args) == 0 {
			return source
		}
		return fmt.Sprintf(source, args...)
	}
	format := englishFormat(source)
	if len(args) == 0 {
		return format
	}
	return fmt.Sprintf(strings.ReplaceAll(format, "%w", "%v"), args...)
}

type messageError struct {
	original error
	source   string
	args     []any
}

func (e *messageError) Error() string {
	if e.original != nil {
		return e.original.Error()
	}
	return e.source
}

func (e *messageError) Unwrap() error { return errors.Unwrap(e.original) }

func (e *messageError) displayMessage() *messageError { return e }

type multiMessageError struct {
	*messageError
	causes []error
}

func (e *multiMessageError) Unwrap() []error { return e.causes }

type localError interface {
	error
	displayMessage() *messageError
}

// New and Errorf attach display metadata without changing the canonical error.
func New(source string) error {
	return &messageError{source: source}
}

func Errorf(source string, args ...any) error {
	original := fmt.Errorf(source, args...)
	message := &messageError{original: original, source: source, args: args}
	if multi, ok := original.(interface{ Unwrap() []error }); ok {
		return &multiMessageError{message, multi.Unwrap()}
	}
	return message
}

type label string

// Label marks an app-owned fragment for translation within a larger message.
func Label(source string) fmt.Stringer { return label(source) }

func (l label) String() string { return string(l) }

type trimmedError struct {
	err    error
	cutset string
}

// TrimError keeps existing punctuation handling when embedding an error in a message.
func TrimError(err error, cutset string) fmt.Stringer { return trimmedError{err, cutset} }

func (e trimmedError) String() string { return strings.TrimRight(e.err.Error(), e.cutset) }

func translatedError(err error) string {
	localized, ok := err.(localError)
	if !ok {
		return err.Error()
	}
	original := localized.displayMessage()
	args := original.args
	copied := false
	for i, arg := range args {
		var value string
		switch arg := arg.(type) {
		case localError:
			value = translatedError(arg)
		case label:
			value = englishFormat(string(arg))
		case trimmedError:
			value = strings.TrimRight(translatedError(arg.err), arg.cutset)
		default:
			continue
		}
		if !copied {
			args = append([]any(nil), original.args...)
			copied = true
		}
		args[i] = value
	}
	return render(true, original.source, args)
}

// ErrorText renders a known error for display-only string fields.
func ErrorText(err error) string {
	if err == nil {
		return ""
	}
	if english.Load() {
		return translatedError(err)
	}
	return err.Error()
}

type displayError struct {
	original error
	text     string
}

func (e displayError) Error() string { return e.text }
func (e displayError) Unwrap() error { return e.original }

// Display localizes an error only as it leaves the Go application. Unknown
// errors are returned unchanged, even if their text matches a catalog entry.
func Display(err error) error {
	if err != nil && english.Load() {
		if _, ok := err.(localError); ok {
			return displayError{original: err, text: translatedError(err)}
		}
	}
	return err
}

func Result[T any](value T, err error) (T, error) { return value, Display(err) }
