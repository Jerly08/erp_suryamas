package database

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestSalesIntegrityMigrationIsIncrementalAndParserSafe(t *testing.T) {
	path := filepath.Join("..", "migrations", "092_harden_sales_integrity.sql")
	content, err := os.ReadFile(path)
	require.NoError(t, err)

	sql := string(content)
	for _, name := range []string{
		"chk_sales_integrity_nonnegative",
		"chk_sales_integrity_rates",
		"chk_sales_integrity_status",
		"chk_sales_integrity_type",
		"chk_sale_items_integrity_values",
		"chk_sale_items_integrity_discount",
		"chk_sale_payments_integrity_values",
		"chk_sale_payments_integrity_status",
		"fk_sales_integrity_customer",
		"fk_sale_items_integrity_sale",
		"fk_sale_payments_integrity_sale",
		"ux_sales_active_invoice_number_integrity",
	} {
		require.Contains(t, sql, name)
	}

	// The migration must protect future writes without validating or rewriting
	// historical records. CURRENT_DATE is intentionally avoided because a CHECK
	// expression must be immutable in PostgreSQL.
	require.Contains(t, sql, "NOT VALID")
	require.NotContains(t, strings.ToUpper(sql), "CURRENT_DATE")
	require.NotContains(t, strings.ToUpper(sql), "UPDATE SALES")
	require.NotContains(t, strings.ToUpper(sql), "DELETE FROM")

	statements := parseComplexSQL(sql)
	require.Len(t, statements, 5, "each anonymous PL/pgSQL block must stay intact")
	for _, statement := range statements {
		require.NotEmpty(t, strings.TrimSpace(statement))
		require.Contains(t, statement, "DO $$")
	}
}
