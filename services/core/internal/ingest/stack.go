package ingest

import (
	"crypto/sha256"
	"encoding/hex"
	"path"
	"regexp"
	"strconv"
	"strings"
)

// Frame is one parsed stack frame, stored in error_events.stacktrace.
type Frame struct {
	File     string `json:"file"`
	Function string `json:"function"`
	Line     int    `json:"line,omitempty"`
	Column   int    `json:"column,omitempty"`
	InApp    bool   `json:"in_app"`
}

var (
	// JavaScript / Java style: "at fn (file:line:col)" or "at file:line:col".
	jsFrame = regexp.MustCompile(`^\s*at (?:(.+?) \()?(.+?):(\d+)(?::(\d+))?\)?\s*$`)
	// Python: File "app/x.py", line 12, in handler
	pyFrame = regexp.MustCompile(`^\s*File "(.+?)", line (\d+), in (.+)$`)
	// Go: "\t/src/app/x.go:42 +0x1d" (the function is on the previous line).
	goFile = regexp.MustCompile(`^\s+(.+\.go):(\d+)(?: \+0x[0-9a-f]+)?$`)

	// Volatile parts of messages, replaced before fingerprinting messages without a stack.
	uuidPattern = regexp.MustCompile(`[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}`)
	hexPattern  = regexp.MustCompile(`0x[0-9a-fA-F]+|\b[0-9a-f]{12,}\b`)
	numPattern  = regexp.MustCompile(`\d+`)
)

// ParseStack turns a raw stack trace (JS, Python or Go) into frames, top (innermost) frame first.
func ParseStack(raw string) []Frame {
	lines := strings.Split(strings.ReplaceAll(raw, "\r\n", "\n"), "\n")
	var frames []Frame
	python := false
	for i, line := range lines {
		if m := pyFrame.FindStringSubmatch(line); m != nil {
			python = true
			n, _ := strconv.Atoi(m[2])
			frames = append(frames, newFrame(m[1], m[3], n, 0))
			continue
		}
		if m := goFile.FindStringSubmatch(line); m != nil && i > 0 {
			n, _ := strconv.Atoi(m[2])
			fn := strings.TrimSpace(lines[i-1])
			if j := strings.LastIndex(fn, "("); j > 0 {
				fn = fn[:j]
			}
			frames = append(frames, newFrame(m[1], fn, n, 0))
			continue
		}
		if m := jsFrame.FindStringSubmatch(line); m != nil {
			n, _ := strconv.Atoi(m[3])
			col, _ := strconv.Atoi(m[4])
			frames = append(frames, newFrame(m[2], m[1], n, col))
		}
	}
	if python { // Python prints the innermost frame last.
		for i, j := 0, len(frames)-1; i < j; i, j = i+1, j-1 {
			frames[i], frames[j] = frames[j], frames[i]
		}
	}
	return frames
}

func newFrame(file, fn string, line, col int) Frame {
	return Frame{File: file, Function: fn, Line: line, Column: col, InApp: isInApp(file)}
}

func isInApp(file string) bool {
	// "/Go/src/" is the Go standard library on Windows (C:/Program Files/Go/src/...).
	for _, marker := range []string{"node_modules", "site-packages", "dist-packages", "/usr/lib/", "/usr/local/go/src/",
		"/Go/src/", `\Go\src\`, "/go/pkg/mod/", "node:internal", "<anonymous>", "internal/", "webpack/runtime", "<frozen "} {
		if strings.Contains(file, marker) {
			return false
		}
	}
	return file != ""
}

// Fingerprint groups occurrences of the same bug: hash of the exception type and the
// top five in-app frames (file name + function, no line numbers so it survives
// unrelated edits). Without usable frames the normalized message is used instead.
func Fingerprint(excType, message string, frames []Frame) string {
	var b strings.Builder
	b.WriteString(excType)
	n := 0
	for _, f := range frames {
		if !f.InApp {
			continue
		}
		b.WriteString("\n")
		b.WriteString(path.Base(strings.ReplaceAll(f.File, "\\", "/")))
		b.WriteString(":")
		b.WriteString(f.Function)
		if n++; n == 5 {
			break
		}
	}
	if n == 0 {
		b.WriteString("\n")
		b.WriteString(normalizeMessage(message))
	}
	sum := sha256.Sum256([]byte(b.String()))
	return hex.EncodeToString(sum[:16])
}

func normalizeMessage(msg string) string {
	msg = uuidPattern.ReplaceAllString(msg, "<uuid>")
	msg = hexPattern.ReplaceAllString(msg, "<hex>")
	return numPattern.ReplaceAllString(msg, "<n>")
}

// Culprit is the top in-app frame as "file in function", shown in error lists.
func Culprit(frames []Frame) string {
	for _, f := range frames {
		if f.InApp {
			if f.Function == "" {
				return f.File
			}
			return f.File + " in " + f.Function
		}
	}
	if len(frames) > 0 {
		return frames[0].File
	}
	return ""
}
