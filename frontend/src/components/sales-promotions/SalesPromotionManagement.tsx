"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  AlertDescription,
  AlertIcon,
  AlertTitle,
  AlertDialog,
  AlertDialogBody,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogOverlay,
  Badge,
  Box,
  Button,
  Checkbox,
  Divider,
  Flex,
  FormControl,
  FormHelperText,
  FormLabel,
  Heading,
  HStack,
  IconButton,
  Input,
  InputGroup,
  InputLeftElement,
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
  Switch,
  Table,
  TableContainer,
  Tbody,
  Td,
  Text,
  Textarea,
  Th,
  Thead,
  Tooltip,
  Tr,
  useColorModeValue,
  useDisclosure,
  useOutsideClick,
  useToast,
  Wrap,
  WrapItem,
} from "@chakra-ui/react";
import {
  FiEdit2,
  FiPlus,
  FiPower,
  FiRefreshCw,
  FiSearch,
  FiTag,
  FiTrash2,
  FiX,
} from "react-icons/fi";
import { useModulePermissions } from "@/hooks/usePermissions";
import {useAuth} from "@/contexts/AuthContext";
import contactService from "@/services/contactService";
import salesService from "@/services/salesService";
import ProductService, { type Product } from "@/services/productService";
import salesPromotionService, {
  type PromotionDiscountType,
  type PromotionScope,
  type SalesPromotion,
  type SalesPromotionDiscountTier,
  type SalesPromotionUpsertRequest,
} from "@/services/salesPromotionService";

type PromotionProduct = Product & { id: number };

type PromotionDraft = {
  name: string;
  description: string;
  start_date: string;
  end_date: string;
  is_active: boolean;
  scopes: PromotionScope[];
  customer_ids: string;
  product_ids: string;
  invoice_ids: string;
  minimum_amount: string;
  exclusive: boolean;
  tiered: boolean;
  discount_type: PromotionDiscountType;
  discount_value: string;
  discount_display: string;
};

const BUSINESS_TIME_ZONE = "Asia/Jakarta";

/**
 * Promotion dates are calendar dates, not moments in UTC.  Build the current
 * date in the ERP's business timezone so a promo that starts today in Jakarta
 * is not briefly shown as scheduled while UTC is still on the previous day.
 */
const todayInBusinessTimeZone = (date: Date = new Date()): string => {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: BUSINESS_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(
    parts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  );

  return `${values.year}-${values.month}-${values.day}`;
};

const scopeLabels: Record<PromotionScope, string> = {
  CUSTOMER: "Pelanggan",
  PRODUCT: "Produk",
  INVOICE: "Faktur",
};

const defaultDraft = (): PromotionDraft => ({
  name: "",
  description: "",
  start_date: todayInBusinessTimeZone(),
  end_date: "",
  is_active: true,
  scopes: ["INVOICE"],
  customer_ids: "",
  product_ids: "",
  invoice_ids: "",
  minimum_amount: "0",
  exclusive: false,
  tiered: false,
  discount_type: "PERCENTAGE",
  discount_value: "0",
  discount_display: "",
});

const toDateInputValue = (value?: string): string => (value ? value.slice(0, 10) : "");

const toApiDate = (value: string): string => {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return `${value}T00:00:00.000Z`;
  }
  return value;
};

const parseIdList = (value: string): number[] =>
  Array.from(
    new Set(
      value
        .split(",")
        .map((entry) => Number(entry.trim()))
        .filter((id) => Number.isInteger(id) && id > 0),
    ),
  );

const isPromotionProduct = (product: Product): product is PromotionProduct =>
  typeof product.id === "number" && Number.isInteger(product.id) && product.id > 0;

const productTargetLabel = (product: PromotionProduct): string =>
  Array.from(new Set([
    product.code?.trim(),
    product.sku?.trim(),
    product.name?.trim() || `Produk #${product.id}`,
  ].filter(Boolean))).join(" · ");

const productSearchText = (product: PromotionProduct): string =>
  [product.code, product.sku, product.name].filter(Boolean).join(" ").toLocaleLowerCase();

const parseNumberish = (value: string): number | null => {
  const clean = value.trim().replace(",", ".");
  return /^\d+(\.\d{1,4})?$/.test(clean) ? Number(clean) : null;
};

const parseDiscountTiers = (
  display: string,
  discountType: PromotionDiscountType,
): SalesPromotionDiscountTier[] => {
  if (!display.includes("+")) return [];

  return display.split("+").reduce<SalesPromotionDiscountTier[]>((tiers, entry) => {
    const value = parseNumberish(entry);
    if (value !== null) {
      tiers.push({
        value,
        discount_type: discountType,
        label: entry.trim(),
      });
    }
    return tiers;
  }, []);
};

const getTierDisplay = (promotion: SalesPromotion): string => {
  if (promotion.discount_display?.trim()) return promotion.discount_display;
  if (promotion.discount_tiers.length > 0) {
    return promotion.discount_tiers
      .map((tier) =>
        tier.discount_type === "PERCENTAGE" ? String(tier.value) : `Rp${tier.value}`,
      )
      .join(" + ");
  }
  return promotion.discount_type === "PERCENTAGE"
    ? `${promotion.discount_value}%`
    : formatCurrency(promotion.discount_value);
};

