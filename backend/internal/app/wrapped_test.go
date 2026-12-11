package app

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func day(s string) time.Time {
	t, err := time.Parse("2006-01-02", s)
	if err != nil {
		panic(err)
	}
	return t
}

func TestLongestStreak(t *testing.T) {
	cases := []struct {
		name string
		days []string
		want int
	}{
		{"empty", nil, 0},
		{"single", []string{"2026-03-01"}, 1},
		{"gap", []string{"2026-03-01", "2026-03-03"}, 1},
		{"run across month end", []string{"2026-02-27", "2026-02-28", "2026-03-01", "2026-03-05", "2026-03-06"}, 3},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			m := map[time.Time]int{}
			for _, d := range tc.days {
				m[day(d)] = 1
			}
			if got := longestStreak(m); got != tc.want {
				t.Errorf("longestStreak = %d, want %d", got, tc.want)
			}
		})
	}
}

func TestBusiestDay(t *testing.T) {
	if busiestDay(map[time.Time]int{}) != nil {
		t.Fatal("expected nil for no days")
	}
	got := busiestDay(map[time.Time]int{
		day("2026-05-02"): 4,
		day("2026-04-01"): 4,
		day("2026-01-01"): 1,
	})
	if got == nil || got.Date != "2026-04-01" || got.SpinCount != 4 {
		t.Fatalf("busiestDay = %+v, want 2026-04-01 with 4 (earliest tie wins)", got)
	}
}

