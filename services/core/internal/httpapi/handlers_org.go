package httpapi

import (
	"errors"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/auth"
	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/db"
)

// organizationDTO mirrors the frontend Organization type.
type organizationDTO struct {
	ID        uuid.UUID `json:"id"`
	Name      string    `json:"name"`
	Slug      string    `json:"slug"`
	Plan      string    `json:"plan"`
	CreatedAt time.Time `json:"createdAt"`
}

func toOrganizationDTO(o db.Organization) organizationDTO {
	return organizationDTO{ID: o.ID, Name: o.Name, Slug: o.Slug, Plan: o.Plan, CreatedAt: o.CreatedAt}
}

// memberDTO mirrors the frontend Member type.
type memberDTO struct {
	ID       uuid.UUID `json:"id"`
	OrgID    uuid.UUID `json:"orgId"`
	Name     string    `json:"name"`
	Email    string    `json:"email"`
	Role     string    `json:"role"`
	Avatar   string    `json:"avatar"`
	JoinedAt time.Time `json:"joinedAt"`
}

// GET /organization
func (s *Server) handleGetOrganization(w http.ResponseWriter, r *http.Request) {
	org, err := s.q.GetOrganization(r.Context(), me(r).OrgID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, toOrganizationDTO(org))
}

// PATCH /organization {name}
func (s *Server) handleUpdateOrganization(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Name string `json:"name"`
	}
	if err := decodeJSON(r, &in); err != nil {
		s.fail(w, r, err)
		return
	}
	in.Name = strings.TrimSpace(in.Name)
	if in.Name == "" {
		s.fail(w, r, badRequest("name is required"))
		return
	}
	p := me(r)
	org, err := s.q.UpdateOrganizationName(r.Context(), db.UpdateOrganizationNameParams{ID: p.OrgID, Name: in.Name})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.audit(r, "organization.updated", "organization", &org.ID, map[string]string{"name": in.Name})
	writeJSON(w, http.StatusOK, toOrganizationDTO(org))
}

// GET /members
func (s *Server) handleListMembers(w http.ResponseWriter, r *http.Request) {
	p := me(r)
	rows, err := s.q.ListMembers(r.Context(), p.OrgID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	out := make([]memberDTO, len(rows))
	for i, m := range rows {
		avatar := ""
		if m.AvatarUrl != nil {
			avatar = *m.AvatarUrl
		}
		out[i] = memberDTO{ID: m.ID, OrgID: p.OrgID, Name: m.DisplayName, Email: m.Email, Role: m.Role, Avatar: avatar, JoinedAt: m.JoinedAt}
	}
	writeJSON(w, http.StatusOK, out)
}

// PATCH /members/{userID} {role}
// Only owners may grant or take away the owner role, and the last owner cannot be demoted.
func (s *Server) handleUpdateMember(w http.ResponseWriter, r *http.Request) {
	userID, ok := urlUUID(w, r, "userID")
	if !ok {
		return
	}
	var in struct {
		Role string `json:"role"`
	}
	if err := decodeJSON(r, &in); err != nil {
		s.fail(w, r, err)
		return
	}
	if _, ok := roleRank[in.Role]; !ok {
		s.fail(w, r, badRequest("role must be owner, admin, member or viewer"))
		return
	}
	p := me(r)
	err := pgx.BeginFunc(r.Context(), s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		current, err := q.GetMembership(r.Context(), db.GetMembershipParams{OrganizationID: p.OrgID, UserID: userID})
		if err != nil {
			return err
		}
		if (current.Role == "owner" || in.Role == "owner") && p.Role != "owner" {
			return errForbidden
		}
		if current.Role == "owner" && in.Role != "owner" {
			if n, err := q.CountOwners(r.Context(), p.OrgID); err != nil || n <= 1 {
				return firstErr(err, errLastOwner)
			}
		}
		_, err = q.UpdateMemberRole(r.Context(), db.UpdateMemberRoleParams{OrganizationID: p.OrgID, UserID: userID, Role: in.Role})
		return err
	})
	if s.memberError(w, r, err) {
		return
	}
	s.audit(r, "member.role_changed", "user", &userID, map[string]string{"role": in.Role})
	noContent(w)
}

