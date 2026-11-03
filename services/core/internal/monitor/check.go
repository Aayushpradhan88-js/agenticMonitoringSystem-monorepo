// Package monitor runs uptime checks (http, keyword, ssl, heartbeat) on a schedule.
package monitor

import (
	"bytes"
	"context"
	"crypto/tls"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/db"
)

// Result is the outcome of one check.
type Result struct {
	Status       string // up | slow | down
	ResponseMs   *int32
	StatusCode   *int32
	Error        string // why it is down (or slow, for ssl warnings)
	SSLExpiresAt *time.Time
}

// Config holds the optional settings stored in monitors.config.
type Config struct {
	FollowRedirects       *bool `json:"follow_redirects"`
	SSLWarnDays           int   `json:"ssl_warn_days"`
	HeartbeatGraceSeconds int   `json:"heartbeat_grace_seconds"`
}

type Header struct {
	Key   string `json:"key"`
	Value string `json:"value"`
}

// maxBodyRead caps how much of a response is read for keyword matching.
const maxBodyRead = 1 << 20

// Run executes the check for a polled monitor (everything except heartbeat).
func Run(ctx context.Context, m db.Monitor) Result {
	var cfg Config
	_ = json.Unmarshal(m.Config, &cfg)
	if m.Type == "ssl" {
		return runSSL(ctx, m, cfg)
	}
	return runHTTP(ctx, m, cfg)
}

func runHTTP(ctx context.Context, m db.Monitor, cfg Config) Result {
	if m.Url == nil {
		return Result{Status: "down", Error: "monitor has no URL"}
	}
	timeout := time.Duration(m.TimeoutMs) * time.Millisecond
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	var body io.Reader
	if m.Body != nil && *m.Body != "" && m.Method != "GET" && m.Method != "HEAD" {
		body = strings.NewReader(*m.Body)
	}
	req, err := http.NewRequestWithContext(ctx, m.Method, *m.Url, body)
	if err != nil {
		return Result{Status: "down", Error: "invalid request: " + err.Error()}
	}
	req.Header.Set("User-Agent", "dp-24x7-monitor/1")
	var headers []Header
	_ = json.Unmarshal(m.Headers, &headers)
	for _, h := range headers {
		if h.Key != "" {
			req.Header.Set(h.Key, h.Value)
		}
	}

	client := &http.Client{
		Transport: transport,
		Timeout:   timeout,
	}
	if cfg.FollowRedirects != nil && !*cfg.FollowRedirects {
		client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	}

	start := time.Now()
	resp, err := client.Do(req)
	if err != nil {
		return Result{Status: "down", Error: describeError(err, timeout)}
	}
	defer resp.Body.Close()

	var respBody []byte
	if m.Type == "keyword" {
		respBody, err = io.ReadAll(io.LimitReader(resp.Body, maxBodyRead))
	} else {
		_, err = io.Copy(io.Discard, io.LimitReader(resp.Body, maxBodyRead))
	}
	elapsed := int32(time.Since(start).Milliseconds())
	code := int32(resp.StatusCode)
	res := Result{ResponseMs: &elapsed, StatusCode: &code}
	if resp.TLS != nil && len(resp.TLS.PeerCertificates) > 0 {
		exp := resp.TLS.PeerCertificates[0].NotAfter
		res.SSLExpiresAt = &exp
	}

	switch {
	case err != nil:
		res.Status, res.Error = "down", "reading response: "+describeError(err, timeout)
	case code != m.ExpectedStatusCode:
		res.Status, res.Error = "down", fmt.Sprintf("HTTP %d (expected %d)", code, m.ExpectedStatusCode)
	case m.Type == "keyword" && m.Keyword != nil && !bytes.Contains(respBody, []byte(*m.Keyword)):
		res.Status, res.Error = "down", fmt.Sprintf("keyword %q not found", *m.Keyword)
	case elapsed > m.SlowThresholdMs:
		res.Status = "slow"
	default:
		res.Status = "up"
	}
	return res
}

func runSSL(ctx context.Context, m db.Monitor, cfg Config) Result {
	if m.Url == nil {
		return Result{Status: "down", Error: "monitor has no URL"}
	}
	host, port := sslTarget(*m.Url)
	if host == "" {
		return Result{Status: "down", Error: "invalid URL"}
	}
	timeout := time.Duration(m.TimeoutMs) * time.Millisecond
	dialer := &tls.Dialer{NetDialer: &net.Dialer{Timeout: timeout}, Config: &tls.Config{ServerName: host}}
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	start := time.Now()
	conn, err := dialer.DialContext(ctx, "tcp", net.JoinHostPort(host, port))
	if err != nil {
		return Result{Status: "down", Error: "TLS handshake failed: " + describeError(err, timeout)}
	}
	defer conn.Close()
	elapsed := int32(time.Since(start).Milliseconds())

	state := conn.(*tls.Conn).ConnectionState()
	if len(state.PeerCertificates) == 0 {
		return Result{Status: "down", ResponseMs: &elapsed, Error: "no certificate presented"}
	}
	exp := state.PeerCertificates[0].NotAfter
	res := Result{Status: "up", ResponseMs: &elapsed, SSLExpiresAt: &exp}

	warnDays := cfg.SSLWarnDays
	if warnDays <= 0 {
		warnDays = 14
	}
	days := int(time.Until(exp).Hours() / 24)
	switch {
	case time.Now().After(exp):
		res.Status, res.Error = "down", "certificate expired on "+exp.Format("2006-01-02")
	case days < warnDays:
		res.Status, res.Error = "slow", fmt.Sprintf("certificate expires in %d days", days)
	}
	return res
}

// sslTarget accepts "https://host[:port]/..." or a bare "host[:port]".
func sslTarget(raw string) (host, port string) {
	if !strings.Contains(raw, "://") {
		raw = "https://" + raw
	}
	u, err := url.Parse(raw)
	if err != nil {
		return "", ""
	}
	port = u.Port()
	if port == "" {
		port = "443"
	}
	return u.Hostname(), port
}

func describeError(err error, timeout time.Duration) string {
	var netErr net.Error
	if errors.Is(err, context.DeadlineExceeded) || (errors.As(err, &netErr) && netErr.Timeout()) {
		return fmt.Sprintf("timeout after %s", timeout)
	}
	var dnsErr *net.DNSError
	if errors.As(err, &dnsErr) {
		return "DNS lookup failed: " + dnsErr.Name
	}
	var opErr *net.OpError
	if errors.As(err, &opErr) && opErr.Op == "dial" {
		return "connection failed: " + opErr.Err.Error()
	}
	var urlErr *url.Error
	if errors.As(err, &urlErr) {
		return urlErr.Err.Error()
	}
	return err.Error()
}

// transport is shared by all checks: keep-alives are off so every check measures a full connection.
var transport = &http.Transport{
	Proxy:               http.ProxyFromEnvironment,
	DisableKeepAlives:   true,
	TLSHandshakeTimeout: 10 * time.Second,
	MaxIdleConns:        0,
}