const draftFromPromotion = (promotion: SalesPromotion): PromotionDraft => ({
  name: promotion.name,
  description: promotion.description || "",
  start_date: toDateInputValue(promotion.start_date),
  end_date: toDateInputValue(promotion.end_date),
  is_active: promotion.is_active,
  scopes: promotion.scopes.length > 0 ? promotion.scopes : ["INVOICE"],
  customer_ids: promotion.customer_ids.join(", "),
  product_ids: promotion.product_ids.join(", "),
  invoice_ids: promotion.invoice_ids.join(", "),
  minimum_amount: String(promotion.minimum_amount || 0),
  exclusive: !!promotion.minimum_exclusive,
  tiered: promotion.discount_tiers.length > 1,
  discount_type: promotion.discount_type,
  discount_value: String(promotion.discount_value || 0),
  discount_display: promotion.discount_tiers.map(t=>t.value).join(" + "),
});

const formatCurrency = (value: number): string =>
  new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(value || 0);

const errorMessage = (error: unknown, fallback: string): string => {
  const candidate = error as {
    response?: { data?: { error?: unknown; message?: unknown; details?: unknown } };
    message?: unknown;
  };
  const data = candidate?.response?.data;
  for (const value of [data?.details, data?.message, data?.error, candidate?.message]) {
    if (typeof value === "string" && value.trim()) return value;
  }
  return fallback;
};

const buildPayload = (draft: PromotionDraft): SalesPromotionUpsertRequest => ({
  name: draft.name.trim(),
  description: draft.description.trim() || undefined,
  start_date: toApiDate(draft.start_date),
  end_date: toApiDate(draft.end_date),
  is_active: draft.is_active,
  scopes: draft.scopes,
  customer_ids: draft.scopes.includes("CUSTOMER") ? parseIdList(draft.customer_ids) : [],
  product_ids: draft.scopes.includes("PRODUCT") ? parseIdList(draft.product_ids) : [],
  invoice_ids: draft.scopes.includes("INVOICE") ? parseIdList(draft.invoice_ids) : [],
  minimum_amount: Number(draft.minimum_amount) || 0,
  minimum_exclusive: draft.exclusive,
  discount_type: draft.discount_type,
  discount_value: draft.tiered ? parseDiscountTiers(draft.discount_display,draft.discount_type)[0]?.value || 0 : Number(draft.discount_value) || 0,
  discount_display: draft.tiered ? draft.discount_display.trim() : draft.discount_type === "NOMINAL" ? formatCurrency(Number(draft.discount_value)) : undefined,
  discount_tiers: draft.tiered ? parseDiscountTiers(draft.discount_display, draft.discount_type) : [],
});

const statusFor = (promotion: SalesPromotion): { label: string; color: string } => {
  if (!promotion.is_active) return { label: "Nonaktif", color: "gray" };
  const today = todayInBusinessTimeZone();
  if (promotion.start_date && promotion.start_date.slice(0, 10) > today) {
    return { label: "Terjadwal", color: "blue" };
  }
  if (promotion.end_date && promotion.end_date.slice(0, 10) < today) {
    return { label: "Berakhir", color: "orange" };
  }
  return { label: "Aktif", color: "green" };
};

function AmountInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [integer, fraction] = value.split(".");
  const display =
    (integer ? Number(integer).toLocaleString("id-ID") : "") +
    (fraction !== undefined ? "," + fraction : "");
  return (
    <Input
      inputMode="decimal"
      placeholder="0"
      value={display}
      onFocus={(e) => e.target.select()}
      onChange={(e) => {
        const raw = e.target.value
          .trim()
          .replace(/^Rp\s*/i, "")
          .replace(/\./g, "")
          .replace(",", ".");
        if (/^\d{0,13}(\.\d{0,2})?$/.test(raw)) onChange(raw);
      }}
    />
  );
}

function TargetPicker({
  kind,
  value,
  onChange,
}: {
  kind: "customer" | "invoice";
  value: string;
  onChange: (v: string) => void;
}) {
  const { token } = useAuth();
  const [query, setQuery] = useState("");
  const [choices, setChoices] = useState<{ id: number; label: string }[]>([]);
  const [known, setKnown] = useState<Record<number, string>>({});
  const [error, setError] = useState(false);
  const [open, setOpen] = useState(false);
  const ids = parseIdList(value);
  const customer = kind === "customer";
  const searchText = customer ? "" : query;
  useEffect(() => {
    let active = true;
    if (!token) return;
    const load = async () => {
      if (customer) {
        const contacts = await contactService.getContacts(token, "CUSTOMER");
        return contacts.map((c) => ({ id: c.id, label: [c.code, c.name].filter(Boolean).join(" · ") }));
      }
      const result = await salesService.getSales({
        type: "INVOICE",
        status: "DRAFT",
        search: searchText,
        page: 1,
        limit: 50,
      });
      return result.data
        .filter((s) => s.status === "DRAFT")
        .map((s) => ({
          id: s.id,
          label: [s.invoice_number || s.code, s.customer?.name].filter(Boolean).join(" · "),
        }));
    };
    const timer = window.setTimeout(
      () =>
        load()
          .then((rows) => {
            if (!active) return;
            setChoices(rows);
            setError(false);
            setKnown((prev) => ({ ...prev, ...Object.fromEntries(rows.map((r) => [r.id, r.label])) }));
          })
          .catch(() => {
            if (active) setError(true);
          }),
      200,
    );
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [token, customer, searchText]);
  const available = choices
    .filter(
      (c) => !ids.includes(c.id) && (!customer || c.label.toLowerCase().includes(query.toLowerCase())),
    )
    .slice(0, 12);
  return (
    <FormControl
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <FormLabel>
        {customer ? "Pelanggan yang berlaku *" : "Batasi ke draf faktur tertentu (opsional)"}
      </FormLabel>
      <Input
        placeholder={customer ? "Cari nama atau kode pelanggan" : "Cari kode draf atau pelanggan"}
        value={query}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
          if (!customer) setChoices([]);
        }}
      />
      {open && (
        <Stack maxHeight="170px" overflowY="auto" spacing={1}>
          {available.map((c) => (
            <Button
              type="button"
              size="sm"
              justifyContent="start"
              variant="ghost"
              key={c.id}
              onClick={() => {
                onChange([...ids, c.id].join(","));
                setQuery("");
                setOpen(false);
              }}
            >
              {c.label}
            </Button>
          ))}
          {!available.length && (
            <Text fontSize="sm">
              {error ? "Gagal memuat pilihan." : "Tidak ada pilihan yang cocok."}
            </Text>
          )}
        </Stack>
      )}
      <Wrap mt={1}>
        {ids.map((id) => (
          <Button
            key={id}
            type="button"
            size="sm"
            rightIcon={<FiX />}
            onClick={() => onChange(ids.filter((x) => x !== id).join(","))}
          >
            {known[id] || (customer ? "Pelanggan " : "Faktur ") + "#" + id}
          </Button>
        ))}
      </Wrap>
      {!customer && (
        <FormHelperText>
          Kosong berarti semua transaksi yang memenuhi syarat. Faktur terbit tidak berubah.
        </FormHelperText>
      )}
    </FormControl>
  );
}

