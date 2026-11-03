// Package alert evaluates alert rules and delivers notifications (email, Slack, webhook).
package alert

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"strconv"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/db"
	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/mail"
)

// Message is what gets sent to a channel. Text is the human-readable line used
// by email and Slack; webhooks receive the whole struct as JSON.
type Message struct {
	Event      string     `json:"event"` // incident.opened | incident.resolved | test
	Title      string     `json:"title"`
	Text       string     `json:"text"`
	Severity   string     `json:"severity,omitempty"`
	ProjectID  *uuid.UUID `json:"projectId,omitempty"`
	IncidentID *uuid.UUID `json:"incidentId,omitempty"`
	RuleID     *uuid.UUID `json:"ruleId,omitempty"`
	URL        string     `json:"url,omitempty"` // link to the incident in the dashboard
	Timestamp  time.Time  `json:"timestamp"`
}

// Channel config shapes stored in notification_channels.config.
type EmailConfig struct {
	To []string `json:"to"`
}
type SlackConfig struct {
	WebhookURL string `json:"webhook_url"`
}
type WebhookConfig struct {
	URL    string `json:"url"`
	Secret string `json:"secret"`
}

// Notifier delivers messages to channels with retries and records every attempt in alert_logs.
type Notifier struct {
	pool   *pgxpool.Pool
	mail   *mail.Sender
	http   *http.Client
	log    *slog.Logger
	appURL string
	// Backoff between attempts; len+1 attempts in total.
	backoff []time.Duration
}

func NewNotifier(pool *pgxpool.Pool, mailer *mail.Sender, log *slog.Logger, appURL string) *Notifier {
	return &Notifier{
		pool:    pool,
		mail:    mailer,
		http:    &http.Client{Timeout: 10 * time.Second},
		log:     log,
		appURL:  appURL,
		backoff: []time.Duration{2 * time.Second, 10 * time.Second},
	}
}

// IncidentURL is the dashboard link included in messages.
func (n *Notifier) IncidentURL(id uuid.UUID) string {
	return n.appURL + "/dashboard/incidents/" + id.String()
}

// Deliver sends msg to one channel, retrying on failure. Each attempt is logged to
// alert_logs. Returns the last error if every attempt failed.
func (n *Notifier) Deliver(ctx context.Context, ch db.NotificationChannel, msg Message) error {
	var err error
	for attempt := 1; attempt <= len(n.backoff)+1; attempt++ {
		err = n.send(ctx, ch, msg)
		n.record(ctx, ch, msg, attempt, err)
		if err == nil {
			return nil
		}
		n.log.Warn("notification failed", "channel_id", ch.ID, "type", ch.Type, "attempt", attempt, "err", err)
		if attempt > len(n.backoff) {
			break
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(n.backoff[attempt-1]):
		}
	}
	return err
}

// SendTest delivers a test message once, without retries, and logs the attempt.
func (n *Notifier) SendTest(ctx context.Context, ch db.NotificationChannel) error {
	msg := Message{
		Event:     "test",
		Title:     "Test notification from DP 24x7",
		Text:      fmt.Sprintf("This is a test message for channel %q. If you can read this, alerts will reach you here.", ch.Name),
		Timestamp: time.Now().UTC(),
	}
	err := n.send(ctx, ch, msg)
	n.record(ctx, ch, msg, 1, err)
	return err
}

func (n *Notifier) record(ctx context.Context, ch db.NotificationChannel, msg Message, attempt int, sendErr error) {
	status := "sent"
	var errText *string
	if sendErr != nil {
		status = "failed"
		s := sendErr.Error()
		errText = &s
	}
	id, _ := uuid.NewV7()
	chID := ch.ID
	err := db.New(n.pool).CreateAlertLog(context.WithoutCancel(ctx), db.CreateAlertLogParams{
		ID:             id,
		OrganizationID: ch.OrganizationID,
		ProjectID:      msg.ProjectID,
		AlertRuleID:    msg.RuleID,
		IncidentID:     msg.IncidentID,
		ChannelID:      &chID,
		ChannelType:    ch.Type,
		DeliveryStatus: status,
		Message:        msg.Title + " — " + msg.Text,
		Error:          errText,
		Attempt:        int32(attempt),
	})
	if err != nil {
		n.log.Error("write alert log", "err", err)
	}
}

func (n *Notifier) send(ctx context.Context, ch db.NotificationChannel, msg Message) error {
	switch ch.Type {
	case "email":
		var c EmailConfig
		if err := json.Unmarshal(ch.Config, &c); err != nil || len(c.To) == 0 {
			return errors.New("email channel has no recipients")
		}
		body := msg.Text
		if msg.URL != "" {
			body += "\n\nOpen in DP 24x7: " + msg.URL
		}
		return n.mail.Send(c.To, "[DP 24x7] "+msg.Title, body)

	case "slack":
		var c SlackConfig
		if err := json.Unmarshal(ch.Config, &c); err != nil || c.WebhookURL == "" {
			return errors.New("slack channel has no webhook_url")
		}
		text := "*" + msg.Title + "*\n" + msg.Text
		if msg.URL != "" {
			text += "\n<" + msg.URL + "|Open incident>"
		}
		payload, _ := json.Marshal(map[string]string{"text": text})
		return n.post(ctx, c.WebhookURL, payload, nil)

	case "webhook":
		var c WebhookConfig
		if err := json.Unmarshal(ch.Config, &c); err != nil || c.URL == "" {
			return errors.New("webhook channel has no url")
		}
		payload, _ := json.Marshal(msg)
		headers := map[string]string{}
		if c.Secret != "" {
			// Receivers verify: hex(HMAC-SHA256(secret, timestamp + "." + body)) == X-DP-Signature.
			ts := strconv.FormatInt(time.Now().Unix(), 10)
			mac := hmac.New(sha256.New, []byte(c.Secret))
			mac.Write([]byte(ts + "."))
			mac.Write(payload)
			headers["X-DP-Timestamp"] = ts
			headers["X-DP-Signature"] = "sha256=" + hex.EncodeToString(mac.Sum(nil))
		}
		return n.post(ctx, c.URL, payload, headers)
	}
	return fmt.Errorf("unsupported channel type %q", ch.Type)
}

func (n *Notifier) post(ctx context.Context, url string, body []byte, headers map[string]string) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", "dp-24x7-alerts/1")
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	resp, err := n.http.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 64<<10))
	if resp.StatusCode >= 300 {
		return fmt.Errorf("%s returned HTTP %d", req.URL.Host, resp.StatusCode)
	}
	return nil
}
