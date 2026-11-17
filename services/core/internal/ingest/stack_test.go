package ingest

import "testing"

func TestParseStackJS(t *testing.T) {
	frames := ParseStack("TypeError: x is undefined\n" +
		"    at getCourse (/app/src/courses.ts:42:17)\n" +
		"    at /app/src/routes.ts:10:5\n" +
		"    at Layer.handle (/app/node_modules/express/lib/router/layer.js:95:5)")
	if len(frames) != 3 {
		t.Fatalf("got %d frames, want 3", len(frames))
	}
	if f := frames[0]; f.File != "/app/src/courses.ts" || f.Function != "getCourse" || f.Line != 42 || f.Column != 17 || !f.InApp {
		t.Errorf("frame 0 = %+v", f)
	}
	if frames[1].Function != "" || frames[1].File != "/app/src/routes.ts" {
		t.Errorf("anonymous frame = %+v", frames[1])
	}
	if frames[2].InApp {
		t.Error("node_modules frame marked in-app")
	}
}

func TestParseStackPythonInnermostFirst(t *testing.T) {
	frames := ParseStack("Traceback (most recent call last):\n" +
		"  File \"/app/pay.py\", line 10, in charge\n    validate(x)\n" +
		"  File \"/app/validate.py\", line 3, in validate\n    raise ValueError()\nValueError")
	if len(frames) != 2 || frames[0].File != "/app/validate.py" || frames[0].Function != "validate" {
		t.Fatalf("frames = %+v", frames)
	}
}

func TestParseStackGo(t *testing.T) {
	frames := ParseStack("goroutine 1 [running]:\n" +
		"main.handler(0xc000010000)\n\t/src/app/handler.go:42 +0x1d\n" +
		"net/http.HandlerFunc.ServeHTTP(...)\n\t/usr/local/go/src/net/http/server.go:2220 +0x29")
	if len(frames) != 2 || frames[0].Function != "main.handler" || frames[0].Line != 42 || !frames[0].InApp || frames[1].InApp {
		t.Fatalf("frames = %+v", frames)
	}
}

func TestFingerprintStableAcrossLineChanges(t *testing.T) {
	a := Fingerprint("TypeError", "id of undefined", ParseStack("    at getCourse (/app/src/courses.ts:42:17)"))
	b := Fingerprint("TypeError", "different text", ParseStack("    at getCourse (/build/src/courses.ts:57:3)"))
	if a != b {
		t.Error("same function in same file should share a fingerprint despite line, path prefix and message changes")
	}
	c := Fingerprint("RangeError", "id of undefined", ParseStack("    at getCourse (/app/src/courses.ts:42:17)"))
	if a == c {
		t.Error("different exception types must not share a fingerprint")
	}
}

func TestFingerprintWithoutStackNormalizesMessage(t *testing.T) {
	a := Fingerprint("Error", "user 123 not found (req 0xdeadbeef)", nil)
	b := Fingerprint("Error", "user 456 not found (req 0xfeedface)", nil)
	if a != b {
		t.Error("numbers and hex ids should be normalized away")
	}
}

func TestIsInAppGoStdlib(t *testing.T) {
	for file, want := range map[string]bool{
		"/usr/local/go/src/net/http/server.go":       false,
		"C:/Program Files/Go/src/net/http/server.go": false,
		`C:\Program Files\Go\src\runtime\panic.go`:   false,
		"/root/go/pkg/mod/github.com/x/y@v1/y.go":    false,
		"C:/Users/dev/app/handlers/users.go":         true,
		"/app/cmd/api/main.go":                       true,
	} {
		if got := isInApp(file); got != want {
			t.Errorf("isInApp(%q) = %v, want %v", file, got, want)
		}
	}
}