function PromotionExample({ draft }: { draft: PromotionDraft }) {
  const [sample, setSample] = useState("6000000");
  const min = Number(draft.minimum_amount);
  const value = Number(draft.discount_value);
  const steps = draft.tiered
    ? parseDiscountTiers(draft.discount_display, draft.discount_type).map((t) => t.value)
    : [value];
  // Calculate sequential percentage steps in cents, rounding each step half-up like the server.
  const rows = Array.from(new Set([min, Math.round((min + 1) * 100) / 100, Number(sample)])).sort(
    (a, b) => a - b,
  );
  const invalid = draft.tiered
    ? !validTiers(draft)
    : !(value > 0) || (draft.discount_type === "PERCENTAGE" && value > 100);
  return (
    <Box borderWidth="1px" p={4} rounded="lg">
      <Heading size="sm">Simulasi promo</Heading>
      <Text fontSize="sm" my={2}>
        Nilai {draft.scopes.includes("PRODUCT") ? "per baris produk" : "faktur"}{" "}
        {draft.exclusive ? "lebih dari" : "minimal"} {formatCurrency(min)}. Simulasi satu aturan sebelum
        pajak, tanpa diskon lain, jika periode dan sasaran sesuai.
      </Text>
      <FormControl maxW="300px" mb={3}>
        <FormLabel>Nilai uji (Rp)</FormLabel>
        <AmountInput value={sample} onChange={setSample} />
      </FormControl>
      {invalid || !draft.minimum_amount || !Number.isFinite(min) ? (
        <Text>Lengkapi nilai diskon dan syarat pembelian untuk melihat simulasi.</Text>
      ) : (
        <TableContainer>
          <Table size="sm">
            <Thead>
              <Tr>
                <Th>Nilai pembelian</Th>
                <Th isNumeric>Diskon</Th>
                <Th isNumeric>Setelah diskon</Th>
              </Tr>
            </Thead>
            <Tbody>
              {rows.filter(Number.isFinite).map((amount) => {
                const cents = Math.round(amount * 100);
                const meets = draft.exclusive
                  ? cents > Math.round(min * 100)
                  : cents >= Math.round(min * 100);
                const remaining = !meets
                  ? cents
                  : draft.discount_type === "PERCENTAGE"
                    ? steps.reduce(
                        (base, pct) =>
                          base -
                          Number(
                            (BigInt(base) * BigInt(Math.round(pct * 10000)) + BigInt(500000)) /
                              BigInt(1000000),
                          ),
                        cents,
                      )
                    : Math.max(0, cents - Math.round(value * 100));
                return (
                  <Tr key={amount}>
                    <Td>{formatCurrency(amount)}</Td>
                    <Td isNumeric>{formatCurrency((cents - remaining) / 100)}</Td>
                    <Td isNumeric fontWeight="semibold">
                      {formatCurrency(remaining / 100)}
                    </Td>
                  </Tr>
                );
              })}
            </Tbody>
          </Table>
        </TableContainer>
      )}
    </Box>
  );
}

function validTiers(draft: PromotionDraft) {
  const parts = draft.discount_display.split("+").map(parseNumberish);
  return parts.length >= 2 && parts.every((n) => n !== null && n > 0 && n <= 100);
}

