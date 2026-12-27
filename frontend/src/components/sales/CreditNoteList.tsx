import React, { useState, useEffect } from "react";
import {
  Box,
  Flex,
  Text,
  Button,
  Heading,
  Spinner,
  Alert,
  Badge,
} from "@chakra-ui/react";
import { useTranslation } from "@/hooks/useTranslation";
import salesService, { type SaleReturn } from "@/services/salesService";

export default function CreditNoteList({ refresh }: { refresh: number }) {
  const { language } = useTranslation();
  const id = language === "id";
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [result, setResult] = useState<{ rows: SaleReturn[]; pages: number }>({
    rows: [],
    pages: 1,
  });
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(false);
    salesService
      .getCreditNotePage(page, 10)
      .then((data) => {
        if (active) setResult(data);
      })
      .catch(() => {
        if (active) setError(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [page, refresh]);
  return (
    <Box rounded="lg" borderWidth="1px" p={4}>
      <Heading size="md" mb={3}>
        {id ? "Nota kredit & retur" : "Credit notes & returns"}
      </Heading>
      {loading ? (
        <Spinner />
      ) : error ? (
        <Alert status="error">
          {id
            ? "Gagal memuat nota kredit. Gunakan tombol muat ulang."
            : "Could not load credit notes. Please refresh."}
        </Alert>
      ) : result.rows.length === 0 ? (
        <Text>
          {id
            ? "Belum ada nota kredit atau retur."
            : "No credit notes or returns yet."}
        </Text>
      ) : (
        result.rows.map((r) => (
          <Flex
            key={r.id}
            align="center"
            wrap="wrap"
            gap={3}
            borderTopWidth="1px"
            py={3}
          >
            <Box flex="1 1 200px">
              <Text fontWeight="semibold">
                {r.credit_note_number || r.return_number} ·{" "}
                {r.sale?.customer?.name}
              </Text>
              <Text fontSize="sm">
                {salesService.formatDate(r.date)} · {r.reason}
              </Text>
            </Box>
            <Badge>{r.status}</Badge>
            <Text>{salesService.formatCurrency(r.total_amount)}</Text>
            <Button
              as="a"
              href={`/sales/${r.sale_id}`}
              size="sm"
              variant="outline"
            >
              {id ? "Lihat faktur" : "View invoice"}{" "}
              {r.sale?.invoice_number || r.sale?.code}
            </Button>
          </Flex>
        ))
      )}
      {result.pages > 1 && (
        <Flex gap={3} align="center" mt={3}>
          <Button
            isDisabled={loading || page === 1}
            onClick={() => setPage(page - 1)}
          >
            {id ? "Sebelumnya" : "Previous"}
          </Button>
          {page} / {result.pages}
          <Button
            isDisabled={loading || page >= result.pages}
            onClick={() => setPage(page + 1)}
          >
            {id ? "Berikutnya" : "Next"}
          </Button>
        </Flex>
      )}
    </Box>
  );
}
