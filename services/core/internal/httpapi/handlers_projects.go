package httpapi

import (
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/auth"
	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/db"
)

// projectDTO mirrors the frontend Project type.
type projectDTO struct {
	ID                 uuid.UUID  `json:"id"`
	OrgID              uuid.UUID  `json:"orgId"`
	Name               string     `json:"name"`
	Slug               string     `json:"slug"`
	Environment        string     `json:"environment"`
	Description        string     `json:"description"`
	Platform           *string    `json:"platform"`
	APIKey             string     `json:"apiKey"` // prefix of the newest active key; full keys are never readable
	MonitorsCount      int64      `json:"monitorsCount"`
	OpenIncidentsCount int64      `json:"openIncidentsCount"`
	Status             string     `json:"status"` // healthy | degraded | down
	LastEventAt        *time.Time `json:"lastEventAt"`
	CreatedAt          time.Time  `json:"createdAt"`
}

func toProjectDTO(p db.ListProjectSummariesRow) projectDTO {
	status := "healthy"
	switch {
	case p.DownMonitors > 0:
		status = "down"
	case p.SlowMonitors > 0 || p.OpenIncidents > 0:
		status = "degraded"
	}
	return projectDTO{
		ID: p.ID, OrgID: p.OrganizationID, Name: p.Name, Slug: p.Slug, Environment: p.Environment,
		Description: p.Description, Platform: p.Platform, APIKey: p.ApiKeyPrefix,
		MonitorsCount: p.MonitorsCount, OpenIncidentsCount: p.OpenIncidents, Status: status,
		LastEventAt: p.LastEventAt, CreatedAt: p.CreatedAt,
	}
}

// projectSummary loads one project with the same computed fields as the list.
func (s *Server) projectSummary(r *http.Request, id uuid.UUID) (projectDTO, error) {
	rows, err := s.q.ListProjectSummaries(r.Context(), me(r).OrgID)
	if err != nil {
		return projectDTO{}, err
	}
	for _, p := range rows {
		if p.ID == id {
			return toProjectDTO(p), nil
		}
	}
	return projectDTO{}, pgx.ErrNoRows
}

// GET /projects
func (s *Server) handleListProjects(w http.ResponseWriter, r *http.Request) {
	rows, err := s.q.ListProjectSummaries(r.Context(), me(r).OrgID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	out := make([]projectDTO, len(rows))
	for i, p := range rows {
		out[i] = toProjectDTO(p)
	}
	writeJSON(w, http.StatusOK, out)
}

// GET /projects/{id}: id or slug.
func (s *Server) handleGetProject(w http.ResponseWriter, r *http.Request) {
	p, err := s.resolveProject(r, chi.URLParam(r, "id"))
	if err != nil {
		s.fail(w, r, err)
		return
	}
	dto, err := s.projectSummary(r, p.ID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, dto)
}

func (s *Server) resolveProject(r *http.Request, idOrSlug string) (db.Project, error) {
	org := me(r).OrgID
	if id, err := uuid.Parse(idOrSlug); err == nil {
		return s.q.GetProject(r.Context(), db.GetProjectParams{OrganizationID: org, ID: id})
	}
	return s.q.GetProjectBySlug(r.Context(), db.GetProjectBySlugParams{OrganizationID: org, Slug: idOrSlug})
}

type projectInput struct {
	Name        *string `json:"name"`
	Slug        *string `json:"slug"`
	Description *string `json:"description"`
	Platform    *string `json:"platform"`
	Environment *string `json:"environment"`
}

func (in *projectInput) validate() error {
	in.Name, in.Slug, in.Platform = trimPtr(in.Name), trimPtr(in.Slug), trimPtr(in.Platform)
	if in.Slug != nil && !slugValid.MatchString(*in.Slug) {
		return badRequest("slug must be 3-50 lowercase letters, digits or dashes")
	}
	if in.Environment != nil && *in.Environment != "production" && *in.Environment != "staging" && *in.Environment != "development" {
		return badRequest("environment must be production, staging or development")
	}
	if in.Platform != nil {
		switch *in.Platform {
		case "nextjs", "node", "bun", "python", "go", "other":
		default:
			return badRequest("platform must be nextjs, node, bun, python, go or other")
		}
	}
	return nil
}

// POST /projects
func (s *Server) handleCreateProject(w http.ResponseWriter, r *http.Request) {
	var in projectInput
	if err := decodeJSON(r, &in); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := in.validate(); err != nil {
		s.fail(w, r, err)
		return
	}
	if in.Name == nil {
		s.fail(w, r, badRequest("name is required"))
		return
	}
	p := me(r)
	id, _ := uuid.NewV7()
	slug := slugify(*in.Name)
	if in.Slug != nil {
		slug = *in.Slug
	}
	created, err := s.q.CreateProject(r.Context(), db.CreateProjectParams{
		ID: id, OrganizationID: p.OrgID, Name: *in.Name, Slug: slug,
		Description: deref(in.Description), Platform: in.Platform,
		Environment: firstNonEmpty(deref(in.Environment), "production"), CreatedBy: &p.UserID,
	})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.audit(r, "project.created", "project", &created.ID, map[string]string{"name": created.Name})
	dto, err := s.projectSummary(r, created.ID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, dto)
}

// PATCH /projects/{id}
func (s *Server) handleUpdateProject(w http.ResponseWriter, r *http.Request) {
	id, ok := urlUUID(w, r, "id")
	if !ok {
		return
	}
	var in projectInput
	if err := decodeJSON(r, &in); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := in.validate(); err != nil {
		s.fail(w, r, err)
		return
	}
	_, err := s.q.UpdateProject(r.Context(), db.UpdateProjectParams{
		OrganizationID: me(r).OrgID, ID: id, Name: in.Name, Slug: in.Slug,
		Description: in.Description, Platform: in.Platform, Environment: in.Environment,
	})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.audit(r, "project.updated", "project", &id, in)
	dto, err := s.projectSummary(r, id)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, dto)
}