// DELETE /members/{userID}
func (s *Server) handleRemoveMember(w http.ResponseWriter, r *http.Request) {
	userID, ok := urlUUID(w, r, "userID")
	if !ok {
		return
	}
	p := me(r)
	err := pgx.BeginFunc(r.Context(), s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		current, err := q.GetMembership(r.Context(), db.GetMembershipParams{OrganizationID: p.OrgID, UserID: userID})
		if err != nil {
			return err
		}
		if current.Role == "owner" {
			if p.Role != "owner" {
				return errForbidden
			}
			if n, err := q.CountOwners(r.Context(), p.OrgID); err != nil || n <= 1 {
				return firstErr(err, errLastOwner)
			}
		}
		if _, err := q.RemoveMember(r.Context(), db.RemoveMemberParams{OrganizationID: p.OrgID, UserID: userID}); err != nil {
			return err
		}
		return q.RevokeUserOrgSessions(r.Context(), db.RevokeUserOrgSessionsParams{UserID: userID, OrganizationID: p.OrgID})
	})
	if s.memberError(w, r, err) {
		return
	}
	s.audit(r, "member.removed", "user", &userID, nil)
	noContent(w)
}

var (
	errForbidden = errors.New("forbidden")
	errLastOwner = errors.New("last owner")
)

// memberError writes the response for member-management errors; returns true if it did.
func (s *Server) memberError(w http.ResponseWriter, r *http.Request, err error) bool {
	switch {
	case err == nil:
		return false
	case errors.Is(err, errForbidden):
		writeError(w, http.StatusForbidden, "forbidden", "only an owner can change or remove owners")
	case errors.Is(err, errLastOwner):
		writeError(w, http.StatusConflict, "last_owner", "an organization needs at least one owner; make someone else owner first")
	case errors.Is(err, pgx.ErrNoRows):
		notFound(w, "member")
	default:
		s.fail(w, r, err)
	}
	return true
}

// GET /invitations
func (s *Server) handleListInvitations(w http.ResponseWriter, r *http.Request) {
	rows, err := s.q.ListPendingInvitations(r.Context(), me(r).OrgID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	type invitationDTO struct {
		ID            uuid.UUID `json:"id"`
		Email         string    `json:"email"`
		Role          string    `json:"role"`
		InvitedByName *string   `json:"invitedByName"`
		ExpiresAt     time.Time `json:"expiresAt"`
		CreatedAt     time.Time `json:"createdAt"`
	}
	out := make([]invitationDTO, len(rows))
	for i, inv := range rows {
		out[i] = invitationDTO{ID: inv.ID, Email: inv.Email, Role: inv.Role, InvitedByName: inv.InvitedByName, ExpiresAt: inv.ExpiresAt, CreatedAt: inv.CreatedAt}
	}
	writeJSON(w, http.StatusOK, out)
}

// POST /invitations {email, role}. Emails a sign-up link; the link is also returned
// so an admin can share it directly when email is not set up.
func (s *Server) handleCreateInvitation(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Email string `json:"email"`
		Role  string `json:"role"`
	}
	if err := decodeJSON(r, &in); err != nil {
		s.fail(w, r, err)
		return
	}
	in.Email = strings.TrimSpace(in.Email)
	if !validEmail(in.Email) {
		s.fail(w, r, badRequest("a valid email is required"))
		return
	}
	if in.Role == "" {
		in.Role = "member"
	}
	if in.Role != "admin" && in.Role != "member" && in.Role != "viewer" {
		s.fail(w, r, badRequest("role must be admin, member or viewer"))
		return
	}
	p := me(r)
	if u, err := s.q.GetUserByEmail(r.Context(), in.Email); err == nil {
		if _, err := s.q.GetMembership(r.Context(), db.GetMembershipParams{OrganizationID: p.OrgID, UserID: u.ID}); err == nil {
			writeError(w, http.StatusConflict, "conflict", "this person is already a member")
			return
		}
	}
	token := auth.NewToken()
	id, _ := uuid.NewV7()
	inv, err := s.q.CreateInvitation(r.Context(), db.CreateInvitationParams{
		ID: id, OrganizationID: p.OrgID, Email: in.Email, Role: in.Role, TokenHash: auth.HashToken(token),
		InvitedBy: &p.UserID, ExpiresAt: time.Now().Add(invitationTTL),
	})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	link := s.cfg.AppURL + "/register?invite=" + url.QueryEscape(token)
	org, _ := s.q.GetOrganization(r.Context(), p.OrgID)
	go func() {
		body := p.Name + " invited you to join " + org.Name + " on DP 24x7 as " + in.Role + ".\n\n" +
			"Accept the invitation (valid for 7 days):\n\n" + link
		if err := s.mail.Send([]string{in.Email}, "You're invited to "+org.Name+" on DP 24x7", body); err != nil {
			s.log.Error("send invitation email", "err", err)
		}
	}()
	s.audit(r, "invitation.created", "invitation", &inv.ID, map[string]string{"email": in.Email, "role": in.Role})
	writeJSON(w, http.StatusCreated, map[string]any{
		"id": inv.ID, "email": inv.Email, "role": inv.Role, "expiresAt": inv.ExpiresAt, "inviteUrl": link,
	})
}

