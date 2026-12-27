package controllers

import (
	"app-sistem-akuntansi/models"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
)

func TestMapSaleWriteErrorClassifiesRevenueCOAErrors(t *testing.T) {
	status, message, validationErrors, context, handled := mapSaleWriteError(errors.New("revenue account / COA item tidak valid untuk 'Traktor': akun COA pendapatan '4101' adalah header dan tidak memiliki akun detail aktif"))

	if !handled {
		t.Fatal("expected COA error to be handled")
	}
	if status != http.StatusBadRequest {
		t.Fatalf("expected status %d, got %d", http.StatusBadRequest, status)
	}
	if message != "Konfigurasi COA penjualan belum valid" {
		t.Fatalf("unexpected message: %s", message)
	}
	if validationErrors["revenue_account_id"] == "" {
		t.Fatalf("expected revenue_account_id validation detail, got %#v", validationErrors)
	}
	if context != nil {
		t.Fatalf("expected no business context, got %#v", context)
	}
}

func TestMapSaleWriteErrorClassifiesMissingFulfillmentSchema(t *testing.T) {
	status, message, validationErrors, context, handled := mapSaleWriteError(errors.New("failed to create sale: ERROR: column \"estimated_unit_cost\" of relation \"sale_items\" does not exist"))

	if !handled {
		t.Fatal("expected schema error to be handled")
	}
	if status != http.StatusBadRequest {
		t.Fatalf("expected status %d, got %d", http.StatusBadRequest, status)
	}
	if message != "Schema sales staging belum lengkap" {
		t.Fatalf("unexpected message: %s", message)
	}
	if validationErrors["schema"] == "" {
		t.Fatalf("expected schema validation detail, got %#v", validationErrors)
	}
	if context != nil {
		t.Fatalf("expected no business context, got %#v", context)
	}
}

func TestMapSaleWriteErrorClassifiesCancellationBusinessRules(t *testing.T) {
	testCases := []struct {
		name string
		err  error
	}{
		{
			name: "financially posted sale",
			err:  errors.New("penjualan SO-001 berstatus PAID sudah memasuki siklus finansial dan tidak dapat dibatalkan; gunakan credit note atau reversal terkontrol agar jurnal, stok, dan pembayaran tetap tercatat"),
		},
		{
			name: "order with active child invoice",
			err:  errors.New("sales order SO-002 tidak dapat dibatalkan karena sudah memiliki invoice aktif; batalkan atau koreksi invoice melalui credit note/reversal terlebih dahulu"),
		},
	}

	for _, tc := range testCases {
		t.Run(tc.name, func(t *testing.T) {
			status, message, validationErrors, context, handled := mapSaleWriteError(tc.err)

			if !handled {
				t.Fatal("expected cancellation business rule to be handled")
			}
			if status != http.StatusBadRequest {
				t.Fatalf("expected status %d, got %d", http.StatusBadRequest, status)
			}
			if message != "Pembatalan penjualan tidak diizinkan" {
				t.Fatalf("unexpected message: %s", message)
			}
			if validationErrors != nil {
				t.Fatalf("expected no validation errors, got %#v", validationErrors)
			}
			if context["details"] != tc.err.Error() {
				t.Fatalf("expected safe business-rule details, got %#v", context)
			}
		})
	}
}

func TestSendSaleWriteErrorReturnsBadRequestForCancellationBusinessRule(t *testing.T) {
	gin.SetMode(gin.TestMode)
	recorder := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(recorder)

	sendSaleWriteError(ctx, errors.New("sales order SO-003 tidak dapat dibatalkan karena sudah memiliki invoice aktif"))

	if recorder.Code != http.StatusBadRequest {
		t.Fatalf("expected status %d, got %d: %s", http.StatusBadRequest, recorder.Code, recorder.Body.String())
	}
}

func TestConvertConfirmedSaleToCreditRejectsNonFinanceManager(t *testing.T) {
	gin.SetMode(gin.TestMode)
	recorder := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(recorder)
	ctx.Request = httptest.NewRequest(http.MethodPost, "/api/v1/sales/1/convert-to-credit", nil)
	ctx.Params = gin.Params{{Key: "id", Value: "1"}}
	ctx.Set("role", models.RoleFinanceStaff)

	(&SalesController{}).ConvertConfirmedSaleToCredit(ctx)

	if recorder.Code != http.StatusForbidden {
		t.Fatalf("expected status %d, got %d: %s", http.StatusForbidden, recorder.Code, recorder.Body.String())
	}
}
