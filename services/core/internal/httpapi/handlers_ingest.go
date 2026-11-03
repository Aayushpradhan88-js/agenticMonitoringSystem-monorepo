package httpapi

import (
	"compress/gzip"
	"errors"
	"io"
	"mime"
	"net/http"

	"go.opentelemetry.io/collector/pdata/plog/plogotlp"
	"go.opentelemetry.io/collector/pdata/ptrace/ptraceotlp"

	"github.com/Aayushpradhan88-js/dp-internal-24x7/services/core/internal/ingest"
)

// maxOTLPBody caps one export request (decompressed). OTel SDK batches are far smaller.
const maxOTLPBody = 10 << 20

// POST /otlp/v1/traces (OTLP/HTTP, protobuf or JSON, optionally gzip)
func (s *Server) handleOTLPTraces(w http.ResponseWriter, r *http.Request) {
	body, isJSON, ok := s.readOTLP(w, r)
	if !ok {
		return
	}
	req := ptraceotlp.NewExportRequest()
	var err error
	if isJSON {
		err = req.UnmarshalJSON(body)
	} else {
		err = req.UnmarshalProto(body)
	}
	if err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", "invalid OTLP traces payload")
		return
	}
	stats, err := s.ingest.Traces(r.Context(), r.Context().Value(ingestTargetKey).(ingest.Target), req.Traces())
	if err != nil {
		s.log.Error("ingest traces", "err", err)
		writeError(w, http.StatusServiceUnavailable, "ingest_failed", "could not store telemetry, retry later")
		return
	}
	s.log.Debug("ingested traces", "spans", stats.Spans, "errors", stats.Errors)
	resp := ptraceotlp.NewExportResponse()
	writeOTLP(w, isJSON, resp.MarshalJSON, resp.MarshalProto)
}

// POST /otlp/v1/logs
func (s *Server) handleOTLPLogs(w http.ResponseWriter, r *http.Request) {
	body, isJSON, ok := s.readOTLP(w, r)
	if !ok {
		return
	}
	req := plogotlp.NewExportRequest()
	var err error
	if isJSON {
		err = req.UnmarshalJSON(body)
	} else {
		err = req.UnmarshalProto(body)
	}
	if err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", "invalid OTLP logs payload")
		return
	}
	stats, err := s.ingest.Logs(r.Context(), r.Context().Value(ingestTargetKey).(ingest.Target), req.Logs())
	if err != nil {
		s.log.Error("ingest logs", "err", err)
		writeError(w, http.StatusServiceUnavailable, "ingest_failed", "could not store telemetry, retry later")
		return
	}
	s.log.Debug("ingested logs", "logs", stats.Logs, "errors", stats.Errors)
	resp := plogotlp.NewExportResponse()
	writeOTLP(w, isJSON, resp.MarshalJSON, resp.MarshalProto)
}

// readOTLP reads a (possibly gzipped) OTLP body with a size cap and reports its encoding.
func (s *Server) readOTLP(w http.ResponseWriter, r *http.Request) ([]byte, bool, bool) {
	ct, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	var isJSON bool
	switch ct {
	case "application/x-protobuf", "application/protobuf":
	case "application/json":
		isJSON = true
	default:
		writeError(w, http.StatusUnsupportedMediaType, "unsupported_media_type", "Content-Type must be application/x-protobuf or application/json")
		return nil, false, false
	}

	var src io.Reader = http.MaxBytesReader(w, r.Body, maxOTLPBody)
	if r.Header.Get("Content-Encoding") == "gzip" {
		gz, err := gzip.NewReader(src)
		if err != nil {
			writeError(w, http.StatusBadRequest, "bad_request", "invalid gzip body")
			return nil, false, false
		}
		defer gz.Close()
		src = io.LimitReader(gz, maxOTLPBody+1) // guards against gzip bombs
	}
	body, err := io.ReadAll(src)
	var maxErr *http.MaxBytesError
	if errors.As(err, &maxErr) || len(body) > maxOTLPBody {
		writeError(w, http.StatusRequestEntityTooLarge, "too_large", "OTLP payload too large")
		return nil, false, false
	}
	if err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", "could not read body")
		return nil, false, false
	}
	return body, isJSON, true
}

func writeOTLP(w http.ResponseWriter, isJSON bool, marshalJSON, marshalProto func() ([]byte, error)) {
	if isJSON {
		b, _ := marshalJSON()
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(b)
		return
	}
	b, _ := marshalProto()
	w.Header().Set("Content-Type", "application/x-protobuf")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(b)
}
