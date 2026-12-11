package app

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/base64"
	"fmt"
	"math/big"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
	_ "github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"

	backendmigrations "discogs-listen-tracker/backend/migrations"
)

// testDB connects to TEST_DATABASE_URL and migrates it, or skips the test when
// it isn't set. Point it at a disposable database: tests insert their own
// users and clean up after themselves, but migrations run against it.
func testDB(t *testing.T) *pgxpool.Pool {
	t.Helper()
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set; skipping database test")
	}

	sqlDB, err := sql.Open("pgx", dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer sqlDB.Close()
	goose.SetBaseFS(backendmigrations.FS)
	if err := goose.SetDialect("postgres"); err != nil {
		t.Fatal(err)
	}
	goose.SetLogger(goose.NopLogger())
	if err := goose.Up(sqlDB, "."); err != nil {
		t.Fatalf("migrate: %v", err)
	}

	pool, err := pgxpool.New(context.Background(), dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	return pool
}

// setTestEncKey sets a random APP_ENC_KEY for the test and returns a sealer for it.
func setTestEncKey(t *testing.T) *sealer {
	t.Helper()
	key := make([]byte, 32)
	if _, err := rand.Read(key); err != nil {
		t.Fatal(err)
	}
	t.Setenv("APP_ENC_KEY", base64.StdEncoding.EncodeToString(key))
	s, err := newSealerFromEnv()
	if err != nil {
		t.Fatal(err)
	}
	return s
}

// seedUser creates a user with an OAuth token, an album, a spin, and a tag on
// that album. It returns the user's ID and removes the user when the test ends.
func seedUser(t *testing.T, db *pgxpool.Pool, username string) string {
	t.Helper()
	ctx := context.Background()
	n, err := rand.Int(rand.Reader, big.NewInt(1<<40))
	if err != nil {
		t.Fatal(err)
	}
	username = fmt.Sprintf("%s-%d", username, n.Int64())

	var userID, albumID, tagID string
	if err := db.QueryRow(ctx,
		`insert into users (discogs_user_id, discogs_username) values ($1, $2) returning id`,
		n.Int64(), username).Scan(&userID); err != nil {
		t.Fatalf("insert user: %v", err)
	}
	t.Cleanup(func() { _, _ = db.Exec(context.Background(), `delete from users where id = $1`, userID) })

	if _, err := db.Exec(ctx,
		`insert into oauth_tokens (user_id, access_token_enc, access_secret_enc) values ($1, $2, $3)`,
		userID, []byte("tok"), []byte("sec")); err != nil {
		t.Fatalf("insert token: %v", err)
	}
	if err := db.QueryRow(ctx,
		`insert into albums (user_id, discogs_release_id, title, artist) values ($1, 1, 'Blue', 'Joni Mitchell') returning id`,
		userID).Scan(&albumID); err != nil {
		t.Fatalf("insert album: %v", err)
	}
	if _, err := db.Exec(ctx,
		`insert into spins (user_id, album_id, spun_at, note) values ($1, $2, now(), 'side A')`,
		userID, albumID); err != nil {
		t.Fatalf("insert spin: %v", err)
	}
	if err := db.QueryRow(ctx,
		`insert into tags (user_id, name) values ($1, 'favorites') returning id`,
		userID).Scan(&tagID); err != nil {
		t.Fatalf("insert tag: %v", err)
	}
	if _, err := db.Exec(ctx,
		`insert into album_tags (user_id, album_id, tag_id) values ($1, $2, $3)`,
		userID, albumID, tagID); err != nil {
		t.Fatalf("insert album tag: %v", err)
	}
	return userID
}

// rowsOwnedBy counts rows for userID in every table that has a user_id column,
// so tables added by future migrations are covered automatically.
func rowsOwnedBy(t *testing.T, db *pgxpool.Pool, userID string) map[string]int {
	t.Helper()
	ctx := context.Background()
	rows, err := db.Query(ctx, `
select table_name from information_schema.columns
where table_schema = current_schema() and column_name = 'user_id'
order by table_name`)
	if err != nil {
		t.Fatal(err)
	}
	var tables []string
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			t.Fatal(err)
		}
		tables = append(tables, name)
	}
	rows.Close()

	counts := map[string]int{}
	for _, table := range []string{"users"} {
		var n int
		if err := db.QueryRow(ctx, `select count(*) from users where id = $1`, userID).Scan(&n); err != nil {
			t.Fatal(err)
		}
		counts[table] = n
	}
	for _, table := range tables {
		var n int
		q := fmt.Sprintf(`select count(*) from %q where user_id = $1`, table)
		if err := db.QueryRow(ctx, q, userID).Scan(&n); err != nil {
			t.Fatalf("count %s: %v", table, err)
		}
		counts[table] = n
	}
	return counts
}

