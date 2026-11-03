package httpapi

import (
	"encoding/json"
	"net/http"
)

// errorBody wraps every error response so clients can always read err.error.code.
type errorBody struct {
	Error errorDetail `json:"error"`
}

type errorDetail struct {
	Code    string `json:"code"`    // stable machine-readable code, e.g. "not_found"; the frontend branches on it
	Message string `json:"message"` // human-readable text, safe to show in the UI
}

// writeJSON is the single way handlers send a response body, so every
// response has the same Content-Type.
func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

// writeError sends the API's single error shape: {"error":{"code":"...","message":"..."}}.
func writeError(w http.ResponseWriter, status int, code, message string) {
	writeJSON(w, status, errorBody{Error: errorDetail{Code: code, Message: message}})
}
