"use client";

import React from "react";
import TransactionSummary from "@/components/common/TransactionSummary";
import { useTranslation } from "@/hooks/useTranslation";

interface SalesStats {
  total_sales: number;
  total_amount: number;
  total_outstanding: number;
  avg_order_value: number;
  total_paid?: number;
}

interface EnhancedStatsCardsProps {
  stats: SalesStats;
  documentType?: string;
  status?: string;
  formatCurrency: (amount: number) => string;
}

const EnhancedStatsCards: React.FC<EnhancedStatsCardsProps> = ({
  stats,
  formatCurrency,
  documentType,
  status,
}) => {
  const { t, language } = useTranslation();
  const id = language === "id";
  const label =
    documentType === "ORDER"
      ? t("sales.salesOrder")
      : documentType === "INVOICE"
        ? t("sales.invoice")
        : documentType === "QUOTATION"
          ? t("sales.form.quotation")
          : id
            ? "Transaksi penjualan"
            : "Sales transactions";
  return (
    <TransactionSummary
      metrics={[
        { label, value: stats.total_sales },
        {
          label: id ? "Nilai setelah nota kredit" : "Value after credit notes",
          value: formatCurrency(stats.total_amount),
          tone: "blue",
        },
        {
          label: t("sales.stats.outstanding"),
          value: formatCurrency(stats.total_outstanding),
          tone: "orange",
        },
        {
          label: id ? "Rata-rata transaksi" : "Average transaction",
          value: formatCurrency(stats.avg_order_value),
        },
      ]}
      caption={[
        status
          ? id
            ? "Sesuai filter status."
            : "Filtered by status."
          : id
            ? "Dokumen batal dikecualikan."
            : "Cancelled documents excluded.",
        !documentType &&
          (id
            ? "Pesanan yang sudah memiliki faktur aktif hanya dihitung melalui fakturnya."
            : "Orders with active invoices are counted only through their invoices."),
      ]
        .filter(Boolean)
        .join(" ")}
    />
  );
};

export default EnhancedStatsCards;
