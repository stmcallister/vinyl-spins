package app

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Year-in-review ("Wrapped") report: what a user spun during one calendar year.

type wrappedRecord struct {
	ID        string  `json:"id"`
	Title     string  `json:"title"`
	Artist    string  `json:"artist"`
	Year      *int    `json:"year,omitempty"`
	ThumbURL  *string `json:"thumb_url,omitempty"`
	SpinCount int     `json:"spin_count"`
}

type wrappedArtist struct {
	Artist      string `json:"artist"`
	SpinCount   int    `json:"spin_count"`
	RecordCount int    `json:"record_count"`
}

type wrappedLabel struct {
	Label     string `json:"label"`
	SpinCount int    `json:"spin_count"`
}

type wrappedDecade struct {
	Decade    int `json:"decade"`
	SpinCount int `json:"spin_count"`
}

type wrappedDay struct {
	Date      string `json:"date"` // YYYY-MM-DD in the requested time zone
	SpinCount int    `json:"spin_count"`
}

type wrappedFirstSpin struct {
	SpunAt time.Time     `json:"spun_at"`
	Record wrappedRecord `json:"record"`
}

type wrappedReport struct {
	Year           int    `json:"year"`
	Timezone       string `json:"timezone"`
	AvailableYears []int  `json:"available_years"`

	TotalSpins        int     `json:"total_spins"`
	PreviousYearSpins int     `json:"previous_year_spins"`
	UniqueRecords     int     `json:"unique_records"`
	UniqueArtists     int     `json:"unique_artists"`
	CollectionSize    int     `json:"collection_size"`
	CoveragePct       float64 `json:"coverage_pct"`
	ActiveDays        int     `json:"active_days"`
	LongestStreak     int     `json:"longest_streak_days"`
	NewToRotation     int     `json:"new_to_rotation"` // records whose first-ever spin was this year

	BusiestDay *wrappedDay       `json:"busiest_day,omitempty"`
	FirstSpin  *wrappedFirstSpin `json:"first_spin,omitempty"`

	TopRecords []wrappedRecord `json:"top_records"`
	TopArtists []wrappedArtist `json:"top_artists"`
	TopLabels  []wrappedLabel  `json:"top_labels"`
	ByDecade   []wrappedDecade `json:"by_decade"`
	ByMonth    []int           `json:"by_month"`   // 12 entries, Jan..Dec
	ByWeekday  []int           `json:"by_weekday"` // 7 entries, Sun..Sat
	ByHour     []int           `json:"by_hour"`    // 24 entries, local hour
}

func (a *App) handleWrapped() http.HandlerFunc {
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

		tz := r.URL.Query().Get("tz")
		if tz == "" {
			tz = "UTC"
		}
		loc, err := time.LoadLocation(tz)
		if err != nil {
			writeJSONError(w, http.StatusBadRequest, errors.New("invalid tz"))
			return
		}

		year := time.Now().In(loc).Year()
		if s := r.URL.Query().Get("year"); s != "" {
			y, err := strconv.Atoi(s)
			if err != nil || y < 1900 || y > 3000 {
				writeJSONError(w, http.StatusBadRequest, errors.New("invalid year"))
				return
			}
			year = y
		}

		out, err := buildWrapped(r.Context(), a.db, userID, year, loc)
		if err != nil {
			writeJSONError(w, http.StatusInternalServerError, err)
			return
		}
		writeJSON(w, http.StatusOK, out)
	}
}

