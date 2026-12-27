"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  AlertIcon,
  Badge,
  Box,
  Button,
  Flex,
  FormControl,
  FormErrorMessage,
  FormLabel,
  Heading,
  Select,
  SimpleGrid,
  Spinner,
  Stack,
  Text,
  useColorModeValue,
  useToast,
} from "@chakra-ui/react";
import { useAuth } from "@/contexts/AuthContext";
import { useModulePermissions } from "@/hooks/usePermissions";
import { useTranslation } from "@/hooks/useTranslation";
import SimpleLayout from "@/components/layout/SimpleLayout";
import ProtectedModule from "@/components/common/ProtectedModule";
import api from "@/services/api";

const url = "/api/v1/settings/manufacturing-accounts";
const fields = [
  ["raw", "Bahan baku", "Raw materials"],
  ["wip", "Barang dalam proses", "Work in progress"],
  ["finished", "Hasil produksi", "Finished goods"],
  ["labor", "Akrual tenaga kerja", "Accrued labor"],
  ["overhead", "Akrual overhead", "Accrued overhead"],
  ["cogs", "HPP produk jadi", "Cost of goods sold"],
] as const;
type Role = (typeof fields)[number][0];
type IDs = Record<Role, number>;
type Chart = {
  ids: IDs;
  ready: boolean;
  options: Partial<Record<Role, { id: number; code: string; name: string }[]>>;
  issues: Partial<Record<Role, string>>;
};

