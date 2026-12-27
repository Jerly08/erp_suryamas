"use client";
import { useEffect, useState } from "react";
import {
  Alert,
  AlertIcon,
  Box,
  Button,
  Flex,
  FormControl,
  FormLabel,
  Input,
  Modal,
  ModalBody,
  ModalCloseButton,
  ModalContent,
  ModalFooter,
  ModalHeader,
  ModalOverlay,
  Select,
  SimpleGrid,
  Spinner,
  Stack,
  Text,
  Textarea,
  useToast,
} from "@chakra-ui/react";
import api from "@/services/api";
import { useTranslation } from "@/hooks/useTranslation";

type Option = {
  id: number;
  product: string;
  available: number;
  quantity: number;
  received: number;
  returned: number;
  net: string;
  vat: string;
};
type Note = {
  code: string;
  date: string;
  quantity: number;
  purchase_item_id: number;
  net: string;
  vat: string;
  reason: string;
  payable: string;
  advance: string;
  journal_id: number;
  actor_id: number;
};
type Overview = { items: Option[]; history: Note[]; outstanding: number };
const today = () =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Jakarta" }).format(
    new Date(),
  );

export default function SupplierReturn({
  id,
  code,
  vendor,
  close,
  refresh,
}: {
  id: number;
  code: string;
  vendor?: string;
  close: () => void;
  refresh: () => void;
}) {
  const { language } = useTranslation();
  const t = (id: string, en: string) => (language === "id" ? id : en);
  const money = (v: number) =>
    "Rp " +
    v.toLocaleString(language === "id" ? "id-ID" : "en-US", {
      maximumFractionDigits: 2,
    });
  const [data, setData] = useState<Overview>();
  const [date, setDate] = useState(today);
  const [item, setItem] = useState("");
  const [qty, setQty] = useState("1");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [key, setKey] = useState(() => crypto.randomUUID());
  const toast = useToast();
  const url = "/api/v1/purchases/" + id + "/returns";
  const messages: Record<string, string> = {
    PO_STATUS: t("Pembelian belum disetujui.", "The purchase is not approved."),
    PO_JOURNAL: t(
      "Periksa jurnal dan pemetaan akun pembelian asal.",
      "Check the original purchase journal and account mapping.",
    ),
    SPECIAL_PO: t(
      "Retur otomatis tersedia untuk barang dengan PPN standar tanpa potongan tingkat pesanan, ongkir, biaya atau pajak tambahan.",
      "Automatic returns support standard VAT purchases without order discounts, freight, extra costs or additional taxes.",
    ),
    RETURN_LIMIT: t(
      "Jumlah melebihi penerimaan, stok bebas, atau saldo termin. Muat ulang data.",
      "Check the received quantity, available stock and installment balance.",
    ),
    INVALID_RETURN: t(
      "Periksa tanggal, alasan, dan jumlah retur.",
      "Check the return date, reason and quantity.",
    ),
    CLOSED_PERIOD: t(
      "Periode ditutup. Pilih tanggal pada periode terbuka.",
      "This period is closed. Choose an open date.",
    ),
    ADVANCE_ACCOUNT: t(
      "Periksa akun uang muka pembelian 1104-001.",
      "Check purchase advances account 1104-001.",
    ),
    DUPLICATE_RETURN: t(
      "Retur ini sudah dicatat. Buka kembali riwayat.",
      "Already posted. Reopen the history.",
    ),
    "nilai stok tersisa memerlukan penyesuaian pembulatan": t(
      "Biaya rata-rata sisa stok tidak dapat dibulatkan dengan tepat. Periksa bersama akuntansi.",
      "Remaining unit cost cannot be rounded exactly. Consult accounting.",
    ),
    "stok atau nilai persediaan tidak mencukupi": t(
      "Stok atau nilai persediaan tidak mencukupi.",
      "Insufficient stock or inventory value.",
    ),
  };
  const failure = (e: unknown) =>
    (e as { response?: { data?: { error?: string } } }).response?.data?.error ||
    "RETURN_FAILED";
  useEffect(() => {
    let active = true;
    setData(undefined);
    setError("");
    setItem("");
    if (date)
      api
        .get(url, { params: { date } })
        .then((r) => {
          if (active) setData(r.data.data);
        })
        .catch((e) => {
          if (active) setError(failure(e));
        });
    return () => {
      active = false;
    };
  }, [url, date]);
  const row = data?.items.find((i) => i.id === Number(item));
  const n = Number(qty);
  const valid = !!row && Number.isInteger(n) && n > 0 && n <= row.available;
  const part = (v: string) =>
    row && valid
      ? (Math.round((Number(v) * 100 * (row.returned + n)) / row.quantity) -
          Math.round((Number(v) * 100 * row.returned) / row.quantity)) /
        100
      : 0;
  const net = part(row?.net || "0"),
    vat = part(row?.vat || "0");
  const payable = Math.min(net + vat, Number(data?.outstanding || 0));
  const advance = Math.max(0, net + vat - payable);
  async function submit() {
    if (!valid || !reason.trim() || busy) return;
    if (!confirm) {
      setConfirm(true);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await api.post(url, {
        date,
        quantity: n,
        purchase_item_id: Number(item),
        reason: reason.trim(),
        request_key: key,
      });
      const result: Note = res.data.data;
      toast({
        status: "success",
        title: t("Retur dibukukan", "Return posted"),
        description:
          result.code + " · " + money(Number(result.net) + Number(result.vat)),
      });
      setKey(crypto.randomUUID());
      refresh();
      close();
    } catch (e) {
      setError(failure(e));
      setConfirm(false);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      isOpen
      onClose={() => {
        if (!busy) close();
      }}
      size="2xl"
      scrollBehavior="inside"
      closeOnOverlayClick={false}
    >
      <ModalOverlay />
      <ModalContent>
        <ModalHeader>
          {t("Retur pemasok", "Supplier return")}
          <Text fontWeight="normal" fontSize="sm">
            {code} · {vendor}
          </Text>
        </ModalHeader>
        <ModalCloseButton isDisabled={busy} />
        <ModalBody>
          <Stack spacing={4}>
            {error && (
              <Alert status="error">
                <AlertIcon />
                {messages[error] ||
                  t(
                    "Retur gagal. Periksa periode, hak akses dan saldo.",
                    "Return failed. Check the period, permissions and balances.",
                  )}
              </Alert>
            )}
            <FormControl>
              <FormLabel>{t("Tanggal retur", "Return date")}</FormLabel>
              <Input
                type="date"
                value={date}
                max={today()}
                isDisabled={confirm}
                onChange={(e) => setDate(e.target.value)}
              />
            </FormControl>
            {!data && !error && date && <Spinner />}
            {data && (
              <>
                <FormControl>
                  <FormLabel>
                    {t("Barang yang dikembalikan", "Item to return")}
                  </FormLabel>
                  <Select
                    isDisabled={confirm}
                    value={item}
                    placeholder={t("Pilih barang", "Select item")}
                    onChange={(e) => {
                      setItem(e.target.value);
                      setQty("1");
                    }}
                  >
                    {data.items.map((i) => (
                      <option key={i.id} value={i.id} disabled={!i.available}>
                        {i.product} · {i.available} {t("tersedia", "available")}
                      </option>
                    ))}
                  </Select>
                </FormControl>
                {!data.items.some((i) => i.available > 0) && (
                  <Alert status="info">
                    <AlertIcon />
                    {t(
                      "Belum ada barang diterima yang bisa diretur pada tanggal ini.",
                      "No received units available to return on this date.",
                    )}
                  </Alert>
                )}
                {row && (
                  <>
                    <FormControl>
                      <FormLabel>
                        {t("Jumlah retur", "Quantity to return")}
                      </FormLabel>
                      <Input
                        type="number"
                        value={qty}
                        min={1}
                        max={row.available}
                        isInvalid={!valid}
                        isDisabled={confirm}
                        onChange={(e) => setQty(e.target.value)}
                      />
                      <Text fontSize="sm" mt={1}>
                        {t("Diterima", "Received")} {row.received} ·{" "}
                        {t("Sudah diretur", "Returned")} {row.returned} ·{" "}
                        {t("Maksimal", "Maximum")} {row.available}
                      </Text>
                    </FormControl>
                    <FormControl isRequired>
                      <FormLabel>{t("Alasan retur", "Reason")}</FormLabel>
                      <Textarea
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        rows={2}
                        maxLength={300}
                        isDisabled={confirm}
                      />
                    </FormControl>
                    <Box borderWidth="1px" rounded="lg" p={4}>
                      <SimpleGrid columns={2} spacing={3}>
                        {(
                          [
                            [
                              t("Persediaan berkurang", "Inventory reduction"),
                              net,
                            ],
                            [
                              t("Koreksi PPN masukan", "Input VAT reduction"),
                              vat,
                            ],
                            [
                              t("Pengurangan utang", "Payable reduction"),
                              payable,
                            ],
                            [
                              t("Uang muka pemasok", "Supplier advance"),
                              advance,
                            ],
                          ] as [string, number][]
                        ).map(([k, v]) => (
                          <Box key={k}>
                            <Text fontSize="sm">{k}</Text>
                            <Text fontWeight="semibold">{money(v)}</Text>
                          </Box>
                        ))}
                      </SimpleGrid>
                    </Box>
                    {advance > 0 && (
                      <Text fontSize="sm">
                        {t(
                          "Kelebihan retur masuk ke uang muka pembelian. Saldo bank tetap.",
                          "Excess credit is posted to purchase advances. Bank balance stays unchanged.",
                        )}
                      </Text>
                    )}
                    {confirm && (
                      <Alert status="warning">
                        <AlertIcon />
                        {t(
                          "Konfirmasi perubahan stok dan jurnal sebesar ",
                          "Confirm stock and journal changes of ",
                        )}
                        {money(net + vat)}
                      </Alert>
                    )}
                  </>
                )}
                {data.history.length > 0 && (
                  <Text fontWeight="bold">
                    {t("Riwayat retur", "Return history")}
                  </Text>
                )}
                {data.history.map((h) => (
                  <Box borderTopWidth="1px" pt={2} key={h.code} fontSize="sm">
                    <Flex justify="space-between">
                      <Text fontWeight="bold">
                        {h.code} · {h.date.slice(0, 10)}
                      </Text>
                      <Text>{money(Number(h.net) + Number(h.vat))}</Text>
                    </Flex>
                    <Text>
                      {
                        data.items.find((i) => i.id === h.purchase_item_id)
                          ?.product
                      }{" "}
                      × {h.quantity} · {t("Jurnal", "Journal")} #{h.journal_id}{" "}
                      · {t("Pengguna", "User")} #{h.actor_id}
                    </Text>
                    <Text>
                      {t("Utang", "Payable")} {money(Number(h.payable))} ·{" "}
                      {t("Uang muka", "Advance")} {money(Number(h.advance))} ·{" "}
                      {t("PPN", "VAT")} {money(Number(h.vat))}
                    </Text>
                    <Text overflowWrap="anywhere">{h.reason}</Text>
                  </Box>
                ))}
              </>
            )}
          </Stack>
        </ModalBody>
        <ModalFooter gap={3}>
          <Button
            variant="ghost"
            isDisabled={busy}
            onClick={() => (confirm ? setConfirm(false) : close())}
          >
            {confirm ? t("Kembali", "Back") : t("Tutup", "Close")}
          </Button>
          <Button
            colorScheme={confirm ? "red" : "blue"}
            isDisabled={!valid || !reason.trim() || !date}
            isLoading={busy}
            onClick={submit}
          >
            {confirm
              ? t("Bukukan retur", "Post return")
              : t("Tinjau retur", "Review return")}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