func buildWrapped(ctx context.Context, db *pgxpool.Pool, userID string, year int, loc *time.Location) (*wrappedReport, error) {
	tz := loc.String()
	start := time.Date(year, 1, 1, 0, 0, 0, 0, loc)
	end := start.AddDate(1, 0, 0)
	prevStart := start.AddDate(-1, 0, 0)

	out := &wrappedReport{
		Year:           year,
		Timezone:       tz,
		AvailableYears: []int{},
		TopRecords:     []wrappedRecord{},
		TopArtists:     []wrappedArtist{},
		TopLabels:      []wrappedLabel{},
		ByDecade:       []wrappedDecade{},
		ByMonth:        make([]int, 12),
		ByWeekday:      make([]int, 7),
		ByHour:         make([]int, 24),
	}

	// Years with at least one spin, newest first, so the UI can offer a picker.
	rows, _ := db.Query(ctx, `
select distinct extract(year from spun_at at time zone $2)::int as y
from spins where user_id = $1
order by y desc`, userID, tz)
	years, err := pgx.CollectRows(rows, pgx.RowTo[int])
	if err != nil {
		return nil, err
	}
	out.AvailableYears = years

	// Headline totals.
	err = db.QueryRow(ctx, `
select
  count(*) filter (where s.spun_at >= $2 and s.spun_at < $3)::int,
  count(*) filter (where s.spun_at >= $4 and s.spun_at < $2)::int,
  count(distinct s.album_id) filter (where s.spun_at >= $2 and s.spun_at < $3)::int,
  count(distinct a.artist) filter (where s.spun_at >= $2 and s.spun_at < $3)::int
from spins s
join albums a on a.id = s.album_id
where s.user_id = $1 and s.spun_at >= $4 and s.spun_at < $3`,
		userID, start, end, prevStart,
	).Scan(&out.TotalSpins, &out.PreviousYearSpins, &out.UniqueRecords, &out.UniqueArtists)
	if err != nil {
		return nil, err
	}

	if err := db.QueryRow(ctx, `select count(*)::int from albums where user_id = $1`, userID).
		Scan(&out.CollectionSize); err != nil {
		return nil, err
	}
	if out.CollectionSize > 0 {
		out.CoveragePct = float64(out.UniqueRecords) / float64(out.CollectionSize) * 100
	}

	// Records spun for the first time ever during this year.
	if err := db.QueryRow(ctx, `
select count(*)::int from (
  select album_id from spins where user_id = $1
  group by album_id
  having min(spun_at) >= $2 and min(spun_at) < $3
) t`, userID, start, end).Scan(&out.NewToRotation); err != nil {
		return nil, err
	}

	// Top records.
	rows, _ = db.Query(ctx, `
select a.id, a.title, a.artist, a.year, a.thumb_url, count(*)::int as n
from spins s join albums a on a.id = s.album_id
where s.user_id = $1 and s.spun_at >= $2 and s.spun_at < $3
group by a.id
order by n desc, max(s.spun_at) desc, a.artist, a.title
limit 10`, userID, start, end)
	if out.TopRecords, err = pgx.CollectRows(rows, pgx.RowToStructByPos[wrappedRecord]); err != nil {
		return nil, err
	}

	// Top artists.
	rows, _ = db.Query(ctx, `
select a.artist, count(*)::int as n, count(distinct a.id)::int
from spins s join albums a on a.id = s.album_id
where s.user_id = $1 and s.spun_at >= $2 and s.spun_at < $3
group by a.artist
order by n desc, a.artist
limit 10`, userID, start, end)
	if out.TopArtists, err = pgx.CollectRows(rows, pgx.RowToStructByPos[wrappedArtist]); err != nil {
		return nil, err
	}

	// Top record labels.
	rows, _ = db.Query(ctx, `
select a.record_label, count(*)::int as n
from spins s join albums a on a.id = s.album_id
where s.user_id = $1 and s.spun_at >= $2 and s.spun_at < $3
  and a.record_label is not null and a.record_label <> ''
group by a.record_label
order by n desc, a.record_label
limit 5`, userID, start, end)
	if out.TopLabels, err = pgx.CollectRows(rows, pgx.RowToStructByPos[wrappedLabel]); err != nil {
		return nil, err
	}

	// Spins by the decade the music was originally released (falls back to pressing year).
	rows, _ = db.Query(ctx, `
select (coalesce(a.original_year, a.year) / 10 * 10)::int as decade, count(*)::int
from spins s join albums a on a.id = s.album_id
where s.user_id = $1 and s.spun_at >= $2 and s.spun_at < $3
  and coalesce(a.original_year, a.year) > 0
group by decade
order by decade`, userID, start, end)
	if out.ByDecade, err = pgx.CollectRows(rows, pgx.RowToStructByPos[wrappedDecade]); err != nil {
		return nil, err
	}

	// Per-spin local time buckets: month, weekday, hour, and day (for streaks).
	rows, err = db.Query(ctx, `
select
  extract(month from spun_at at time zone $4)::int,
  extract(dow   from spun_at at time zone $4)::int,
  extract(hour  from spun_at at time zone $4)::int,
  (spun_at at time zone $4)::date
from spins
where user_id = $1 and spun_at >= $2 and spun_at < $3`, userID, start, end, tz)
	if err != nil {
		return nil, err
	}
	perDay := map[time.Time]int{}
	for rows.Next() {
		var month, dow, hour int
		var day time.Time
		if err := rows.Scan(&month, &dow, &hour, &day); err != nil {
			rows.Close()
			return nil, err
		}
		out.ByMonth[month-1]++
		out.ByWeekday[dow]++
		out.ByHour[hour]++
		perDay[day]++
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	out.ActiveDays = len(perDay)
	out.LongestStreak = longestStreak(perDay)
	out.BusiestDay = busiestDay(perDay)

	// The spin that kicked off the year.
	var fs wrappedFirstSpin
	err = db.QueryRow(ctx, `
select s.spun_at, a.id, a.title, a.artist, a.year, a.thumb_url
from spins s join albums a on a.id = s.album_id
where s.user_id = $1 and s.spun_at >= $2 and s.spun_at < $3
order by s.spun_at asc
limit 1`, userID, start, end).Scan(&fs.SpunAt, &fs.Record.ID, &fs.Record.Title, &fs.Record.Artist, &fs.Record.Year, &fs.Record.ThumbURL)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
	case err != nil:
		return nil, err
	default:
		out.FirstSpin = &fs
	}

	return out, nil
}

// longestStreak returns the longest run of consecutive calendar days with a spin.
func longestStreak(days map[time.Time]int) int {
	best := 0
	for d := range days {
		if _, ok := days[d.AddDate(0, 0, -1)]; ok {
			continue // not the start of a run
		}
		n := 1
		for {
			if _, ok := days[d.AddDate(0, 0, n)]; !ok {
				break
			}
			n++
		}
		if n > best {
			best = n
		}
	}
	return best
}

// busiestDay returns the day with the most spins; ties go to the earliest day.
func busiestDay(days map[time.Time]int) *wrappedDay {
	var bestDay time.Time
	bestN := 0
	for d, n := range days {
		if n > bestN || (n == bestN && d.Before(bestDay)) {
			bestDay, bestN = d, n
		}
	}
	if bestN == 0 {
		return nil
	}
	return &wrappedDay{Date: bestDay.Format("2006-01-02"), SpinCount: bestN}
}