function AccountMapping() {
  const { user } = useAuth();
  const { canEdit } = useModulePermissions("settings");
  const editable =
    canEdit &&
    ["admin", "finance", "finance_manager"].includes(user?.role || "");
  const { language } = useTranslation();
  const t = (id: string, en: string) => (language === "id" ? id : en);
  const title = t("COA Manufaktur", "Manufacturing accounts");
  const muted = useColorModeValue("gray.600", "gray.300");
  const bg = useColorModeValue("white", "gray.800");
  const [chart, setChart] = useState<Chart>();
  const [draft, setDraft] = useState<IDs>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const toast = useToast();
  const messages: Record<string, string> = {
    COA_BALANCE: t(
      "Akun lama atau akun tujuan masih memiliki saldo. Rekonsiliasi saldo sebelum mengganti akun.",
      "The current or new account has a balance. Reconcile it before changing the mapping.",
    ),
    COA_INVALID: t(
      "Periksa jenis, status, saldo akun lama, dan penggunaan ganda.",
      "Check account types, status, legacy balances and duplicate assignments.",
    ),
    COA_COMPANY: t(
      "Pengaturan ini khusus untuk perusahaan manufaktur.",
      "Only manufacturing companies can use this setup.",
    ),
    COA_STALE: t(
      "Pemetaan telah berubah. Muat ulang sebelum melanjutkan.",
      "The mapping changed. Refresh before continuing.",
    ),
    COA_FAILED: t(
      "Pemetaan tidak dapat diproses. Periksa akses dan muat ulang.",
      "Cannot process the mapping. Check access and refresh.",
    ),
  };
  const apply = useCallback((data: Chart) => {
    setChart(data);
    setDraft(data.ids);
    setError("");
  }, []);
  const load = useCallback(async () => {
    setBusy(true);
    try {
      apply((await api.get(url)).data.data);
    } catch (e) {
      setError(
        (e as { response?: { data?: { error?: string } } }).response?.data
          ?.error || "COA_FAILED",
      );
    } finally {
      setBusy(false);
    }
  }, [apply]);
  useEffect(() => {
    void load();
  }, [load]);
  async function save() {
    if (busy || !draft || !chart) return;
    setBusy(true);
    try {
      apply(
        (await api.put(url, { ids: draft, previous: chart.ids })).data.data,
      );
      toast({
        status: "success",
        title: t("Pemetaan tersimpan", "Mapping saved"),
      });
    } catch (e) {
      setError(
        (e as { response?: { data?: { error?: string } } }).response?.data
          ?.error || "COA_FAILED",
      );
    } finally {
      setBusy(false);
    }
  }
  const changed = fields.some(([k]) => draft?.[k] !== chart?.ids[k]);
  function issue(k: Role) {
    if (!draft || !chart) return "";
    if (!draft[k] || !chart.options?.[k]?.some((a) => a.id === draft[k]))
      return t(
        "Pilih akun detail aktif yang sesuai.",
        "Choose a valid active detail account.",
      );
    if (Object.values(draft).filter((id) => id === draft[k]).length > 1)
      return t(
        "Gunakan akun berbeda untuk setiap fungsi.",
        "Use a separate account for each role.",
      );
    if (draft[k] === chart.ids[k] && chart.issues[k] === "legacy")
      return t(
        "Saldo akun lama perlu direkonsiliasi.",
        "Reconcile the legacy balance.",
      );
    return "";
  }
  const valid = fields.every(([k]) => !issue(k));
  return (
    <SimpleLayout title={title}>
      <Stack spacing={5} maxW="1100px" mx="auto" pb={8}>
        <Flex wrap="wrap" align="center" gap={3}>
          <Box flex={1}>
            <Heading size="lg">{title}</Heading>
            <Text mt={1} color={muted}>
              {t(
                "Atur akun yang dipakai untuk jurnal pembelian, produksi, dan penjualan.",
                "Select the accounts for purchasing, production and sales journals.",
              )}
            </Text>
          </Box>
          <Button as="a" variant="outline" href="/accounts">
            {t("Daftar akun", "Chart of accounts")}
          </Button>
          <Button as="a" href="/manufacturing" variant="outline">
            {t("Produksi", "Production")}
          </Button>
        </Flex>
        {error && (
          <Alert status="error" rounded="lg">
            <AlertIcon />
            {messages[error] || messages.COA_FAILED}
          </Alert>
        )}
        {!chart && busy && <Spinner />}
        {chart && draft && (
          <>
            <Alert
              rounded="lg"
              status={changed ? "info" : chart.ready ? "success" : "warning"}
            >
              <AlertIcon />
              {changed
                ? t(
                    "Perubahan belum disimpan. Jurnal sebelumnya tetap menggunakan akun asal.",
                    "Unsaved changes. Existing journals keep their original accounts.",
                  )
                : chart.ready
                  ? t(
                      "Keenam akun siap digunakan untuk produksi.",
                      "All six accounts are ready for production.",
                    )
                  : t(
                      "Lengkapi pemetaan sebelum membuat perintah produksi.",
                      "Complete the mapping before creating a production order.",
                    )}
            </Alert>
            {[
              [
                0,
                3,
                t("Persediaan", "Inventory"),
                t(
                  "Pilih akun detail persediaan di kelompok 1103.",
                  "Select detail accounts under inventory group 1103.",
                ),
              ],
              [
                3,
                6,
                t("Biaya dan akrual", "Costs and accruals"),
                t(
                  "Gunakan kelompok 2103 atau 218 untuk akrual dan kategori HPP untuk biaya penjualan.",
                  "Use 2103 or 218 for accruals and the cost of goods sold category for COGS.",
                ),
              ],
            ].map(([from, to, label, help]) => (
              <Box key={label} bg={bg} rounded="xl" borderWidth="1px" p={5}>
                <Heading size="md">{label}</Heading>
                <Text color={muted} fontSize="sm" mt={1} mb={4}>
                  {help}
                </Text>
                <SimpleGrid columns={{ base: 1, lg: 3 }} gap={5}>
                  {fields.slice(Number(from), Number(to)).map(([k, id, en]) => {
                    const current = chart.options?.[k]?.find(
                      (a) => a.id === draft[k],
                    );
                    return (
                      <FormControl key={k} isInvalid={!!issue(k)}>
                        <FormLabel fontWeight="semibold">{t(id, en)}</FormLabel>
                        <Select
                          value={current?.id || ""}
                          isDisabled={!editable || busy}
                          placeholder={t("Pilih akun", "Select account")}
                          onChange={(e) => {
                            setDraft({ ...draft, [k]: Number(e.target.value) });
                            setError("");
                          }}
                        >
                          {chart.options?.[k]?.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.code} · {a.name}
                            </option>
                          ))}
                        </Select>
                        {current && (
                          <Text color={muted} fontSize="xs" mt={2}>
                            <Badge mr={2} colorScheme="blue">
                              {current.code}
                            </Badge>
                            {current.name}
                          </Text>
                        )}
                        <FormErrorMessage>{issue(k)}</FormErrorMessage>
                      </FormControl>
                    );
                  })}
                </SimpleGrid>
              </Box>
            ))}
            <Text color={muted} fontSize="sm">
              {editable
                ? t(
                    "Penggantian hanya dapat disimpan jika saldo akun asal dan tujuan nol. Perubahan dicatat di riwayat pengaturan.",
                    "Changes require zero balances in both accounts and are recorded in settings history.",
                  )
                : t(
                    "Anda memiliki akses baca. Hubungi admin untuk mengubah pemetaan.",
                    "Read-only access. Contact an administrator to change the mapping.",
                  )}
            </Text>
          </>
        )}
        <Flex justify="end" gap={3}>
          <Button variant="outline" isDisabled={busy} onClick={load}>
            {t("Muat ulang", "Refresh")}
          </Button>
          {editable && (
            <Button
              colorScheme="blue"
              isDisabled={!changed || !valid || busy}
              isLoading={busy && changed}
              onClick={save}
            >
              {t("Simpan pemetaan", "Save mapping")}
            </Button>
          )}
        </Flex>
      </Stack>
    </SimpleLayout>
  );
}
export default function Page() {
  return (
    <ProtectedModule module="settings">
      <AccountMapping />
    </ProtectedModule>
  );
}
