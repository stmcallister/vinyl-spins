package app

import (
	"bytes"
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/go-chi/chi/v5"
)

func TestIsDiscogsImageURL(t *testing.T) {
	for u, want := range map[string]bool{
		"https://i.discogs.com/abc/rs:fit/w:150/a.jpeg": true,
		"https://img.discogs.com/a.jpg":                 true,
		"https://discogs.com/a.jpg":                     true,
		"http://i.discogs.com/a.jpg":                    false,
		"https://evil.com/i.discogs.com/a.jpg":          false,
		"https://i.discogs.com.evil.com/a.jpg":          false,
		"https://notdiscogs.com/a.jpg":                  false,
		"https://169.254.169.254/latest":                false,
		"not a url":                                     false,
	} {
		if got := isDiscogsImageURL(u); got != want {
			t.Errorf("isDiscogsImageURL(%q) = %v, want %v", u, got, want)
		}
	}
}

type fakeTransport struct {
	calls []string
}

func (f *fakeTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	f.calls = append(f.calls, r.URL.String())
	return &http.Response{
		StatusCode: http.StatusOK,
		Header:     http.Header{"Content-Type": []string{"image/jpeg"}},
		Body:       io.NopCloser(bytes.NewReader([]byte("JPEGDATA"))),
		Request:    r,
	}, nil
}

func TestHandleRecordCover(t *testing.T) {
	db := testDB(t)
	s := setTestEncKey(t)
	ctx := context.Background()

	ft := &fakeTransport{}
	orig := coverClient.Transport
	coverClient.Transport = ft
	t.Cleanup(func() { coverClient.Transport = orig })

	userID := seedUser(t, db, "cover")
	otherID := seedUser(t, db, "cover-other")
	albumOf := func(user string) string {
		var id string
		if err := db.QueryRow(ctx, `select id from albums where user_id = $1`, user).Scan(&id); err != nil {
			t.Fatal(err)
		}
		return id
	}
	mine, theirs := albumOf(userID), albumOf(otherID)
	if _, err := db.Exec(ctx, `update albums set thumb_url = 'https://i.discogs.com/x/blue.jpeg' where id in ($1, $2)`, mine, theirs); err != nil {
		t.Fatal(err)
	}
	var offsite string
	if err := db.QueryRow(ctx,
		`insert into albums (user_id, discogs_release_id, title, artist, thumb_url) values ($1, 9, 'X', 'Y', 'https://example.com/x.jpg') returning id`,
		userID).Scan(&offsite); err != nil {
		t.Fatal(err)
	}

	cookie, err := s.sealToString([]byte(userID))
	if err != nil {
		t.Fatal(err)
	}
	a := &App{db: db}
	get := func(recordID string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodGet, "/api/records/"+recordID+"/cover", nil)
		req.AddCookie(&http.Cookie{Name: sessionCookieName, Value: cookie})
		rctx := chi.NewRouteContext()
		rctx.URLParams.Add("recordID", recordID)
		req = req.WithContext(context.WithValue(req.Context(), chi.RouteCtxKey, rctx))
		rec := httptest.NewRecorder()
		a.handleRecordCover().ServeHTTP(rec, req)
		return rec
	}

	t.Run("serves the caller's own cover", func(t *testing.T) {
		rec := get(mine)
		if rec.Code != http.StatusOK || rec.Body.String() != "JPEGDATA" || rec.Header().Get("Content-Type") != "image/jpeg" {
			t.Fatalf("got %d %q %q", rec.Code, rec.Header().Get("Content-Type"), rec.Body.String())
		}
	})

	ft.calls = nil
	for name, id := range map[string]string{
		"another user's record": theirs,
		"a non-Discogs thumb":   offsite,
		"an unknown record":     "00000000-0000-0000-0000-000000000000",
		"a malformed id":        "nope",
	} {
		t.Run("404 for "+name, func(t *testing.T) {
			if rec := get(id); rec.Code != http.StatusNotFound {
				t.Fatalf("status = %d, want 404", rec.Code)
			}
		})
	}
	if len(ft.calls) != 0 {
		t.Errorf("fetched %v for records that should have been refused", ft.calls)
	}
}
