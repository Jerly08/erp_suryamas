package database

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestSalePaymentIdempotencyMigrationIsSafeForLegacyData(t *testing.T) {
	path := filepath.Join("..", "migrations", "095_add_sale_payment_idempotency_index.sql")
	content, err := os.ReadFile(path)
	require.NoError(t, err)

	sql := string(content)
	require.Contains(t, sql, "ux_sale_payments_active_reference_idempotency")
	require.Contains(t, sql, "UNIQUE INDEX")
	require.Contains(t, sql, "sale_id, UPPER(BTRIM(reference))")
	require.Contains(t, sql, "NULLIF(BTRIM(reference), '') IS NOT NULL")
	require.Contains(t, sql, "UPPER(BTRIM(status)) <> 'CANCELLED'")
	require.Contains(t, sql, "duplicate active payment references require reconciliation")
	require.Contains(t, sql, "customer_receipt_reference_key")
	require.Contains(t, sql, "ux_payments_active_customer_receipt_reference")
	require.Contains(t, sql, "ON public.payments (contact_id, UPPER(BTRIM(customer_receipt_reference_key)))")
	require.Contains(t, sql, "duplicate active customer receipt references require reconciliation")
	require.NotContains(t, strings.ToUpper(sql), "UPDATE SALE_PAYMENTS")
	require.NotContains(t, strings.ToUpper(sql), "DELETE FROM")

	statements := parseComplexSQL(sql)
	require.Len(t, statements, 2)
	require.Contains(t, statements[0], "DO $$")
	require.Contains(t, statements[1], "DO $$")
}
