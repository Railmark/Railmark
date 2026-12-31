package database

import (
	"database/sql"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"

	"github.com/go-sql-driver/mysql"
	"github.com/lib/pq"
	_ "modernc.org/sqlite"

	"railmark/internal/automation/capability/contract"
)

func localAddress(endpoint string) (string, uint16, error) {
	host, port, err := net.SplitHostPort(endpoint)
	if err != nil {
		return "", 0, invalid
	}
	n, err := strconv.ParseUint(port, 10, 16)
	if err != nil || n == 0 || strconv.FormatUint(n, 10) != port {
		return "", 0, invalid
	}
	switch host {
	case "localhost":
		host = "127.0.0.1"
	case "127.0.0.1", "::1":
	default:
		return "", 0, denied
	}
	return host, uint16(n), nil
}

func (p provider) open(b contract.Binding, c config) (*sql.DB, error) {
	if p == "sqlite" {
		return fileDB(b.Endpoint)
	}
	host, port, err := localAddress(b.Endpoint)
	if err != nil {
		return nil, err
	}
	switch p {
	case "mysql":
		opts := mysql.NewConfig()
		opts.Net, opts.Addr = "tcp", net.JoinHostPort(host, strconv.Itoa(int(port)))
		opts.User, opts.Passwd, opts.DBName = c.User, b.Secret, c.Database
		opts.Timeout, opts.ReadTimeout, opts.WriteTimeout = 3*time.Second, timeout, timeout
		opts.Logger = &mysql.NopLogger{}
		opts.Params = map[string]string{"max_execution_time": "9000"}
		connector, err := mysql.NewConnector(opts)
		if err != nil {
			return nil, err
		}
		return sql.OpenDB(connector), nil
	case "postgres":
		// Construct the config directly, without ambient PG* environment options,
		// service files or password discovery. Only literal loopback addresses.
		connector, err := pq.NewConnectorConfig(pq.Config{
			Host: host, Port: port, Database: c.Database, User: c.User, Password: b.Secret,
			Passfile: os.DevNull, SSLMode: pq.SSLModeDisable, ConnectTimeout: 3 * time.Second,
			ClientEncoding: "UTF8", Datestyle: "ISO, MDY", ApplicationName: "railmark-db-read",
			MinProtocolVersion: pq.ProtocolVersion30, MaxProtocolVersion: pq.ProtocolVersion30,
			Runtime: map[string]string{
				"default_transaction_read_only": "on", "statement_timeout": "9000",
				"search_path": "pg_catalog", "lock_timeout": "2000",
			},
		})
		if err != nil {
			return nil, err
		}
		return sql.OpenDB(connector), nil
	}
	return nil, denied
}

func fileDB(path string) (*sql.DB, error) {
	if !filepath.IsAbs(path) || filepath.Clean(path) != path || strings.HasPrefix(filepath.ToSlash(path), "//") {
		return nil, invalid
	}
	f, err := os.Lstat(path)
	if err != nil || !f.Mode().IsRegular() {
		return nil, denied
	}
	real, err := filepath.EvalSymlinks(path)
	if err != nil || strings.HasPrefix(filepath.ToSlash(real), "//") {
		return nil, denied
	}
	path = filepath.ToSlash(real)
	if runtime.GOOS == "windows" {
		path = "/" + path
	}
	u := url.URL{Scheme: "file", Path: path}
	// URL-escape the file name before appending the host's URI options.
	u.RawQuery = url.Values{
		"mode": {"ro"}, "_pragma": {"query_only(1)", "trusted_schema(0)", "busy_timeout(250)"},
	}.Encode()
	return sql.Open("sqlite", u.String())
}