// DELETE /invitations/{id}
func (s *Server) handleRevokeInvitation(w http.ResponseWriter, r *http.Request) {
	id, ok := urlUUID(w, r, "id")
	if !ok {
		return
	}
	n, err := s.q.RevokeInvitation(r.Context(), db.RevokeInvitationParams{OrganizationID: me(r).OrgID, ID: id})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if n == 0 {
		notFound(w, "invitation")
		return
	}
	s.audit(r, "invitation.revoked", "invitation", &id, nil)
	noContent(w)
}

// GET /audit-logs?targetType=&limit=
func (s *Server) handleListAuditLogs(w http.ResponseWriter, r *http.Request) {
	rows, err := s.q.ListAuditLogs(r.Context(), db.ListAuditLogsParams{
		OrganizationID: me(r).OrgID, TargetType: queryStr(r, "targetType"), MaxRows: int32(queryLimit(r, 100, 500)),
	})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	type auditDTO struct {
		ID         uuid.UUID    `json:"id"`
		ActorType  string       `json:"actorType"`
		ActorID    *uuid.UUID   `json:"actorId"`
		ActorName  *string      `json:"actorName"`
		Action     string       `json:"action"`
		TargetType *string      `json:"targetType"`
		TargetID   *uuid.UUID   `json:"targetId"`
		IP         *string      `json:"ip"`
		Metadata   rawJSONField `json:"metadata"`
		CreatedAt  time.Time    `json:"createdAt"`
	}
	out := make([]auditDTO, len(rows))
	for i, a := range rows {
		var ip *string
		if a.Ip != nil {
			ip = ptr(a.Ip.String())
		}
		out[i] = auditDTO{ID: a.ID, ActorType: a.ActorType, ActorID: a.ActorID, ActorName: a.ActorName, Action: a.Action,
			TargetType: a.TargetType, TargetID: a.TargetID, IP: ip, Metadata: rawJSONField(a.Metadata), CreatedAt: a.CreatedAt}
	}
	writeJSON(w, http.StatusOK, out)
}

// rawJSONField embeds stored jsonb as-is in a response ({} when empty).
type rawJSONField []byte

func (j rawJSONField) MarshalJSON() ([]byte, error) {
	if len(j) == 0 {
		return []byte("{}"), nil
	}
	return j, nil
}
