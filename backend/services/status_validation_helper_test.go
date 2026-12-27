package services

import "testing"

func TestStatusValidationHelperAllowsRemainingBalanceOnPartiallyPaidInvoice(t *testing.T) {
	helper := NewStatusValidationHelper()
	if !helper.ShouldAllowPayment("PARTIALLY_PAID") {
		t.Fatal("PARTIALLY_PAID invoice must be eligible to receive its remaining payment")
	}
	if err := helper.ValidatePaymentAllocation("PARTIALLY_PAID", 42); err != nil {
		t.Fatalf("expected PARTIALLY_PAID payment allocation to be valid, got %v", err)
	}
}
