package app

import (
	"errors"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

const maxCoverBytes = 5 << 20

var coverClient = &http.Client{
	Timeout: 10 * time.Second,
	CheckRedirect: func(req *http.Request, via []*http.Request) error {
		if len(via) >= 3 || !isDiscogsImageURL(req.URL.String()) {
			return errors.New("refusing cover redirect")
		}
		return nil
	},
}

// isDiscogsImageURL reports whether u is an https URL on a Discogs host.
func isDiscogsImageURL(u string) bool {
	p, err := url.Parse(u)
	if err != nil || p.Scheme != "https" {
		return false
	}
	h := strings.ToLower(p.Hostname())
	return h == "discogs.com" || strings.HasSuffix(h, ".discogs.com")
}

// handleRecordCover serves a record's cover thumbnail from our own origin, so
// the UI can draw it into a canvas (Discogs images don't send CORS headers).
// It only ever fetches the stored thumb URL of a record the caller owns.
func (a *App) handleRecordCover() http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		userID, err := a.requireSession(r)
		if err != nil {
			writeJSONError(w, http.StatusUnauthorized, err)
			return
		}
		if a.db == nil {
			writeJSONError(w, http.StatusInternalServerError, errors.New("DATABASE_URL not configured"))
			return
		}

		var thumb *string
		err = a.db.QueryRow(r.Context(),
			`select thumb_url from albums where id::text = $1 and user_id = $2`,
			chi.URLParam(r, "recordID"), userID).Scan(&thumb)
		if errors.Is(err, pgx.ErrNoRows) || (err == nil && (thumb == nil || *thumb == "")) {
			writeJSONError(w, http.StatusNotFound, errors.New("no cover"))
			return
		}
		if err != nil {
			writeJSONError(w, http.StatusInternalServerError, err)
			return
		}
		if !isDiscogsImageURL(*thumb) {
			writeJSONError(w, http.StatusNotFound, errors.New("no cover"))
			return
		}

		req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, *thumb, nil)
		if err != nil {
			writeJSONError(w, http.StatusBadGateway, err)
			return
		}
		req.Header.Set("User-Agent", discogsUserAgent())
		resp, err := coverClient.Do(req)
		if err != nil {
			writeJSONError(w, http.StatusBadGateway, err)
			return
		}
		defer resp.Body.Close()
		ct := resp.Header.Get("Content-Type")
		if resp.StatusCode != http.StatusOK || !strings.HasPrefix(ct, "image/") {
			writeJSONError(w, http.StatusBadGateway, errors.New("cover unavailable"))
			return
		}

		w.Header().Set("Content-Type", ct)
		w.Header().Set("Cache-Control", "private, max-age=86400")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		_, _ = io.Copy(w, io.LimitReader(resp.Body, maxCoverBytes))
	}
}
