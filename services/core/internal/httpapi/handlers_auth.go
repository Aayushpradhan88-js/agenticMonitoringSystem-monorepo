package httpapi

import (
	"context"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/auth"
	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/db"
)

const (
	passwordResetTTL = time.Hour
	invitationTTL    = 7 * 24 * time.Hour
)

type meResponse struct {
	User          userDTO            `json:"user"`
	Organization  organizationDTO    `json:"organization"`
	Role          string             `json:"role"`
	Organizations []orgMembershipDTO `json:"organizations"`
}

type userDTO struct {
	ID     uuid.UUID `json:"id"`
	Name   string    `json:"name"`
	Email  string    `json:"email"`
	Avatar *string   `json:"avatar"`
}

type orgMembershipDTO struct {
	ID   uuid.UUID `json:"id"`
	Name string    `json:"name"`
	Slug string    `json:"slug"`
	Role string    `json:"role"`
}

// POST /auth/register
// The first user creates the organization and becomes owner; later users join it
// as member (or with the role from their invitation token).
func (s *Server) handleRegister(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Name             string `json:"name"`
		Email            string `json:"email"`
		Password         string `json:"password"`
		OrganizationName string `json:"organizationName"`
		InviteToken      string `json:"inviteToken"`
	}
	if err := decodeJSON(r, &in); err != nil {
		s.fail(w, r, err)
		return
	}
	in.Name, in.Email = strings.TrimSpace(in.Name), strings.TrimSpace(in.Email)
	switch {
	case in.Name == "" || len(in.Name) > 100:
		s.fail(w, r, badRequest("name is required (max 100 characters)"))
		return
	case !validEmail(in.Email):
		s.fail(w, r, badRequest("a valid email is required"))
		return
	case len(in.Password) < auth.MinPasswordLength:
		s.fail(w, r, badRequest("password must be at least %d characters", auth.MinPasswordLength))
		return
	}

	hash, err := auth.HashPassword(in.Password)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	userID, _ := uuid.NewV7()

	var orgID uuid.UUID
	err = pgx.BeginFunc(r.Context(), s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		if in.InviteToken != "" {
			inv, err := q.GetInvitationByTokenHash(r.Context(), auth.HashToken(in.InviteToken))
			if errors.Is(err, pgx.ErrNoRows) {
				return badRequest("this invitation is invalid or has expired")
			}
			if err != nil {
				return err
			}
			if !strings.EqualFold(inv.Email, in.Email) {
				return badRequest("this invitation was sent to a different email address")
			}
			if _, err := q.CreateUser(r.Context(), db.CreateUserParams{ID: userID, Email: in.Email, PasswordHash: hash, DisplayName: in.Name}); err != nil {
				return err
			}
			if err := q.AddMember(r.Context(), db.AddMemberParams{OrganizationID: inv.OrganizationID, UserID: userID, Role: inv.Role, InvitedBy: inv.InvitedBy}); err != nil {
				return err
			}
			if n, err := q.AcceptInvitation(r.Context(), inv.ID); err != nil || n == 0 {
				return firstErr(err, badRequest("this invitation was already used"))
			}
			orgID = inv.OrganizationID
			return nil
		}

		// Without an invitation: join the team's organization as member, or create it
		// (as owner) when this is the very first sign-up on a fresh install.
		org, err := q.GetDefaultOrganization(r.Context())
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		role := "member"
		if errors.Is(err, pgx.ErrNoRows) {
			orgName := strings.TrimSpace(in.OrganizationName)
			if orgName == "" {
				return badRequest("organizationName is required")
			}
			id, _ := uuid.NewV7()
			if org, err = q.CreateOrganization(r.Context(), db.CreateOrganizationParams{ID: id, Name: orgName, Slug: slugify(orgName)}); err != nil {
				return err
			}
			role = "owner"
		}
		orgID = org.ID
		if _, err := q.CreateUser(r.Context(), db.CreateUserParams{ID: userID, Email: in.Email, PasswordHash: hash, DisplayName: in.Name}); err != nil {
			return err
		}
		return q.AddMember(r.Context(), db.AddMemberParams{OrganizationID: orgID, UserID: userID, Role: role})
	})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.startSession(w, r, userID, orgID, http.StatusCreated)
}