func TestHandleWrapped(t *testing.T) {
	db := testDB(t)
	s := setTestEncKey(t)
	ctx := context.Background()

	userID := seedUser(t, db, "wrapped") // has one album ("Blue") spun now()
	otherID := seedUser(t, db, "other")

	var blueID, otherAlbumID string
	if err := db.QueryRow(ctx, `select id from albums where user_id = $1`, userID).Scan(&blueID); err != nil {
		t.Fatal(err)
	}
	if err := db.QueryRow(ctx, `select id from albums where user_id = $1`, otherID).Scan(&otherAlbumID); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(ctx, `update albums set original_year = 1971, record_label = 'Reprise' where id = $1`, blueID); err != nil {
		t.Fatal(err)
	}
	var courtID string
	if err := db.QueryRow(ctx,
		`insert into albums (user_id, discogs_release_id, title, artist, year) values ($1, 2, 'Court and Spark', 'Joni Mitchell', 1974) returning id`,
		userID).Scan(&courtID); err != nil {
		t.Fatal(err)
	}
	var kindID string
	if err := db.QueryRow(ctx,
		`insert into albums (user_id, discogs_release_id, title, artist, year) values ($1, 3, 'Kind of Blue', 'Miles Davis', 1959) returning id`,
		userID).Scan(&kindID); err != nil {
		t.Fatal(err)
	}

	spin := func(user, album, at string) {
		t.Helper()
		if _, err := db.Exec(ctx, `insert into spins (user_id, album_id, spun_at) values ($1, $2, $3)`, user, album, at); err != nil {
			t.Fatal(err)
		}
	}
	// 2025 in New York time. The last one is 2026-01-01 03:00Z, which is
	// 2025-12-31 22:00 local, so it must count toward 2025 (and December).
	spin(userID, blueID, "2025-01-01T06:30:00Z")
	spin(userID, blueID, "2025-03-10T20:00:00Z")
	spin(userID, blueID, "2025-03-11T20:00:00Z")
	spin(userID, courtID, "2025-03-12T20:00:00Z")
	spin(userID, courtID, "2025-03-12T21:00:00Z")
	spin(userID, kindID, "2026-01-01T03:00:00Z")
	// 2024: one spin of Kind of Blue, so it isn't new to rotation in 2025.
	spin(userID, kindID, "2024-06-01T12:00:00Z")
	// Another user's spins must not leak in.
	spin(otherID, otherAlbumID, "2025-03-12T20:00:00Z")

	cookie, err := s.sealToString([]byte(userID))
	if err != nil {
		t.Fatal(err)
	}
	a := &App{db: db}
	req := httptest.NewRequest(http.MethodGet, "/api/wrapped?year=2025&tz=America/New_York", nil)
	req.AddCookie(&http.Cookie{Name: sessionCookieName, Value: cookie})
	rec := httptest.NewRecorder()
	a.handleWrapped().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d; body: %s", rec.Code, rec.Body.String())
	}
	var got wrappedReport
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}

	check := func(name string, got, want int) {
		t.Helper()
		if got != want {
			t.Errorf("%s = %d, want %d", name, got, want)
		}
	}
	check("total_spins", got.TotalSpins, 6)
	check("previous_year_spins", got.PreviousYearSpins, 1)
	check("unique_records", got.UniqueRecords, 3)
	check("unique_artists", got.UniqueArtists, 2)
	check("collection_size", got.CollectionSize, 3)
	check("active_days", got.ActiveDays, 5)
	check("longest_streak_days", got.LongestStreak, 3)
	check("new_to_rotation", got.NewToRotation, 2) // Blue and Court and Spark; Kind of Blue was first spun in 2024
	check("by_month[Mar]", got.ByMonth[2], 4)
	check("by_month[Dec]", got.ByMonth[11], 1)
	check("by_hour[16]", got.ByHour[16], 3) // 20:00Z in March (EDT) = 16:00 local

	if got.BusiestDay == nil || got.BusiestDay.Date != "2025-03-12" || got.BusiestDay.SpinCount != 2 {
		t.Errorf("busiest_day = %+v", got.BusiestDay)
	}
	if got.FirstSpin == nil || got.FirstSpin.Record.ID != blueID {
		t.Errorf("first_spin = %+v, want Blue", got.FirstSpin)
	}
	if len(got.TopRecords) != 3 || got.TopRecords[0].ID != blueID || got.TopRecords[0].SpinCount != 3 {
		t.Errorf("top_records = %+v", got.TopRecords)
	}
	if len(got.TopArtists) != 2 || got.TopArtists[0].Artist != "Joni Mitchell" || got.TopArtists[0].SpinCount != 5 || got.TopArtists[0].RecordCount != 2 {
		t.Errorf("top_artists = %+v", got.TopArtists)
	}
	if len(got.TopLabels) != 1 || got.TopLabels[0].Label != "Reprise" || got.TopLabels[0].SpinCount != 3 {
		t.Errorf("top_labels = %+v", got.TopLabels)
	}
	wantDecades := map[int]int{1950: 1, 1970: 5}
	if len(got.ByDecade) != len(wantDecades) {
		t.Errorf("by_decade = %+v", got.ByDecade)
	}
	for _, d := range got.ByDecade {
		if wantDecades[d.Decade] != d.SpinCount {
			t.Errorf("by_decade = %+v", got.ByDecade)
		}
	}
	if len(got.AvailableYears) == 0 || got.AvailableYears[len(got.AvailableYears)-1] != 2024 {
		t.Errorf("available_years = %v", got.AvailableYears)
	}
}

func TestHandleWrappedRejectsBadInput(t *testing.T) {
	db := testDB(t)
	s := setTestEncKey(t)
	userID := seedUser(t, db, "wrapped-bad")
	cookie, err := s.sealToString([]byte(userID))
	if err != nil {
		t.Fatal(err)
	}
	a := &App{db: db}
	for _, q := range []string{"year=abc", "year=1", "tz=Not/AZone"} {
		req := httptest.NewRequest(http.MethodGet, "/api/wrapped?"+q, nil)
		req.AddCookie(&http.Cookie{Name: sessionCookieName, Value: cookie})
		rec := httptest.NewRecorder()
		a.handleWrapped().ServeHTTP(rec, req)
		if rec.Code != http.StatusBadRequest {
			t.Errorf("%s: status = %d, want 400", q, rec.Code)
		}
	}
}