const SalesPromotionManagement: React.FC = () => {
  const permissions = useModulePermissions("sales");
  const toast = useToast();
  const formModal = useDisclosure();
  const deleteDialog = useDisclosure();
  const errorRef=useRef<HTMLDivElement>(null);
  const deleteCancelRef = useRef<HTMLButtonElement>(null);
  const productPickerRef = useRef<HTMLDivElement>(null);

  const [promotions, setPromotions] = useState<SalesPromotion[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [search, setSearch] = useState("");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [editingPromotion, setEditingPromotion] = useState<SalesPromotion | null>(null);
  const [promotionToDelete, setPromotionToDelete] = useState<SalesPromotion | null>(null);
  const [draft, setDraft] = useState<PromotionDraft>(defaultDraft);
  const [promotionProducts, setPromotionProducts] = useState<PromotionProduct[]>([]);
  const [productsLoading, setProductsLoading] = useState(false);
  const [productsLoadError, setProductsLoadError] = useState<string | null>(null);
  const [productSearch, setProductSearch] = useState("");
  const [isProductPickerOpen, setIsProductPickerOpen] = useState(false);

  const cardBg = useColorModeValue("white", "gray.800");
  const borderColor = useColorModeValue("gray.200", "gray.700");
  const mutedText = useColorModeValue("gray.600", "gray.400");
  const tableHeadBg = useColorModeValue("gray.50", "whiteAlpha.100");
  const inputBg = useColorModeValue("white", "gray.700");
  const selectedProductBg = useColorModeValue("purple.50", "purple.900");
  const selectedProductBorder = useColorModeValue("purple.200", "purple.600");

  useOutsideClick({
    ref: productPickerRef,
    handler: () => setIsProductPickerOpen(false),
  });

  const loadPromotions = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError(null);
      setPromotions(await salesPromotionService.list());
    } catch (error) {
      const message = errorMessage(error, "Data Sales Promotion belum dapat dimuat.");
      setLoadError(message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPromotions();
  }, [loadPromotions]);

  const loadPromotionProducts = useCallback(async () => {
    try {
      setProductsLoading(true);
      setProductsLoadError(null);
      // Load the catalogue once for this form so existing selections can be
      // resolved and search always covers the product name, code, and SKU.
      const response = await ProductService.getProducts({
        page: 1,
        limit: 1000,
        sort_by: "code",
        sort_order: "asc",
      });
      const products = Array.isArray(response?.data)
        ? response.data.filter(isPromotionProduct)
        : [];
      setPromotionProducts(products);
    } catch (error) {
      setProductsLoadError(errorMessage(error, "Produk belum dapat dimuat."));
    } finally {
      setProductsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (formModal.isOpen) {
      void loadPromotionProducts();
    }
  }, [formModal.isOpen, loadPromotionProducts]);

  const selectedProductIds = useMemo(() => parseIdList(draft.product_ids), [draft.product_ids]);
  const selectedProductIdSet = useMemo(() => new Set(selectedProductIds), [selectedProductIds]);
  const productsById = useMemo(
    () => new Map(promotionProducts.map((product) => [product.id, product])),
    [promotionProducts],
  );
  const matchingProducts = useMemo(() => {
    const term = productSearch.trim().toLocaleLowerCase();
    return promotionProducts
      .filter((product) => !selectedProductIdSet.has(product.id))
      .filter((product) => !term || productSearchText(product).includes(term))
      .slice(0, 50);
  }, [productSearch, promotionProducts, selectedProductIdSet]);

  const visiblePromotions = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return promotions;
    return promotions.filter((promotion) => {
      const searchable = [
        promotion.name,
        promotion.description,
        getTierDisplay(promotion),
        promotion.scopes.map((scope) => scopeLabels[scope]).join(" "),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return searchable.includes(term);
    });
  }, [promotions, search]);

  const activeCount = promotions.filter((promotion) => statusFor(promotion).label === "Aktif").length;

  const openCreate = () => {
    setEditingPromotion(null);
    setDraft(defaultDraft());
    setFormError(null);
    setProductSearch("");
    setIsProductPickerOpen(false);
    formModal.onOpen();
  };

  const openEdit = (promotion: SalesPromotion) => {
    setEditingPromotion(promotion);
    setDraft(draftFromPromotion(promotion));
    setFormError(null);
    setProductSearch("");
    setIsProductPickerOpen(false);
    formModal.onOpen();
  };

  const closeForm = (force = false) => {
    if (saving && !force) return;
    formModal.onClose();
    setEditingPromotion(null);
    setFormError(null);
    setProductSearch("");
    setIsProductPickerOpen(false);
  };

  const toggleScope = (scope: PromotionScope) => {
    if (scope === "PRODUCT" && draft.scopes.includes(scope)) {
      setIsProductPickerOpen(false);
    }
    setDraft((current) => ({
      ...current,
      scopes: current.scopes.includes(scope)
        ? current.scopes.filter((value) => value !== scope)
        : [...current.scopes, scope],
    }));
  };

  const setSelectedProductIds = (ids: number[]) => {
    const uniqueIds = Array.from(new Set(ids.filter((id) => Number.isInteger(id) && id > 0)));
    setDraft((current) => ({
      ...current,
      product_ids: uniqueIds.join(", "),
    }));
  };

  const addProductTarget = (product: PromotionProduct) => {
    setSelectedProductIds([...selectedProductIds, product.id]);
    setProductSearch("");
    setIsProductPickerOpen(true);
  };

  const removeProductTarget = (productID: number) => {
    setSelectedProductIds(selectedProductIds.filter((id) => id !== productID));
  };

  const validateDraft = (): string | null => {
    if (!draft.name.trim()) return "Nama promosi wajib diisi.";
    if (!draft.start_date || !draft.end_date) return "Periode promosi wajib diisi.";
    if (draft.end_date < draft.start_date) return "Tanggal akhir tidak boleh lebih awal dari tanggal mulai.";
    if (draft.scopes.length === 0) return "Pilih setidaknya satu scope promosi.";
    if (draft.scopes.includes("PRODUCT") && selectedProductIds.length === 0) {
      return "Pilih setidaknya satu produk untuk scope Produk.";
    }
    if(draft.scopes.includes("CUSTOMER")&&!parseIdList(draft.customer_ids).length)return "Pilih pelanggan yang mendapat promosi.";
    const minimum = Number(draft.minimum_amount);
    if (!draft.minimum_amount || !Number.isFinite(minimum) || minimum < 0) return "Minimum pembelian harus bernilai nol atau lebih.";
    if (draft.tiered) return validTiers(draft) ? null : "Masukkan setidaknya dua persentase di atas 0 sampai 100, misalnya 25 + 10 + 5.";
    const value = Number(draft.discount_value);
    if (!Number.isFinite(value) || value <= 0) return "Nilai diskon harus lebih dari nol.";
    if (draft.discount_type === "PERCENTAGE" && value > 100) {
      return "Diskon persentase dasar tidak boleh melebihi 100%.";
    }
    return null;
  };

  const savePromotion = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const validationMessage = validateDraft();
    if (validationMessage) {
      setFormError(validationMessage);
      requestAnimationFrame(()=>errorRef.current?.scrollIntoView({block:"nearest"}));
      return;
    }

    try {
      setSaving(true);
      setFormError(null);
      const payload = buildPayload(draft);
      if (editingPromotion) {
        await salesPromotionService.update(editingPromotion.id, payload);
      } else {
        await salesPromotionService.create(payload);
      }
      toast({
        title: editingPromotion ? "Sales Promotion diperbarui" : "Sales Promotion dibuat",
        description: "Aturan promosi siap digunakan.",
        status: "success",
        duration: 3500,
        isClosable: true,
      });
      closeForm(true);
      await loadPromotions();
    } catch (error) {
      setFormError(errorMessage(error, "Sales Promotion tidak dapat disimpan."));
      requestAnimationFrame(()=>errorRef.current?.scrollIntoView({block:"nearest"}));
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (promotion: SalesPromotion) => {
    try {
      const next = { ...promotion, is_active: !promotion.is_active };
      await salesPromotionService.update(next.id, buildPayload(draftFromPromotion(next)));
      toast({
        title: next.is_active ? "Promosi diaktifkan" : "Promosi dinonaktifkan",
        status: "success",
        duration: 2500,
        isClosable: true,
      });
      await loadPromotions();
    } catch (error) {
      toast({
        title: "Status promosi tidak dapat diperbarui",
        description: errorMessage(error, "Silakan coba lagi."),
        status: "error",
        duration: 4500,
        isClosable: true,
      });
    }
  };

  const requestDelete = (promotion: SalesPromotion) => {
    setPromotionToDelete(promotion);
    deleteDialog.onOpen();
  };

  const confirmDelete = async () => {
    if (!promotionToDelete) return;
    try {
      setDeleting(true);
      await salesPromotionService.remove(promotionToDelete.id);
      toast({
        title: "Sales Promotion dihapus",
        status: "success",
        duration: 2500,
        isClosable: true,
      });
      deleteDialog.onClose();
      setPromotionToDelete(null);
      await loadPromotions();
    } catch (error) {
      toast({
        title: "Sales Promotion tidak dapat dihapus",
        description: errorMessage(error, "Silakan coba lagi."),
        status: "error",
        duration: 4500,
        isClosable: true,
      });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Box>
      <Flex justify="space-between" align={{ base: "start", md: "center" }} gap={4} mb={6} direction={{ base: "column", md: "row" }}>
        <Box>
          <HStack spacing={3} mb={1}>
            <Box p={2} bg="purple.50" color="purple.600" borderRadius="lg">
              <FiTag />
            </Box>
            <Heading size="lg">Sales Promotion</Heading>
          </HStack>
          <Text color={mutedText}>
            Atur syarat pembelian dan diskon untuk produk, pelanggan, atau faktur.
          </Text>
        </Box>
        {permissions.canCreate && (
          <Button flexShrink={0} leftIcon={<FiPlus />} colorScheme="purple" onClick={openCreate}>
            Tambah Promotion
          </Button>
        )}
      </Flex>

      <SimpleGrid columns={{ base: 1, sm: 3 }} spacing={4} mb={5}>
        <Box bg={cardBg} borderWidth="1px" borderColor={borderColor} borderRadius="lg" p={4}>
          <Text color={mutedText} fontSize="sm">Total promotion</Text>
          <Heading size="md" mt={1}>{promotions.length}</Heading>
        </Box>
        <Box bg={cardBg} borderWidth="1px" borderColor={borderColor} borderRadius="lg" p={4}>
          <Text color={mutedText} fontSize="sm">Sedang aktif</Text>
          <Heading size="md" mt={1} color="green.500">{activeCount}</Heading>
        </Box>
        <Box bg={cardBg} borderWidth="1px" borderColor={borderColor} borderRadius="lg" p={4}>
          <Text color={mutedText} fontSize="sm">Promo bertingkat</Text>
          <Heading size="md" mt={1} color="purple.500">
            {promotions.filter((promotion) => promotion.discount_tiers.length > 1 || promotion.discount_display?.includes("+")).length}
          </Heading>
        </Box>
      </SimpleGrid>

      {loadError && (
        <Alert status="error" mb={4} borderRadius="md">
          <AlertIcon />
          <Box flex="1">
            <AlertTitle>Gagal memuat Sales Promotion</AlertTitle>
            <AlertDescription>{loadError}</AlertDescription>
          </Box>
          <Button size="sm" leftIcon={<FiRefreshCw />} onClick={() => void loadPromotions()}>
            Coba lagi
          </Button>
        </Alert>
      )}

      <Box bg={cardBg} borderWidth="1px" borderColor={borderColor} borderRadius="xl" overflow="hidden">
        <Flex p={4} gap={3} justify="space-between" align={{ base: "stretch", md: "center" }} direction={{ base: "column", md: "row" }}>
          <InputGroup maxW="420px">
            <InputLeftElement pointerEvents="none"><FiSearch color="gray" /></InputLeftElement>
            <Input
              bg={inputBg}
              placeholder="Cari nama, target, atau diskon"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </InputGroup>
          <Button variant="outline" leftIcon={<FiRefreshCw />} isLoading={loading} onClick={() => void loadPromotions()}>
            Muat ulang
          </Button>
        </Flex>
        <Divider />

        {loading ? (
          <Flex minH="260px" align="center" justify="center" direction="column" gap={3}>
            <Spinner color="purple.500" size="lg" />
            <Text color={mutedText}>Memuat Sales Promotion…</Text>
          </Flex>
        ) : (
          <TableContainer>
            <Table size="sm" sx={{"th,td":{px:2,whiteSpace:"normal",overflowWrap:"anywhere"}}}>
              <Thead bg={tableHeadBg}>
                <Tr>
                  <Th>Promosi</Th>
                  <Th>Cakupan</Th>
                  <Th>Syarat & diskon</Th>
                  <Th>Status</Th>
                  <Th position="sticky" right={0} bg={cardBg} textAlign="right">Aksi</Th>
                </Tr>
              </Thead>
              <Tbody>
                {visiblePromotions.length === 0 ? (
                  <Tr>
                    <Td colSpan={5} py={12} textAlign="center">
                      <FiTag size={28} color="gray" />
                      <Text mt={3} fontWeight="medium">Belum ada Sales Promotion</Text>
                      <Text color={mutedText} fontSize="sm" mt={1}>
                        {search ? "Coba kata pencarian lain." : "Tambahkan aturan promosi pertama."}
                      </Text>
                    </Td>
                  </Tr>
                ) : (
                  visiblePromotions.map((promotion) => {
                    const status = statusFor(promotion);
                    return (
                      <Tr key={promotion.id}>
                        <Td maxW="270px">
                          <Text fontWeight="semibold">{promotion.name}</Text>
                          <Text mt={1} color={mutedText} fontSize="xs">{toDateInputValue(promotion.start_date) || "—"} s.d. {toDateInputValue(promotion.end_date) || "—"}</Text>
                          {promotion.description && <Text color={mutedText} title={promotion.description} fontSize="xs" noOfLines={1}>{promotion.description}</Text>}
                        </Td>
                        <Td>
                          <Wrap spacing={1}>
                            {promotion.scopes.length > 0 ? promotion.scopes.map((scope) => (
                              <WrapItem key={scope}><Badge colorScheme="blue">{scopeLabels[scope]}</Badge></WrapItem>
                            )) : <Text color={mutedText}>Semua transaksi</Text>}
                          </Wrap>
                        </Td>
                        <Td>
                          <Text fontSize="xs" color={mutedText} whiteSpace="nowrap">{promotion.minimum_exclusive ? ">" : "≥"} {formatCurrency(promotion.minimum_amount)}</Text>
                          <Text fontWeight="semibold">{promotion.discount_type==="CASHBACK_IMMEDIATE" ? "Cashback " : "Diskon "}{promotion.discount_type==="PERCENTAGE" ? getTierDisplay(promotion) : formatCurrency(promotion.discount_value)}</Text>
                        </Td>
                        <Td><Badge colorScheme={status.color}>{status.label}</Badge></Td>
                        <Td position="sticky" right={0} bg={cardBg} textAlign="right">
                          <HStack justify="flex-end" spacing={1}>
                            {permissions.canEdit && (
                              <Tooltip label="Ubah promotion">
                                <IconButton aria-label="Ubah promotion" size="sm" variant="ghost" colorScheme="blue" icon={<FiEdit2 />} onClick={() => openEdit(promotion)} />
                              </Tooltip>
                            )}
                            {permissions.canEdit && (
                              <Tooltip label={promotion.is_active ? "Nonaktifkan promotion" : "Aktifkan promotion"}>
                                <IconButton aria-label={promotion.is_active ? "Nonaktifkan promotion" : "Aktifkan promotion"} size="sm" variant="ghost" colorScheme={promotion.is_active ? "orange" : "green"} icon={<FiPower />} onClick={() => void toggleActive(promotion)} />
                              </Tooltip>
                            )}
                            {permissions.canDelete && (
                              <Tooltip label="Hapus promotion">
                                <IconButton aria-label="Hapus promotion" size="sm" variant="ghost" colorScheme="red" icon={<FiTrash2 />} onClick={() => requestDelete(promotion)} />
                              </Tooltip>
                            )}
                          </HStack>
                        </Td>
                      </Tr>
                    );
                  })
                )}
              </Tbody>
            </Table>
          </TableContainer>
        )}
      </Box>

      <Modal isOpen={formModal.isOpen} onClose={closeForm} size="4xl" scrollBehavior="inside" closeOnOverlayClick={!saving}>
        <ModalOverlay />
        <ModalContent as="form" onSubmit={savePromotion}>
          <ModalHeader>{editingPromotion ? "Ubah Sales Promotion" : "Tambah Sales Promotion"}</ModalHeader>
          <ModalCloseButton disabled={saving} />
          <ModalBody pb={6}>
            <Stack spacing={5}>
              {formError && (
                <Alert ref={errorRef} status="error" borderRadius="md">
                  <AlertIcon /><AlertDescription>{formError}</AlertDescription>
                </Alert>
              )}

              <SimpleGrid columns={{ base: 1, md: 2 }} spacing={4}>
                <FormControl isRequired>
                  <FormLabel>Nama promosi</FormLabel>
                  <Input value={draft.name} onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))} placeholder="Contoh: Diskon Model Premium Q4" />
                </FormControl>
                <FormControl display="flex" alignItems="center" pt={{ base: 0, md: 8 }}>
                  <Switch colorScheme="green" isChecked={draft.is_active} onChange={(event) => setDraft((current) => ({ ...current, is_active: event.target.checked }))} mr={3} />
                  <Box>
                    <FormLabel mb={0}>Promotion aktif</FormLabel>
                    <FormHelperText mt={0}>Promo nonaktif tersimpan tetapi tidak boleh diterapkan.</FormHelperText>
                  </Box>
                </FormControl>
              </SimpleGrid>

              <FormControl>
                <FormLabel>Keterangan</FormLabel>
                <Textarea value={draft.description} onChange={(event) => setDraft((current) => ({ ...current, description: event.target.value }))} placeholder="Catatan internal atau tujuan promosi" rows={2} />
              </FormControl>

              <SimpleGrid columns={{ base: 1, md: 2 }} spacing={4}>
                <FormControl isRequired>
                  <FormLabel>Mulai berlaku</FormLabel>
                  <Input type="date" value={draft.start_date} onChange={(event) => setDraft((current) => ({ ...current, start_date: event.target.value }))} />
                </FormControl>
                <FormControl isRequired>
                  <FormLabel>Berakhir pada</FormLabel>
                  <Input type="date" value={draft.end_date} min={draft.start_date || undefined} onChange={(event) => setDraft((current) => ({ ...current, end_date: event.target.value }))} />
                </FormControl>
              </SimpleGrid>

              {/* validateDraft checks the group and selected targets, not individual controls. */}
              <FormControl as="fieldset">
                <FormLabel as="legend">Cakupan promosi *</FormLabel>
                <HStack spacing={{ base: 3, md: 6 }} wrap="wrap">
                  {(Object.keys(scopeLabels) as PromotionScope[]).map((scope) => (
                    <Checkbox key={scope} colorScheme="purple" isChecked={draft.scopes.includes(scope)} onChange={() => toggleScope(scope)}>
                      {scopeLabels[scope]}
                    </Checkbox>
                  ))}
                </HStack>
                <FormHelperText>Pilih minimal satu cakupan. Anda bisa menggabungkan pelanggan dan produk tertentu.</FormHelperText>
              </FormControl>

              {draft.scopes.includes("CUSTOMER") && <TargetPicker kind="customer" value={draft.customer_ids} onChange={customer_ids=>setDraft(d=>({...d,customer_ids}))}/>}
              {draft.scopes.includes("PRODUCT") && <FormControl>
                  <FormLabel>Produk yang berlaku{draft.scopes.includes("PRODUCT") ? " *" : ""}</FormLabel>
                  <Box ref={productPickerRef} position="relative">
                    <InputGroup>
                      <InputLeftElement pointerEvents="none"><FiSearch color="gray" /></InputLeftElement>
                      <Input
                        bg={inputBg}
                        value={productSearch}
                        onFocus={() => setIsProductPickerOpen(true)}
                        onChange={(event) => {
                          setProductSearch(event.target.value);
                          setIsProductPickerOpen(true);
                        }}
                        placeholder="Cari nama, kode, atau SKU"
                        aria-label="Cari produk untuk promosi"
                        autoComplete="off"
                      />
                    </InputGroup>

                    {isProductPickerOpen && (
                      <Box
                        position="absolute"
                        zIndex="popover"
                        top="calc(100% + 4px)"
                        left={0}
                        right={0}
                        maxH="240px"
                        overflowY="auto"
                        bg={cardBg}
                        borderWidth="1px"
                        borderColor={borderColor}
                        borderRadius="md"
                        boxShadow="lg"
                        role="listbox"
                        aria-label="Hasil pencarian produk"
                      >
                        {productsLoading ? (
                          <Flex py={5} align="center" justify="center" gap={2}>
                            <Spinner size="sm" color="purple.500" />
                            <Text fontSize="sm" color={mutedText}>Memuat produk…</Text>
                          </Flex>
                        ) : productsLoadError ? (
                          <Stack p={3} spacing={2} align="start">
                            <Text fontSize="sm" color="red.500">{productsLoadError}</Text>
                            <Button size="xs" variant="outline" onClick={() => void loadPromotionProducts()}>
                              Muat ulang produk
                            </Button>
                          </Stack>
                        ) : matchingProducts.length > 0 ? (
                          <Stack spacing={0} py={1}>
                            {matchingProducts.map((product) => (
                              <Button
                                key={product.id}
                                type="button"
                                variant="ghost"
                                justifyContent="flex-start"
                                textAlign="left"
                                whiteSpace="normal"
                                h="auto"
                                minH="42px"
                                px={3}
                                py={2}
                                borderRadius={0}
                                onClick={() => addProductTarget(product)}
                                role="option"
                              >
                                <Stack spacing={0} align="start">
                                  <Text fontSize="sm" fontWeight="medium">{productTargetLabel(product)}</Text>
                                  {!product.is_active && <Text fontSize="xs" color="orange.500">Produk nonaktif</Text>}
                                </Stack>
                              </Button>
                            ))}
                          </Stack>
                        ) : (
                          <Text p={3} fontSize="sm" color={mutedText}>
                            {productSearch.trim()
                              ? "Produk dengan nama, kode, atau SKU tersebut tidak ditemukan."
                              : "Semua produk yang tersedia sudah dipilih."}
                          </Text>
                        )}
                      </Box>
                    )}
                  </Box>

                  {selectedProductIds.length > 0 && (
                    <Wrap mt={3} spacing={2}>
                      {selectedProductIds.map((productID) => {
                        const product = productsById.get(productID);
                        return (
                          <WrapItem key={productID} maxW="100%">
                            <HStack
                              spacing={1}
                              maxW="100%"
                              px={2}
                              py={1}
                              borderWidth="1px"
                              borderColor={selectedProductBorder}
                              bg={selectedProductBg}
                              borderRadius="md"
                            >
                              <Text fontSize="xs" noOfLines={1}>
                                {product ? productTargetLabel(product) : `Produk ID #${productID}`}
                              </Text>
                              <IconButton
                                type="button"
                                aria-label={`Hapus ${product ? productTargetLabel(product) : `produk ${productID}`}`}
                                icon={<FiX />}
                                size="xs"
                                variant="ghost"
                                minW={5}
                                h={5}
                                onClick={() => removeProductTarget(productID)}
                              />
                            </HStack>
                          </WrapItem>
                        );
                      })}
                    </Wrap>
                  )}
                  <FormHelperText>
                    Pilih satu atau beberapa produk dari daftar.
                  </FormHelperText>
                </FormControl>}
              {draft.scopes.includes("INVOICE") && <TargetPicker kind="invoice" value={draft.invoice_ids} onChange={invoice_ids=>setDraft(d=>({...d,invoice_ids}))}/>}
              <Divider />
              <Heading size="sm">Aturan diskon</Heading>
              <SimpleGrid columns={{base:1,md:2}} gap={4}>
                <FormControl>
                  <FormLabel>Syarat pembelian</FormLabel>
                  <Select value={draft.exclusive?"gt":"gte"} onChange={e=>setDraft({...draft,exclusive:e.target.value==="gt"})}>
                    <option value="gte">Minimal (≥)</option>
                    <option value="gt">Lebih dari (&gt;)</option>
                  </Select>
                </FormControl>
                <FormControl>
                  <FormLabel>Nilai pembelian (Rp)</FormLabel>
                  <AmountInput value={draft.minimum_amount} onChange={minimum_amount=>setDraft({...draft,minimum_amount})}/>
                </FormControl>
                <FormControl>
                  <FormLabel>Jenis diskon</FormLabel>
                  <Select value={draft.tiered?"TIERED":draft.discount_type} onChange={e=>{
                    const type=e.target.value;
                    setDraft({...draft,tiered:type==="TIERED",discount_type:type==="TIERED"?"PERCENTAGE":type as PromotionDiscountType,discount_value:"",discount_display:""})
                  }}>
                    <option value="PERCENTAGE">Persentase (%)</option>
                    <option value="NOMINAL">Nominal (Rp)</option>
                    <option value="TIERED">Persentase bertingkat</option>
                    <option value="CASHBACK_IMMEDIATE">Cashback langsung (Rp)</option>
                  </Select>
                </FormControl>
                <FormControl isRequired>
                  <FormLabel>{draft.tiered?"Urutan diskon (%)":draft.discount_type==="PERCENTAGE"?"Nilai diskon (%)":"Nilai diskon (Rp)"}</FormLabel>
                  {draft.tiered ? <Input value={draft.discount_display} maxLength={120} placeholder="25 + 10 + 5" onChange={e=>setDraft({...draft,discount_display:e.target.value})}/> :
                    draft.discount_type==="PERCENTAGE"?<Input type="number" min={0.01} max={100} step={0.01} value={draft.discount_value} onChange={e=>setDraft({...draft,discount_value:e.target.value})}/>:
                    <AmountInput value={draft.discount_value} onChange={discount_value=>setDraft({...draft,discount_value})}/>}
                </FormControl>
              </SimpleGrid>
              <PromotionExample draft={draft}/>
            </Stack>
          </ModalBody>
          <ModalFooter>
            <Button variant="ghost" onClick={() => closeForm()} isDisabled={saving}>Batal</Button>
            <Button colorScheme="purple" type="submit" ml={3} isLoading={saving}>
              {editingPromotion ? "Simpan Perubahan" : "Simpan Promotion"}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      <AlertDialog isOpen={deleteDialog.isOpen} leastDestructiveRef={deleteCancelRef} onClose={deleteDialog.onClose} isCentered>
        <AlertDialogOverlay>
          <AlertDialogContent>
            <AlertDialogHeader>Hapus Sales Promotion?</AlertDialogHeader>
            <AlertDialogBody>
              {promotionToDelete ? `“${promotionToDelete.name}” akan dihapus dari daftar promosi. Tindakan ini tidak dapat dibatalkan.` : ""}
            </AlertDialogBody>
            <AlertDialogFooter>
              <Button ref={deleteCancelRef} onClick={deleteDialog.onClose} isDisabled={deleting}>Batal</Button>
              <Button colorScheme="red" ml={3} onClick={() => void confirmDelete()} isLoading={deleting}>Hapus</Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialogOverlay>
      </AlertDialog>
    </Box>
  );
};

export default SalesPromotionManagement;
