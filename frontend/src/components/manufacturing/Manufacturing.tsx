"use client";
import React, { useEffect, useState, useRef } from "react";
import {
  Alert,
  AlertIcon,
  AlertDialog,
  AlertDialogBody,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogOverlay,
  Badge,
  Box,
  Button,
  Flex,
  FormControl,
  FormLabel,
  Heading,
  HStack,
  Input,
  Select,
  SimpleGrid,
  Spinner,
  Stack,
  Table,
  TableContainer,
  Tbody,
  Td,
  Text,
  Th,
  Thead,
  Tr,
  useColorModeValue,
  useToast,
} from "@chakra-ui/react";
import SimpleLayout from "@/components/layout/SimpleLayout";
import { useTranslation } from "@/hooks/useTranslation";
import api from "@/services/api";
import { useAuth } from "@/contexts/AuthContext";
import { useModulePermissions } from "@/hooks/usePermissions";

type Product = {
  id: number;
  code: string;
  name: string;
  stock: number;
  unit: string;
  reserved_production: number;
  is_assembly: boolean;
  production_kind: string;
  production_value: number;
  cost_price: number;
  purchase_price: number;
};
type Bom = {
  id: number;
  code: string;
  target_product_id: number;
  revision: number;
  total_cost: number;
  items: { component_product_id: number; requirement_quantity: number }[];
};
type Line = {
  product_id: number;
  unit: string;
  required: number;
  consumed: number;
  reserved: number;
  amount: string;
};
type Order = {
  due_date?: string;
  labor_hours: string;
  id: number;
  product_id: number;
  sale_id?: number;
  bom_id: number;
  revision: number;
  target: number;
  started: number;
  completed: number;
  version: number;
  status: string;
  planned: string;
  materials: string;
  labor: string;
  overhead: string;
  received: string;
  lines: Line[];
  events: {
    id: number;
    date: string;
    action: string;
    actor_id:number; reverses_id?:number;
    quantity: number;
    note: string;
    amount: string;
    journal_id?: number;
    purchase_request_id?: number;
  }[];
};
type Overview = {
  coa_ready: boolean;
  coa_issues: Record<string,string>;
  products: Product[];
  boms: Bom[];
  orders: Order[];
  sales: { id: number; code: string; product_id: number; quantity: number }[];
  profit:
    | { product_id: number; quantity: number; revenue: number; cost: number }[]
    | null;
  finance: boolean;
  edit: boolean;
  post: boolean;
};
const url = "/api/v1/manufacturing";
const today = () =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Jakarta" }).format(
    new Date(),
  );
const mo = (id: number) => "MO-" + String(id).padStart(6, "0");
const cost = (o: Order) =>
  Number(o.materials) + Number(o.labor) + Number(o.overhead);