// DELETE /projects/{id} (soft delete)
func (s *Server) handleDeleteProject(w http.ResponseWriter, r *http.Request) {
	id, ok := urlUUID(w, r, "id")
	if !ok {
		return
	}
	n, err := s.q.SoftDeleteProject(r.Context(), db.SoftDeleteProjectParams{OrganizationID: me(r).OrgID, ID: id})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if n == 0 {
		notFound(w, "project")
		return
	}
	s.audit(r, "project.deleted", "project", &id, nil)
	noContent(w)
}

// apiKeyDTO mirrors the frontend ApiKey type. Key holds the display prefix,
// except in the create response, where it is the full key (shown once).
type apiKeyDTO struct {
	ID          uuid.UUID  `json:"id"`
	OrgID       uuid.UUID  `json:"orgId"`
	ProjectID   uuid.UUID  `json:"projectId"`
	ProjectName string     `json:"projectName"`
	Key         string     `json:"key"`
	KeyPrefix   string     `json:"keyPrefix"`
	Name        string     `json:"name"`
	Scopes      []string   `json:"scopes"`
	CreatedAt   time.Time  `json:"createdAt"`
	LastUsedAt  *time.Time `json:"lastUsedAt"`
	ExpiresAt   *time.Time `json:"expiresAt"`
}

// GET /api-keys?projectId=
func (s *Server) handleListAPIKeys(w http.ResponseWriter, r *http.Request) {
	projectID, err := queryUUID(r, "projectId")
	if err != nil {
		s.fail(w, r, err)
		return
	}
	rows, err := s.q.ListAPIKeys(r.Context(), db.ListAPIKeysParams{OrganizationID: me(r).OrgID, ProjectID: projectID})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	out := make([]apiKeyDTO, len(rows))
	for i, k := range rows {
		out[i] = apiKeyDTO{ID: k.ID, OrgID: k.OrganizationID, ProjectID: k.ProjectID, ProjectName: k.ProjectName,
			Key: k.KeyPrefix, KeyPrefix: k.KeyPrefix, Name: k.Name, Scopes: k.Scopes,
			CreatedAt: k.CreatedAt, LastUsedAt: k.LastUsedAt, ExpiresAt: k.ExpiresAt}
	}
	writeJSON(w, http.StatusOK, out)
}

// POST /api-keys {projectId, name}. The response is the only time the full key is visible.
func (s *Server) handleCreateAPIKey(w http.ResponseWriter, r *http.Request) {
	var in struct {
		ProjectID uuid.UUID `json:"projectId"`
		Name      string    `json:"name"`
	}
	if err := decodeJSON(r, &in); err != nil {
		s.fail(w, r, err)
		return
	}
	in.Name = strings.TrimSpace(in.Name)
	if in.Name == "" {
		in.Name = "Default key"
	}
	p := me(r)
	project, err := s.q.GetProject(r.Context(), db.GetProjectParams{OrganizationID: p.OrgID, ID: in.ProjectID})
	if errors.Is(err, pgx.ErrNoRows) {
		s.fail(w, r, badRequest("projectId does not match a project"))
		return
	}
	if err != nil {
		s.fail(w, r, err)
		return
	}
	key, prefix := auth.NewAPIKey()
	id, _ := uuid.NewV7()
	k, err := s.q.CreateAPIKey(r.Context(), db.CreateAPIKeyParams{
		ID: id, OrganizationID: p.OrgID, ProjectID: project.ID, Name: in.Name,
		KeyPrefix: prefix, KeyHash: auth.HashToken(key), CreatedBy: &p.UserID,
	})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.audit(r, "api_key.created", "api_key", &k.ID, map[string]string{"name": k.Name, "project_id": project.ID.String()})
	writeJSON(w, http.StatusCreated, apiKeyDTO{
		ID: k.ID, OrgID: k.OrganizationID, ProjectID: k.ProjectID, ProjectName: project.Name,
		Key: key, KeyPrefix: k.KeyPrefix, Name: k.Name, Scopes: k.Scopes, CreatedAt: k.CreatedAt,
	})
}

// DELETE /api-keys/{id}: revoke.
func (s *Server) handleRevokeAPIKey(w http.ResponseWriter, r *http.Request) {
	id, ok := urlUUID(w, r, "id")
	if !ok {
		return
	}
	n, err := s.q.RevokeAPIKey(r.Context(), db.RevokeAPIKeyParams{OrganizationID: me(r).OrgID, ID: id})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if n == 0 {
		notFound(w, "API key")
		return
	}
	s.audit(r, "api_key.revoked", "api_key", &id, nil)
	noContent(w)
}

func deref[T any](p *T) T {
	var zero T
	if p == nil {
		return zero
	}
	return *p
}
