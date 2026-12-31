package database

import (
	"context"
	"database/sql"
	"fmt"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/go-sql-driver/mysql"
	"github.com/google/uuid"
	"github.com/lib/pq"

	"railmark/internal/automation/capability/contract"
)

// Opt in by supplying the bin directory of a local PostgreSQL or MySQL
// distribution. These tests create and stop disposable servers, never using
// an existing endpoint, database, password file or deployment configuration.
func TestLocalServers(t *testing.T) {
	for _, kind := range []string{"postgres", "mysql"} {
		t.Run(kind, func(t *testing.T) {
			env := "RAILMARK_TEST_" + strings.ToUpper(kind) + "_BIN"
			bin := os.Getenv(env)
			if bin == "" {
				t.Skip("set " + env + " to enable isolated server tests")
			}
			if !filepath.IsAbs(bin) {
				t.Fatal("expected an absolute path")
			}
			testServer(t, kind, bin)
		})
	}
}

func testServer(t *testing.T, kind, bin string) {
	tmp := t.TempDir()
	data := filepath.Join(tmp, "data")
	admin, pass := uuid.NewString(), uuid.NewString()
	ctx, cancel := context.WithTimeout(t.Context(), 75*time.Second)
	defer cancel()
	execBin := func(name string, args ...string) *exec.Cmd {
		cmd := exec.CommandContext(ctx, filepath.Join(bin, name), args...)
		cmd.Env = []string{"HOME=" + tmp, "TMPDIR=" + tmp, "LANG=C", "LC_ALL=C", "PATH=" + bin + ":/usr/bin:/bin"}
		cmd.Dir = tmp
		return cmd
	}
	write := func(name, content string) string {
		path := filepath.Join(tmp, name)
		if err := os.WriteFile(path, []byte(content), 0600); err != nil {
			t.Fatal(err)
		}
		return path
	}
	var init *exec.Cmd
	if kind == "postgres" {
		init = execBin("initdb", "--no-sync", "--encoding=UTF8", "--no-locale", "-U", "postgres",
			"--auth=scram-sha-256", "--pwfile="+write("pw", admin+"\n"), "-D", data)
	} else {
		init = execBin("mysqld", "--no-defaults", "--basedir="+filepath.Dir(bin), "--datadir="+data,
			"--secure-file-priv=NULL", "--initialize-insecure")
	}
	if out, err := init.CombinedOutput(); err != nil {
		t.Fatalf("init %v: %s", err, out)
	}
	l, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	port := l.Addr().(*net.TCPAddr).Port
	endpoint := l.Addr().String()
	l.Close()
	var server *exec.Cmd
	var db *sql.DB
	if kind == "postgres" {
		server = execBin("postgres", "-D", data, "-h", "127.0.0.1", "-k", "", "-p", strconv.Itoa(port))
		conn, err := pq.NewConnectorConfig(pq.Config{Host: "127.0.0.1", Port: uint16(port), Database: "postgres",
			User: "postgres", Password: admin, SSLMode: pq.SSLModeDisable, ConnectTimeout: time.Second})
		if err != nil {
			t.Fatal(err)
		}
		db = sql.OpenDB(conn)
	} else {
		// Only enable TCP on the private test instance after setting its
		// password in the server's own startup hook.
		file := write("init.sql", "ALTER USER 'root'@'localhost' IDENTIFIED BY '"+admin+"';\n")
		server = execBin("mysqld", "--no-defaults", "--basedir="+filepath.Dir(bin), "--datadir="+data,
			"--init-file="+file, "--bind-address=127.0.0.1", "--port="+strconv.Itoa(port),
			"--socket=temporary.sock", "--secure-file-priv=NULL", "--mysqlx=OFF", "--pid-file="+filepath.Join(tmp, "test.pid"))
		conf := mysql.NewConfig()
		conf.Addr, conf.Net, conf.User, conf.Passwd, conf.Timeout = endpoint, "tcp", "root", admin, time.Second
		conn, err := mysql.NewConnector(conf)
		if err != nil {
			t.Fatal(err)
		}
		db = sql.OpenDB(conn)
	}
	log, err := os.Create(filepath.Join(tmp, "startup.log"))
	if err != nil {
		t.Fatal(err)
	}
	defer log.Close()
	server.Stderr = log
	if err := server.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() { _ = server.Process.Signal(os.Interrupt); cancel(); _ = server.Wait() }()
	defer db.Close()
	db.SetMaxOpenConns(1)
	for i := 0; i < 150; i++ {
		if err = db.PingContext(ctx); err == nil {
			break
		}
		time.Sleep(100 * time.Millisecond)
	}
	if err != nil {
		info, _ := os.ReadFile(log.Name())
		t.Fatalf("startup: %v, %s", err, strings.ReplaceAll(string(info), admin, "[hidden]"))
	}
	dirQuery := "SHOW data_directory"
	if kind == "mysql" {
		dirQuery = "SELECT @@datadir"
	}
	var actual string
	if err := db.QueryRowContext(ctx, dirQuery).Scan(&actual); err != nil {
		t.Fatal(err)
	}
	want, err := os.Stat(data)
	if err != nil {
		t.Fatal(err)
	}
	got, err := os.Stat(actual)
	if err != nil || !os.SameFile(want, got) {
		t.Fatal("unexpected database server")
	}
	run := func(sql string) {
		if _, err := db.ExecContext(ctx, sql); err != nil {
			t.Fatal(err)
		}
	}
	name := "postgres"
	user := "reader"
	if kind == "postgres" {
		run("CREATE USER reader PASSWORD '" + pass + "'")
	} else {
		name = "railtest"
		run("CREATE DATABASE railtest")
		run("USE railtest")
		user = "'reader'@'127.0.0.1'"
		run("CREATE USER " + user + " IDENTIFIED BY '" + pass + "'")
	}
	run("CREATE TABLE orders(id varchar(32), status text, private_note varchar(32))")
	run("INSERT INTO orders VALUES('O-42','paid','hidden'),('O-43','open',NULL),('O-43','closed',NULL)")
	run("INSERT INTO orders VALUES('O-44',REPEAT('x',9000),NULL)")
	run("GRANT SELECT (id, status) ON orders TO " + user)
	b := contract.Binding{ID: "orders-test", Capability: "db.read", Provider: kind, Endpoint: endpoint,
		Secret: pass, Config: fmt.Sprintf(`{"database":%q,"user":"reader","table":"orders","keyColumn":"id","valueColumn":"status"}`, name)}
	p := New(kind)
	if err := p.Verify(ctx, b); err != nil {
		t.Fatal("verify", err)
	}
	b.Verified = true
	v, err := p.Execute(ctx, b, request("O-42"))
	if err != nil || v.Value != `{"status":"paid"}` {
		t.Fatalf("lookup: %+v %v", v, err)
	}
	if v, err = p.Execute(ctx, b, request("O-43")); err != nil || !v.Truncated || v.Value != "" {
		t.Fatal("ambiguous", v, err)
	}
	if v, err = p.Execute(ctx, b, request("o-42")); err != nil || !v.Empty {
		t.Fatal("object key", v, err)
	}
	if v, err = p.Execute(ctx, b, request("O-44")); err != nil || !v.Truncated || v.Value != "" {
		t.Fatal("oversized", v, err)
	}
	// Hold only this disposable fixture's table. Cancel a live lookup,
	// then verify the next invocation can still complete normally.
	if kind == "postgres" {
		run("BEGIN")
		run("LOCK TABLE orders IN ACCESS EXCLUSIVE MODE")
	} else {
		run("LOCK TABLES orders WRITE")
	}
	blocked, stop := context.WithTimeout(ctx, 400*time.Millisecond)
	v, err = p.Execute(blocked, b, request("O-42"))
	stop()
	if kind == "postgres" {
		run("ROLLBACK")
	} else {
		run("UNLOCK TABLES")
	}
	if err != context.DeadlineExceeded || v != (contract.Observation{}) {
		t.Fatalf("canceled query: %+v %v", v, err)
	}
	if v, err = p.Execute(ctx, b, request("O-42")); err != nil || v.Value != `{"status":"paid"}` {
		t.Fatal("query after cancellation", v, err)
	}
	if kind == "postgres" {
		testPostgresViews(t, run, b)
	}
	run("GRANT UPDATE (status) ON orders TO " + user)
	if _, err = p.Execute(ctx, b, request("O-42")); err != denied {
		t.Fatalf("writable account: %v", err)
	}
}
