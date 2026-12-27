package database

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestSalesReturnCreditNoteMigrationIsIncrementalAndParserSafe(t *testing.T) {
	path := filepath.Join("..", "migrations", "094_add_sales_return_credit_note_controls.sql")
	content, err := os.ReadFile(path)
	require.NoError(t, err)

	sql := string(content)
	for _, required := range []string{
		"approved_at",
		"journal_entry_id",
		"chk_sales_integrity_status",
		"CREDITED",
		"ux_sale_return_items_active_return_sale_item",
		"ux_sale_returns_active_credit_note_number",
		"ux_sale_returns_active_return_number",
	} {
		require.Contains(t, sql, required)
	}

	// Credit-note rollout must not rewrite or delete historical financial data.
	require.NotContains(t, strings.ToUpper(sql), "UPDATE SALES")
	require.NotContains(t, strings.ToUpper(sql), "DELETE FROM")

	statements := parseComplexSQL(sql)
	require.Len(t, statements, 4, "each DO block must reach PostgreSQL intact")
	for _, statement := range statements {
		require.Contains(t, statement, "DO $$")
		require.NotEmpty(t, strings.TrimSpace(statement))
	}
}
