package services

import (
	"fmt"
	"gorm.io/gorm"
	"time"
)

var documentZone = time.FixedZone("WIB", 7*3600)

func documentDay(d time.Time) time.Time {
	y, m, day := d.In(documentZone).Date()
	return time.Date(y, m, day, 0, 0, 0, 0, time.UTC)
}

// The prefix includes the business month. On first use, seed from historical
// numbers (including soft-deleted records). Reserve atomically even for drafts.
func nextDocumentCode(tx *gorm.DB, table, column, prefix string) (string, error) {
	var n int64
	if tx.Dialector.Name() == "postgres" {
		namespace := table + "." + column + ":" + prefix
		query := fmt.Sprintf(`INSERT INTO document_counters(namespace,last_number)
  VALUES (?, COALESCE((SELECT max(substring(%[1]s from '[0-9]+$')::bigint)
  FROM %[2]s WHERE left(%[1]s, char_length(?))=? AND substring(%[1]s from char_length(?)+1) ~ '^[0-9]+$'),0)+1)
  ON CONFLICT(namespace) DO UPDATE SET last_number=greatest(document_counters.last_number+1,excluded.last_number) RETURNING last_number`, column, table)
		if err := tx.Raw(query, namespace, prefix, prefix, prefix).Scan(&n).Error; err != nil {
			return "", err
		}
	} else {
		query := fmt.Sprintf("SELECT coalesce(max(cast(substr(%s,?) as integer)),0)+1 FROM %s WHERE substr(%s,1,?)=?", column, table, column)
		if err := tx.Raw(query, len(prefix)+1, len(prefix), prefix).Scan(&n).Error; err != nil {
			return "", err
		}
	}
	return fmt.Sprintf("%s%04d", prefix, n), nil
}
func PaymentNumber(tx *gorm.DB, contactType string, date time.Time) (string, error) {
	prefix := "PAY"
	if contactType == "CUSTOMER" {
		prefix = "RCV"
	}
	return nextDocumentCode(tx, "payments", "code", prefix+"-"+date.In(documentZone).Format("2006/01")+"-")
}