const wip = (o: Order) => cost(o) - Number(o.received);
function units(base: string) {
  const choices: Record<string, string[]> = {
    g: ["kg"],
    ml: ["l"],
    mm: ["m", "cm"],
    cm: ["m"],
  };
  return [base, ...(choices[base.toLowerCase()] || [])];
}
function GridTable({
  columns,
  rows,
  empty,
}: {
  columns: string[];
  rows: React.ReactNode[][];
  empty: string;
}) {
  return (
    <TableContainer borderWidth="1px" rounded="lg">
      <Table size="sm">
        <Thead>
          <Tr>
            {columns.map((c, i) => (
              <Th key={i} py={3}>
                {c}
              </Th>
            ))}
          </Tr>
        </Thead>
        <Tbody>
          {rows.length === 0 ? (
            <Tr>
              <Td py={5} colSpan={columns.length}>
                {empty}
              </Td>
            </Tr>
          ) : (
            rows.map((row, i) => (
              <Tr key={i}>
                {row.map((v, j) => (
                  <Td key={j} py={3}>
                    {v}
                  </Td>
                ))}
              </Tr>
            ))
          )}
        </Tbody>
      </Table>
    </TableContainer>
  );
}
function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <FormControl>
      <FormLabel fontSize="sm">{label}</FormLabel>
      {children}
    </FormControl>
  );
}
export default function Manufacturing() {
  const { language } = useTranslation();
  const { user } = useAuth();
  const { canView } = useModulePermissions("settings");
  const t = (id: string, en: string) => (language === "id" ? id : en);
  const accountLabels: Record<string,string> = {
    raw: t("Bahan baku","Raw materials"), wip: t("Barang dalam proses","Work in progress"),
    finished: t("Hasil produksi","Finished goods"), labor: t("Akrual tenaga kerja","Accrued labor"),
    overhead: t("Akrual overhead","Accrued overhead"), cogs: t("HPP produk jadi","Cost of goods sold")
  };
  const money = (n: number | string) =>
    new Intl.NumberFormat(language === "id" ? "id-ID" : "en-US", {
      style: "currency",
      currency: "IDR",
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }).format(Number(n));
  const panel = useColorModeValue("white", "gray.800");
  const muted = useColorModeValue("gray.600", "gray.300");
  const toast = useToast();
  const [data, setData] = useState<Overview>();
  const [error, setError] = useState("");
  const cancelRef = useRef<HTMLButtonElement>(null);
  const [pending, setPending] = useState<{
    title: string;
    details: string[];
    warning: string;
    confirm: string;
    destructive?: boolean;
    submit: () => void;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState(0);
  const [selected, select] = useState(0);
  const [creating, setCreating] = useState(false);
  const detailsRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const selectedBg = useColorModeValue("blue.50", "whiteAlpha.100");
  const [search, setSearch] = useState("");
  const [bomId, setBomId] = useState("");
  const [sale, setSale] = useState("");
  const [due, setDue] = useState("");
  const [hours, setHours] = useState("");
  const [date, setDate] = useState(today);
  const [qty, setQty] = useState("1");
  const [note, setNote] = useState("");
  const [labor, setLabor] = useState("0");
  const [overhead, setOverhead] = useState("0");
  const [inputs, setInputs] = useState<
    Record<number, { quantity: string; unit: string }>
  >({});
  const key = useRef("");
  const title = t("Manufaktur", "Manufacturing");
  const labels: Record<string, string> = {
    DRAFT: t("Draf", "Draft"),
    RESERVED: t("Bahan direservasi", "Reserved"),
    IN_PROGRESS: t("Dalam proses", "In progress"),
    COMPLETED: t("Selesai", "Completed"),
    CANCELLED: t("Dibatalkan", "Cancelled"),
    create: t("Buat perintah", "Create order"),
    reserve: t("Reservasi bahan", "Reserve materials"),
    issue: t("Keluarkan bahan", "Issue materials"),
    receive: t("Terima hasil", "Receive output"),
    reverse: t("Pembalikan", "Reversal"),
    cancel: t("Batalkan perintah", "Cancel order"),
    request: t("Buat draf permintaan pembelian", "Draft purchase request"),
  };
  const kinds: Record<string, string> = {
    TRADING: t("Barang dagang", "Trading"),
    RAW: t("Bahan baku", "Raw material"),
    COMPONENT: t("Komponen", "Component"),
    PACKAGING: t("Kemasan", "Packaging"),
    CONSUMABLE: t("Bahan penolong", "Consumable"),
    SEMI: t("Setengah jadi", "Intermediate"),
    FINISHED: t("Barang jadi", "Finished goods"),
  };
  const empty = t("Belum ada data", "No records yet");
  const product = t("Produk", "Product"),
    value = t("Nilai", "Value"),
    free = t("Stok bebas", "Available"),
    plan = t("Rencana bahan", "Planned materials"),
    actual = t("Bahan aktual", "Actual materials"),
    stage = t("Tahap", "Stage"),
    laborLabel = t("Tenaga kerja", "Labor"),
    finished = t("Hasil diterima", "Output received");
  function reset(id = 0) {
    select(id);
    setCreating(false);
    setBomId("");
    setQty("1");
    setSale("");
    setNote("");
    setLabor("0");
    setOverhead("0");
    setInputs({});
    setDate(today());
    setDue("");
    setHours("");
    key.current = "";
    setError("");
  }
  async function load() {
    const res = await api.get(url);
    const d: Overview = res.data.data;
    setData({
      ...d,
      orders: d.orders || [],
      sales: d.sales || [],
      products: d.products || [],
      boms: d.boms || [],
    });
  }
  function fail(e: unknown) {
    const msg = (e as { response?: { data?: { error?: string } } })?.response
      ?.data?.error;
    if (msg === "COA_PRODUCTION_INCOMPLETE") {
      setError(t("Akun produksi berubah. Periksa pemetaan sebelum melanjutkan.","Production accounts changed. Check the mapping before continuing."));
      void load().catch(() => undefined);
      return;
    }
    if(msg==="hasil sudah keluar atau dicadangkan"){setError(t("Hasil produksi sudah keluar atau dicadangkan. Periksa mutasi stok sebelum membalik.","Output has been issued or reserved. Review inventory movements before reversing."));return;}
    if (msg?.startsWith("CLOSED_PERIOD:")) {
      const day = msg.slice("CLOSED_PERIOD:".length);
      setError(t(
        `Periode untuk tanggal ${day} sudah ditutup. Pilih tanggal dalam periode terbuka.`,
        `The accounting period for ${day} is closed. Choose a date in an open period.`,
      ));
      return;
    }
    setError(
      msg ||
        t(
          "Periksa koneksi dan hak akses, lalu muat ulang.",
          "Check your connection and permissions, then refresh.",
        ),
    );
  }
  async function refresh() {
    setBusy(true);
    setError("");
    try {
      await load();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void refresh();
  }, []);
  async function save(path: string, body: object) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await api.post(url + path, body);
      if (path.startsWith("/orders")) reset(res.data.data.id);
      toast({
        status: "success",
        title: t("Tersimpan", "Saved"),
        duration: 2200,
      });
      await load();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }
  const products = new Map(data?.products.map((p) => [p.id, p]));
  const name = (id: number) => {
    const p = products.get(id);
    return p ? p.code + " · " + p.name : "#" + id;
  };
  const available = (id: number) => {
    const p = products.get(id);
    return p ? p.stock - p.reserved_production : 0;
  };
  const made = (id: number) =>
    ["SEMI", "FINISHED"].includes(products.get(id)?.production_kind || "");
  const orders = data?.orders || [];
  const current = orders.find((o) => o.id === selected);
  const undone=new Set(current?.events.map(event=>event.reverses_id));
  const lastPosted=current?.events.slice().reverse().find(event=>["issue","receive"].includes(event.action)&&event.journal_id&&!undone.has(event.id));
  useEffect(() => {
    if (creating || current) {
      detailsRef.current?.focus({ preventScroll: true });
      detailsRef.current?.scrollIntoView({ block: "start" });
    }
  }, [creating, current?.id, current?.version]);
  function closePanel() {
    reset();
    triggerRef.current?.focus();
  }
  const nextStep = (order: Order) => {
    if (order.status === "COMPLETED") return t("Lihat hasil", "View output");
    if (!data?.edit || order.status === "CANCELLED")
      return t("Lihat detail", "View details");
    if (order.status === "DRAFT") return labels.reserve;
    if (!data.post) return t("Lihat detail", "View details");
    return order.started > order.completed ? labels.receive : labels.issue;
  };
  const steps = [
    t("Draf", "Draft"),
    labels.reserve,
    labels.issue,
    labels.receive,
    labels.COMPLETED,
  ];
  const activeStep = !current
    ? 0
    : current.status === "COMPLETED"
      ? 4
      : current.status === "DRAFT"
        ? 1
        : current.started > current.completed
          ? 3
          : 2;
  const recipes = data?.boms.filter((b) => made(b.target_product_id)) || [];
  const bom = recipes.find((b) => b.id === Number(bomId));
  const card = { bg: panel, p: 5, rounded: "xl", borderWidth: "1px" } as const;
  const section = (heading: string) => <Heading size="sm">{heading}</Heading>;
  const summary = (pairs: [string, string | number][]) => (
    <SimpleGrid minChildWidth="155px" spacing={3}>
      {pairs.map(([key, v]) => (
        <Box {...card} key={key}>
          <Text color={muted} fontSize="sm" mb={1}>
            {key}
          </Text>
          <Text fontWeight="bold" fontSize="lg">
            {v}
          </Text>
        </Box>
      ))}
    </SimpleGrid>
  );
  const fields = (
    <SimpleGrid columns={{ base: 1, md: 2 }} gap={3}>
      <Field label={t("Tanggal produksi", "Production date")}>
        <Input
          type="date"
          value={date}
          max={today()}
          onChange={(e) => setDate(e.target.value)}
        />
      </Field>
      <Field label={t("Catatan", "Notes")}>
        <Input
          value={note}
          maxLength={300}
          onChange={(e) => setNote(e.target.value)}
        />
      </Field>
    </SimpleGrid>
  );
  const quantity = (label: string, max: number) => (
    <Field label={label}>
      <Input
        type="number"
        min={1}
        max={max}
        value={qty}
        onChange={(e) => {
          setQty(e.target.value);
          setInputs({});
        }}
      />
    </Field>
  );
  const valid = Number.isInteger(Number(qty)) && Number(qty) > 0 && !!date;
  const actualInput = (o: Order, l: Line) =>
    inputs[l.product_id] || {
      quantity: String(
        Number(((l.required * Number(qty)) / o.target).toFixed(6)),
      ),
      unit: l.unit,
    };
  const act = (o: Order, action: string, disabled = false) => {
    const journal = ["issue", "receive"].includes(action);
    if (journal && !data?.post) return null;
    return (
      <Button
        colorScheme={action === "cancel" ? "red" : "blue"}
        variant={journal || action === "reserve" ? "solid" : "outline"}
        isDisabled={busy || !date || disabled || ((journal || action === "reserve") && !data?.coa_ready)}
        onClick={() => {
          const submit = () =>
            void save("/orders/" + o.id + "/" + action, {
              date,
              note,
              version: o.version,
              quantity: journal ? Number(qty) : 0,
              ...(action === "issue"
                ? {
                    labor_hours: hours || "0",
                    labor: labor || "0",
                    overhead: overhead || "0",
                    inputs: o.lines.map((l) => ({
                      product_id: l.product_id,
                      ...actualInput(o, l),
                    })),
                  }
                : {}),
            });
          if (!journal && action !== "cancel") return submit();
          const details = [name(o.product_id)];
          if (journal)
            details.push(
              `${date} · ${qty} ${products.get(o.product_id)?.unit ?? ""}`,
            );
          if (action === "issue") {
            for (const line of o.lines) {
              const input = actualInput(o, line);
              details.push(
                `${name(line.product_id)} · ${input.quantity} ${input.unit}`,
              );
            }
            details.push(
              laborLabel +
                " " +
                money(labor) +
                " · Overhead " +
                money(overhead),
            );
          }
          setPending({
            title: labels[action] + " · " + mo(o.id),
            details,
            warning: journal
              ? t(
                  "Stok dan jurnal akan langsung diperbarui. Perintah yang sudah berjalan tidak dapat dibatalkan.",
                  "Stock and journals will be updated immediately. Orders in progress cannot be cancelled.",
                )
              : t(
                  "Reservasi bahan untuk perintah ini akan dilepas.",
                  "Material reservations for this order will be released.",
                ),
            confirm: labels[action],
            destructive: action === "cancel",
            submit,
          });
        }}
      >
        {labels[action]}
      </Button>
    );
  };
  return (
    <SimpleLayout title={title}>
      <Stack spacing={5} pb={8}>
        <Flex align="center" gap={3} wrap="wrap">
          <Box flex={1}>
            <Heading size="lg">{title}</Heading>
            <Text mt={1} color={muted}>
              {t(
                "Pantau pemakaian bahan, biaya produksi, dan penerimaan hasil.",
                "Track material use, production costs and finished output.",
              )}
            </Text>
          </Box>
          {canView && user?.company_type === "MANUFACTURING" && (
            <Button as="a" href="/settings/manufacturing-accounts" variant="outline" colorScheme={data?.coa_ready ? "green" : "orange"}>
              {t("COA Manufaktur", "Manufacturing accounts")}
            </Button>
          )}
          <Button as="a" href="/products" variant="outline">
            {product}
          </Button>
          <Button as="a" href="/boms" variant="outline">
            Master BOM
          </Button>
          <Button variant="ghost" isLoading={busy} onClick={refresh}>
            {t("Muat ulang", "Refresh")}
          </Button>
        </Flex>
        {error && (
          <Alert status="error">
            <AlertIcon />
            {error}
          </Alert>
        )}
        {!data && busy && <Spinner />}
        {data && (
          <>
            {!data.coa_ready && (
              <Alert status="warning" rounded="lg">
                <AlertIcon />
                <Box>
                  <Text fontWeight="semibold">{t("Akun produksi perlu diperiksa", "Production accounts need attention")}</Text>
                  <Text>{Object.keys(data.coa_issues || {}).map(k => accountLabels[k] || k).join(", ")}</Text>
                  <Text fontSize="sm">{t("Lengkapi COA Manufaktur atau hubungi admin sebelum membuat perintah dan membukukan produksi.", "Complete the manufacturing accounts or contact your admin before creating orders and posting production.")}</Text>
                </Box>
              </Alert>
            )}
            {summary([
              [
                t("Produksi berjalan", "In progress"),
                orders.filter((o) => o.status === "IN_PROGRESS").length,
              ],
              [
                t("Perintah dengan reservasi", "Reserved orders"),
                orders.filter((o) => o.status === "RESERVED").length,
              ],
              [
                t("Barang dalam proses", "Work in progress"),
                money(orders.reduce((n, o) => n + wip(o), 0)),
              ],
              [
                t("Nilai stok hasil produksi", "Output stock value"),
                money(
                  data.products.reduce(
                    (n, p) => n + Number(p.production_value || 0),
                    0,
                  ),
                ),
              ],
            ])}
            <Flex gap={2} wrap="wrap">
              {[
                t("Perintah produksi", "Production orders"),
                t("Bahan & produk", "Materials & products"),
                t("Biaya & margin", "Costs & margins"),
              ].map((label, i) => (
                <Button
                  key={i}
                  colorScheme="blue"
                  variant={tab === i ? "solid" : "ghost"}
                  onClick={() => setTab(i)}
                >
                  {label}
                </Button>
              ))}
            </Flex>
            {tab === 1 && (
              <Stack {...card} spacing={4}>
                {section(
                  t("Klasifikasi persediaan", "Inventory classification"),
                )}
                <Text color={muted}>
                  {t(
                    "Gunakan satuan stok terkecil, misalnya gram. Buat SKU rakitan baru dengan stok nol untuk barang jadi atau setengah jadi, lalu buat BOM per unit. Rakitan tanpa klasifikasi tetap dirakit saat dijual.",
                    "Use the smallest stock unit, such as grams. Create a new assembly SKU with zero stock for finished or intermediate goods, then define a per-unit BOM. Unclassified kits are assembled at sale.",
                  )}
                </Text>
                <Input
                  placeholder={t("Cari SKU atau nama", "Search SKU or name")}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                <GridTable
                  empty={empty}
                  columns={[
                    product,
                    t("Klasifikasi", "Class"),
                    t("Stok", "Stock"),
                    t("Direservasi", "Reserved"),
                    free,
                    t("Biaya/unit", "Cost/unit"),
                    value,
                  ]}
                  rows={data.products
                    .filter((p) =>
                      name(p.id).toLowerCase().includes(search.toLowerCase()),
                    )
                    .map((p) => [
                      name(p.id),
                      <Select
                        key={p.id}
                        size="sm"
                        minW="185px"
                        isDisabled={
                          busy ||
                          !data.edit ||
                          made(p.id) ||
                          p.reserved_production > 0
                        }
                        value={p.production_kind || ""}
                        onChange={(e) => {
                          const kind = e.target.value;
                          const submit = () =>
                            void save("/products/" + p.id, { kind });
                          if (!p.is_assembly) return submit();
                          setPending({
                            title: t(
                              "Aktifkan stok produksi",
                              "Enable production stock",
                            ),
                            details: [name(p.id), kinds[kind]],
                            warning: t(
                              "Klasifikasi ini permanen untuk SKU tersebut.",
                              "This classification is permanent for this SKU.",
                            ),
                            confirm: t("Aktifkan", "Enable"),
                            submit,
                          });
                        }}
                      >
                        <option value="" disabled>
                          {p.is_assembly
                            ? t("Rakitan langsung", "Kit")
                            : t("Pilih jenis", "Choose class")}
                        </option>
                        {Object.keys(kinds)
                          .filter(
                            (k) =>
                              ["SEMI", "FINISHED"].includes(k) ===
                              p.is_assembly,
                          )
                          .map((k) => (
                            <option key={k} value={k}>
                              {kinds[k]}
                            </option>
                          ))}
                      </Select>,
                      p.stock + " " + p.unit,
                      p.reserved_production,
                      available(p.id),
                      money(p.cost_price || p.purchase_price),
                      p.is_assembly && !made(p.id)
                        ? "—"
                        : money(
                            made(p.id)
                              ? p.production_value
                              : p.stock * (p.cost_price || p.purchase_price),
                          ),
                    ])}
                />
              </Stack>
            )}
            {tab === 0 && (
              <Stack spacing={4}>
                <Flex wrap="wrap" gap={3} align="center">
                  <Box flex={1}>
                    {section(t("Daftar produksi", "Production orders"))}
                  </Box>
                  {data.edit && (
                    <Button
                      colorScheme="blue"
                      isDisabled={busy || creating || !data.coa_ready}
                      aria-expanded={creating}
                      onClick={(e) => {
                        triggerRef.current = e.currentTarget;
                        reset();
                        setCreating(true);
                      }}
                    >
                      {t("Perintah baru", "New order")}
                    </Button>
                  )}
                </Flex>
                <Stack
                  spacing={0}
                  borderWidth="1px"
                  bg={panel}
                  rounded="xl"
                  divider={<Box borderBottomWidth="1px" />}
                >
                  {!orders.length && (
                    <Text p={5} color={muted}>
                      {t(
                        "Belum ada perintah produksi.",
                        "No production orders yet.",
                      )}
                    </Text>
                  )}
                  {orders.map((o) => (
                    <Flex
                      key={o.id}
                      align="center"
                      gap={3}
                      wrap="wrap"
                      p={4}
                      rounded="xl"
                      bg={o.id === selected ? selectedBg : undefined}
                    >
                      <Box flex="1 1 210px" minW={0}>
                        <Text fontSize="sm" color={muted}>
                          {mo(o.id)}
                          {o.due_date &&
                            " · " +
                              t("Tenggat ", "Due ") +
                              o.due_date.slice(0, 10)}
                        </Text>
                        <Text fontWeight="semibold" overflowWrap="anywhere">
                          {name(o.product_id)}
                        </Text>
                      </Box>
                      <Box flex="0 1 155px">
                        <Badge
                          colorScheme={
                            o.status === "COMPLETED"
                              ? "green"
                              : o.status === "IN_PROGRESS"
                                ? "blue"
                                : "gray"
                          }
                        >
                          {labels[o.status]}
                        </Badge>
                        <Text fontSize="sm">
                          {t("Diterima", "Received")} {o.completed} / {o.target}
                        </Text>
                        {wip(o) !== 0 && (
                          <Text fontSize="xs">WIP {money(wip(o))}</Text>
                        )}
                      </Box>
                      <Button
                        size="sm"
                        variant="outline"
                        colorScheme="blue"
                        isDisabled={busy}
                        aria-expanded={o.id === selected}
                        onClick={(e) => {
                          triggerRef.current = e.currentTarget;
                          if (o.id === selected) closePanel();
                          else reset(o.id);
                        }}
                      >
                        {o.id === selected ? t("Tutup", "Close") : nextStep(o)}
                      </Button>
                    </Flex>
                  ))}
                </Stack>
                {creating && data.edit && (
                  <Stack
                    {...card}
                    spacing={4}
                    ref={detailsRef}
                    tabIndex={-1}
                    scrollMarginTop="90px"
                  >
                    <Flex justify="space-between" align="center">
                      {section(
                        t("Buat perintah produksi", "Create production order"),
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        isDisabled={busy}
                        onClick={closePanel}
                      >
                        {t("Batal", "Cancel")}
                      </Button>
                    </Flex>
                    {!recipes.length ? (
                      <Alert status="info">
                        <AlertIcon />
                        {t(
                          "Klasifikasikan SKU rakitan di Bahan & produk, lalu lengkapi Master BOM.",
                          "Classify an assembly in Materials & products, then set up its BOM.",
                        )}
                      </Alert>
                    ) : (
                      <>
                        <SimpleGrid columns={{ base: 1, lg: 3 }} spacing={3}>
                          <Field
                            label={t(
                              "Produk hasil dan daftar bahan (BOM)",
                              "Output and bill of materials (BOM)",
                            )}
                          >
                            <Select
                              placeholder={t(
                                "Pilih produk hasil",
                                "Choose output",
                              )}
                              value={bomId}
                              onChange={(e) => {
                                setBomId(e.target.value);
                                setSale("");
                              }}
                            >
                              {recipes.map((b) => (
                                <option key={b.id} value={b.id}>
                                  {b.code} · v{b.revision} ·{" "}
                                  {name(b.target_product_id)}
                                </option>
                              ))}
                            </Select>
                          </Field>
                          <Field
                            label={t(
                              "Pesanan terkonfirmasi (opsional)",
                              "Confirmed order (optional)",
                            )}
                          >
                            <Select
                              value={sale}
                              onChange={(e) => setSale(e.target.value)}
                            >
                              <option value="">
                                {t("Untuk stok", "For stock")}
                              </option>
                              {data.sales
                                .filter(
                                  (s) =>
                                    s.product_id === bom?.target_product_id,
                                )
                                .map((s) => (
                                  <option key={s.id} value={s.id}>
                                    {s.code} · {s.quantity}
                                  </option>
                                ))}
                            </Select>
                          </Field>
                          {quantity(
                            t("Target produksi", "Production target"),
                            1000000,
                          )}
                        </SimpleGrid>
                        {fields}
                        <Field
                          label={t("Tenggat (opsional)", "Due date (optional)")}
                        >
                          <Input
                            type="date"
                            value={due}
                            min={date}
                            onChange={(e) => setDue(e.target.value)}
                          />
                        </Field>
                        {bom && (
                          <>
                            <GridTable
                              columns={[
                                product,
                                t("Kebutuhan", "Required"),
                                free,
                                t("Kurang", "Shortage"),
                              ]}
                              empty={empty}
                              rows={bom.items.map((l) => {
                                const id = l.component_product_id;
                                const n = Number(
                                  (
                                    l.requirement_quantity * Number(qty)
                                  ).toFixed(4),
                                );
                                return [
                                  name(id),
                                  n + " " + products.get(id)?.unit,
                                  available(id),
                                  Math.max(0, n - available(id)),
                                ];
                              })}
                            />
                            <Text fontWeight="bold">
                              {plan} · {money(bom.total_cost * Number(qty))}
                            </Text>
                          </>
                        )}
                        <Button
                          alignSelf="start"
                          colorScheme="blue"
                          isDisabled={busy || !bom || !valid || !data.coa_ready}
                          onClick={() => {
                            key.current ||= crypto.randomUUID();
                            void save("/orders", {
                              date,
                              note,
                              due_date: due,
                              bom_id: Number(bomId),
                              sale_id: sale ? Number(sale) : null,
                              quantity: Number(qty),
                              request_key: key.current,
                            });
                          }}
                        >
                          {labels.create}
                        </Button>
                      </>
                    )}
                  </Stack>
                )}
                {current && (
                  <Stack
                    {...card}
                    spacing={4}
                    ref={detailsRef}
                    tabIndex={-1}
                    scrollMarginTop="90px"
                  >
                    <Flex justify="space-between" align="center" gap={2}>
                      <Heading size="md">
                        {mo(current.id)} · {name(current.product_id)}
                      </Heading>
                      <Button
                        variant="ghost"
                        size="sm"
                        isDisabled={busy}
                        onClick={closePanel}
                      >
                        {t("Tutup", "Close")}
                      </Button>
                    </Flex>
                    {current.status !== "CANCELLED" && (
                      <Flex as="ol" listStyleType="none" gap={2} wrap="wrap">
                        {steps.map((step, i) => (
                          <Box
                            as="li"
                            key={step}
                            aria-current={i === activeStep ? "step" : undefined}
                            flex="1 1 100px"
                            borderTopWidth="3px"
                            borderColor={
                              i < activeStep || activeStep === 4
                                ? "green.400"
                                : i === activeStep
                                  ? "blue.400"
                                  : "gray.400"
                            }
                            pt={2}
                            fontWeight={i === activeStep ? "bold" : "normal"}
                            fontSize="sm"
                          >
                            {i + 1}. {step}
                          </Box>
                        ))}
                      </Flex>
                    )}
                    <Text color={muted}>
                      BOM #{current.bom_id} · v{current.revision}{" "}
                      {current.sale_id ? " · SO #" + current.sale_id : ""} ·{" "}
                      {labels[current.status]} · {t("Mulai", "Started")}{" "}
                      {current.started}/{current.target} · {finished}{" "}
                      {current.completed}
                    </Text>
                    <GridTable
                      columns={[
                        product,
                        t("Kebutuhan", "Required"),
                        free,
                        t("Reservasi", "Reserved"),
                        t("Dipakai", "Used"),
                        value,
                      ]}
                      empty={empty}
                      rows={current.lines.map((l) => [
                        name(l.product_id),
                        l.required + " " + l.unit,
                        available(l.product_id),
                        l.reserved,
                        l.consumed,
                        money(l.amount),
                      ])}
                    />
                    {summary([
                      [plan, money(current.planned)],
                      [actual, money(current.materials)],
                      ["WIP", money(wip(current))],
                      [finished, money(current.received)],
                      ...(current.completed > 0
                        ? [
                            [
                              t("Biaya/unit", "Cost/unit"),
                              money(
                                Number(current.received) / current.completed,
                              ),
                            ] as [string, string],
                          ]
                        : []),
                    ])}
                    {data.edit &&
                      !["CANCELLED", "COMPLETED"].includes(current.status) && (
                        <>
                          <Text fontWeight="semibold">
                            {t("Langkah berikutnya", "Next step")} ·{" "}
                            {nextStep(current)}
                          </Text>
                          {fields}
                          {current.status === "DRAFT" && (
                            <Flex gap={3} wrap="wrap">
                              {act(current, "reserve")}
                              {!current.events.some(
                                (e) => e.purchase_request_id,
                              ) &&
                                current.lines.some(
                                  (l) =>
                                    !made(l.product_id) &&
                                    l.required > available(l.product_id),
                                ) &&
                                act(current, "request")}
                            </Flex>
                          )}
                          {current.lines.some(
                            (l) =>
                              made(l.product_id) &&
                              l.required > available(l.product_id),
                          ) &&
                            current.status === "DRAFT" && (
                              <Text>
                                {t(
                                  "Produksi komponen rakitan yang kurang lebih dahulu.",
                                  "Produce missing assemblies first.",
                                )}
                              </Text>
                            )}
                          {current.status !== "DRAFT" &&
                            (data.post ? (
                              <Stack spacing={4}>
                                {quantity(
                                  t(
                                    "Jumlah unit untuk satu tindakan di bawah",
                                    "Units for one action below",
                                  ),
                                  Math.max(
                                    current.target - current.started,
                                    current.started - current.completed,
                                  ),
                                )}
                                {current.started > current.completed && (
                                  <Box borderWidth="1px" p={3} rounded="md">
                                    <Text mb={2}>
                                      {t("Siap diterima", "Ready to receive")} ·{" "}
                                      {current.started - current.completed}
                                    </Text>
                                    {act(
                                      current,
                                      "receive",
                                      !valid ||
                                        Number(qty) >
                                          current.started - current.completed,
                                    )}
                                  </Box>
                                )}
                                {current.started < current.target && (
                                  <Stack
                                    spacing={3}
                                    borderWidth="1px"
                                    p={3}
                                    rounded="md"
                                  >
                                    {section(
                                      t(
                                        "Pemakaian aktual untuk unit baru",
                                        "Actual inputs for new units",
                                      ),
                                    )}
                                    <Text color={muted}>
                                      {t(
                                        "Sisa yang dapat dimulai",
                                        "Remaining to start",
                                      )}{" "}
                                      · {current.target - current.started}
                                    </Text>
                                    {current.lines.map((l) => {
                                      const v = actualInput(current, l);
                                      return (
                                        <Field
                                          key={l.product_id}
                                          label={name(l.product_id)}
                                        >
                                          <HStack>
                                            <Input
                                              type="number"
                                              step="any"
                                              min="0"
                                              value={v.quantity}
                                              onChange={(e) =>
                                                setInputs({
                                                  ...inputs,
                                                  [l.product_id]: {
                                                    ...v,
                                                    quantity: e.target.value,
                                                  },
                                                })
                                              }
                                            />
                                            <Select
                                              maxW="120px"
                                              value={v.unit}
                                              onChange={(e) =>
                                                setInputs({
                                                  ...inputs,
                                                  [l.product_id]: {
                                                    quantity: "",
                                                    unit: e.target.value,
                                                  },
                                                })
                                              }
                                            >
                                              {units(l.unit).map((u) => (
                                                <option key={u}>{u}</option>
                                              ))}
                                            </Select>
                                          </HStack>
                                        </Field>
                                      );
                                    })}
                                    <SimpleGrid
                                      columns={{ base: 1, md: 2 }}
                                      gap={3}
                                    >
                                      <Field
                                        label={t("Jam kerja", "Labor hours")}
                                      >
                                        <Input
                                          type="number"
                                          min="0"
                                          step="0.01"
                                          value={hours}
                                          onChange={(e) =>
                                            setHours(e.target.value)
                                          }
                                        />
                                      </Field>
                                      <Field label={laborLabel + " (Rp)"}>
                                        <Input
                                          type="number"
                                          min="0"
                                          value={labor}
                                          onChange={(e) =>
                                            setLabor(e.target.value)
                                          }
                                        />
                                      </Field>
                                      <Field label="Overhead (Rp)">
                                        <Input
                                          type="number"
                                          min="0"
                                          value={overhead}
                                          onChange={(e) =>
                                            setOverhead(e.target.value)
                                          }
                                        />
                                      </Field>
                                    </SimpleGrid>
                                    <Box>
                                      {act(
                                        current,
                                        "issue",
                                        !valid ||
                                          Number(qty) >
                                            current.target - current.started ||
                                          current.lines.some(
                                            (l) =>
                                              !(
                                                Number(
                                                  actualInput(current, l)
                                                    .quantity,
                                                ) > 0
                                              ),
                                          ),
                                      )}
                                    </Box>
                                  </Stack>
                                )}
                              </Stack>
                            ) : (
                              <Text>
                                {t(
                                  "Minta manajer keuangan dengan izin persetujuan jurnal untuk mencatat pengeluaran atau penerimaan.",
                                  "Ask a finance manager with journal approval permission to post material issues or receipts.",
                                )}
                              </Text>
                            ))}
                          {current.started === 0 && (
                            <Box>{act(current, "cancel")}</Box>
                          )}
                        </>
                      )}
                    {data.post && lastPosted && ["IN_PROGRESS","COMPLETED"].includes(current.status) && (
                      <Stack borderWidth="1px" p={4} rounded="lg" spacing={3}>
                        {section(t("Koreksi produksi","Production correction"))}
                        <Text fontSize="sm">{t("Transaksi terakhir","Latest posting")} · {labels[lastPosted.action]} · {lastPosted.quantity} {products.get(current.product_id)?.unit} · {money(lastPosted.amount)} · #{lastPosted.journal_id}</Text>
                        <Text fontSize="sm" color={muted}>{lastPosted.action==="receive"?t("Pembalikan mengembalikan barang jadi ke proses. Untuk mengubah biaya, balik penerimaan lalu pengeluaran bahan.","Reversing a receipt restores work in progress. To change costs, reverse receipts before material issues."):t("Bahan kembali ke stok dan reservasi dipulihkan. Anda dapat mencatat ulang pemakaian dan biaya.","Materials return to stock and reservations are restored. You can enter corrected usage and costs.")}</Text>
                        {current.status==="COMPLETED"&&fields}
                        <Text fontSize="sm">{t("Isi alasan koreksi di kolom Catatan dan periksa tanggal produksi.","Enter the correction reason in Notes and verify the production date.")}</Text>
                        <Box><Button colorScheme="red" variant="outline" isDisabled={busy||!date||!note.trim()} onClick={()=>setPending({
                        title:t("Balik transaksi terakhir?","Reverse latest posting?"),
                        details:[mo(current.id)+" · "+name(current.product_id),labels[lastPosted.action]+" · "+money(lastPosted.amount)+" · #"+lastPosted.journal_id,date+" · "+note],
                        warning:t("Sistem akan membuat mutasi stok dan jurnal pembalik. Riwayat asal tetap tersimpan.","This creates an offsetting movement and journal. The original history is retained."),
                        confirm:t("Konfirmasi pembalikan","Confirm reversal"),destructive:true,
                        submit:()=>void save("/orders/"+current.id+"/reverse",{version:current.version,date,note})
                        })}>{lastPosted.action==="receive"?t("Balik penerimaan","Reverse receipt"):t("Balik pengeluaran bahan","Reverse issue")}</Button></Box>
                      </Stack>)}
                    {section(t("Riwayat perintah", "Order history"))}
                    <GridTable
                      columns={[
                        t("Tanggal", "Date"),
                        stage,
                        t("Unit", "Units"),
                        value,
                        t("Referensi", "Reference"),
                        t("Catatan", "Notes"),
                      ]}
                      empty={empty}
                      rows={current.events.map((e) => [
                        e.date.slice(0, 10),
                        labels[e.action]+(e.reverses_id?" → #"+current.events.find(x=>x.id===e.reverses_id)?.journal_id:""),
                        e.quantity || "—",
                        money(e.amount),
                        e.journal_id
                          ? t("Jurnal #", "Journal #") + e.journal_id
                          : e.purchase_request_id
                            ? "PR-" + mo(current.id)
                            : "—",
                        [e.note,t("Pengguna","User")+" #"+e.actor_id].filter(Boolean).join(" · "),
                      ])}
                    />
                  </Stack>
                )}
              </Stack>
            )}
            {tab === 2 && (
              <Stack {...card} spacing={4}>
                {section(
                  t("Biaya produksi per perintah", "Production costs by order"),
                )}
                <GridTable
                  columns={[
                    "MO",
                    product,
                    plan,
                    actual,
                    t("Selisih bahan", "Material variance"),
                    t("Jam kerja", "Labor hours"),
                    laborLabel,
                    "Overhead",
                    "WIP",
                    finished,
                    t("Biaya/unit", "Cost/unit"),
                  ]}
                  empty={empty}
                  rows={orders
                    .filter((o) => o.started > 0)
                    .map((o) => [
                      mo(o.id),
                      name(o.product_id),
                      money(o.planned),
                      money(o.materials),
                      money(
                        Number(o.materials) -
                          (Number(o.planned) * o.started) / o.target,
                      ),
                      Number(o.labor_hours),
                      money(o.labor),
                      money(o.overhead),
                      money(wip(o)),
                      money(o.received),
                      o.completed
                        ? money(Number(o.received) / o.completed)
                        : "—",
                    ])}
                />
                <Text fontSize="sm" color={muted}>
                  {t(
                    "Selisih bahan membandingkan pemakaian aktual dengan rencana untuk jumlah yang telah dimulai.",
                    "Variance compares actual materials with the plan for units started.",
                  )}
                </Text>
                {data.finance && (
                  <>
                    {section(t("Margin kotor per SKU", "Gross margin by SKU"))}
                    <Text color={muted}>
                      {t(
                        "Seluruh invoice terposting setelah diskon dan retur, tanpa pajak dan ongkir.",
                        "All posted invoices after discounts and returns, excluding tax and freight.",
                      )}
                    </Text>
                    <GridTable
                      columns={[
                        product,
                        t("Terjual", "Sold"),
                        t("Penjualan neto", "Net sales"),
                        t("HPP", "COGS"),
                        t("Laba kotor", "Gross profit"),
                        "Margin",
                      ]}
                      empty={empty}
                      rows={(data.profit || []).map((v) => [
                        name(v.product_id),
                        v.quantity,
                        money(v.revenue),
                        money(v.cost),
                        money(v.revenue - v.cost),
                        v.revenue
                          ? (((v.revenue - v.cost) / v.revenue) * 100).toFixed(
                              1,
                            ) + "%"
                          : "—",
                      ])}
                    />
                  </>
                )}
              </Stack>
            )}
          </>
        )}
      </Stack>
      <AlertDialog
        isOpen={!!pending}
        leastDestructiveRef={cancelRef}
        onClose={() => setPending(null)}
        isCentered
        scrollBehavior="inside"
      >
        <AlertDialogOverlay>
          <AlertDialogContent mx={4} bg={panel}>
            <AlertDialogHeader>{pending?.title}</AlertDialogHeader>
            <AlertDialogBody>
              <Stack spacing={3}>
                {pending?.details.map((detail, i) => (
                  <Text key={i} fontWeight={i === 0 ? "semibold" : "normal"}>
                    {detail}
                  </Text>
                ))}
                <Alert status="warning" rounded="md" fontSize="sm">
                  <AlertIcon />
                  {pending?.warning}
                </Alert>
              </Stack>
            </AlertDialogBody>
            <AlertDialogFooter gap={3}>
              <Button ref={cancelRef} onClick={() => setPending(null)}>
                {t("Kembali", "Back")}
              </Button>
              <Button
                colorScheme={pending?.destructive ? "red" : "blue"}
                isDisabled={busy}
                onClick={() => {
                  setPending(null);
                  pending?.submit();
                }}
              >
                {pending?.confirm}
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialogOverlay>
      </AlertDialog>
    </SimpleLayout>
  );
}