// POST /auth/login
func (s *Server) handleLogin(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Email    string `json:"email"`
		Password string `json:"password"`
		Remember bool   `json:"remember"`
	}
	if err := decodeJSON(r, &in); err != nil {
		s.fail(w, r, err)
		return
	}
	invalid := func() {
		writeError(w, http.StatusUnauthorized, "invalid_credentials", "email or password is incorrect")
	}
	user, err := s.q.GetUserByEmail(r.Context(), strings.TrimSpace(in.Email))
	if errors.Is(err, pgx.ErrNoRows) {
		auth.BurnPasswordCheck(in.Password)
		invalid()
		return
	}
	if err != nil {
		s.fail(w, r, err)
		return
	}
	ok, err := auth.VerifyPassword(in.Password, user.PasswordHash)
	if err != nil || !ok || !user.IsActive {
		invalid()
		return
	}
	orgs, err := s.q.ListUserOrganizations(r.Context(), user.ID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if len(orgs) == 0 {
		writeError(w, http.StatusForbidden, "no_organization", "your account is not a member of any organization")
		return
	}
	if err := s.q.TouchUserLogin(r.Context(), user.ID); err != nil {
		s.log.Warn("touch user login", "err", err)
	}
	s.startSession(w, r, user.ID, orgs[0].ID, http.StatusOK)
}

// startSession creates a session row, sets the cookie and responds with /me.
func (s *Server) startSession(w http.ResponseWriter, r *http.Request, userID, orgID uuid.UUID, status int) {
	token := auth.NewToken()
	id, _ := uuid.NewV7()
	_, err := s.q.CreateSession(r.Context(), db.CreateSessionParams{
		ID: id, UserID: userID, OrganizationID: orgID, TokenHash: auth.HashToken(token),
		Ip: clientIP(r), UserAgent: userAgent(r), ExpiresAt: time.Now().Add(s.cfg.SessionTTL),
	})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.setSessionCookie(w, token)
	resp, err := s.buildMe(r.Context(), userID, orgID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, status, resp)
}

// POST /auth/logout. Always succeeds, even without a valid session.
func (s *Server) handleLogout(w http.ResponseWriter, r *http.Request) {
	if c, err := r.Cookie(sessionCookie); err == nil && c.Value != "" {
		if row, err := s.q.GetSessionAuth(r.Context(), auth.HashToken(c.Value)); err == nil {
			if err := s.q.RevokeSession(r.Context(), row.SessionID); err != nil {
				s.log.Warn("revoke session", "err", err)
			}
		}
	}
	s.clearSessionCookie(w)
	noContent(w)
}

// POST /auth/forgot-password. Always 202 so the response does not reveal which emails have accounts.
func (s *Server) handleForgotPassword(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Email string `json:"email"`
	}
	if err := decodeJSON(r, &in); err != nil {
		s.fail(w, r, err)
		return
	}
	accepted := func() {
		writeJSON(w, http.StatusAccepted, map[string]string{"status": "if an account exists for this email, a reset link has been sent"})
	}
	user, err := s.q.GetUserByEmail(r.Context(), strings.TrimSpace(in.Email))
	if err != nil || !user.IsActive {
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			s.log.Error("forgot password lookup", "err", err)
		}
		accepted()
		return
	}
	token := auth.NewToken()
	id, _ := uuid.NewV7()
	if err := s.q.CreatePasswordResetToken(r.Context(), db.CreatePasswordResetTokenParams{
		ID: id, UserID: user.ID, TokenHash: auth.HashToken(token), RequestedIp: clientIP(r), ExpiresAt: time.Now().Add(passwordResetTTL),
	}); err != nil {
		s.fail(w, r, err)
		return
	}
	link := s.cfg.AppURL + "/reset-password?token=" + url.QueryEscape(token)
	go func() {
		body := "Hi " + user.DisplayName + ",\n\nSomeone asked to reset the password for your DP 24x7 account.\n" +
			"Open this link within 1 hour to choose a new password:\n\n" + link +
			"\n\nIf you did not ask for this, ignore this email; your password stays the same."
		if err := s.mail.Send([]string{user.Email}, "Reset your DP 24x7 password", body); err != nil {
			s.log.Error("send password reset email", "err", err)
		}
	}()
	accepted()
}

// POST /auth/reset-password
func (s *Server) handleResetPassword(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Token    string `json:"token"`
		Password string `json:"password"`
	}
	if err := decodeJSON(r, &in); err != nil {
		s.fail(w, r, err)
		return
	}
	if len(in.Password) < auth.MinPasswordLength {
		s.fail(w, r, badRequest("password must be at least %d characters", auth.MinPasswordLength))
		return
	}
	hash, err := auth.HashPassword(in.Password)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	err = pgx.BeginFunc(r.Context(), s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		userID, err := q.ConsumePasswordResetToken(r.Context(), auth.HashToken(in.Token))
		if errors.Is(err, pgx.ErrNoRows) {
			return badRequest("this reset link is invalid or has expired")
		}
		if err != nil {
			return err
		}
		if err := q.UpdateUserPassword(r.Context(), db.UpdateUserPasswordParams{ID: userID, PasswordHash: hash}); err != nil {
			return err
		}
		return q.RevokeUserSessions(r.Context(), userID) // log out everywhere
	})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	noContent(w)
}