func TestHandleDeleteMe(t *testing.T) {
	db := testDB(t)
	s := setTestEncKey(t)

	goneID := seedUser(t, db, "gone")
	keepID := seedUser(t, db, "keep")

	backupDir := t.TempDir()
	backup := filepath.Join(backupDir, "spins-2026-01-01.csv")
	writeFile(t, backup, backupHeader+
		"s1,"+goneID+",gone,1,Blue,Joni Mitchell,2026-01-01T10:00:00Z,\n"+
		"s2,"+keepID+",keep,1,Blue,Joni Mitchell,2026-01-01T11:00:00Z,\n")

	a := &App{db: db, backupDir: backupDir}
	cookie, err := s.sealToString([]byte(goneID))
	if err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest(http.MethodDelete, "/api/me", nil)
	req.AddCookie(&http.Cookie{Name: sessionCookieName, Value: cookie})
	rec := httptest.NewRecorder()
	a.handleDeleteMe().ServeHTTP(rec, req)

	if rec.Code != http.StatusNoContent {
		t.Fatalf("status = %d, want 204; body: %s", rec.Code, rec.Body.String())
	}

	t.Run("clears the session cookie", func(t *testing.T) {
		var found bool
		for _, c := range rec.Result().Cookies() {
			if c.Name == sessionCookieName {
				found = true
				if c.MaxAge >= 0 || c.Value != "" {
					t.Errorf("session cookie not cleared: %+v", c)
				}
			}
		}
		if !found {
			t.Error("response did not reset the session cookie")
		}
	})

	t.Run("deletes every row the user owned", func(t *testing.T) {
		for table, n := range rowsOwnedBy(t, db, goneID) {
			if n != 0 {
				t.Errorf("%s still has %d rows for the deleted user", table, n)
			}
		}
	})

	t.Run("leaves other users alone", func(t *testing.T) {
		counts := rowsOwnedBy(t, db, keepID)
		for _, table := range []string{"users", "oauth_tokens", "albums", "spins", "tags", "album_tags"} {
			if counts[table] != 1 {
				t.Errorf("%s has %d rows for the other user, want 1", table, counts[table])
			}
		}
	})

	t.Run("purges the user from backups", func(t *testing.T) {
		got, err := os.ReadFile(backup)
		if err != nil {
			t.Fatal(err)
		}
		if strings.Contains(string(got), goneID) {
			t.Errorf("backup still contains the deleted user:\n%s", got)
		}
		if !strings.Contains(string(got), keepID) {
			t.Errorf("backup lost the other user's rows:\n%s", got)
		}
	})
}

func TestHandleDeleteMeRequiresSession(t *testing.T) {
	db := testDB(t)
	setTestEncKey(t)
	keepID := seedUser(t, db, "keep")

	a := &App{db: db}
	rec := httptest.NewRecorder()
	a.handleDeleteMe().ServeHTTP(rec, httptest.NewRequest(http.MethodDelete, "/api/me", nil))

	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("status = %d, want 401", rec.Code)
	}
	if n := rowsOwnedBy(t, db, keepID)["users"]; n != 1 {
		t.Fatalf("user was deleted without a session")
	}
}
