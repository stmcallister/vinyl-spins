package app

import (
	"encoding/csv"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

const backupHeader = "spin_id,user_id,discogs_username,discogs_release_id,record_title,record_artist,spun_at,note\n"

func writeFile(t *testing.T, path, content string) {
	t.Helper()
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

func readCSV(t *testing.T, path string) [][]string {
	t.Helper()
	f, err := os.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	recs, err := csv.NewReader(f).ReadAll()
	if err != nil {
		t.Fatalf("read %s: %v", path, err)
	}
	return recs
}

func spinIDs(recs [][]string) []string {
	var ids []string
	for _, r := range recs[1:] {
		ids = append(ids, r[0])
	}
	return ids
}

func TestPurgeUserFromBackups(t *testing.T) {
	dir := t.TempDir()

	day1 := filepath.Join(dir, "spins-2026-01-01.csv")
	day2 := filepath.Join(dir, "spins-2026-01-02.csv")
	untouched := filepath.Join(dir, "spins-2026-01-03.csv")
	unrelated := filepath.Join(dir, "notes.csv")

	writeFile(t, day1, backupHeader+
		"s1,keep-user,alice,10,Blue,Joni Mitchell,2026-01-01T10:00:00Z,\"warm, \"\"crackly\"\" copy\"\n"+
		"s2,gone-user,bob,11,Kind of Blue,Miles Davis,2026-01-01T11:00:00Z,\n"+
		"s3,keep-user,alice,12,Hejira,Joni Mitchell,2026-01-01T12:00:00Z,\"two\nlines\"\n")
	writeFile(t, day2, backupHeader+
		"s4,gone-user,bob,13,Bitches Brew,Miles Davis,2026-01-02T10:00:00Z,\n")
	untouchedContent := backupHeader + "s5,keep-user,alice,14,Court and Spark,Joni Mitchell,2026-01-03T10:00:00Z,\n"
	writeFile(t, untouched, untouchedContent)
	unrelatedContent := backupHeader + "s6,gone-user,bob,15,Sketches of Spain,Miles Davis,2026-01-03T10:00:00Z,\n"
	writeFile(t, unrelated, unrelatedContent)
	untouchedInfo, err := os.Stat(untouched)
	if err != nil {
		t.Fatal(err)
	}

	if err := PurgeUserFromBackups(dir, "gone-user"); err != nil {
		t.Fatalf("purge: %v", err)
	}

	t.Run("removes only the deleted user's rows", func(t *testing.T) {
		recs := readCSV(t, day1)
		if got := strings.Join(spinIDs(recs), ","); got != "s1,s3" {
			t.Fatalf("day1 spin ids = %q, want s1,s3", got)
		}
	})

	t.Run("preserves quoted notes exactly", func(t *testing.T) {
		recs := readCSV(t, day1)
		if got, want := recs[1][7], `warm, "crackly" copy`; got != want {
			t.Errorf("note = %q, want %q", got, want)
		}
		if got, want := recs[2][7], "two\nlines"; got != want {
			t.Errorf("note = %q, want %q", got, want)
		}
	})

	t.Run("keeps the header when every row is removed", func(t *testing.T) {
		recs := readCSV(t, day2)
		if len(recs) != 1 || recs[0][1] != "user_id" {
			t.Fatalf("day2 = %v, want header only", recs)
		}
	})

	t.Run("does not rewrite files with no matching rows", func(t *testing.T) {
		info, err := os.Stat(untouched)
		if err != nil {
			t.Fatal(err)
		}
		if !info.ModTime().Equal(untouchedInfo.ModTime()) {
			t.Error("file with no matching rows was rewritten")
		}
		got, _ := os.ReadFile(untouched)
		if string(got) != untouchedContent {
			t.Errorf("content changed:\n%s", got)
		}
	})

	t.Run("ignores files that are not spins backups", func(t *testing.T) {
		got, _ := os.ReadFile(unrelated)
		if string(got) != unrelatedContent {
			t.Errorf("unrelated file changed:\n%s", got)
		}
	})

	t.Run("leaves no temp files behind", func(t *testing.T) {
		entries, err := os.ReadDir(dir)
		if err != nil {
			t.Fatal(err)
		}
		if len(entries) != 4 {
			var names []string
			for _, e := range entries {
				names = append(names, e.Name())
			}
			t.Fatalf("dir has %v, want the original 4 files", names)
		}
	})
}

func TestPurgeUserFromBackupsMissingDir(t *testing.T) {
	if err := PurgeUserFromBackups(filepath.Join(t.TempDir(), "missing"), "u1"); err != nil {
		t.Fatalf("missing dir should be a no-op, got %v", err)
	}
}

func TestPurgeUserFromBackupsBadFile(t *testing.T) {
	dir := t.TempDir()
	good := filepath.Join(dir, "spins-2026-01-02.csv")
	writeFile(t, filepath.Join(dir, "spins-2026-01-01.csv"), "spin_id,owner\ns1,u1\n")
	writeFile(t, good, backupHeader+"s2,u1,bob,1,T,A,2026-01-02T00:00:00Z,\n")

	err := PurgeUserFromBackups(dir, "u1")
	if err == nil || !strings.Contains(err.Error(), "no user_id column") {
		t.Fatalf("err = %v, want a no user_id column error", err)
	}
	// One bad file must not stop the others from being purged.
	if recs := readCSV(t, good); len(recs) != 1 {
		t.Fatalf("good file still has rows: %v", recs)
	}
}