// GET /me
func (s *Server) handleMe(w http.ResponseWriter, r *http.Request) {
	p := me(r)
	resp, err := s.buildMe(r.Context(), p.UserID, p.OrgID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) buildMe(ctx context.Context, userID, orgID uuid.UUID) (meResponse, error) {
	user, err := s.q.GetUserByID(ctx, userID)
	if err != nil {
		return meResponse{}, err
	}
	org, err := s.q.GetOrganization(ctx, orgID)
	if err != nil {
		return meResponse{}, err
	}
	orgs, err := s.q.ListUserOrganizations(ctx, userID)
	if err != nil {
		return meResponse{}, err
	}
	resp := meResponse{
		User:          userDTO{ID: user.ID, Name: user.DisplayName, Email: user.Email, Avatar: user.AvatarUrl},
		Organization:  toOrganizationDTO(org),
		Organizations: make([]orgMembershipDTO, len(orgs)),
	}
	for i, o := range orgs {
		resp.Organizations[i] = orgMembershipDTO{ID: o.ID, Name: o.Name, Slug: o.Slug, Role: o.Role}
		if o.ID == orgID {
			resp.Role = o.Role
		}
	}
	return resp, nil
}

// POST /me/organization {organizationId}: org switcher.
func (s *Server) handleSwitchOrganization(w http.ResponseWriter, r *http.Request) {
	var in struct {
		OrganizationID uuid.UUID `json:"organizationId"`
	}
	if err := decodeJSON(r, &in); err != nil {
		s.fail(w, r, err)
		return
	}
	p := me(r)
	if _, err := s.q.GetMembership(r.Context(), db.GetMembershipParams{OrganizationID: in.OrganizationID, UserID: p.UserID}); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			notFound(w, "organization")
			return
		}
		s.fail(w, r, err)
		return
	}
	if err := s.q.SetSessionOrganization(r.Context(), db.SetSessionOrganizationParams{ID: p.SessionID, OrganizationID: in.OrganizationID}); err != nil {
		s.fail(w, r, err)
		return
	}
	resp, err := s.buildMe(r.Context(), p.UserID, in.OrganizationID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

// GET /auth/invitations/{token}: shown on the register/accept page before signing up.
func (s *Server) handleInvitationPreview(w http.ResponseWriter, r *http.Request) {
	inv, err := s.q.GetInvitationByTokenHash(r.Context(), auth.HashToken(chi.URLParam(r, "token")))
	if errors.Is(err, pgx.ErrNoRows) {
		notFound(w, "invitation")
		return
	}
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"email": inv.Email, "role": inv.Role, "organizationName": inv.OrganizationName, "expiresAt": inv.ExpiresAt,
	})
}

// POST /invitations/accept {token}: an existing user joins another organization.
func (s *Server) handleAcceptInvitation(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Token string `json:"token"`
	}
	if err := decodeJSON(r, &in); err != nil {
		s.fail(w, r, err)
		return
	}
	p := me(r)
	var orgID uuid.UUID
	err := pgx.BeginFunc(r.Context(), s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		inv, err := q.GetInvitationByTokenHash(r.Context(), auth.HashToken(in.Token))
		if errors.Is(err, pgx.ErrNoRows) {
			return badRequest("this invitation is invalid or has expired")
		}
		if err != nil {
			return err
		}
		if !strings.EqualFold(inv.Email, p.Email) {
			return badRequest("this invitation was sent to a different email address")
		}
		if err := q.AddMember(r.Context(), db.AddMemberParams{OrganizationID: inv.OrganizationID, UserID: p.UserID, Role: inv.Role, InvitedBy: inv.InvitedBy}); err != nil {
			return err
		}
		if n, err := q.AcceptInvitation(r.Context(), inv.ID); err != nil || n == 0 {
			return firstErr(err, badRequest("this invitation was already used"))
		}
		orgID = inv.OrganizationID
		return q.SetSessionOrganization(r.Context(), db.SetSessionOrganizationParams{ID: p.SessionID, OrganizationID: orgID})
	})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	resp, err := s.buildMe(r.Context(), p.UserID, orgID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

func firstErr(errs ...error) error {
	for _, e := range errs {
		if e != nil {
			return e
		}
	}
	return nil
}
