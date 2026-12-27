"use client";

import React, { useEffect, useState, useCallback, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/contexts/AuthContext";
import { useTranslation } from "@/hooks/useTranslation";
import SimpleLayout from "@/components/layout/SimpleLayout";
import {
  parseClosedPeriodError,
  formatClosedPeriodDate,
} from "@/utils/errorHandler";
import CompanyTypeGuard from "@/components/common/CompanyTypeGuard";
import { DataTable } from "@/components/common/DataTable";
import EnhancedPurchaseTable from "@/components/purchase/EnhancedPurchaseTable";
import {
  Box,
  Flex,
  Heading,
  Button,
  Alert,
  AlertIcon,
  AlertTitle,
  AlertDescription,
  Badge,
  Text,
  HStack,
  VStack,
  Spinner,
  useToast,
  Modal,
  ModalOverlay,
  ModalContent,
  ModalHeader,
  ModalBody,
  ModalFooter,
  ModalCloseButton,
  useDisclosure,
  Select,
  Input,
  InputGroup,
  InputLeftElement,
  FormControl,
  FormLabel,
  Checkbox,
  Grid,
  GridItem,
  Card,
  CardBody,
  CardHeader,
  Stat,
  StatLabel,
  StatNumber,
  Textarea,
  NumberInput,
  NumberInputField,
  NumberInputStepper,
  NumberIncrementStepper,
  NumberDecrementStepper,
  IconButton,
  Divider,
  Table,
  Thead,
  Tbody,
  Tr,
  Th,
  Td,
  TableContainer,
  SimpleGrid,
  FormHelperText,
  Tabs,
  TabList,
  TabPanels,
  Tab,
  TabPanel,
  Icon,
  Menu,
  MenuButton,
  MenuList,
  MenuItem,
  Tooltip,
  Radio,
  RadioGroup,
} from "@chakra-ui/react";
import {
  FiPlus,
  FiEye,
  FiEdit,
  FiTrash2,
  FiFilter,
  FiRefreshCw,
  FiCheckCircle,
  FiClock,
  FiXCircle,
  FiAlertCircle,
  FiPackage,
  FiDownload,
  FiUpload,
  FiFileText,
  FiSearch,
  FiDollarSign,
  FiChevronLeft,
  FiChevronRight,
} from "react-icons/fi";
import purchaseService, {
  Purchase,
  PurchaseFilterParams,
  PurchaseItem,
  PurchasePayment,
  PurchasePrePostingRevision,
  PurchasePrePostingRevisionType,
  PurchaseRequestDocumentSummary,
  PurchaseSummary,
  PurchaseTaxAllocation,
  PurchaseVATTreatment,
} from "@/services/purchaseService";
import {
  PurchaseRequest,
  purchaseRequestService,
  PurchaseRequestItem as PurchaseRequestLineItem,
} from "@/services/purchaseRequestService";
import SubmitApprovalButton from "@/components/purchase/SubmitApprovalButton";
import { ApprovalPanel } from "@/components/approval/ApprovalPanel";
import PurchasePaymentForm from "@/components/purchase/PurchasePaymentForm";
import PurchaseCOARevisionPanel from "@/components/purchase/PurchaseCOARevisionPanel";
import PurchasePrePostingRevisionPanel from "@/components/purchase/PurchasePrePostingRevisionPanel";
import { PostedTransactionCorrectionsPanel } from "@/components/corrections/PostedTransactionCorrections";
import contactService from "@/services/contactService";
import productService, { Product } from "@/services/productService";
import accountService from "@/services/accountService";
import { Account as GLAccount, AccountCatalogItem } from "@/types/account";
import approvalService from "@/services/approvalService";
import { assetService } from "@/services/assetService";
import {
  isAccountingRole,
  isFinanceManagerRole,
  isFinanceStaffRole,
  isFinanceTeamRole,
  normalizeRole,
  workflowRoleMatchesUserRole,
} from "@/utils/roles";
import { useModulePermissions } from "@/hooks/usePermissions";
import ProtectedModule from "@/components/common/ProtectedModule";
import { useColorModeValue } from "@chakra-ui/react";
import SearchableSelect from "@/components/common/SearchableSelect";
import CurrencyInput from "@/components/common/CurrencyInput";
import {
  filterActiveLeafAccounts,
  filterOperationalCashBankAccounts,
} from "@/utils/accountFilters";
import { getPurchasePPhStatus } from "@/utils/taxPaymentStatus";
// SSOT Journal Integration
import PurchaseJournalEntriesModal from "../../src/components/purchase/PurchaseJournalEntriesModal";
import purchaseJournalService from "../../src/services/purchaseJournalService";
import SupplierReturn from "@/components/purchase/SupplierReturn";
import { API_ENDPOINTS } from "@/config/api";

const PAYMENT_PROOF_ACCEPT = ".pdf,.jpg,.jpeg,.png,.webp";
const MAX_PAYMENT_PROOF_SIZE = 20 * 1024 * 1024;
const PAYMENT_PROOF_EXTENSIONS = ["pdf", "jpg", "jpeg", "png", "webp"];
const TAX_INVOICE_DOCUMENT_TYPE = "TAX_INVOICE";
const TAX_INVOICE_ACCEPT = ".pdf,.jpg,.jpeg,.png,.webp";
const MAX_TAX_INVOICE_SIZE = 20 * 1024 * 1024;
const PR_REALIZATION_DOCUMENT_TYPE = "REALIZATION_DOCUMENT";
const PURCHASE_SEARCH_DEBOUNCE_MS = 400;

const formatFileSize = (size?: number) => {
  const bytes = Number(size || 0);
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const getPurchaseRequestRealizationDocuments = (
  purchase?: Purchase | null,
): PurchaseRequestDocumentSummary[] => {
  return (purchase?.purchase_request?.documents || []).filter(
    (document) =>
      (document.document_type || "").toUpperCase() ===
      PR_REALIZATION_DOCUMENT_TYPE,
  );
};

const getUploaderDisplayName = (
  document: PurchaseRequestDocumentSummary,
) => {
  const uploader = document.uploader;
  const fullName = [uploader?.first_name, uploader?.last_name]
    .filter(Boolean)
    .join(" ")
    .trim();

  return fullName || uploader?.username || "";
};

// Types for form data
interface PurchaseTaxAllocationFormData {
  id?: number;
  /** Zero-based row index used while a purchase item's ID does not exist yet. */
  purchase_item_index: string;
  purchase_item_id?: number;
  dpp_amount: string;
  ppn_rate: string;
  ppn_amount: string;
  is_creditable: boolean;
  tax_invoice_number: string;
  tax_invoice_date: string;
  notes: string;
}

interface QueuedTaxInvoiceFile {
  file: File;
  /** Matches the normalized tax_invoice_number sent with its allocation. */
  referenceNumber: string;
}

interface PurchaseFormData {
  vendor_id: string;
  purchase_request_id: string;
  project_id: string;
  date: string;
  due_date: string;
  notes: string;
  discount: string;

  // Legacy tax field (backward compatibility)
  tax: string;
  freight_cost: string;
  other_cost_amount: string;
  other_cost_description: string;
  other_cost_account_id: string;

  // Tax additions (Penambahan)
  ppn_rate: string;
  vat_treatment: PurchaseVATTreatment;
  tax_allocations: PurchaseTaxAllocationFormData[];
  other_tax_additions: string;

  // Tax deductions (Pemotongan)
  pph21_rate: string;
  pph23_rate: string;
  other_tax_deductions: string;

  // Payment method fields
  payment_method: string;
  bank_account_id: string;
  credit_account_id: string; // New field for liability account
  payment_reference: string;
  payment_terms: PurchasePaymentTermFormData[];

  items: PurchaseItemFormData[];
}

interface PurchasePaymentTermFormData {
  sequence: number;
  amount: string;
  due_date: string;
  description: string;
}

interface PurchaseItemFormData {
  product_id: string;
  purchase_request_item_id: string;
  quantity: string;
  unit_price: string;
  discount: string;
  tax: string;
  expense_account_id: string;
  item_type: string; // "INVENTORY" | "ASSET" | "PREPAID" | "EXPENSE"
  is_fixed_asset: boolean;
  description: string; // Asset name/description / Prepaid name
  asset_category_id: string; // Asset category ID
  amortization_month: string; // Durasi bulan amortisasi untuk PREPAID
}

type PurchasePrePostingRevisionEditScope =
  | "TRANSACTION_DATE"
  | "VENDOR"
  | "PROJECT"
  | "ITEMS_AND_AMOUNT"
  | "TAX_AND_COST"
  | "PAYMENT_CONFIGURATION"
  | "OTHER";

const purchasePrePostingRevisionScopeLabels: Record<
  PurchasePrePostingRevisionEditScope,
  string
> = {
  TRANSACTION_DATE: "Tanggal transaksi",
  VENDOR: "Vendor",
  PROJECT: "Proyek",
  ITEMS_AND_AMOUNT: "Item atau nominal",
  TAX_AND_COST: "Pajak atau biaya",
  PAYMENT_CONFIGURATION: "Metode atau rekening pembayaran",
  OTHER: "Lainnya",
};

const parsePurchasePrePostingRevisionTypes = (
  value?: string | null,
): PurchasePrePostingRevisionType[] => {
  if (!value) return [];

  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];

    return parsed.filter(
      (type): type is PurchasePrePostingRevisionType =>
        [
          "TRANSACTION_DATE",
          "VENDOR",
          "PROJECT",
          "VENDOR_OR_PROJECT",
          "ITEMS_AND_AMOUNT",
          "TAX_AND_COST",
          "PAYMENT_CONFIGURATION",
          "OTHER",
        ].includes(type),
    );
  } catch {
    return [];
  }
};

const getPurchasePrePostingRevisionEditScopes = (
  revision?: PurchasePrePostingRevision | null,
): Set<PurchasePrePostingRevisionEditScope> => {
  const scopes = new Set<PurchasePrePostingRevisionEditScope>();

  for (const type of parsePurchasePrePostingRevisionTypes(
    revision?.revision_types,
  )) {
    if (type === "VENDOR_OR_PROJECT") {
      // Keep existing revisions usable after the UI split Vendor and Project.
      scopes.add("VENDOR");
      scopes.add("PROJECT");
      continue;
    }
    scopes.add(type);
  }

  return scopes;
};

interface Vendor {
  id: number;
  name: string;
  code: string;
}

interface BankAccount {
  id: number;
  name: string;
  code: string;
  type: string;
  account_id?: number;
  is_active?: boolean;
  balance?: number;
  currency: string;
  book_balance_idr?: number;
  last_exchange_rate?: number;
  frozen_amount?: number;
  account?: {
    id?: number;
    code?: string;
    name?: string;
    is_active?: boolean;
    is_header?: boolean;
  };
}

type PaymentAccountsErrorPayload = {
  error?: string | { message?: string };
  message?: string;
  required_permission?: string;
  module?: string;
  data?: BankAccount[];
};

class PaymentAccountsLoadError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "PaymentAccountsLoadError";
    this.status = status;
  }
}

const paymentAccountsErrorMessage = (
  status: number,
  payload?: PaymentAccountsErrorPayload,
) => {
  switch (status) {
    case 401:
      return "Sesi login Anda sudah berakhir. Silakan login kembali, lalu coba lagi.";
    case 403:
      return "Akun Anda belum memiliki izin View pada modul Cash & Bank. Minta admin mengaktifkannya melalui Manage Permissions agar daftar rekening dapat digunakan di Purchase.";
    case 404:
      return "Layanan daftar rekening Kas & Bank tidak ditemukan. Hubungi administrator sistem.";
    default:
      if (status >= 500) {
        return "Server belum dapat memuat daftar rekening Kas & Bank. Silakan coba lagi beberapa saat.";
      }

      if (typeof payload?.message === "string" && payload.message.trim()) {
        return `Daftar rekening Kas & Bank belum dapat dimuat: ${payload.message}`;
      }

      return "Daftar rekening Kas & Bank belum dapat dimuat. Silakan coba lagi.";
  }
};

const requestOperationalPaymentAccounts = async (
  token: string,
): Promise<BankAccount[]> => {
  let response: Response;
  try {
    response = await fetch(API_ENDPOINTS.CASH_BANK.PAYMENT_ACCOUNTS, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
    });
  } catch {
    throw new PaymentAccountsLoadError(
      0,
      "Tidak dapat terhubung ke server untuk memuat rekening Kas & Bank. Periksa koneksi Anda lalu coba lagi.",
    );
  }

  let payload: PaymentAccountsErrorPayload | undefined;
  try {
    payload = (await response.json()) as PaymentAccountsErrorPayload;
  } catch {
    payload = undefined;
  }

  if (!response.ok) {
    throw new PaymentAccountsLoadError(
      response.status,
      paymentAccountsErrorMessage(response.status, payload),
    );
  }

  return filterOperationalCashBankAccounts(
    Array.isArray(payload?.data) ? payload.data : [],
  );
};

const normalizePurchasePaymentFields = (
  current: PurchaseFormData,
  nextPaymentMethod: string,
): PurchaseFormData => {
  const normalizedMethod = nextPaymentMethod || "CREDIT";
  const nextState: PurchaseFormData = {
    ...current,
    payment_method: normalizedMethod,
  };

  if (normalizedMethod === "CREDIT") {
    nextState.bank_account_id = "";
    nextState.payment_reference = "";
    return nextState;
  }

  nextState.credit_account_id = "";
  if (normalizedMethod === "CASH") {
    nextState.payment_reference = "";
  }

  return nextState;
};

const parsePurchaseNumericInput = (value: string): number => {
  if (!value) return 0;
  const normalized = value.replace(/\./g, "").replace(",", ".");
  const parsed = parseFloat(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
};

const parsePurchaseRateInput = (value: string, fallback = 0): number => {
  const normalized = value.trim().replace(",", ".");
  if (!normalized) return fallback;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const roundPurchaseAmount = (value: number): number => {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
};

const normalizeTaxInvoiceReference = (value?: string | null): string =>
  value?.trim().toUpperCase() || "";

const getPurchaseItemFormAmount = (item?: PurchaseItemFormData): number => {
  if (!item) return 0;
  const quantity = parsePurchaseNumericInput(item.quantity);
  const unitPrice = parsePurchaseNumericInput(item.unit_price);
  const discount = parsePurchaseNumericInput(item.discount);
  return Math.max(quantity * unitPrice - discount, 0);
};

const getPurchaseFormItemTaxSourceAmount = (
  data: PurchaseFormData,
  item?: PurchaseItemFormData,
): number => {
  const orderDiscountRate = parsePurchaseRateInput(data.discount) / 100;
  return roundPurchaseAmount(
    getPurchaseItemFormAmount(item) * (1 - orderDiscountRate),
  );
};

const calculatePurchaseFormPPNAmount = (
  data: PurchaseFormData,
  netBeforeTax: number,
): number => {
  if (data.vat_treatment === "NONE") return 0;
  if (data.vat_treatment === "COMPONENT_DPP_NILAI_LAIN") {
    return roundPurchaseAmount(
      data.tax_allocations.reduce(
        (total, allocation) =>
          total + parsePurchaseNumericInput(allocation.ppn_amount),
        0,
      ),
    );
  }
  return roundPurchaseAmount(
    netBeforeTax * (parsePurchaseRateInput(data.ppn_rate) / 100),
  );
};

const calculatePurchaseFormGrandTotal = (data: PurchaseFormData): number => {
  const subtotal = data.items.reduce((total, item) => {
    const qty = parsePurchaseNumericInput(item.quantity);
    const price = parsePurchaseNumericInput(item.unit_price);
    const discount = parsePurchaseNumericInput(item.discount);
    return total + Math.max(qty * price - discount, 0);
  }, 0);
  const orderDiscountRate = parsePurchaseRateInput(data.discount) / 100;
  const discountedSubtotal = subtotal * (1 - orderDiscountRate);
  const ppnAmount = calculatePurchaseFormPPNAmount(
    data,
    discountedSubtotal,
  );
  const otherAdditions =
    discountedSubtotal *
    (parsePurchaseNumericInput(data.other_tax_additions) / 100);
  const freightCost = parsePurchaseNumericInput(data.freight_cost);
  const otherCostAmount = parsePurchaseNumericInput(data.other_cost_amount);
  const pph21Amount =
    discountedSubtotal * (parsePurchaseRateInput(data.pph21_rate) / 100);
  const pph23Amount =
    discountedSubtotal * (parsePurchaseRateInput(data.pph23_rate) / 100);
  const otherDeductions =
    discountedSubtotal *
    (parsePurchaseNumericInput(data.other_tax_deductions) / 100);

  return roundPurchaseAmount(
    discountedSubtotal +
      ppnAmount +
      otherAdditions +
      freightCost +
      otherCostAmount -
      pph21Amount -
      pph23Amount -
      otherDeductions,
  );
};

const mapPaymentTermsToFormData = (
  terms?: Purchase["payment_terms"],
): PurchasePaymentTermFormData[] =>
  (terms || []).map((term, index) => ({
    sequence: term.sequence || index + 1,
    amount: (term.amount || 0).toString(),
    due_date: term.due_date ? term.due_date.split("T")[0] : "",
    description: term.description || `Termin ${term.sequence || index + 1}`,
  }));

interface Receipt {
  id: number;
  receipt_number: string;
  received_date: string;
  status: string;
  notes: string;
  received_by: number;
  receiver: {
    id: number;
    name: string;
  };
  receipt_items: ReceiptItem[];
}

interface ReceiptItem {
  id: number;
  purchase_item_id: number;
  quantity_received: number;
  condition: string;
  notes: string;
  purchase_item: {
    id: number;
    quantity: number;
    item_type?: string;
    description?: string;
    product?: {
      id: number;
      name: string;
      code: string;
    };
  };
}

// Status color mapping
const getStatusColor = (status: string) => {
  switch (status.toLowerCase()) {
    case "approved":
    case "completed":
      return "green";
    case "draft":
    case "pending_approval":
      return "yellow";
    case "pending":
      return "blue";
    case "pending_accounting":
      return "orange";
    case "pending_final_approval":
      return "purple";
    case "cancelled":
    case "rejected":
      return "red";
    default:
      return "gray";
  }
};

// Approval status color mapping
const getApprovalStatusColor = (approvalStatus: string) => {
  switch ((approvalStatus || "").toLowerCase()) {
    case "approved":
      return "green";
    case "pending":
      return "yellow";
    case "rejected":
      return "red";
    case "not_required":
    case "not_started":
      return "gray";
    default:
      return "gray";
  }
};

const formatDateForInput = (date: Date) => {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const getDateInputValue = (value?: string | null) => {
  if (!value || value.startsWith("0001-01-01")) return "";
  return value.split("T")[0];
};

const getCurrentMonthPurchaseRange = () => {
  const now = new Date();
  return {
    start_date: formatDateForInput(
      new Date(now.getFullYear(), now.getMonth(), 1),
    ),
    end_date: formatDateForInput(now),
  };
};

const getDefaultPurchaseFilters = (): PurchaseFilterParams => ({
  status: "",
  vendor_id: "",
  project_id: "",
  approval_status: "",
  accounting_status: "",
  search: "",
  start_date: "",
  end_date: "",
  page: 1,
  limit: 10,
});

const getAccountingMonitoringFilters = (): PurchaseFilterParams => ({
  ...getDefaultPurchaseFilters(),
  ...getCurrentMonthPurchaseRange(),
  accounting_status: "READY_FOR_COA",
});

// Format currency in IDR
const formatCurrency = (amount: number) => {
  const hasFraction = Math.abs((amount || 0) % 1) > Number.EPSILON;

  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(amount);
};

const formatAccountBalance = (amount: number, currency?: string) => {
  const normalizedCurrency = (currency || "IDR").toUpperCase();

  if (normalizedCurrency === "USD") {
    return `USD ${amount.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }

  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    minimumFractionDigits: Math.abs((amount || 0) % 1) > Number.EPSILON ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(amount);
};

const getAccountBookBalance = (account?: Partial<BankAccount>) => {
  if (!account) return 0;

  const normalizedCurrency = (account.currency || "IDR").toUpperCase();
  const nativeBalance = account.balance || 0;

  if (normalizedCurrency === "IDR") {
    return nativeBalance;
  }

  if (typeof account.book_balance_idr === "number") {
    return account.book_balance_idr;
  }

  const fallbackRate =
    account.last_exchange_rate && account.last_exchange_rate > 0
      ? account.last_exchange_rate
      : 1;

  return nativeBalance * fallbackRate;
};

const formatBankAccountSummary = (account?: Partial<BankAccount>) => {
  if (!account) {
    return formatAccountBalance(0, "IDR");
  }

  const nativeLabel = formatAccountBalance(
    account.balance || 0,
    account.currency,
  );
  if ((account.currency || "IDR").toUpperCase() === "IDR") {
    return nativeLabel;
  }

  return `${nativeLabel} | Nilai buku: ${formatCurrency(getAccountBookBalance(account))}`;
};

// Format date
const formatDate = (date: string) => {
  return new Date(date).toLocaleDateString("id-ID");
};

const isReceiptablePurchaseItem = (item?: { item_type?: string | null }) => {
  const itemType = String(item?.item_type || "INVENTORY").toUpperCase();
  return itemType === "INVENTORY" || itemType === "ASSET";
};

const getReceiptablePurchaseItems = <T extends { item_type?: string | null }>(
  items?: T[] | null,
): T[] => {
  if (!Array.isArray(items)) return [];
  return items.filter(isReceiptablePurchaseItem);
};

const purchaseHasReceiptableItems = (purchase: Purchase) => {
  if (
    !Array.isArray(purchase.purchase_items) ||
    purchase.purchase_items.length === 0
  ) {
    // Fallback: if list endpoint doesn't include items, don't hide the action prematurely.
    return true;
  }

  return getReceiptablePurchaseItems(purchase.purchase_items).length > 0;
};

const receiptHasReceiptableItems = (receipt: Receipt) => {
  return (receipt.receipt_items || []).some((item) =>
    isReceiptablePurchaseItem(item.purchase_item),
  );
};

const createPurchaseItemFormData = (
  overrides: Partial<PurchaseItemFormData> = {},
): PurchaseItemFormData => ({
  product_id: "",
  purchase_request_item_id: "",
  quantity: "1",
  unit_price: "0",
  discount: "0",
  tax: "0",
  expense_account_id: "",
  item_type: "INVENTORY",
  is_fixed_asset: false,
  description: "",
  asset_category_id: "",
  amortization_month: "",
  ...overrides,
});

const mapPurchaseItemToFormData = (
  item: PurchaseItem,
): PurchaseItemFormData => {
  const itemType =
    item.item_type || (item.is_fixed_asset ? "ASSET" : "INVENTORY");
  const normalizedItemType = itemType.toUpperCase();
  const amortizationMonth = item.amortization_month ?? 0;
  const isDescriptiveItem =
    normalizedItemType === "EXPENSE" ||
    normalizedItemType === "ASSET" ||
    normalizedItemType === "PREPAID";
  const itemDescription =
    item.description?.trim() ||
    (isDescriptiveItem
      ? item.purchase_request_item?.item_name?.trim() ||
        item.product?.name?.trim()
      : "") ||
    "";

  return createPurchaseItemFormData({
    product_id: item.product_id?.toString() || "",
    purchase_request_item_id: item.purchase_request_item_id?.toString() || "",
    quantity: item.quantity?.toString() || "1",
    unit_price: item.unit_price?.toString() || "0",
    discount: item.discount?.toString() || "0",
    tax: item.tax?.toString() || "0",
    expense_account_id: item.expense_account_id?.toString() || "",
    item_type: itemType,
    is_fixed_asset: item.is_fixed_asset || itemType === "ASSET",
    description: itemDescription,
    asset_category_id: item.asset_category_id?.toString() || "",
    amortization_month:
      itemType === "PREPAID" && amortizationMonth > 0
        ? amortizationMonth.toString()
        : "",
  });
};

const createPurchaseTaxAllocationFormData = (
  overrides: Partial<PurchaseTaxAllocationFormData> = {},
): PurchaseTaxAllocationFormData => ({
  purchase_item_index: "",
  dpp_amount: "0",
  ppn_rate: "12",
  ppn_amount: "0",
  is_creditable: true,
  tax_invoice_number: "",
  tax_invoice_date: "",
  notes: "",
  ...overrides,
});

const mapPurchaseTaxAllocationToFormData = (
  allocation: PurchaseTaxAllocation,
  purchaseItems?: PurchaseItem[],
): PurchaseTaxAllocationFormData => {
  const purchaseItemIndex = (purchaseItems || []).findIndex(
    (item) => item.id === allocation.purchase_item_id,
  );

  return createPurchaseTaxAllocationFormData({
    id: allocation.id,
    purchase_item_id: allocation.purchase_item_id,
    purchase_item_index:
      purchaseItemIndex >= 0 ? purchaseItemIndex.toString() : "",
    dpp_amount: (allocation.dpp_amount || 0).toString(),
    ppn_rate: (allocation.ppn_rate || 0).toString(),
    ppn_amount: (allocation.ppn_amount || 0).toString(),
    is_creditable: allocation.is_creditable !== false,
    tax_invoice_number: allocation.tax_invoice_number || "",
    tax_invoice_date: getDateInputValue(allocation.tax_invoice_date),
    notes: allocation.notes || "",
  });
};

const getPurchaseVATTreatment = (purchase?: Purchase | null): PurchaseVATTreatment => {
  if (purchase?.vat_treatment) return purchase.vat_treatment;
  if ((purchase?.tax_allocations || []).length > 0) {
    return "COMPONENT_DPP_NILAI_LAIN";
  }
  return Number(purchase?.ppn_rate || 0) > 0 ? "STANDARD" : "NONE";
};

const getSelectablePurchaseRequestItems = (
  purchaseRequest?: PurchaseRequest | null,
  currentPurchaseId?: number | null,
) => {
  return (purchaseRequest?.items || []).filter((item) => {
    if (item.approval_status !== "APPROVED") return false;
    if (!item.purchase_id) return true;
    return currentPurchaseId != null && item.purchase_id === currentPurchaseId;
  });
};

const isPurchaseRequestSelectableForPurchase = (
  purchaseRequest: PurchaseRequest,
  currentPurchaseId?: number | null,
) =>
  purchaseRequest.status === "APPROVED" &&
  getSelectablePurchaseRequestItems(purchaseRequest, currentPurchaseId).length >
    0;

const getPurchaseRequestTitle = (purchaseRequest?: PurchaseRequest | null) => {
  const explicitTitle = purchaseRequest?.title?.trim();
  if (explicitTitle) return explicitTitle;

  const firstItem = purchaseRequest?.items?.[0];
  const firstItemName = firstItem?.product?.name || firstItem?.item_name;
  if (firstItemName?.trim()) return firstItemName.trim();

  return purchaseRequest?.notes?.trim() || "";
};

const getPurchaseRequestOptionLabel = (purchaseRequest: PurchaseRequest) => {
  const title = getPurchaseRequestTitle(purchaseRequest);
  const titlePart = title ? ` - ${title}` : "";
  const departmentPart = purchaseRequest.department
    ? ` - ${purchaseRequest.department}`
    : "";

  return `${purchaseRequest.pr_number}${titlePart}${departmentPart} (${formatCurrency(
    purchaseRequest.total_estimated_amount,
  )})`;
};

const getPurchaseRequestRequesterName = (
  purchaseRequest: PurchaseRequest,
) => {
  const requester = purchaseRequest.requester;
  const fullName = [requester?.first_name, requester?.last_name]
    .filter(Boolean)
    .join(" ")
    .trim();

  return fullName || requester?.username || "";
};

const getPurchaseRequestSearchOption = (
  purchaseRequest: PurchaseRequest,
) => {
  const title = getPurchaseRequestTitle(purchaseRequest);
  const searchParts = [
    title,
    purchaseRequest.department,
    purchaseRequest.project?.code,
    purchaseRequest.project?.name,
    purchaseRequest.vendor?.name,
    purchaseRequest.vendor?.code,
    getPurchaseRequestRequesterName(purchaseRequest),
    formatCurrency(purchaseRequest.total_estimated_amount),
  ].filter(Boolean);

  return {
    id: purchaseRequest.id,
    code: purchaseRequest.pr_number,
    name: searchParts.join(" - "),
    active: true,
  };
};

const mapPurchaseRequestItemToFormData = (
  item: PurchaseRequestLineItem,
  defaultExpenseAccountId: number | null,
) => {
  const isManualItem = !item.product_id;
  return createPurchaseItemFormData({
    product_id: item.product_id?.toString() || "",
    purchase_request_item_id: item.id?.toString() || "",
    quantity: item.quantity?.toString() || "1",
    unit_price: item.estimated_price?.toString() || "0",
    item_type: isManualItem ? "EXPENSE" : "INVENTORY",
    description: isManualItem ? item.item_name : "",
    expense_account_id: defaultExpenseAccountId
      ? defaultExpenseAccountId.toString()
      : "",
  });
};

const getPurchaseItemDisplayName = (item: PurchaseItem) => {
  if (item.is_fixed_asset || item.item_type === "ASSET") {
    return `${item.description || "Aset Tanpa Deskripsi"} (Aset Tetap)`;
  }

  if (item.item_type === "PREPAID") {
    return item.description || "Prepaid Tanpa Deskripsi";
  }

  if (item.item_type === "EXPENSE") {
    return item.description || "Beban/Jasa Tanpa Deskripsi";
  }

  return (
    item.product?.name ||
    (item.product_id ? `Product #${item.product_id}` : "Produk Tidak Ditemukan")
  );
};

const columns = [
  { header: "Code", accessor: "code" as keyof Purchase },
  {
    header: "Vendor",
    accessor: ((row: Purchase) => {
      return row.vendor?.name || "N/A";
    }) as (row: Purchase) => React.ReactNode,
  },
  {
    header: "Date",
    accessor: ((row: Purchase) => {
      return new Date(row.date).toLocaleDateString("id-ID");
    }) as (row: Purchase) => React.ReactNode,
  },
  {
    header: "Total",
    accessor: ((row: Purchase) => {
      return formatCurrency(row.total_amount);
    }) as (row: Purchase) => React.ReactNode,
  },
  {
    header: "Paid",
    accessor: ((row: Purchase) => {
      const paidAmount = row.paid_amount || 0;
      return (
        <Text
          color={paidAmount > 0 ? "green.600" : "gray.500"}
          fontWeight={paidAmount > 0 ? "semibold" : "normal"}
        >
          {formatCurrency(paidAmount)}
        </Text>
      );
    }) as (row: Purchase) => React.ReactNode,
  },
  {
    header: "Outstanding",
    accessor: ((row: Purchase) => {
      const outstandingAmount = row.outstanding_amount || 0;
      return (
        <Text
          color={outstandingAmount > 0 ? "orange.600" : "gray.500"}
          fontWeight={outstandingAmount > 0 ? "semibold" : "normal"}
        >
          {formatCurrency(outstandingAmount)}
        </Text>
      );
    }) as (row: Purchase) => React.ReactNode,
  },
  {
    header: "Payment",
    accessor: ((row: Purchase) => {
      const paymentMethod = row.payment_method || "CASH";
      const canReceivePayment = purchaseService.canReceivePayment(row);
      return (
        <VStack spacing={1} align="start">
          <Badge
            colorScheme={paymentMethod === "CREDIT" ? "blue" : "gray"}
            variant="subtle"
            fontSize="xs"
          >
            {paymentMethod}
          </Badge>
          {canReceivePayment && (
            <Badge colorScheme="green" variant="outline" fontSize="xs">
              Can Pay
            </Badge>
          )}
        </VStack>
      );
    }) as (row: Purchase) => React.ReactNode,
  },
  {
    header: "Status",
    accessor: ((row: Purchase) => (
      <Badge colorScheme={getStatusColor(row.status)} variant="subtle">
        {row.status.replace("_", " ").toUpperCase()}
      </Badge>
    )) as (row: Purchase) => React.ReactNode,
  },
  {
    header: "Approval Status",
    accessor: ((row: Purchase) => (
      <Badge
        colorScheme={getApprovalStatusColor(row.approval_status)}
        variant="subtle"
      >
        {row.approval_status.replace("_", " ").toUpperCase()}
      </Badge>
    )) as (row: Purchase) => React.ReactNode,
  },
];

const PurchasesPage: React.FC = () => {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { token, user } = useAuth();
  const isServiceCompany = user?.company_type === "SERVICE";
  const toast = useToast();
  const { t, language } = useTranslation();
  const localText=(id:string,en:string)=>language==="id"?id:en;
  const [returnPO,setReturnPO]=useState<Purchase|null>(null);
  const actionLabels:Record<string,string>={
    "View":localText("Lihat","View"),"Submit for Approval":localText("Ajukan persetujuan","Submit for approval"),
    "Review & Finalisasi":localText("Tinjau dan setujui","Review and finalize"),
    "Menunggu Finalisasi":localText("Menunggu persetujuan akhir","Awaiting final approval"),
    "Review Progress":localText("Lihat progres","Review progress"),
    "Action Required":localText("Perlu tindakan","Action required"),
    "Action Required (Escalated)":localText("Perlu tindakan lanjutan","Action required (escalated)"),
    "Submit Ulang":localText("Ajukan ulang","Resubmit"),
    "Menunggu Revisi Finance":localText("Menunggu revisi keuangan","Awaiting finance revision"),
  };
  const {
    isOpen: isFilterOpen,
    onOpen: onFilterOpen,
    onClose: onFilterClose,
  } = useDisclosure();

  // Theme colors for enhanced styling - MUST be at top to follow Rules of Hooks
  const bgColor = useColorModeValue("gray.50", "gray.900");
  const cardBg = useColorModeValue("white", "gray.800");
  const headingColor = useColorModeValue("gray.800", "gray.100");
  const borderColor = useColorModeValue("gray.200", "gray.600");

  // Pre-calculate all useColorModeValue calls to avoid conditional hook calls
  const textSecondary = useColorModeValue("gray.600", "gray.400");
  const textPrimary = useColorModeValue("gray.700", "gray.200");
  const hoverBg = useColorModeValue("gray.50", "gray.700");
  const hoverBorder = useColorModeValue("gray.300", "gray.500");
  const buttonBlueBg = useColorModeValue("blue.500", "blue.600");
  const buttonBlueHover = useColorModeValue("blue.600", "blue.500");
  const statColors = {
    orange: useColorModeValue("orange.600", "orange.400"),
    green: useColorModeValue("green.600", "green.400"),
    red: useColorModeValue("red.600", "red.400"),
    purple: useColorModeValue("purple.600", "purple.400"),
    blue: useColorModeValue("blue.600", "blue.300"),
  };
  const statBgColors = {
    orange: useColorModeValue("orange.50", "orange.900"),
    green: useColorModeValue("green.50", "green.900"),
    red: useColorModeValue("red.50", "red.900"),
    purple: useColorModeValue("purple.50", "purple.900"),
    blue: useColorModeValue("blue.50", "blue.900"),
  };
  const modalBg = useColorModeValue("white", "gray.900");
  const modalFilterBg = useColorModeValue("blue.50", "blue.900");
  const modalFilterColor = useColorModeValue("blue.600", "blue.300");
  const modalHoverBg = useColorModeValue("gray.100", "gray.700");
  const inputHoverBorder = useColorModeValue("gray.300", "gray.500");
  const inputFocusBorder = useColorModeValue("blue.500", "blue.400");
  const inputFocusShadow = `0 0 0 1px ${useColorModeValue("blue.500", "blue.400")}`;
  const ghostHoverBg = useColorModeValue("gray.50", "gray.700");

  // Additional colors for view modal
  const modalContentBg = useColorModeValue("white", "gray.800");
  const modalHeaderBg = useColorModeValue("gray.50", "gray.700");
  const notesBoxBg = useColorModeValue("gray.50", "gray.600");
  const tableBg = useColorModeValue("white", "gray.700");
  const tableHeaderBg = useColorModeValue("gray.50", "gray.600");
  const inputBg = useColorModeValue("white", "whiteAlpha.50");
  const inputTextColor = useColorModeValue("gray.800", "whiteAlpha.900");
  const inputPlaceholderColor = useColorModeValue("gray.500", "whiteAlpha.500");
  const inputBorderColor = useColorModeValue("gray.300", "whiteAlpha.300");
  const readOnlyInputBg = useColorModeValue("gray.100", "whiteAlpha.100");
  const helperTextColor = useColorModeValue("gray.500", "whiteAlpha.700");
  const warningTextColor = useColorModeValue("orange.600", "orange.300");
  const employeeInfoBg = useColorModeValue("blue.50", "blue.900");
  const employeeInfoBorder = useColorModeValue("blue.200", "blue.700");
  const employeeInfoText = useColorModeValue("blue.700", "blue.100");
  const greenButtonHoverBg = useColorModeValue(
    "green.50",
    "rgba(56, 161, 105, 0.16)",
  );
  const blueButtonHoverBg = useColorModeValue(
    "blue.50",
    "rgba(66, 153, 225, 0.16)",
  );
  const redButtonHoverBg = useColorModeValue(
    "red.50",
    "rgba(229, 62, 62, 0.16)",
  );
  const inventoryTypeBg = useColorModeValue(
    "blue.50",
    "rgba(49, 130, 206, 0.18)",
  );
  const inventoryTypeHoverBg = useColorModeValue(
    "blue.100",
    "rgba(49, 130, 206, 0.28)",
  );
  const inventoryTypeBorder = useColorModeValue("blue.300", "blue.500");
  const inventoryTypeText = useColorModeValue("blue.700", "blue.200");
  const assetTypeBg = useColorModeValue(
    "orange.50",
    "rgba(221, 107, 32, 0.18)",
  );
  const assetTypeHoverBg = useColorModeValue(
    "orange.100",
    "rgba(221, 107, 32, 0.28)",
  );
  const assetTypeBorder = useColorModeValue("orange.300", "orange.500");
  const assetTypeText = useColorModeValue("orange.700", "orange.200");
  const prepaidTypeBg = useColorModeValue(
    "purple.50",
    "rgba(128, 90, 213, 0.18)",
  );
  const prepaidTypeHoverBg = useColorModeValue(
    "purple.100",
    "rgba(128, 90, 213, 0.28)",
  );
  const prepaidTypeBorder = useColorModeValue("purple.300", "purple.500");
  const prepaidTypeText = useColorModeValue("purple.700", "purple.200");
  const fieldFocusStyles = {
    borderColor: inputFocusBorder,
    boxShadow: inputFocusShadow,
  };

  // Tooltip descriptions for purchase page
  const tooltips = {
    search: t("purchases.tooltips.search"),
    vendor: t("purchases.tooltips.vendor"),
    status: t("purchases.tooltips.status"),
    approvalStatus: t("purchases.tooltips.approvalStatus"),
    date: t("purchases.tooltips.date"),
    dueDate: t("purchases.tooltips.dueDate"),
    paymentMethod: t("purchases.tooltips.paymentMethod"),
    bankAccount: t("purchases.tooltips.bankAccount"),
    creditAccount: t("purchases.tooltips.creditAccount"),
    ppnRate: t("purchases.tooltips.ppnRate"),
    otherTaxAdditions: t("purchases.tooltips.otherTaxAdditions"),
    pph21Rate: t("purchases.tooltips.pph21Rate"),
    pph23Rate: t("purchases.tooltips.pph23Rate"),
    otherTaxDeductions: t("purchases.tooltips.otherTaxDeductions"),
    discount: t("purchases.tooltips.discount"),
    product: t("purchases.tooltips.product"),
    quantity: t("purchases.tooltips.quantity"),
    unitPrice: t("purchases.tooltips.unitPrice"),
    expenseAccount: t("purchases.tooltips.expenseAccount"),
    notes: t("purchases.tooltips.notes"),
    reference: t("purchases.tooltips.reference"),
  };

  // State management
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 10,
    total: 0,
    totalPages: 0,
  });

  // Filter state
  const [filters, setFilters] = useState<PurchaseFilterParams>(
    getDefaultPurchaseFilters,
  );
  const bootstrappedPurchaseTokenRef = useRef<string | null>(null);
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Search input is debounced, then sent to the backend so vendor matches work across pages.
  const [searchInput, setSearchInput] = useState("");

  // Statistics state
  const [stats, setStats] = useState({
    total: 0,
    pending: 0,
    approved: 0,
    rejected: 0,
    needingApproval: 0,
    totalValue: 0,
    totalApprovedAmount: 0,
    totalPaid: 0,
    totalOutstanding: 0,
  });

  // Local UI helpers to reflect receipt availability/completion immediately after creation
  const [purchasesWithReceipts, setPurchasesWithReceipts] = useState<
    Set<number>
  >(new Set());
  const [fullyReceivedPurchases, setFullyReceivedPurchases] = useState<
    Set<number>
  >(new Set());
  const [remainingQtyMap, setRemainingQtyMap] = useState<
    Record<number, number>
  >({});

  // View and Edit Modal states
  const {
    isOpen: isViewOpen,
    onOpen: onViewOpen,
    onClose: onViewClose,
  } = useDisclosure();
  const {
    isOpen: isEditOpen,
    onOpen: onEditOpen,
    onClose: onEditClose,
  } = useDisclosure();
  const {
    isOpen: isCreateOpen,
    onOpen: onCreateOpen,
    onClose: onCreateClose,
  } = useDisclosure();

  // Receipt Modal states
  const {
    isOpen: isReceiptOpen,
    onOpen: onReceiptOpen,
    onClose: onReceiptClose,
  } = useDisclosure();

  // Payment Modal states
  const {
    isOpen: isPaymentOpen,
    onOpen: onPaymentOpen,
    onClose: onPaymentClose,
  } = useDisclosure();

  const [selectedPurchase, setSelectedPurchase] = useState<Purchase | null>(
    null,
  );
  const [activePrePostingRevision, setActivePrePostingRevision] =
    useState<PurchasePrePostingRevision | null>(null);
  const [confirmProvisionalPaymentProof, setConfirmProvisionalPaymentProof] =
    useState(false);
  const [selectedPurchaseForPayment, setSelectedPurchaseForPayment] =
    useState<Purchase | null>(null);
  const {
    isOpen: isPPhPaymentOpen,
    onOpen: onPPhPaymentOpen,
    onClose: onPPhPaymentClose,
  } = useDisclosure();
  const [selectedPurchaseForPPh, setSelectedPurchaseForPPh] =
    useState<Purchase | null>(null);
  const [pphPaymentForm, setPPhPaymentForm] = useState({
    payment_date: formatDateForInput(new Date()),
    amount: "",
    cash_bank_id: "",
    reference: "",
    notes: "",
  });
  const [savingPPhPayment, setSavingPPhPayment] = useState(false);
  const [purchaseRequests, setPurchaseRequests] = useState<PurchaseRequest[]>(
    [],
  );
  const [projects, setProjects] = useState<any[]>([]);
  const [loadingPRs, setLoadingPRs] = useState(false);
  const [loadingProjects, setLoadingProjects] = useState(false);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [expenseAccounts, setExpenseAccounts] = useState<GLAccount[]>([]);
  const [fixedAssetAccounts, setFixedAssetAccounts] = useState<GLAccount[]>([]);
  const [loadingFixedAssetAccounts, setLoadingFixedAssetAccounts] =
    useState(false);
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);
  const [creditAccounts, setCreditAccounts] = useState<GLAccount[]>([]); // New state for liability accounts
  const [cashBanks, setCashBanks] = useState<any[]>([]); // For payment form
  const [loadingExpenseAccounts, setLoadingExpenseAccounts] = useState(false);
  const [defaultExpenseAccountId, setDefaultExpenseAccountId] = useState<
    number | null
  >(null);
  const [canListExpenseAccounts, setCanListExpenseAccounts] = useState(true);
  const [loadingBankAccounts, setLoadingBankAccounts] = useState(false);
  const [loadingCreditAccounts, setLoadingCreditAccounts] = useState(false); // New loading state
  const [defaultTaxRate, setDefaultTaxRate] = useState<number>(0);
  // The default rate is only a starting value for a new Purchase. Keep the
  // user's explicit tax choice intact if the settings request finishes later.
  const shouldHydrateCreatePpnRateRef = useRef(true);
  const [formData, setFormData] = useState<PurchaseFormData>({
    vendor_id: "",
    purchase_request_id: "",
    project_id: "",
    date: formatDateForInput(new Date()),
    due_date: "",
    notes: "",
    discount: "0",

    // Legacy tax field
    tax: "0",

    // Tax additions (Penambahan)
    ppn_rate: "0",
    vat_treatment: "STANDARD",
    tax_allocations: [],
    other_tax_additions: "0",
    freight_cost: "0",
    other_cost_amount: "0",
    other_cost_description: "",
    other_cost_account_id: "",

    // Tax deductions (Pemotongan)
    pph21_rate: "0",
    pph23_rate: "0",
    other_tax_deductions: "0",

    // Payment method fields
    payment_method: "CREDIT",
    bank_account_id: "",
    credit_account_id: "", // New field for liability account
    payment_reference: "",
    payment_terms: [],

    items: [],
  });
  const [loadingVendors, setLoadingVendors] = useState(false);
  const [loadingProducts, setLoadingProducts] = useState(false);
  const [assetCategories, setAssetCategories] = useState<any[]>([]);
  const [loadingAssetCategories, setLoadingAssetCategories] = useState(false);
  const selectedPurchaseRequest =
    purchaseRequests.find(
      (pr) => pr.id.toString() === formData.purchase_request_id,
    ) || null;
  const selectablePurchaseRequestItems = getSelectablePurchaseRequestItems(
    selectedPurchaseRequest,
    selectedPurchase?.id ?? null,
  );

  // Add Vendor Modal states
  const {
    isOpen: isAddVendorOpen,
    onOpen: onAddVendorOpen,
    onClose: onAddVendorClose,
  } = useDisclosure();
  const [newVendorData, setNewVendorData] = useState({
    name: "",
    code: "",
    email: "",
    phone: "",
    mobile: "",
    address: "",
    pic_name: "",
    external_id: "",
    notes: "",
  });
  const [savingVendor, setSavingVendor] = useState(false);

  // Add Product Modal states
  const {
    isOpen: isAddProductOpen,
    onOpen: onAddProductOpen,
    onClose: onAddProductClose,
  } = useDisclosure();
  const [newProductData, setNewProductData] = useState({
    name: "",
    code: "",
    description: "",
    unit: "",
    purchase_price: "0",
    sale_price: "0",
  });
  const [savingProduct, setSavingProduct] = useState(false);

  // Receipt form state
  const [receiptFormData, setReceiptFormData] = useState({
    received_date: formatDateForInput(new Date()),
    notes: "",
    receipt_items: [] as Array<{
      purchase_item_id: number;
      quantity_received: number;
      condition: string;
      notes: string;
      // NEW: Auto Asset Creation Fields
      create_asset?: boolean;
      asset_category?: string;
      asset_useful_life?: number;
      asset_salvage_percentage?: number;
      serial_number?: string;
    }>,
  });
  const [savingReceipt, setSavingReceipt] = useState(false);

  // Journal Modal states
  const {
    isOpen: isJournalOpen,
    onOpen: onJournalOpen,
    onClose: onJournalClose,
  } = useDisclosure();
  const [selectedPurchaseForJournal, setSelectedPurchaseForJournal] =
    useState<Purchase | null>(null);

  // Finance Tax/Payment Config Modal states
  const {
    isOpen: isFinanceTaxOpen,
    onOpen: onFinanceTaxOpen,
    onClose: onFinanceTaxClose,
  } = useDisclosure();
  const [financeTaxPurchase, setFinanceTaxPurchase] = useState<Purchase | null>(
    null,
  );
  const [financeTaxForm, setFinanceTaxForm] = useState({
    ppn_rate: "0",
    other_tax_additions: "0",
    freight_cost: "0",
    other_cost_amount: "0",
    other_cost_description: "",
    other_cost_account_id: "",
    pph21_rate: "0",
    pph23_rate: "0",
    other_tax_deductions: "0",
    payment_method: "CREDIT",
    bank_account_id: "",
    credit_account_id: "",
    payment_reference: "",
  });
  const [savingFinanceTax, setSavingFinanceTax] = useState(false);

  // Accounting COA completion modal state
  const {
    isOpen: isAccountingCOAOpen,
    onOpen: onAccountingCOAOpen,
    onClose: onAccountingCOAClose,
  } = useDisclosure();
  const [accountingCOAPurchase, setAccountingCOAPurchase] =
    useState<Purchase | null>(null);
  const [accountingCOAForm, setAccountingCOAForm] = useState({
    ppn_rate: "0",
    other_tax_additions: "0",
    freight_cost: "0",
    other_cost_amount: "0",
    other_cost_description: "",
    other_cost_account_id: "",
    pph21_rate: "0",
    pph23_rate: "0",
    other_tax_deductions: "0",
    payment_method: "CREDIT",
    bank_account_id: "",
    credit_account_id: "",
    payment_reference: "",
    items: [] as Array<{
      purchase_item_id: number;
      label: string;
      quantity: number;
      total_price: number;
      expense_account_id: string;
    }>,
  });
  const [savingAccountingCOA, setSavingAccountingCOA] = useState(false);

  // Receipts modal state
  const {
    isOpen: isReceiptsOpen,
    onOpen: onReceiptsOpen,
    onClose: onReceiptsClose,
  } = useDisclosure();
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [loadingReceipts, setLoadingReceipts] = useState(false);
  const [selectedPurchaseForReceipts, setSelectedPurchaseForReceipts] =
    useState<Purchase | null>(null);
  const [paymentProofFile, setPaymentProofFile] = useState<File | null>(null);
  const [taxInvoiceFiles, setTaxInvoiceFiles] = useState<
    QueuedTaxInvoiceFile[]
  >([]);
  const [uploadingPaymentProof, setUploadingPaymentProof] = useState(false);
  const [creditPaymentProofFiles, setCreditPaymentProofFiles] = useState<
    Record<number, File | null>
  >({});
  const [uploadingCreditPaymentProofId, setUploadingCreditPaymentProofId] =
    useState<number | null>(null);
  const [reviewingPaymentProofId, setReviewingPaymentProofId] = useState<
    number | null
  >(null);
  const handledNotificationPurchaseId = useRef<string | null>(null);

  // Role-based permissions (kept for approval workflow logic)
  const roleNorm = normalizeRole(user?.role as any);
  const isFinanceOperationalRole = isFinanceTeamRole(roleNorm);
  const isFinanceOrAdmin = roleNorm === "admin" || isFinanceOperationalRole;

  // Permission-based access control
  const { canCreate, canEdit, canDelete, canExport, canApprove } =
    useModulePermissions("purchases");

  const logPaymentAccountsError = (error: unknown) => {
    const loadError =
      error instanceof PaymentAccountsLoadError
        ? error
        : new PaymentAccountsLoadError(
            0,
            "Daftar rekening Kas & Bank belum dapat dimuat. Silakan coba lagi.",
          );
    console.warn("[Purchases] Payment accounts unavailable", {
      status: loadError.status,
      message: loadError.message,
    });
  };

  const isAccounting = isAccountingRole(roleNorm);
  const accountingMonitoringEnabled =
    isAccounting || isFinanceManagerRole(roleNorm) || roleNorm === "admin";
  const canSelectAccountFromCOA =
    roleNorm === "admin" || isAccounting;
  const toSearchableCOAOptions = useCallback(
    (accounts: GLAccount[]) =>
      accounts.map((account) => {
        const accountMeta = [account.type, account.category]
          .filter(Boolean)
          .join(" / ");
        return {
          id: account.id,
          code: account.code,
          name: accountMeta
            ? `${account.name} (${accountMeta})`
            : account.name,
          active: account.is_active,
        };
      }),
    [],
  );

  const getDefaultPurchaseItemAccount = useCallback(
    (itemType?: string) => {
      const normalizedType = (itemType || "INVENTORY").toUpperCase();
      const matchAccount = (predicate: (account: GLAccount) => boolean) =>
        expenseAccounts.find((account) => predicate(account));

      if (normalizedType === "ASSET") {
        const fixedAssetAccount = matchAccount((account) => {
          const code = account.code || "";
          const name = (account.name || "").toLowerCase();
          return (
            (code.startsWith("15") && code.length >= 4) ||
            ["1501", "1502", "1503", "1504", "1505", "1509"].includes(code) ||
            name.includes("fixed asset") ||
            name.includes("asset tetap") ||
            name.includes("peralatan") ||
            name.includes("mesin") ||
            name.includes("printer") ||
            name.includes("komputer") ||
            name.includes("equipment") ||
            name.includes("furniture") ||
            name.includes("kendaraan") ||
            name.includes("bangunan") ||
            name.includes("gedung")
          );
        });
        if (fixedAssetAccount) {
          return fixedAssetAccount;
        }
      }

      if (normalizedType === "PREPAID") {
        const prepaidAccount = matchAccount((account) => {
          const code = account.code || "";
          const name = (account.name || "").toLowerCase();
          const isPrepaidAsset =
            code.startsWith("1104") ||
            code.startsWith("1105") ||
            code.startsWith("1106") ||
            code.startsWith("1107") ||
            code.startsWith("1108") ||
            code.startsWith("1109") ||
            name.includes("prepaid") ||
            name.includes("dibayar dimuka") ||
            name.includes("uang muka") ||
            name.includes("bayar dimuka") ||
            name.includes("sewa dibayar") ||
            name.includes("asuransi dibayar");
          const isOtherCurrentAsset =
            code.startsWith("11") &&
            code.length >= 4 &&
            !code.startsWith("1101") &&
            !code.startsWith("1102") &&
            !code.startsWith("1103");
          return isPrepaidAsset || isOtherCurrentAsset;
        });
        if (prepaidAccount) {
          return prepaidAccount;
        }
      }

      if (normalizedType === "EXPENSE") {
        const expenseAccount = matchAccount(
          (account) =>
            String(account.type || "").toUpperCase() === "EXPENSE",
        );
        if (expenseAccount) {
          return expenseAccount;
        }
      }

      const inventoryOrExpenseAccount = matchAccount((account) => {
        const code = account.code || "";
        const name = (account.name || "").toLowerCase();
        const isInventory =
          code.startsWith("1103") || name.includes("persediaan");
        if (isInventory) {
          return true;
        }

        return (
          isServiceCompany &&
          String(account.type || "").toUpperCase() === "EXPENSE"
        );
      });

      if (inventoryOrExpenseAccount) {
        return inventoryOrExpenseAccount;
      }

      if (defaultExpenseAccountId) {
        return (
          expenseAccounts.find(
            (account) => account.id === defaultExpenseAccountId,
          ) || null
        );
      }

      return expenseAccounts[0] || null;
    },
    [defaultExpenseAccountId, expenseAccounts, isServiceCompany],
  );

  const getDefaultPurchaseItemAccountId = useCallback(
    (itemType?: string) => getDefaultPurchaseItemAccount(itemType)?.id || null,
    [getDefaultPurchaseItemAccount],
  );

  const getDefaultPurchaseItemAccountLabel = useCallback(
    (itemType?: string) => {
      const account = getDefaultPurchaseItemAccount(itemType);
      return account ? `${account.code} - ${account.name}` : "default sistem";
    },
    [getDefaultPurchaseItemAccount],
  );

  const otherCostExpenseAccounts = expenseAccounts.filter(
    (account) => String(account.type || "").toUpperCase() === "EXPENSE",
  );

  const resolvePurchaseItemExpenseAccountId = useCallback(
    (item: PurchaseItemFormData) =>
      canSelectAccountFromCOA
        ? item.expense_account_id
          ? parseInt(item.expense_account_id, 10)
          : getDefaultPurchaseItemAccountId(item.item_type) || undefined
        : undefined,
    [canSelectAccountFromCOA, getDefaultPurchaseItemAccountId],
  );

  // Fetch system settings for default tax rate
  useEffect(() => {
    const fetchSettings = async () => {
      try {
        const api = (await import("@/services/api")).default;
        const response = await api.get("/api/v1/settings/public");
        if (response.data?.data?.default_tax_rate !== undefined) {
          const rate = Number(response.data.data.default_tax_rate);
          if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
            console.warn(
              "PurchasesPage: Ignoring invalid default tax rate from settings:",
              response.data.data.default_tax_rate,
            );
            return;
          }
          console.log(
            "PurchasesPage: Using default tax rate from settings:",
            rate,
          );
          setDefaultTaxRate(rate);
          // The settings response can resolve after the user opens the form.
          // It may hydrate a pristine create form, but must never replace an
          // entered rate, an existing Purchase, or the explicit "Tanpa PPN"
          // treatment.
          setFormData((previous) => {
            if (
              !shouldHydrateCreatePpnRateRef.current ||
              previous.vat_treatment !== "STANDARD"
            ) {
              return previous;
            }
            return { ...previous, ppn_rate: rate.toString() };
          });
        }
      } catch (err) {
        console.warn(
          "PurchasesPage: Failed to load system settings, using default tax rate: 0",
        );
      }
    };
    if (token) fetchSettings();
  }, [token]);

  const handlePpnRateChange = (value: string) => {
    shouldHydrateCreatePpnRateRef.current = false;
    setFormData((previous) => ({ ...previous, ppn_rate: value }));
  };

  // Helper function to notify directors
  const notifyDirectors = async (purchase: Purchase) => {
    try {
      // This would typically call a notification service API
      // For now, we'll just log it as the notification is handled by backend
      console.log("Director notification sent for purchase:", purchase.code);
    } catch (err) {
      console.error("Error sending director notification:", err);
    }
  };

  // Handle add new vendor
  const handleAddVendor = async () => {
    if (!newVendorData.name.trim()) {
      toast({
        title: t("common.error"),
        description: t("contacts.validation.nameRequired"),
        status: "error",
        duration: 3000,
        isClosable: true,
      });
      return;
    }

    if (!newVendorData.email.trim()) {
      toast({
        title: t("common.error"),
        description:
          t("contacts.validation.emailRequired") || "Vendor email is required",
        status: "error",
        duration: 3000,
        isClosable: true,
      });
      return;
    }

    const normalizedEmail = newVendorData.email.trim();
    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailPattern.test(normalizedEmail)) {
      toast({
        title: t("common.error"),
        description: t("contacts.validation.emailInvalid"),
        status: "error",
        duration: 4000,
        isClosable: true,
      });
      return;
    }

    try {
      setSavingVendor(true);

      // Generate unique vendor code if not provided
      let vendorCode = newVendorData.code.trim();
      if (!vendorCode) {
        // Generate code based on name + timestamp + random to ensure uniqueness
        const namePrefix = newVendorData.name
          .trim()
          .substring(0, 3)
          .toUpperCase()
          .replace(/[^A-Z]/g, "X");
        const timestamp = Date.now().toString().slice(-6); // Last 6 digits of timestamp
        const random = Math.floor(Math.random() * 1000)
          .toString()
          .padStart(3, "0"); // 3-digit random
        vendorCode = `V${namePrefix}${timestamp}${random}`;
      } else {
        // Check if manually entered code already exists in current vendors list
        const existingVendor = vendors.find(
          (v) => v.code.toLowerCase() === vendorCode.toLowerCase(),
        );
        if (existingVendor) {
          toast({
            title: t("common.error"),
            description: t("contacts.validation.vendorCodeExists"),
            status: "error",
            duration: 5000,
            isClosable: true,
          });
          return;
        }
      }

      const vendorPayload = {
        name: newVendorData.name.trim(),
        email: normalizedEmail,
        phone: newVendorData.phone.trim(),
        mobile: newVendorData.mobile.trim(),
        address: newVendorData.address.trim(),
        pic_name: newVendorData.pic_name.trim(),
        external_id: newVendorData.external_id.trim(),
        notes: newVendorData.notes.trim(),
        code: vendorCode,
      };

      console.log("Creating vendor with payload:", vendorPayload);

      let newVendor;
      try {
        newVendor = await contactService.createVendorForPurchase(
          token!,
          vendorPayload,
        );
        console.log("Vendor creation response:", newVendor);

        // Check if the response indicates an error (some APIs return error in success response)
        if (
          newVendor &&
          typeof newVendor === "object" &&
          "error" in newVendor
        ) {
          throw new Error(
            (newVendor.error as string) || "Server returned an error",
          );
        }
      } catch (createError: any) {
        console.error("API Error creating vendor:", createError);
        throw new Error(
          createError.message ||
            createError.response?.data?.error ||
            "Failed to create vendor: Server error",
        );
      }

      // Validate that the new vendor was created successfully
      // Handle different response structures
      const vendorData = newVendor;

      // Additional checks for undefined response
      if (!newVendor) {
        console.error("Vendor creation returned undefined response");
        throw new Error(
          "Failed to create vendor: Server returned no response. Please try again.",
        );
      }

      if (!vendorData || !vendorData.id) {
        console.error("Invalid vendor response:", newVendor);
        console.error("Expected vendor data with id field, got:", vendorData);
        throw new Error(
          "Failed to create vendor: Invalid response structure from server. Please check console for details.",
        );
      }

      // Use the validated vendor data
      const vendorId = vendorData.id;
      const vendorName = vendorData.name;
      const finalVendorCode = vendorData.code || `V${vendorId}`;

      // Add the new vendor to the vendors list
      const formattedVendor = {
        id: vendorId,
        name: vendorName,
        code: finalVendorCode,
      };

      console.log("Adding formatted vendor to list:", formattedVendor);
      setVendors((prev) => [...prev, formattedVendor]);

      // Select the new vendor in the form
      setFormData((prev) => ({ ...prev, vendor_id: vendorId.toString() }));

      // Reset form and close modal
      setNewVendorData({
        name: "",
        code: "",
        email: "",
        phone: "",
        mobile: "",
        address: "",
        pic_name: "",
        external_id: "",
        notes: "",
      });

      onAddVendorClose();

      toast({
        title: t("common.success"),
        description:
          t("contacts.messages.createSuccess", { name: vendorName }) ||
          `Vendor "${vendorName}" created successfully and selected`,
        status: "success",
        duration: 3000,
        isClosable: true,
      });
    } catch (err: any) {
      console.error("Error creating vendor:", err);
      const rawMessage =
        err?.response?.data?.error ||
        (err instanceof Error ? err.message : "");
      const normalizedMessage = rawMessage.toLowerCase();
      let userMessage = rawMessage;

      if (normalizedMessage.includes("name") && normalizedMessage.includes("required")) {
        userMessage = t("contacts.validation.vendorNameRequired");
      } else if (normalizedMessage.includes("email") && normalizedMessage.includes("required")) {
        userMessage = t("contacts.validation.emailRequired");
      } else if (normalizedMessage.includes("email") && normalizedMessage.includes("invalid")) {
        userMessage = t("contacts.validation.emailInvalid");
      } else if (
        normalizedMessage.includes("duplicate") ||
        normalizedMessage.includes("already in use") ||
        normalizedMessage.includes("already exists")
      ) {
        userMessage = t("contacts.validation.vendorCodeExists");
      } else if (
        normalizedMessage.includes("unauthorized") ||
        normalizedMessage.includes("authentication token")
      ) {
        userMessage = t("contacts.messages.sessionExpired");
      } else if (
        normalizedMessage.includes("forbidden") ||
        normalizedMessage.includes("permission")
      ) {
        userMessage = t("contacts.messages.permissionDenied");
      } else if (
        normalizedMessage.includes("too long") ||
        normalizedMessage.includes("maximum length")
      ) {
        userMessage = t("contacts.validation.fieldTooLong");
      } else if (
        !rawMessage ||
        normalizedMessage.includes("server error") ||
        normalizedMessage.includes("unable to save") ||
        normalizedMessage.includes("network error") ||
        normalizedMessage.includes("failed to fetch") ||
        normalizedMessage.includes("invalid response") ||
        normalizedMessage.includes("no response")
      ) {
        userMessage = t("contacts.messages.saveFailedFriendly");
      }

      toast({
        title: t("common.error"),
        description: userMessage || t("contacts.messages.saveFailedFriendly"),
        status: "error",
        duration: 5000,
        isClosable: true,
      });
    } finally {
      setSavingVendor(false);
    }
  };

  // Handle add new product
  const handleAddProduct = async () => {
    if (!newProductData.name.trim()) {
      toast({
        title: "Error",
        description: "Product name is required",
        status: "error",
        duration: 3000,
        isClosable: true,
      });
      return;
    }

    if (!newProductData.unit.trim()) {
      toast({
        title: "Error",
        description: "Product unit is required",
        status: "error",
        duration: 3000,
        isClosable: true,
      });
      return;
    }

    try {
      setSavingProduct(true);

      const generatedProductCode =
        newProductData.code.trim() || `PRD-${Date.now()}`;

      const productPayload: Product = {
        name: newProductData.name,
        code: generatedProductCode,
        description: newProductData.description || undefined,
        unit: newProductData.unit,
        purchase_price: parseFloat(newProductData.purchase_price) || 0,
        cost_price: parseFloat(newProductData.purchase_price) || 0,
        sale_price: parseFloat(newProductData.sale_price) || 0,
        stock: 0,
        min_stock: 0,
        max_stock: 0,
        reorder_level: 0,
        is_active: true,
        is_service: false,
        taxable: false,
      };

      const newProduct = await productService.createProduct(productPayload);
      const createdProduct = (
        "data" in newProduct ? newProduct.data : newProduct
      ) as Product;

      // Add the new product to the products list
      setProducts((prev) => [...prev, createdProduct]);

      // Select the new product in the form if we have items
      if (formData.items.length > 0) {
        const items = [...formData.items];
        items[0] = {
          ...items[0],
          product_id: createdProduct.id?.toString() || "",
          unit_price: createdProduct.purchase_price?.toString() || "0",
        };
        setFormData({ ...formData, items });
      } else {
        // Add a new item with the created product
        setFormData({
          ...formData,
          items: [
            createPurchaseItemFormData({
              product_id: createdProduct.id?.toString() || "",
              unit_price: createdProduct.purchase_price?.toString() || "0",
              expense_account_id: defaultExpenseAccountId
                ? defaultExpenseAccountId.toString()
                : "",
            }),
          ],
        });
      }

      // Reset form and close modal
      setNewProductData({
        name: "",
        code: "",
        description: "",
        unit: "",
        purchase_price: "0",
        sale_price: "0",
      });

      onAddProductClose();

      toast({
        title: t("common.success"),
        description: `Product "${newProduct.data.name}" created successfully and selected`,
        status: "success",
        duration: 3000,
        isClosable: true,
      });
    } catch (err: any) {
      console.error("Error creating product:", err);
      toast({
        title: "Error",
        description: err.response?.data?.error || "Failed to create product",
        status: "error",
        duration: 5000,
        isClosable: true,
      });
    } finally {
      setSavingProduct(false);
    }
  };

  // Fetch purchases from API
  const fetchPurchases = async (
    filterParams: PurchaseFilterParams = filters,
  ) => {
    if (!token) return;

    try {
      setLoading(true);
      const response = await purchaseService.list(filterParams);

      // Ensure response data is an array
      const purchaseData = Array.isArray(response?.data) ? response.data : [];

      setPurchases(purchaseData);
      setPagination({
        page: response?.page || 1,
        limit: response?.limit || 10,
        total: response?.total || 0,
        totalPages: response?.total_pages || 0,
      });

      // Fetch summary with the SAME filters as the table so cards stay consistent
      let summaryResponse: PurchaseSummary | null = null;
      try {
        summaryResponse = await purchaseService.getSummary({
          status: filterParams.status,
          vendor_id: filterParams.vendor_id,
          project_id: filterParams.project_id,
          start_date: filterParams.start_date,
          end_date: filterParams.end_date,
          search: filterParams.search,
          approval_status: filterParams.approval_status,
          accounting_status: filterParams.accounting_status,
          requires_approval: filterParams.requires_approval,
          outstanding: filterParams.outstanding,
        });
      } catch (summaryErr) {
        console.warn("Failed to fetch purchase summary:", summaryErr);
      }

      const statusCounts = summaryResponse?.status_counts || {};
      const approvalCounts = summaryResponse?.approval_status_counts || {};

      const pendingApproval =
        approvalCounts.PENDING ||
        purchaseData.filter((p) => {
          const approvalStatus = (p?.approval_status || "").toUpperCase();
          const status = (p?.status || "").toUpperCase();
          return (
            approvalStatus === "PENDING" ||
            (!!p?.requires_approval &&
              approvalStatus !== "APPROVED" &&
              approvalStatus !== "REJECTED" &&
              status !== "CANCELLED")
          );
        }).length;

      const approved =
        approvalCounts.APPROVED ||
        purchaseData.filter(
          (p) => (p?.approval_status || "").toUpperCase() === "APPROVED",
        ).length;

      const rejected =
        Math.max(approvalCounts.REJECTED || 0, statusCounts.CANCELLED || 0) ||
        purchaseData.filter((p) => {
          const approvalStatus = (p?.approval_status || "").toUpperCase();
          const status = (p?.status || "").toUpperCase();
          return approvalStatus === "REJECTED" || status === "CANCELLED";
        }).length;

      const totalPurchases =
        summaryResponse?.total_purchases ??
        response?.total ??
        purchaseData.length;
      const totalValue = summaryResponse?.total_amount ?? 0;
      const totalPaid = summaryResponse?.total_paid ?? 0;
      const totalOutstanding = summaryResponse?.total_outstanding ?? 0;
      const totalApprovedAmount = summaryResponse?.total_approved_amount ?? 0;

      if (!summaryResponse) {
        const fallbackTotalValue = purchaseData.reduce((sum, p) => {
          const amount = p?.total_amount || 0;
          return (
            sum +
            (typeof amount === "number" ? amount : parseFloat(amount) || 0)
          );
        }, 0);

        const fallbackTotalPaid = purchaseData.reduce((sum, p) => {
          const amount = p?.paid_amount || 0;
          return (
            sum +
            (typeof amount === "number" ? amount : parseFloat(amount) || 0)
          );
        }, 0);

        const fallbackTotalOutstanding = purchaseData.reduce((sum, p) => {
          const amount = p?.outstanding_amount || 0;
          return (
            sum +
            (typeof amount === "number" ? amount : parseFloat(amount) || 0)
          );
        }, 0);

        setStats({
          total: response?.total || totalPurchases,
          pending: pendingApproval,
          approved: approved,
          rejected: rejected,
          needingApproval: pendingApproval,
          totalValue: fallbackTotalValue,
          totalApprovedAmount: 0,
          totalPaid: fallbackTotalPaid,
          totalOutstanding: fallbackTotalOutstanding,
        });
        return;
      }

      setStats({
        total: totalPurchases,
        pending: pendingApproval,
        approved: approved,
        rejected: rejected,
        needingApproval: pendingApproval,
        totalValue: totalValue,
        totalApprovedAmount: totalApprovedAmount,
        totalPaid: totalPaid,
        totalOutstanding: totalOutstanding,
      });

      setError(null);
    } catch (err: any) {
      console.error("Error fetching purchases:", err);

      // Set empty state on error
      setPurchases([]);
      setPagination({
        page: 1,
        limit: 10,
        total: 0,
        totalPages: 0,
      });

      setStats({
        total: 0,
        pending: 0,
        approved: 0,
        rejected: 0,
        needingApproval: 0,
        totalValue: 0,
        totalApprovedAmount: 0,
        totalPaid: 0,
        totalOutstanding: 0,
      });

      const errorMessage =
        err.response?.data?.message ||
        err.message ||
        "Failed to fetch purchases";
      setError(errorMessage);

      toast({
        title: "Error",
        description:
          "Failed to fetch purchase data. Please check your connection and try again.",
        status: "error",
        duration: 5000,
        isClosable: true,
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!token || !user || bootstrappedPurchaseTokenRef.current === token) {
      return;
    }

    bootstrappedPurchaseTokenRef.current = token;
    const queryAccountingStatus = searchParams
      ?.get("accounting_status")
      ?.toUpperCase();
    const queryStartDate = searchParams?.get("start_date") || "";
    const queryEndDate = searchParams?.get("end_date") || "";
    const querySearch = searchParams?.get("search") || "";
    const hasQueryFilters = Boolean(
      queryAccountingStatus || queryStartDate || queryEndDate || querySearch,
    );
    const initialFilters = hasQueryFilters
      ? {
          ...getDefaultPurchaseFilters(),
          accounting_status: queryAccountingStatus || "",
          start_date: queryStartDate,
          end_date: queryEndDate,
          search: querySearch,
        }
      : isAccounting
        ? getAccountingMonitoringFilters()
        : getDefaultPurchaseFilters();

    setSearchInput(querySearch);
    setFilters(initialFilters);
    fetchPurchases(initialFilters);
    fetchVendors(); // Load vendors for filter
    fetchBankAccounts(); // Load bank/cash accounts for view & forms
  }, [token, user, isAccounting, searchParams]);

  // Handle filter changes (immediate for non-search filters)
  const handleFilterChange = (newFilters: Partial<PurchaseFilterParams>) => {
    if (searchDebounceRef.current) {
      clearTimeout(searchDebounceRef.current);
      searchDebounceRef.current = null;
    }

    const updatedFilters = {
      ...filters,
      search: searchInput.trim(),
      ...newFilters,
      page: 1,
    };
    setFilters(updatedFilters);
    fetchPurchases(updatedFilters);
  };

  const handleApplyAccountingMonitoring = (
    accountingStatus = "READY_FOR_COA",
    useCurrentMonth = true,
  ) => {
    if (searchDebounceRef.current) {
      clearTimeout(searchDebounceRef.current);
      searchDebounceRef.current = null;
    }

    const updatedFilters: PurchaseFilterParams = {
      ...filters,
      ...(useCurrentMonth ? getCurrentMonthPurchaseRange() : {}),
      status: "",
      approval_status: "",
      accounting_status: accountingStatus,
      search: "",
      page: 1,
    };
    setSearchInput("");
    setFilters(updatedFilters);
    fetchPurchases(updatedFilters);
  };

  const handleClearFilters = () => {
    if (searchDebounceRef.current) {
      clearTimeout(searchDebounceRef.current);
      searchDebounceRef.current = null;
    }

    setSearchInput("");
    const resetFilters = getDefaultPurchaseFilters();
    setFilters(resetFilters);
    fetchPurchases(resetFilters);
  };

  const handleSearchChange = (value: string) => {
    setSearchInput(value);
    const search = value.trim();

    if (searchDebounceRef.current) {
      clearTimeout(searchDebounceRef.current);
    }

    searchDebounceRef.current = setTimeout(() => {
      if ((filters.search || "") === search) return;

      const updatedFilters = {
        ...filters,
        search,
        page: 1,
      };
      setFilters(updatedFilters);
      fetchPurchases(updatedFilters);
    }, PURCHASE_SEARCH_DEBOUNCE_MS);
  };

  useEffect(() => {
    return () => {
      if (searchDebounceRef.current) {
        clearTimeout(searchDebounceRef.current);
      }
    };
  }, []);

  // Handle page change
  const handlePageChange = (page: number) => {
    const totalRows = pagination.total || purchases.length;
    const totalPages = Math.max(
      pagination.totalPages || Math.ceil(totalRows / pagination.limit) || 1,
      1,
    );
    const nextPage = Math.min(Math.max(page, 1), totalPages);
    const updatedFilters = { ...filters, page: nextPage };
    setFilters(updatedFilters);
    fetchPurchases(updatedFilters);
  };

  const handlePageSizeChange = (limit: number) => {
    const updatedFilters = { ...filters, limit, page: 1 };
    setFilters(updatedFilters);
    fetchPurchases(updatedFilters);
  };

  // Handle refresh
  const handleRefresh = () => {
    fetchPurchases();
    toast({
      title: "Refreshed",
      description: "Purchase data has been refreshed",
      status: "info",
      duration: 2000,
      isClosable: true,
    });
  };

  // Export handlers (aligned with Sales/Payments)
  const handleExportPDF = async () => {
    try {
      await purchaseService.downloadPurchasesPDF({
        status: filters.status || undefined,
        vendor_id: filters.vendor_id || undefined,
        approval_status: filters.approval_status || undefined,
        start_date: filters.start_date || undefined,
        end_date: filters.end_date || undefined,
        search: filters.search || undefined,
        accounting_status: filters.accounting_status || undefined,
      });
      toast({
        title: t("common.success"),
        description: "Purchase report PDF has been downloaded",
        status: "success",
        duration: 3000,
      });
    } catch (error: any) {
      toast({
        title: "Export failed",
        description: error?.message || "Failed to export purchases PDF",
        status: "error",
        duration: 3000,
      });
    }
  };

  const handleExportCSV = async () => {
    try {
      await purchaseService.downloadPurchasesCSV({
        status: filters.status || undefined,
        vendor_id: filters.vendor_id || undefined,
        approval_status: filters.approval_status || undefined,
        start_date: filters.start_date || undefined,
        end_date: filters.end_date || undefined,
        search: filters.search || undefined,
        accounting_status: filters.accounting_status || undefined,
      });
      toast({
        title: t("common.success"),
        description: "Purchase report CSV has been downloaded",
        status: "success",
        duration: 3000,
      });
    } catch (error: any) {
      toast({
        title: "Export failed",
        description: error?.message || "Failed to export purchases CSV",
        status: "error",
        duration: 3000,
      });
    }
  };

  // Handle purchase submission for approval
  const handleSubmitForApproval = async (purchaseId: number) => {
    try {
      await purchaseService.submitForApproval(purchaseId);
      await fetchPurchases(); // Refresh data
      toast({
        title: t("common.success"),
        description: language === "id" ? "Pembelian diajukan untuk persetujuan." : "Purchase submitted for approval",
        status: "success",
        duration: 3000,
        isClosable: true,
      });
    } catch (err: any) {
      toast({
        title: "Error",
        description:
          err.response?.data?.error || "Failed to submit purchase for approval",
        status: "error",
        duration: 5000,
        isClosable: true,
      });
    }
  };

  // Handle delete purchase
  const handleDelete = async (purchaseId: number) => {
    // Find the purchase to check its status
    const purchaseToDelete = purchases.find((p) => p.id === purchaseId);
    const isApproved =
      purchaseToDelete &&
      (purchaseToDelete.status || "").toUpperCase() === "APPROVED";

    const confirmMessage = isApproved
      ? "WARNING: This purchase is APPROVED. Are you sure you want to delete this approved purchase? This action cannot be undone."
      : "Are you sure you want to delete this purchase?";

    if (!confirm(confirmMessage)) return;

    try {
      await purchaseService.delete(purchaseId);
      await fetchPurchases(); // Refresh data
      toast({
        title: t("common.success"),
        description: `Purchase ${isApproved ? "(APPROVED)" : ""} deleted successfully`,
        status: "success",
        duration: 3000,
        isClosable: true,
      });
    } catch (err: any) {
      const errMsg = err.response?.data?.error || err.message || "";
      const closedPeriod = parseClosedPeriodError(errMsg);
      if (closedPeriod) {
        toast({
          title: t("messages.toast.closedPeriodError"),
          description: t("messages.toast.closedPeriodErrorDesc", {
            date: formatClosedPeriodDate(closedPeriod.date, language),
          }),
          status: "error",
          duration: 5000,
          isClosable: true,
        });
      } else {
        toast({
          title: t("messages.toast.error"),
          description:
            errMsg ||
            t("purchases.messages.deleteError") ||
            "Failed to delete purchase",
          status: "error",
          duration: 5000,
          isClosable: true,
        });
      }
    }
  };

  // Handle view purchase
  const handleView = async (purchase: Purchase) => {
    try {
      // Fetch detailed purchase data
      const detailResponse = await purchaseService.getById(purchase.id);
      setSelectedPurchase(detailResponse);
      setPaymentProofFile(null);
      onViewOpen();
    } catch (err: any) {
      toast({
        title: "Error",
        description: "Failed to fetch purchase details",
        status: "error",
        duration: 3000,
        isClosable: true,
      });
    }
  };

  useEffect(() => {
    if (!searchParams) {
      return;
    }

    const notificationPurchaseId = searchParams.get("notificationPurchaseId");

    if (
      !notificationPurchaseId ||
      handledNotificationPurchaseId.current === notificationPurchaseId
    ) {
      return;
    }

    handledNotificationPurchaseId.current = notificationPurchaseId;

    const clearNotificationPurchaseParam = () => {
      const nextParams = new URLSearchParams(searchParams.toString());
      nextParams.delete("notificationPurchaseId");
      const nextUrl = nextParams.toString()
        ? `/purchases?${nextParams.toString()}`
        : "/purchases";
      router.replace(nextUrl);
    };

    const purchaseId = Number(notificationPurchaseId);
    if (!Number.isFinite(purchaseId)) {
      clearNotificationPurchaseParam();
      return;
    }

    const openPurchaseFromNotification = async () => {
      try {
        const detailResponse = await purchaseService.getById(purchaseId);
        setSelectedPurchase(detailResponse);
        setPaymentProofFile(null);
        onViewOpen();
      } catch (error) {
        toast({
          title: "Error",
          description: "Failed to open purchase from notification",
          status: "error",
          duration: 3000,
          isClosable: true,
        });
      } finally {
        clearNotificationPurchaseParam();
      }
    };

    void openPurchaseFromNotification();
  }, [onViewOpen, router, searchParams, toast]);

  // Handle record payment for approved credit purchases
  const handleRecordPayment = async (purchase: Purchase) => {
    try {
      // Validate that purchase can receive payment
      if (!purchaseService.canReceivePayment(purchase)) {
        toast({
          title: t("purchases.cannotRecordPaymentTitle"),
          description: t("purchases.canReceivePaymentErrorDesc"),
          status: "warning",
          duration: 4000,
          isClosable: true,
        });
        return;
      }

      // Fetch cash banks for payment form
      if (cashBanks.length === 0) {
        const accountsLoaded = await fetchCashBanksForPayment();
        if (!accountsLoaded) return;
      }

      setSelectedPurchaseForPayment(purchase);
      onPaymentOpen();
    } catch (err: any) {
      toast({
        title: "Error",
        description: "Failed to prepare payment form",
        status: "error",
        duration: 3000,
        isClosable: true,
      });
    }
  };

  // Handle payment success
  const handlePaymentSuccess = async (result: any) => {
    toast({
      title: t("purchases.paymentSuccessTitle"),
      description: t("purchases.paymentSuccessDesc", {
        code: result.payment?.code || "N/A",
      }),
      status: "success",
      duration: 5000,
      isClosable: true,
    });

    // Refresh purchases to show updated amounts
    await fetchPurchases();
    if (selectedPurchaseForPayment?.id) {
      try {
        const detailResponse = await purchaseService.getById(
          selectedPurchaseForPayment.id,
        );
        setSelectedPurchase(detailResponse);
      } catch (error) {
        console.warn(
          "Failed to refresh purchase detail after recording payment",
          error,
        );
      }
    }
  };

  // Fetch cash banks for payment form
  const fetchCashBanksForPayment = async (): Promise<boolean> => {
    if (!token) return false;
    try {
      const accounts = await requestOperationalPaymentAccounts(token);
      setCashBanks(accounts);
      return true;
    } catch (error: unknown) {
      setCashBanks([]);
      logPaymentAccountsError(error);
      return false;
    }
  };

  // Handle create receipt for approved/paid/completed purchases with pending receipt quantity.
  const handleCreateReceipt = async (purchase: Purchase) => {
    try {
      // Fetch detailed purchase data to get items and latest status from backend
      const detailResponse = await purchaseService.getById(purchase.id);
      setSelectedPurchase(detailResponse);

      // Safety guard: backend mengizinkan status ini selama masih ada qty yang belum direceive.
      const serverStatus = (detailResponse.status || "").toUpperCase();
      const allowedStatuses = ["APPROVED", "PENDING", "PAID", "COMPLETED"];
      if (!allowedStatuses.includes(serverStatus)) {
        toast({
          title: t("purchases.createReceiptErrorTitle"),
          description: t("purchases.createReceiptErrorDesc", {
            status: serverStatus || "UNKNOWN",
          }),
          status: "warning",
          duration: 5000,
          isClosable: true,
        });
        return;
      }

      // Fetch existing receipts to compute remaining qty per item
      const receiptsRes = await fetch(
        `${API_ENDPOINTS.PURCHASES_RECEIPTS_BY_ID(purchase.id)}`,
        {
          method: "GET",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
        },
      );
      let existingReceipts: any[] = [];
      if (receiptsRes.ok) {
        const data = await receiptsRes.json();
        existingReceipts = data.data || [];
      }
      const receivedMap: Record<number, number> = {};
      for (const r of existingReceipts) {
        for (const it of r.receipt_items || []) {
          const pid = it.purchase_item_id || it.purchase_item?.id;
          if (!pid) continue;
          receivedMap[pid] =
            (receivedMap[pid] || 0) + (it.quantity_received || 0);
        }
      }

      // Ensure accounts catalog is loaded (to detect fixed asset 150x)
      await fetchExpenseAccounts();

      const receiptableItems = getReceiptablePurchaseItems(
        detailResponse.purchase_items || [],
      );
      if (receiptableItems.length === 0) {
        toast({
          title: "Receipt tidak diperlukan",
          description:
            "Purchase ini hanya berisi jasa/beban/prepaid, jadi tidak perlu goods receipt.",
          status: "info",
          duration: 5000,
          isClosable: true,
        });
        return;
      }

      // Initialize receipt form data with remaining quantity per item
      const remainingMap: Record<number, number> = {};
      receiptableItems.forEach((it: any) => {
        const receivedSoFar = receivedMap[it.id] || 0;
        remainingMap[it.id] = Math.max((it.quantity || 0) - receivedSoFar, 0);
      });
      setRemainingQtyMap(remainingMap);

      // If semua sisa = 0, tidak perlu buka modal dan sembunyikan tombol Create Receipt
      const allZero = Object.values(remainingMap).every((v) => v <= 0);
      if (allZero) {
        setFullyReceivedPurchases((prev) => new Set(prev).add(purchase.id));
        toast({
          title: t("purchases.allItemsReceivedTitle"),
          description: t("purchases.allItemsReceivedDesc"),
          status: "info",
          duration: 4000,
          isClosable: true,
        });
        return; // Jangan buka modal
      }

      const receiptItems = receiptableItems
        .map((item: any) => {
          const remaining = remainingMap[item.id] || 0;
          // Determine if the item's expense account is a Fixed Asset (150x) to default-enable asset creation
          const acc = expenseAccounts.find(
            (a) => a.id === item.expense_account_id,
          );
          const accCode = (acc?.code || "").toString();
          const accName = (acc?.name || "").toLowerCase();
          const isFixedAsset =
            accCode.startsWith("15") ||
            accName.includes("asset tetap") ||
            accName.includes("fixed asset") ||
            accName.includes("bangunan") ||
            accName.includes("gedung") ||
            accName.includes("peralatan") ||
            accName.includes("kendaraan") ||
            accName.includes("mesin") ||
            accName.includes("furniture") ||
            accName.includes("computer") ||
            accName.includes("komputer");
          return {
            purchase_item_id: item.id,
            quantity_received: remaining, // default to remaining qty
            condition: "GOOD",
            notes: "",
            create_asset: isFixedAsset, // auto-enable when account is fixed asset
          };
        })
        .filter((item) => item.quantity_received > 0);

      setReceiptFormData({
        received_date: formatDateForInput(new Date()),
        notes: "",
        receipt_items: receiptItems,
      });

      onReceiptOpen();
    } catch (err: any) {
      toast({
        title: "Error",
        description: localText("Gagal memuat detail pembelian","Failed to fetch purchase details for receipt creation"),
        status: "error",
        duration: 3000,
        isClosable: true,
      });
    }
  };

  // Handle save receipt
  const handleSaveReceipt = async () => {
    if (!selectedPurchase) {
      toast({
        title: "Error", // Or common.error
        description: t("purchases.noPurchaseSelected"),
        status: "error",
        duration: 3000,
        isClosable: true,
      });
      return;
    }

    if (receiptFormData.receipt_items.length === 0) {
      toast({
        title: "Error",
        description: t("purchases.addReceiptItemError"),
        status: "error",
        duration: 3000,
        isClosable: true,
      });
      return;
    }

    const invalidQtyItem = receiptFormData.receipt_items.find(
      (item) => Number(item.quantity_received || 0) < 1,
    );
    if (invalidQtyItem) {
      toast({
        title: "Qty receipt belum valid",
        description:
          "Jumlah diterima minimal 1. Jika belum ingin membuat receipt, klik Cancel.",
        status: "warning",
        duration: 4000,
        isClosable: true,
      });
      return;
    }

    try {
      setSavingReceipt(true);
      const filteredItems = receiptFormData.receipt_items
        .map((item) => {
          const maxRemaining =
            remainingQtyMap[item.purchase_item_id] ?? item.quantity_received;
          const safeQty = Math.min(
            Number(item.quantity_received || 0),
            maxRemaining,
          );

          return {
            purchase_item_id: item.purchase_item_id,
            quantity_received: safeQty,
            condition: item.condition,
            notes: item.notes,
            // NOTE: Do NOT send asset-specific flags here to keep API payload compatible.
            // Asset creation is handled separately via assetService after receipt is successfully created.
          };
        })
        .filter((item) => item.quantity_received > 0);

      if (filteredItems.length === 0) {
        toast({
          title: "Qty receipt belum valid",
          description:
            "Tidak ada item dengan jumlah diterima yang valid. Minimal isi qty 1.",
          status: "warning",
          duration: 4000,
          isClosable: true,
        });
        return;
      }

      const payload = {
        purchase_id: selectedPurchase.id,
        received_date: receiptFormData.received_date + "T00:00:00Z",
        notes: receiptFormData.notes,
        receipt_items: filteredItems,
      };

      // Call API to create receipt
      const response = await fetch(`/api/v1/purchases/receipts`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });

      // Robust error handling: backend may respond with plain text (e.g. "Internal Server Error")
      if (!response.ok) {
        let errorMessage = "Failed to create receipt";

        try {
          const contentType = response.headers.get("content-type") || "";

          if (contentType.includes("application/json")) {
            const errorData = await response.json();
            // Prefer specific backend fields, but fall back to any useful details
            errorMessage =
              errorData?.error ||
              errorData?.message ||
              errorData?.details ||
              errorMessage;

            console.error("Create receipt failed with JSON error:", {
              status: response.status,
              statusText: response.statusText,
              errorData,
            });
          } else {
            const errorText = await response.text();
            if (errorText) {
              errorMessage = errorText;
            }
            console.error("Create receipt failed with non-JSON response:", {
              status: response.status,
              statusText: response.statusText,
              body: errorText,
            });
          }
        } catch (parseError) {
          console.error("Failed to parse receipt error response:", parseError);
        }

        // Include HTTP status in the thrown error message for easier debugging
        throw new Error(
          `${errorMessage} (HTTP ${response.status} ${response.statusText})`,
        );
      }

      let receiptData: any = {};
      try {
        receiptData = await response.json();
      } catch (parseOkError) {
        console.error(
          "Failed to parse receipt success response as JSON:",
          parseOkError,
        );
      }

      // Normalize receipt number from API response shape
      const receiptNumber: string =
        receiptData?.receipt?.receipt_number ||
        receiptData?.receipt_number ||
        "N/A";

      // Mark this purchase as having receipts in local UI state
      setPurchasesWithReceipts((prev) =>
        new Set(prev).add(selectedPurchase.id),
      );

      // Update remaining map after this receipt
      const newRemaining: Record<number, number> = { ...remainingQtyMap };
      for (const ri of filteredItems) {
        newRemaining[ri.purchase_item_id] = Math.max(
          (newRemaining[ri.purchase_item_id] ?? 0) -
            (ri.quantity_received || 0),
          0,
        );
      }
      setRemainingQtyMap(newRemaining);

      // Determine if this receipt completes all remaining quantities
      const isFullyReceived = Object.values(newRemaining).every((v) => v <= 0);
      if (isFullyReceived) {
        setFullyReceivedPurchases((prev) =>
          new Set(prev).add(selectedPurchase.id),
        );
      }

      // NOTE: Asset creation is now automatic at purchase approval time (PSAK 16 accrual basis)
      // No need to create assets from receipts anymore

      const successMessage = t("purchases.receiptCreatedSuccessDescNoAssets", {
        number: receiptNumber,
      });

      toast({
        title: t("purchases.receiptCreatedSuccessTitle"),
        description: successMessage,
        status: "success",
        duration: 5000,
        isClosable: true,
      });

      // Reset form and close modal
      setReceiptFormData({
        received_date: formatDateForInput(new Date()),
        notes: "",
        receipt_items: [],
      });

      onReceiptClose();

      // Refresh the purchase list
      await fetchPurchases();
    } catch (err: any) {
      console.error("Error creating receipt:", err);
      toast({
        title: "Error",
        description: err.message || "Failed to create receipt",
        status: "error",
        duration: 5000,
        isClosable: true,
      });
    } finally {
      setSavingReceipt(false);
    }
  };

  // Fetch vendors
  const fetchVendors = async () => {
    if (!token) return;

    try {
      setLoadingVendors(true);

      const response = await fetch(API_ENDPOINTS.PURCHASES_VENDORS, {
        method: "GET",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
      });

      if (!response.ok) {
        setVendors([]);
        console.warn("[Purchases] Vendors unavailable", {
          status: response.status,
        });
        return;
      }

      const vendorsData = await response.json();

      // Handle both array and object responses (e.g., { data: [...] })
      const vendorsArray = Array.isArray(vendorsData)
        ? vendorsData
        : vendorsData.data || [];

      // Transform the data to match our Vendor interface
      const formattedVendors = vendorsArray
        .filter((vendor: any) => vendor?.is_active !== false)
        .map((vendor: any) => ({
          id: vendor.id,
          name: vendor.name,
          code: vendor.code || `V${vendor.id}`,
        }));

      setVendors(formattedVendors);
    } catch (error: unknown) {
      setVendors([]);
      console.warn("[Purchases] Vendors unavailable", error);
    } finally {
      setLoadingVendors(false);
    }
  };

  // Fetch Purchase Requests
  const fetchPurchaseRequests = async (currentPurchaseId?: number | null) => {
    if (!token) return;
    try {
      setLoadingPRs(true);
      const params = new URLSearchParams({
        status: "APPROVED",
        available_for_purchase: "true",
      });
      if (currentPurchaseId) {
        params.set("current_purchase_id", currentPurchaseId.toString());
      }
      const response = await fetch(
        `/api/v1/purchase-requests?${params.toString()}`,
        {
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      if (response.ok) {
        const data = await response.json();
        const prs = Array.isArray(data.data)
          ? data.data
          : Array.isArray(data)
            ? data
            : [];
        setPurchaseRequests(
          prs.filter((pr: PurchaseRequest) =>
            isPurchaseRequestSelectableForPurchase(pr, currentPurchaseId),
          ),
        );
      }
    } catch (err: any) {
      console.error("Error fetching PRs:", err);
    } finally {
      setLoadingPRs(false);
    }
  };

  // Fetch Projects
  const fetchProjects = async () => {
    if (!token) return;
    try {
      setLoadingProjects(true);
      const response = await fetch("/api/v1/projects", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (response.ok) {
        const data = await response.json();
        setProjects(
          Array.isArray(data.data)
            ? data.data
            : Array.isArray(data)
              ? data
              : [],
        );
      }
    } catch (err: any) {
      console.error("Error fetching projects:", err);
    } finally {
      setLoadingProjects(false);
    }
  };

  // Fetch products for dropdown
  const fetchProductsList = async () => {
    try {
      setLoadingProducts(true);
      const data = await productService.getProducts({ page: 1, limit: 1000 });
      const list: Product[] = Array.isArray(data?.data) ? data.data : [];
      setProducts(list);
    } catch (err: any) {
      console.error("Error fetching products:", err);
      toast({
        title: "Error",
        description: "Failed to fetch products",
        status: "error",
        duration: 3000,
        isClosable: true,
      });
    } finally {
      setLoadingProducts(false);
    }
  };

  // Fetch asset categories for fixed asset purchase items
  const fetchAssetCategories = async () => {
    try {
      setLoadingAssetCategories(true);
      const res = await assetService.getAssetCategories();
      setAssetCategories(res?.data || []);
    } catch (err: any) {
      console.error("Error fetching asset categories:", err);
      setAssetCategories([]);
    } finally {
      setLoadingAssetCategories(false);
    }
  };

  // Fetch bank accounts for payment method selection
  const fetchBankAccounts = async () => {
    if (!token) return;
    try {
      setLoadingBankAccounts(true);
      const accounts = await requestOperationalPaymentAccounts(token);
      setBankAccounts(accounts);
    } catch (error: unknown) {
      setBankAccounts([]);
      logPaymentAccountsError(error);
    } finally {
      setLoadingBankAccounts(false);
    }
  };

  // Fetch credit accounts (liability) for credit payment method selection
  const fetchCreditAccounts = async () => {
    if (!token) return;
    try {
      setLoadingCreditAccounts(true);

      // Use public catalog endpoint for all roles - no authentication required
      try {
        const catalogData = await accountService.getCreditAccounts(); // Use our fixed public method
        const formattedAccounts: GLAccount[] = filterActiveLeafAccounts(
          catalogData,
        ).map((item) => ({
          id: item.id,
          code: item.code,
          name: item.name,
          type: "LIABILITY" as const,
          is_active: item.active,
          level: 1,
          is_header: false,
          balance: 0,
          created_at: "",
          updated_at: "",
          description: "",
        }));
        console.log(
          "Formatted credit accounts from public catalog:",
          formattedAccounts,
        );
        setCreditAccounts(formattedAccounts);
        return; // Success, exit early
      } catch (catalogError: any) {
        console.log(
          "Public catalog endpoint failed, trying regular endpoint with auth:",
          catalogError.message,
        );
        // Fall through to try regular endpoint with authentication
      }

      // Use full account data for other roles or as fallback for EMPLOYEE
      try {
        const data = await accountService.getAccounts(token, "LIABILITY");
        const list: GLAccount[] = Array.isArray(data)
          ? filterActiveLeafAccounts(data)
          : [];
        console.log("Formatted credit accounts from regular endpoint:", list);
        setCreditAccounts(list);
      } catch (regularError: any) {
        console.error("Regular accounts endpoint also failed:", regularError);
        throw regularError; // Re-throw to be caught by outer catch
      }
    } catch (err: any) {
      console.error("Error fetching credit accounts:", err);
      // If both endpoints fail, fall back to manual entry mode
      setCreditAccounts([]);

      // Show friendly message for network errors, but don't show "Limited Access" for public endpoint failures
      console.log(
        "Unable to load credit accounts, falling back to manual entry mode",
      );
      // Only show toast for actual network errors, not permission issues
      if (
        !err.message?.includes("Network error") &&
        !err.message?.includes("Failed to fetch")
      ) {
        toast({
          title: "Network Issue",
          description:
            "Unable to load credit accounts list. Please check your connection.",
          status: "warning",
          duration: 3000,
          isClosable: true,
        });
      }
    } finally {
      setLoadingCreditAccounts(false);
    }
  };

  // Fetch both expense and inventory accounts for purchase items
  const fetchExpenseAccounts = async () => {
    if (!token) return;
    try {
      setLoadingExpenseAccounts(true);

      let allAccounts: GLAccount[] = [];

      // Use public catalog endpoint for all roles - no authentication required
      try {
        // Fetch expense accounts using public endpoint
        const expenseCatalogData = await accountService.getExpenseAccounts(); // Use our fixed public method
        const formattedExpenseAccounts: GLAccount[] = filterActiveLeafAccounts(
          expenseCatalogData,
        ).map((item) => ({
          id: item.id,
          code: item.code,
          name: item.name,
          type: "EXPENSE" as const,
          is_active: item.active,
          level: 1,
          is_header: false,
          balance: 0,
          created_at: "",
          updated_at: "",
          description: "",
        }));

        // For service companies: only show expense accounts (no inventory/fixed assets)
        if (isServiceCompany) {
          allAccounts = formattedExpenseAccounts;
        } else {
          // Fetch asset accounts (inventory + fixed assets) using public endpoint
          try {
            const assetCatalogData = await accountService.getAccountCatalog(
              undefined,
              "ASSET",
            ); // Public endpoint
            // Include both inventory and fixed asset accounts
            const assetAccounts = filterActiveLeafAccounts(assetCatalogData)
              .filter((item) => {
                const code = item.code || "";
                const name = (item.name || "").toLowerCase();

                // Inventory accounts (current assets)
                const isInventory =
                  code.startsWith("1103") || name.includes("persediaan");

                // Fixed asset accounts (codes 1500-1599 and specific account codes)
                const isFixedAsset =
                  (code.startsWith("15") && code.length >= 4) || // Fixed asset codes 1500-1599
                  ["1501", "1502", "1503", "1504", "1505", "1509"].includes(
                    code,
                  ) || // Specific known fixed asset accounts
                  name.includes("fixed asset") ||
                  name.includes("asset tetap") ||
                  name.includes("peralatan") ||
                  name.includes("mesin") ||
                  name.includes("printer") ||
                  name.includes("komputer") ||
                  name.includes("equipment") ||
                  name.includes("furniture") ||
                  name.includes("kendaraan") ||
                  name.includes("bangunan") ||
                  name.includes("gedung");

                // Prepaid / Current Asset accounts (Beban Dibayar Dimuka)
                const isPrepaidAsset =
                  code.startsWith("1104") ||
                  code.startsWith("1105") ||
                  code.startsWith("1106") ||
                  code.startsWith("1107") ||
                  code.startsWith("1108") ||
                  code.startsWith("1109") ||
                  name.includes("prepaid") ||
                  name.includes("dibayar dimuka") ||
                  name.includes("uang muka") ||
                  name.includes("bayar dimuka") ||
                  name.includes("sewa dibayar") ||
                  name.includes("asuransi dibayar");

                return isInventory || isFixedAsset || isPrepaidAsset;
              })
              .map((item) => ({
                id: item.id,
                code: item.code,
                name: item.name,
                type: "ASSET" as const,
                is_active: item.active,
                level: 1,
                is_header: false,
                balance: 0,
                created_at: "",
                updated_at: "",
                description: "",
              }));
            allAccounts = [...assetAccounts, ...formattedExpenseAccounts];
          } catch (assetError) {
            console.log(
              "Could not fetch asset accounts, using expense only:",
              assetError,
            );
            allAccounts = formattedExpenseAccounts;
          }
        }

        // Filter out header/parent accounts — only detail accounts can be selected for transactions
        const detailAccounts = filterActiveLeafAccounts(allAccounts);
        console.log(
          "Formatted accounts from public catalog (inventory + fixed assets + expense), filtered headers:",
          detailAccounts.length,
          "/",
          allAccounts.length,
        );
        setExpenseAccounts(detailAccounts);
        setCanListExpenseAccounts(true);
        if (detailAccounts.length > 0) {
          setDefaultExpenseAccountId(detailAccounts[0].id as number);
        }
        return; // Success, exit early
      } catch (catalogError: any) {
        console.log(
          "Public catalog endpoint failed, trying regular endpoint with auth:",
          catalogError.message,
        );
        // Fall through to try regular endpoint with authentication
      }

      // Use full account data for other roles or as fallback for EMPLOYEE
      try {
        // Fetch expense accounts
        const expenseData = await accountService.getAccounts(token, "EXPENSE");
        const expenseList: GLAccount[] = Array.isArray(expenseData)
          ? expenseData
          : [];

        // Try to fetch asset accounts (inventory + fixed assets)
        let allAccountsList: GLAccount[] = expenseList;
        if (!isServiceCompany) {
          try {
            const assetData = await accountService.getAccounts(token, "ASSET");
            const assetList: GLAccount[] = Array.isArray(assetData)
              ? assetData
              : [];
            const assetAccounts = assetList.filter((acc) => {
              const code = acc.code || "";
              const name = (acc.name || "").toLowerCase();

              // Inventory accounts (current assets)
              const isInventory =
                code.startsWith("1103") || name.includes("persediaan");

              // Fixed asset accounts (codes 1500-1599 and specific account codes)
              const isFixedAsset =
                (code.startsWith("15") && code.length >= 4) || // Fixed asset codes 1500-1599
                ["1501", "1502", "1503", "1504", "1505", "1509"].includes(
                  code,
                ) || // Specific known fixed asset accounts
                name.includes("fixed asset") ||
                name.includes("asset tetap") ||
                name.includes("peralatan") ||
                name.includes("mesin") ||
                name.includes("printer") ||
                name.includes("komputer") ||
                name.includes("equipment") ||
                name.includes("furniture") ||
                name.includes("kendaraan") ||
                name.includes("bangunan") ||
                name.includes("gedung");

              // Prepaid / Current Asset accounts (Beban Dibayar Dimuka)
              const isPrepaidAsset =
                code.startsWith("1104") ||
                code.startsWith("1105") ||
                code.startsWith("1106") ||
                code.startsWith("1107") ||
                code.startsWith("1108") ||
                code.startsWith("1109") ||
                name.includes("prepaid") ||
                name.includes("dibayar dimuka") ||
                name.includes("uang muka") ||
                name.includes("bayar dimuka") ||
                name.includes("sewa dibayar") ||
                name.includes("asuransi dibayar");

              return isInventory || isFixedAsset || isPrepaidAsset;
            });
            allAccountsList = [...assetAccounts, ...expenseList];
          } catch (assetError) {
            console.log(
              "Could not fetch asset accounts from regular endpoint, using expense only:",
              assetError,
            );
          }
        }

        // Filter out header/parent accounts — only detail accounts can be selected for transactions
        const detailAccountsList = filterActiveLeafAccounts(allAccountsList);
        console.log(
          "Formatted accounts from regular endpoint (inventory + fixed assets + expense), filtered headers:",
          detailAccountsList.length,
          "/",
          allAccountsList.length,
        );
        setExpenseAccounts(detailAccountsList);
        setCanListExpenseAccounts(true);
        if (detailAccountsList.length > 0) {
          setDefaultExpenseAccountId(detailAccountsList[0].id as number);
        }
      } catch (regularError: any) {
        console.error("Regular accounts endpoint also failed:", regularError);
        throw regularError; // Re-throw to be caught by outer catch
      }
    } catch (err: any) {
      console.error("Error fetching accounts:", err);
      // If both endpoints fail, fall back to manual entry mode
      setCanListExpenseAccounts(false);
      setExpenseAccounts([]);
      setDefaultExpenseAccountId(null);

      // Show friendly message for network errors, but don't show "Limited Access" for public endpoint failures
      console.log(
        "Unable to load expense accounts, falling back to manual entry mode",
      );
      // Only show toast for actual network errors, not permission issues
      if (
        !err.message?.includes("Network error") &&
        !err.message?.includes("Failed to fetch")
      ) {
        toast({
          title: "Network Issue",
          description:
            "Unable to load accounts list. Please check your connection.",
          status: "warning",
          duration: 3000,
          isClosable: true,
        });
      }
    } finally {
      setLoadingExpenseAccounts(false);
    }
  };

  // Helper function to get receiver name from user object
  const getReceiverName = (receiver: any): string => {
    if (!receiver) return "N/A";

    // Try to build name from FirstName and LastName
    if (receiver.first_name || receiver.last_name) {
      return `${receiver.first_name || ""} ${receiver.last_name || ""}`.trim();
    }

    // Fallback to username
    if (receiver.username) {
      return receiver.username;
    }

    // Final fallback
    return "N/A";
  };

  // Handle view receipts
  const handleViewReceipts = async (purchase: Purchase) => {
    try {
      setLoadingReceipts(true);
      setSelectedPurchaseForReceipts(purchase);

      // Fetch all receipts (include PARTIAL and COMPLETE)
      const response = await fetch(
        `${API_ENDPOINTS.PURCHASES_RECEIPTS_BY_ID(purchase.id)}`,
        {
          method: "GET",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
        },
      );

      if (!response.ok) {
        throw new Error("Failed to fetch receipts");
      }

      const data = await response.json();
      const validReceipts = ((data.data || []) as Receipt[]).filter(
        receiptHasReceiptableItems,
      );
      setReceipts(validReceipts);
      // Mark purchase as having receipts locally
      if (validReceipts.length > 0) {
        setPurchasesWithReceipts((prev) => new Set(prev).add(purchase.id));
      }
      onReceiptsOpen();
    } catch (err: any) {
      console.error("Error fetching receipts:", err);
      toast({
        title: "Error",
        description: localText("Gagal memuat penerimaan","Failed to fetch receipts"),
        status: "error",
        duration: 3000,
        isClosable: true,
      });
    } finally {
      setLoadingReceipts(false);
    }
  };

  // Handle download receipt PDF
  const handleDownloadReceiptPDF = async (
    receiptId: number,
    receiptNumber: string,
  ) => {
    try {
      const response = await fetch(
        `${API_ENDPOINTS.PURCHASES_RECEIPT_PDF(receiptId)}`,
        {
          method: "GET",
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      );

      if (!response.ok) {
        throw new Error("Failed to generate receipt PDF");
      }

      // Create blob and download
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `receipt_${receiptNumber}.pdf`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);

      toast({
        title: t("common.success"),
        description: `Receipt ${receiptNumber} PDF downloaded successfully`,
        status: "success",
        duration: 3000,
        isClosable: true,
      });
    } catch (err: any) {
      console.error("Error downloading receipt PDF:", err);
      toast({
        title: "Error",
        description: localText("Gagal mengunduh PDF penerimaan","Failed to download receipt PDF"),
        status: "error",
        duration: 3000,
        isClosable: true,
      });
    }
  };

  // Helper function to get valid account IDs
  const getValidAccountIds = async () => {
    try {
      console.log("🔍 Fetching valid account IDs for asset creation...");

      // Try to get available accounts
      const [fixedAssetRes, liabilityRes, depreciationRes] = await Promise.all([
        assetService.getFixedAssetAccounts().catch(() => ({ data: [] })),
        assetService.getLiabilityAccounts().catch(() => ({ data: [] })),
        assetService
          .getDepreciationExpenseAccounts()
          .catch(() => ({ data: [] })),
      ]);

      const fixedAssets = fixedAssetRes.data || [];
      const liabilities = liabilityRes.data || [];
      const depreciation = depreciationRes.data || [];

      console.log("📋 Available accounts:", {
        fixedAssets: fixedAssets.length,
        liabilities: liabilities.length,
        depreciation: depreciation.length,
      });

      return {
        assetAccountId: fixedAssets.length > 0 ? fixedAssets[0].id : undefined,
        liabilityAccountId:
          liabilities.length > 0 ? liabilities[0].id : undefined,
        depreciationAccountId:
          depreciation.length > 0 ? depreciation[0].id : undefined,
      };
    } catch (err) {
      console.warn(
        "⚠️ Could not fetch account IDs, using undefined (backend will use defaults)",
      );
      return {
        assetAccountId: undefined,
        liabilityAccountId: undefined,
        depreciationAccountId: undefined,
      };
    }
  };

  // NEW: Create assets from receipt items
  const createAssetsFromReceipt = async (
    purchase: Purchase,
    assetItems: any[],
    receiptNumber: string,
  ) => {
    try {
      console.log("📝 Starting asset creation process...", {
        purchase: purchase.code,
        assetItemsCount: assetItems.length,
      });
      const assetsCreated = [] as any[];
      const errors = [] as string[];

      // Load existing assets once for duplicate guard
      let existingAssets: any[] = [];
      try {
        const res = await assetService.getAssets();
        existingAssets = res.data || [];
      } catch (e) {
        console.warn(
          "⚠️ Could not load existing assets for duplicate guard. Proceeding without duplicate check.",
        );
      }
      const existingSerials = new Set<string>(
        existingAssets
          .map((a: any) =>
            (a.serial_number || "").toString().trim().toLowerCase(),
          )
          .filter((s: string) => !!s),
      );

      // Helper to detect duplicate by computed name + receipt reference in notes
      const isDuplicateByNameAndReceipt = (name: string) => {
        return existingAssets.some(
          (a: any) =>
            a.name === name &&
            typeof a.notes === "string" &&
            a.notes.includes(`Receipt ${receiptNumber}`),
        );
      };

      // Get valid account IDs first
      const accountIds = await getValidAccountIds();

      for (const receiptItem of assetItems) {
        console.log("🔧 Processing asset item:", receiptItem);

        // Find the corresponding purchase item
        const purchaseItem = purchase.purchase_items?.find(
          (p) => p.id === receiptItem.purchase_item_id,
        );

        if (!purchaseItem) {
          console.error(
            "❌ Purchase item not found for receipt item:",
            receiptItem.purchase_item_id,
          );
          continue;
        }

        console.log("✅ Found purchase item:", purchaseItem);

        // Calculate asset values
        const purchasePrice =
          purchaseItem.unit_price * receiptItem.quantity_received;
        const salvageValue =
          (purchasePrice * (receiptItem.asset_salvage_percentage || 10)) / 100;

        // Create asset payload aligned with AssetCreateRequest; let backend handle journals
        const assetName = `${purchaseItem.product?.name || "Asset"} (${purchase.code})`;

        // Parse user ID from auth context (backend requires user_id)
        let userIdNum: number | undefined = undefined;
        try {
          if (user?.id) {
            const parsed = parseInt(user.id, 10);
            if (!Number.isNaN(parsed) && parsed > 0) {
              userIdNum = parsed;
            }
          }
        } catch (e) {
          console.warn(
            "Could not parse user.id for asset creation",
            user?.id,
            e,
          );
        }

        const assetData = {
          // Core Asset Info
          name: assetName,
          category: receiptItem.asset_category || "Equipment",
          serial_number: receiptItem.serial_number || undefined,
          condition: receiptItem.condition || "Good",
          is_active: true,

          // Financial Info
          purchase_date: purchase.date,
          purchase_price: purchasePrice,
          salvage_value: salvageValue,
          useful_life: receiptItem.asset_useful_life || 5,
          depreciation_method: "STRAIGHT_LINE",

          // Notes (include references & vendor info here instead of extra fields)
          notes: `Auto-created from Purchase ${purchase.code}, Receipt ${receiptNumber}. Vendor: ${purchase.vendor?.name || "N/A"}. ${receiptItem.notes || ""}`,

          // Accounting links (optional, backend may fall back to defaults)
          asset_account_id: accountIds.assetAccountId,
          depreciation_account_id: accountIds.depreciationAccountId,

          // Backend-required context
          user_id: userIdNum,
          payment_method: "CREDIT",
        };

        console.log("📋 Asset data prepared:", assetData);

        try {
          // Duplicate guard: skip if serial exists OR name+receipt already present
          const serialKey = (assetData.serial_number || "")
            .toString()
            .trim()
            .toLowerCase();
          if (
            (serialKey && existingSerials.has(serialKey)) ||
            isDuplicateByNameAndReceipt(assetName)
          ) {
            console.warn("⏭️ Skipping duplicate asset creation for", {
              assetName,
              serial: serialKey,
            });
            continue;
          }

          // Use assetService to create asset
          console.log(
            "🚀 Calling assetService.createAsset with data:",
            assetData,
          );
          const newAsset = await assetService.createAsset(assetData);
          console.log(
            "✅ Asset created successfully via assetService:",
            newAsset,
          );
          assetsCreated.push(newAsset);
          // Update in-memory sets to prevent duplicates within the same run
          if (serialKey) existingSerials.add(serialKey);
          existingAssets.push({
            name: assetName,
            notes: assetData.notes,
            serial_number: assetData.serial_number,
          });
        } catch (apiError: any) {
          console.error("❌ AssetService Error:", apiError);
          const errorResponse = apiError.response?.data;
          let errorMessage = apiError.message || "Unknown error";

          // Handle specific account-related errors
          if (errorResponse?.details?.includes("foreign key constraint")) {
            errorMessage =
              "Account configuration error. Please check Chart of Accounts setup.";
          } else if (
            errorResponse?.details?.includes("fk_journal_lines_account")
          ) {
            errorMessage =
              "Invalid account IDs. Asset created without journal entries.";
          } else if (errorResponse?.error) {
            errorMessage = errorResponse.error;
          }

          console.error("❌ Detailed error:", {
            status: apiError.response?.status,
            data: errorResponse,
            message: errorMessage,
          });

          errors.push(
            `Asset for ${purchaseItem.product?.name}: ${errorMessage}`,
          );
        }
      }

      console.log("📊 Asset creation summary:", {
        created: assetsCreated.length,
        errors: errors.length,
      });

      if (assetsCreated.length > 0) {
        toast({
          title: "Assets Created Successfully! 🎉",
          description: `${assetsCreated.length} asset(s) automatically created from this receipt.`,
          status: "success",
          duration: 5000,
          isClosable: true,
        });
      }

      if (errors.length > 0) {
        console.error("⚠️ Asset creation errors:", errors);
        toast({
          title: "Partial Asset Creation",
          description: `${assetsCreated.length} assets created, ${errors.length} failed. Check console for details.`,
          status: "warning",
          duration: 7000,
          isClosable: true,
        });
      }
    } catch (err: any) {
      console.error("💥 Critical error in asset creation:", err);
      toast({
        title: "Asset Creation Error",
        description:
          "Receipt created successfully, but assets could not be created. Please create them manually.",
        status: "error",
        duration: 7000,
        isClosable: true,
      });
    }
  };

  // Handle download all receipts PDF
  const handleDownloadAllReceiptsPDF = async (purchase: Purchase) => {
    try {
      const response = await fetch(
        `${API_ENDPOINTS.PURCHASES_ALL_RECEIPTS_PDF(purchase.id)}`,
        {
          method: "GET",
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      );

      if (!response.ok) {
        throw new Error("Failed to generate combined receipts PDF");
      }

      // Create blob and download
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `receipts_${purchase.code}.pdf`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);

      toast({
        title: t("common.success"),
        description: `All receipts for ${purchase.code} downloaded successfully`,
        status: "success",
        duration: 3000,
        isClosable: true,
      });
    } catch (err: any) {
      console.error("Error downloading all receipts PDF:", err);
      toast({
        title: "Error",
        description: "Failed to download receipts PDF",
        status: "error",
        duration: 3000,
        isClosable: true,
      });
    }
  };

  const getPurchasePaymentProofRecord = (
    purchase?: Purchase | null,
  ): PurchasePayment | undefined => {
    return (purchase?.purchase_payments || []).find((payment) =>
      Boolean(payment.payment_proof_file_path),
    );
  };

  const requiresPaymentProofFile = (paymentMethod: string) => {
    return paymentMethod === "BANK_TRANSFER" || paymentMethod === "CHECK";
  };

  const handleDownloadPaymentProof = async (payment: PurchasePayment) => {
    try {
      await purchaseService.downloadPaymentProof(
        payment.id,
        payment.payment_proof_file_name || payment.payment_number,
      );
    } catch (err: any) {
      toast({
        title: "Gagal membuka bukti pembayaran bank",
        description:
          err.response?.data?.error ||
          err.message ||
          "Bukti pembayaran bank belum bisa diunduh.",
        status: "error",
        duration: 4000,
        isClosable: true,
      });
    }
  };

  const handleDownloadPurchaseRequestDocument = async (
    document: PurchaseRequestDocumentSummary,
  ) => {
    try {
      await purchaseRequestService.downloadDocument(document.id, document.file_name);
    } catch (err: any) {
      toast({
        title: "Gagal membuka dokumen realisasi",
        description:
          err.response?.data?.error ||
          err.message ||
          "Dokumen belum bisa diunduh.",
        status: "error",
        duration: 4000,
        isClosable: true,
      });
    }
  };

  const canUploadPaymentProofForPurchase = (purchase?: Purchase | null) => {
    if (!purchase || purchase.payment_method === "CREDIT") return false;
    return (
      roleNorm === "admin" ||
      isFinanceStaffRole(roleNorm) ||
      isFinanceManagerRole(roleNorm)
    );
  };

  const canUploadCreditPaymentProofForPurchase = (
    purchase?: Purchase | null,
  ) => {
    if (!purchase || purchase.payment_method !== "CREDIT") return false;
    return (
      roleNorm === "admin" ||
      isFinanceStaffRole(roleNorm) ||
      isFinanceManagerRole(roleNorm)
    );
  };

  const getLinkedPaymentId = (payment: PurchasePayment): number =>
    Number(payment.payment_id || payment.payment?.id || 0);

  const getPaymentTermId = (payment: PurchasePayment): number | null => {
    const value = payment.purchase_payment_term_id ?? payment.purchase_payment_term?.id;
    return value ? Number(value) : null;
  };

  const validateCreditPaymentProofFile = (file: File): boolean => {
    if (file.size <= 0) {
      toast({
        title: "File bukti pembayaran kosong",
        status: "warning",
        duration: 3500,
        isClosable: true,
      });
      return false;
    }
    if (file.size > MAX_PAYMENT_PROOF_SIZE) {
      toast({
        title: "Ukuran file terlalu besar",
        description: "Bukti pembayaran maksimal 20MB.",
        status: "error",
        duration: 4000,
        isClosable: true,
      });
      return false;
    }
    const extension = file.name.split(".").pop()?.toLowerCase() || "";
    if (!PAYMENT_PROOF_EXTENSIONS.includes(extension)) {
      toast({
        title: "Format file tidak didukung",
        description: "Gunakan PDF, JPG, PNG, atau WebP untuk bukti pembayaran.",
        status: "error",
        duration: 4000,
        isClosable: true,
      });
      return false;
    }
    return true;
  };

  const handleUploadCreditPaymentProof = async (
    purchase: Purchase,
    payment: PurchasePayment,
  ) => {
    const file = creditPaymentProofFiles[payment.id];
    const paymentId = getLinkedPaymentId(payment);
    if (!file) {
      toast({
        title: "Pilih file bukti pembayaran",
        description: "Pilih bukti untuk pembayaran termin ini terlebih dahulu.",
        status: "warning",
        duration: 3500,
        isClosable: true,
      });
      return;
    }
    if (!paymentId || !getPaymentTermId(payment)) {
      toast({
        title: "Pembayaran belum dapat ditautkan ke termin",
        description:
          "Riwayat pembayaran ini tidak memiliki relasi termin yang diperlukan untuk upload bukti dengan aman.",
        status: "warning",
        duration: 5000,
        isClosable: true,
      });
      return;
    }
    if (!validateCreditPaymentProofFile(file)) return;

    try {
      setUploadingCreditPaymentProofId(payment.id);
      await purchaseService.uploadCreditPurchasePaymentProof(
        purchase.id,
        paymentId,
        file,
      );
      const detailResponse = await purchaseService.getById(purchase.id);
      setSelectedPurchase(detailResponse);
      setCreditPaymentProofFiles((current) => ({
        ...current,
        [payment.id]: null,
      }));
      await fetchPurchases();
      toast({
        title: "Bukti pembayaran termin tersimpan",
        description:
          "Bukti telah tertaut ke pembayaran dan termin yang dipilih, tanpa mengubah jurnal atau saldo.",
        status: "success",
        duration: 4500,
        isClosable: true,
      });
    } catch (err: any) {
      toast({
        title: "Gagal upload bukti pembayaran termin",
        description:
          err.response?.data?.error ||
          err.message ||
          "Bukti pembayaran termin belum bisa diunggah.",
        status: "error",
        duration: 5000,
        isClosable: true,
      });
    } finally {
      setUploadingCreditPaymentProofId(null);
    }
  };

  const handleUploadPaymentProofForPurchase = async (
    purchase?: Purchase | null,
  ) => {
    if (!purchase) return;
    if (!paymentProofFile) {
      toast({
        title: "Pilih file bukti pembayaran",
        description:
          "Upload slip/transfer proof terlebih dahulu sebelum menyimpan.",
        status: "warning",
        duration: 3500,
        isClosable: true,
      });
      return;
    }

    try {
      setUploadingPaymentProof(true);
      await purchaseService.uploadPaymentProof(purchase.id, paymentProofFile);
      const detailResponse = await purchaseService.getById(purchase.id);
      setSelectedPurchase(detailResponse);
      setPaymentProofFile(null);
      await fetchPurchases();
      toast({
        title: "Bukti pembayaran tersimpan",
        description:
          isFinanceManagerRole(roleNorm) &&
          ["APPROVED", "PAID", "COMPLETED"].includes(
            (purchase.status || "").toUpperCase(),
          )
            ? "Bukti pembayaran bank sudah diupload dan ditandai approved oleh Finance Manager."
            : ["APPROVED", "PAID", "COMPLETED"].includes(
                  (purchase.status || "").toUpperCase(),
                )
              ? "Bukti pembayaran bank sudah diupload dan menunggu review Finance Manager."
              : "Bukti pembayaran bank sudah diupload.",
        status: "success",
        duration: 4000,
        isClosable: true,
      });
    } catch (err: any) {
      toast({
        title: "Gagal upload bukti pembayaran",
        description:
          err.response?.data?.error ||
          err.message ||
          "Bukti pembayaran bank belum bisa diupload.",
        status: "error",
        duration: 5000,
        isClosable: true,
      });
    } finally {
      setUploadingPaymentProof(false);
    }
  };

  const handleReviewPaymentProofForPurchase = async (
    payment: PurchasePayment,
    status: "APPROVED" | "REJECTED",
  ) => {
    if (!selectedPurchase) return;

    try {
      setReviewingPaymentProofId(payment.id);
      const reviewedPayment = await purchaseService.reviewPaymentProof(
        payment.id,
        {
          status,
          notes:
            status === "APPROVED"
              ? "Bukti pembayaran bank sudah diverifikasi Finance Manager"
              : "Bukti pembayaran bank perlu diperbaiki",
        },
      );
      const detailResponse = await purchaseService.getById(selectedPurchase.id);
      setSelectedPurchase({
        ...detailResponse,
        purchase_payments: (detailResponse.purchase_payments || []).map((item) =>
          item.id === reviewedPayment.id ? reviewedPayment : item,
        ),
      });
      await fetchPurchases();
      toast({
        title:
          status === "APPROVED"
            ? "Bukti pembayaran disetujui"
            : "Bukti pembayaran ditolak",
        description:
          status === "APPROVED"
            ? "Bukti bank sekarang bisa tampil dan diunduh dari halaman PR."
            : "Finance Staff perlu mengganti bukti pembayaran bank.",
        status: status === "APPROVED" ? "success" : "warning",
        duration: 4500,
        isClosable: true,
      });
    } catch (err: any) {
      toast({
        title: "Review bukti pembayaran gagal",
        description:
          err.response?.data?.error ||
          err.message ||
          "Status bukti pembayaran belum bisa diperbarui.",
        status: "error",
        duration: 5000,
        isClosable: true,
      });
    } finally {
      setReviewingPaymentProofId(null);
    }
  };

  const renderExistingPurchasePaymentProofUpload = (
    purchase?: Purchase | null,
  ) => {
    if (!canUploadPaymentProofForPurchase(purchase)) return null;

    const proofRequired = requiresPaymentProofFile(
      purchase?.payment_method || "",
    );

    return (
      <Box
        mt={4}
        p={3}
        borderWidth="1px"
        borderRadius="md"
        borderColor={borderColor}
        bg={inputBg}
      >
        <FormControl isRequired={proofRequired}>
          <FormLabel fontSize="sm" fontWeight="medium">
            <HStack as="span" spacing={1.5}>
              <Icon as={FiUpload} />
              <Text as="span">
                {getPurchasePaymentProofRecord(purchase)
                  ? "Ganti Bukti Pembayaran Bank"
                  : "Upload Bukti Pembayaran Bank"}
              </Text>
            </HStack>
          </FormLabel>
          <Input
            type="file"
            accept={PAYMENT_PROOF_ACCEPT}
            size="sm"
            pt={1}
            onChange={(e) => setPaymentProofFile(e.target.files?.[0] || null)}
          />
          <FormHelperText fontSize="xs">
            {isFinanceManagerRole(roleNorm)
              ? "Fallback untuk data lama: FM dapat upload bukti bank jika finance staff belum sempat mengunggah."
              : "Finance Staff dapat upload bukti pembayaran untuk purchase yang sudah terlanjur dibuat."}
          </FormHelperText>
        </FormControl>
        <Flex
          mt={3}
          gap={3}
          align={{ base: "stretch", md: "center" }}
          justify="space-between"
          direction={{ base: "column", md: "row" }}
        >
          <Box minW={0} flex="1">
            {paymentProofFile ? (
              <Badge
                colorScheme="blue"
                variant="subtle"
                display="block"
                maxW="100%"
                px={2}
                py={1}
                whiteSpace="normal"
                overflowWrap="anywhere"
                wordBreak="break-word"
                lineHeight="short"
              >
                File dipilih: {paymentProofFile.name}
              </Badge>
            ) : (
              <Text fontSize="xs" color={textSecondary}>
                Format PDF/JPG/PNG/WEBP, maksimal 20MB.
              </Text>
            )}
          </Box>
          <Button
            size="sm"
            colorScheme="blue"
            leftIcon={<FiUpload />}
            flexShrink={0}
            isDisabled={!paymentProofFile}
            isLoading={uploadingPaymentProof}
            onClick={() => handleUploadPaymentProofForPurchase(purchase)}
          >
            Upload
          </Button>
        </Flex>
      </Box>
    );
  };

  const renderPaymentProofUpload = (purchase?: Purchase | null) => {
    if (formData.payment_method === "CREDIT") return null;

    const existingProof = getPurchasePaymentProofRecord(purchase);
    const proofRequired = requiresPaymentProofFile(formData.payment_method);

    return (
      <FormControl mt={4} isRequired={proofRequired}>
        <FormLabel fontSize="sm" fontWeight="medium">
          <HStack as="span" spacing={1.5}>
            <Icon as={FiUpload} />
            <Text as="span">Bukti Pembayaran Bank</Text>
          </HStack>
        </FormLabel>
        <Input
          type="file"
          accept={PAYMENT_PROOF_ACCEPT}
          size="sm"
          pt={1}
          onChange={(e) => setPaymentProofFile(e.target.files?.[0] || null)}
        />
        <FormHelperText fontSize="xs">
          {proofRequired
            ? "Wajib untuk Bank Transfer/Check. Format PDF/JPG/PNG/WEBP, maksimal 20MB."
            : "Opsional untuk cash payment. Format PDF/JPG/PNG/WEBP, maksimal 20MB."}
        </FormHelperText>
        {(paymentProofFile || existingProof) && (
          <Flex mt={2} gap={2} align="center" wrap="wrap" minW={0}>
            {paymentProofFile && (
              <Badge
                colorScheme="blue"
                variant="subtle"
                maxW="100%"
                whiteSpace="normal"
                overflowWrap="anywhere"
                wordBreak="break-word"
                lineHeight="short"
              >
                File baru: {paymentProofFile.name}
              </Badge>
            )}
            {existingProof && (
              <>
                <Badge
                  colorScheme="green"
                  variant="subtle"
                  maxW="100%"
                  whiteSpace="normal"
                  overflowWrap="anywhere"
                  wordBreak="break-word"
                  lineHeight="short"
                >
                  Tersimpan:{" "}
                  {existingProof.payment_proof_file_name ||
                    existingProof.payment_number}
                </Badge>
                <Button
                  size="xs"
                  variant="outline"
                  colorScheme="green"
                  leftIcon={<FiDownload />}
                  onClick={() => handleDownloadPaymentProof(existingProof)}
                >
                  Download
                </Button>
              </>
            )}
          </Flex>
        )}
      </FormControl>
    );
  };

  const isScopedPrePostingRevisionEdit =
    (selectedPurchase?.status || "").toUpperCase() ===
      "PENDING_FINANCE_REVISION" &&
    activePrePostingRevision?.status === "OPEN_FOR_FINANCE";
  const prePostingRevisionScopes = getPurchasePrePostingRevisionEditScopes(
    activePrePostingRevision,
  );
  const revisionScopeAllows = (
    scope: PurchasePrePostingRevisionEditScope,
  ) => !isScopedPrePostingRevisionEdit || prePostingRevisionScopes.has(scope);
  const activePrePostingRevisionScopeLabels = Array.from(
    prePostingRevisionScopes,
  ).map((scope) => purchasePrePostingRevisionScopeLabels[scope]);
  const isLinkedPurchaseRequest = Boolean(selectedPurchase?.purchase_request_id);
  const selectedPurchaseRequestVendorId =
    selectedPurchase?.purchase_request?.vendor_id ??
    selectedPurchase?.purchase_request?.vendor?.id ??
    null;
  const selectedPurchaseRequestVendor =
    selectedPurchase?.purchase_request?.vendor ??
    vendors.find((vendor) => vendor.id === selectedPurchaseRequestVendorId) ??
    null;
  const isVendorDifferentFromLinkedPurchaseRequest =
    isLinkedPurchaseRequest &&
    selectedPurchaseRequestVendorId != null &&
    Number(formData.vendor_id || 0) !== Number(selectedPurchaseRequestVendorId);
  const hasEditableScopedPrePostingRevisionScope =
    !isScopedPrePostingRevisionEdit ||
    revisionScopeAllows("TRANSACTION_DATE") ||
    revisionScopeAllows("VENDOR") ||
    revisionScopeAllows("ITEMS_AND_AMOUNT") ||
    revisionScopeAllows("TAX_AND_COST") ||
    revisionScopeAllows("PAYMENT_CONFIGURATION") ||
    revisionScopeAllows("OTHER") ||
    (revisionScopeAllows("PROJECT") && !isLinkedPurchaseRequest);
  const currentScopedStandaloneProjectId =
    selectedPurchase?.project_id?.toString() || "";
  const isScopedStandaloneProjectChanged =
    isScopedPrePostingRevisionEdit &&
    revisionScopeAllows("PROJECT") &&
    !isLinkedPurchaseRequest &&
    formData.project_id !== currentScopedStandaloneProjectId;
  const scopedStandaloneProjectOptions = (() => {
    const currentProjectId = formData.project_id;
    const activeOrCurrentProjects = projects.filter((project) => {
      const isCurrentProject =
        Boolean(currentProjectId) &&
        project.id?.toString() === currentProjectId;
      return (
        isCurrentProject ||
        (project.status || "").toString().toUpperCase() === "ACTIVE"
      );
    });
    const currentPurchaseProject = selectedPurchase?.project;
    const currentProjectIsMissingFromOptions =
      Boolean(currentProjectId) &&
      currentPurchaseProject?.id?.toString() === currentProjectId &&
      !activeOrCurrentProjects.some(
        (project) => project.id?.toString() === currentProjectId,
      );

    return currentProjectIsMissingFromOptions
      ? [currentPurchaseProject, ...activeOrCurrentProjects]
      : activeOrCurrentProjects;
  })();
  const existingEditPaymentProof = getPurchasePaymentProofRecord(selectedPurchase);
  const hasPreliminaryEditPaymentProof = Boolean(
    existingEditPaymentProof && !getLinkedPaymentId(existingEditPaymentProof),
  );
  const isScopedVendorChanged =
    isScopedPrePostingRevisionEdit &&
    revisionScopeAllows("VENDOR") &&
    Number(formData.vendor_id || 0) !== Number(selectedPurchase?.vendor_id || 0);
  const requiresPaymentProofVendorChangeConfirmation = Boolean(
    isScopedVendorChanged && existingEditPaymentProof,
  );

  const closeEditPurchase = () => {
    setActivePrePostingRevision(null);
    setConfirmProvisionalPaymentProof(false);
    setTaxInvoiceFiles([]);
    onEditClose();
  };

  const getPurchaseItemFormLabel = (
    item: PurchaseItemFormData,
    index: number,
  ) => {
    const itemType = (item.item_type || "INVENTORY").toUpperCase();
    const product = products.find(
      (candidate) => candidate.id?.toString() === item.product_id,
    );
    const label =
      item.description?.trim() ||
      product?.name ||
      (itemType === "EXPENSE" ? "Beban/Jasa tanpa deskripsi" : "Item tanpa nama");
    return `${index + 1}. ${label}`;
  };

  const savedTaxInvoiceReferences = new Set(
    (selectedPurchase?.documents || [])
      .filter(
        (document) =>
          (document.document_type || "").toUpperCase() ===
          TAX_INVOICE_DOCUMENT_TYPE,
      )
      .map((document) =>
        normalizeTaxInvoiceReference(document.reference_number),
      )
      .filter(Boolean),
  );

  const pruneQueuedTaxInvoiceFiles = (
    allocations: PurchaseTaxAllocationFormData[],
  ) => {
    const referencedNumbers = new Set(
      allocations
        .map((allocation) =>
          normalizeTaxInvoiceReference(allocation.tax_invoice_number),
        )
        .filter(Boolean),
    );
    setTaxInvoiceFiles((previous) =>
      previous.filter((entry) => referencedNumbers.has(entry.referenceNumber)),
    );
  };

  const handleTaxInvoiceFilesChange = (
    allocationIndex: number,
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const referenceNumber = normalizeTaxInvoiceReference(
      formData.tax_allocations[allocationIndex]?.tax_invoice_number,
    );
    if (!referenceNumber) {
      toast({
        title: "Nomor faktur pajak wajib diisi",
        description:
          "Isi nomor faktur pajak pada baris ini sebelum memilih file lampiran.",
        status: "warning",
        duration: 4000,
        isClosable: true,
      });
      event.target.value = "";
      return;
    }

    const files = Array.from(event.target.files || []);
    if (files.length === 0) return;

    const invalidFile = files.find((file) => {
      const extension = file.name.split(".").pop()?.toLowerCase() || "";
      return (
        file.size > MAX_TAX_INVOICE_SIZE ||
        !PAYMENT_PROOF_EXTENSIONS.includes(extension)
      );
    });
    if (invalidFile) {
      toast({
        title: "Faktur pajak tidak valid",
        description:
          "Gunakan PDF/JPG/PNG/WebP dengan ukuran maksimal 20 MB per file.",
        status: "error",
        duration: 5000,
        isClosable: true,
      });
      event.target.value = "";
      return;
    }

    setTaxInvoiceFiles((previous) => {
      const existing = new Set(
        previous.map(
          (entry) =>
            `${entry.referenceNumber}:${entry.file.name}:${entry.file.size}:${entry.file.lastModified}`,
        ),
      );
      return [
        ...previous,
        ...files.flatMap((file) => {
          const key = `${referenceNumber}:${file.name}:${file.size}:${file.lastModified}`;
          if (existing.has(key)) return [];
          existing.add(key);
          return [{ file, referenceNumber }];
        }),
      ];
    });
    event.target.value = "";
  };

  const validateComponentVAT = (): string | null => {
    if (formData.vat_treatment !== "COMPONENT_DPP_NILAI_LAIN") {
      return null;
    }
    if (formData.tax_allocations.length === 0) {
      return "Tambahkan minimal satu komponen dasar PPN.";
    }

    const dppByItemIndex = new Map<number, number>();
    const taxInvoiceNumbers = new Set<string>();
    for (let index = 0; index < formData.tax_allocations.length; index += 1) {
      const allocation = formData.tax_allocations[index];
      const itemIndex = Number(allocation.purchase_item_index);
      const dppAmount = parsePurchaseNumericInput(allocation.dpp_amount);
      const ppnRate = parsePurchaseRateInput(allocation.ppn_rate);
      const ppnAmount = parsePurchaseNumericInput(allocation.ppn_amount);

      if (
        !allocation.purchase_item_index ||
        !Number.isInteger(itemIndex) ||
        itemIndex < 0 ||
        !formData.items[itemIndex]
      ) {
        return `Pilih item sumber untuk baris PPN ${index + 1}.`;
      }
      if (dppAmount <= 0 || ppnRate <= 0 || ppnRate > 100 || ppnAmount < 0) {
        return `Nominal atau tarif PPN pada baris ${index + 1} tidak valid.`;
      }
      if (!allocation.tax_invoice_number.trim() || !allocation.tax_invoice_date) {
        return `Nomor dan tanggal faktur pajak wajib diisi pada baris ${index + 1}.`;
      }
      taxInvoiceNumbers.add(
        normalizeTaxInvoiceReference(allocation.tax_invoice_number),
      );

      const sourceAmount = getPurchaseFormItemTaxSourceAmount(
        formData,
        formData.items[itemIndex],
      );
      const expectedDPP = Math.round((sourceAmount * 11) / 12);
      const expectedPPN = dppAmount * (ppnRate / 100);
      if (
        (Math.abs(dppAmount - expectedDPP) > 1 ||
          Math.abs(ppnAmount - expectedPPN) > 1) &&
        !allocation.notes.trim()
      ) {
        return `DPP atau PPN pada baris ${index + 1} berbeda dari perhitungan sistem. Isi catatan alasan selisih.`;
      }
      dppByItemIndex.set(
        itemIndex,
        (dppByItemIndex.get(itemIndex) || 0) + dppAmount,
      );
    }

    const queuedTaxInvoiceReferences = new Set(
      taxInvoiceFiles.map((entry) => entry.referenceNumber),
    );
    const missingTaxInvoiceReferences = Array.from(taxInvoiceNumbers).filter(
      (referenceNumber) =>
        !savedTaxInvoiceReferences.has(referenceNumber) &&
        !queuedTaxInvoiceReferences.has(referenceNumber),
    );
    if (missingTaxInvoiceReferences.length > 0) {
      return `Upload faktur pajak untuk nomor: ${missingTaxInvoiceReferences.join(", ")}.`;
    }

    for (const [itemIndex, totalDPP] of dppByItemIndex.entries()) {
      const sourceAmount = getPurchaseFormItemTaxSourceAmount(
        formData,
        formData.items[itemIndex],
      );
      if (totalDPP > sourceAmount + 1) {
        return `Total DPP untuk ${getPurchaseItemFormLabel(formData.items[itemIndex], itemIndex)} tidak boleh melebihi nilai komponen ${formatCurrency(sourceAmount)}.`;
      }
    }
    return null;
  };

  const buildTaxAllocationsPayload = (useItemIndex: boolean) =>
    formData.tax_allocations.map((allocation) => {
      const payload = {
        ...(allocation.id ? { id: allocation.id } : {}),
        tax_treatment: "DPP_NILAI_LAIN" as const,
        dpp_amount: parsePurchaseNumericInput(allocation.dpp_amount),
        ppn_rate: parsePurchaseRateInput(allocation.ppn_rate),
        ppn_amount: parsePurchaseNumericInput(allocation.ppn_amount),
        is_creditable: allocation.is_creditable,
        tax_invoice_number: normalizeTaxInvoiceReference(
          allocation.tax_invoice_number,
        ),
        tax_invoice_date: `${allocation.tax_invoice_date}T00:00:00Z`,
        notes: allocation.notes.trim() || undefined,
      };

      return useItemIndex || !allocation.purchase_item_id
        ? {
            ...payload,
            purchase_item_index: Number(allocation.purchase_item_index),
          }
        : {
            ...payload,
            purchase_item_id: allocation.purchase_item_id,
        };
    });

  const uploadQueuedTaxInvoices = async (purchaseId: number) => {
    if (taxInvoiceFiles.length === 0) return 0;
    for (const entry of taxInvoiceFiles) {
      await purchaseService.uploadTaxInvoice(
        purchaseId,
        entry.file,
        entry.referenceNumber,
      );
    }
    const count = taxInvoiceFiles.length;
    setTaxInvoiceFiles([]);
    return count;
  };

  const renderComponentVATConfiguration = () => {
    if (formData.vat_treatment !== "COMPONENT_DPP_NILAI_LAIN") {
      return null;
    }

    const totalPPN = calculatePurchaseFormPPNAmount(formData, 0);
    const totalDPP = formData.tax_allocations.reduce(
      (total, allocation) =>
        total + parsePurchaseNumericInput(allocation.dpp_amount),
      0,
    );

    return (
      <Box
        mt={4}
        p={4}
        borderWidth="1px"
        borderColor="blue.200"
        borderRadius="md"
        bg="blue.50"
      >
        <VStack align="stretch" spacing={4}>
          <Box>
            <Text fontWeight="semibold" fontSize="sm" color="blue.700">
              {localText("PPN berdasarkan komponen / DPP Nilai Lain","VAT by component or alternative tax base")}
            </Text>
            <Text fontSize="xs" color="blue.700" mt={1}>
              Pilih komponen yang menjadi dasar PPN. DPP dan PPN mengikuti faktur pajak, bukan subtotal seluruh Purchase.
            </Text>
          </Box>

          {formData.tax_allocations.map((allocation, allocationIndex) => {
            const itemIndex = Number(allocation.purchase_item_index);
            const hasSelectedSourceItem =
              Boolean(allocation.purchase_item_index) &&
              Number.isInteger(itemIndex) &&
              Boolean(formData.items[itemIndex]);
            const sourceAmount = hasSelectedSourceItem
              ? getPurchaseFormItemTaxSourceAmount(
                  formData,
                  formData.items[itemIndex],
                )
              : 0;
            const expectedPPN =
              parsePurchaseNumericInput(allocation.dpp_amount) *
              (parsePurchaseRateInput(allocation.ppn_rate) / 100);
            const ppnDifference =
              parsePurchaseNumericInput(allocation.ppn_amount) - expectedPPN;
            const taxInvoiceReference = normalizeTaxInvoiceReference(
              allocation.tax_invoice_number,
            );
            const hasSavedTaxInvoiceForAllocation =
              Boolean(taxInvoiceReference) &&
              savedTaxInvoiceReferences.has(taxInvoiceReference);
            const queuedTaxInvoiceFilesForAllocation = taxInvoiceFiles.filter(
              (entry) => entry.referenceNumber === taxInvoiceReference,
            );

            return (
              <Box
                key={allocation.id || `new-${allocationIndex}`}
                p={3}
                borderWidth="1px"
                borderColor="blue.200"
                borderRadius="md"
                bg="white"
              >
                <Flex justify="space-between" align="center" mb={3}>
                  <Text fontSize="sm" fontWeight="semibold">
                    Faktur Pajak {allocationIndex + 1}
                  </Text>
                  <IconButton
                    aria-label={`Hapus faktur pajak ${allocationIndex + 1}`}
                    size="xs"
                    colorScheme="red"
                    variant="ghost"
                    icon={<FiTrash2 />}
                    onClick={() => {
                      const nextAllocations = formData.tax_allocations.filter(
                        (_, index) => index !== allocationIndex,
                      );
                      pruneQueuedTaxInvoiceFiles(nextAllocations);
                      setFormData((previous) => ({
                        ...previous,
                        tax_allocations: nextAllocations,
                      }));
                    }}
                  />
                </Flex>
                <SimpleGrid columns={{ base: 1, md: 3 }} spacing={3}>
                  <FormControl isRequired>
                    <FormLabel fontSize="xs">Komponen dasar PPN</FormLabel>
                    <Select
                      size="sm"
                      placeholder="Pilih komponen"
                      value={allocation.purchase_item_index}
                      onChange={(event) =>
                        setFormData((previous) => ({
                          ...previous,
                          tax_allocations: previous.tax_allocations.map(
                            (row, index) =>
                              index === allocationIndex
                                ? {
                                  ...row,
                                    purchase_item_index: event.target.value,
                                    purchase_item_id:
                                      selectedPurchase?.purchase_items?.[
                                        Number(event.target.value)
                                      ]?.id,
                                  }
                                : row,
                          ),
                        }))
                      }
                    >
                      {formData.items.map((item, itemIndex) => (
                        <option key={itemIndex} value={itemIndex}>
                          {getPurchaseItemFormLabel(item, itemIndex)} — {formatCurrency(getPurchaseFormItemTaxSourceAmount(formData, item))}
                        </option>
                      ))}
                    </Select>
                    {hasSelectedSourceItem && (
                      <FormHelperText fontSize="xs">
                        Nilai komponen: {formatCurrency(sourceAmount)}
                      </FormHelperText>
                    )}
                  </FormControl>
                  <FormControl isRequired>
                    <FormLabel fontSize="xs">DPP pada faktur (Rp)</FormLabel>
                    <CurrencyInput
                      value={parsePurchaseNumericInput(allocation.dpp_amount)}
                      onChange={(value) =>
                        setFormData((previous) => ({
                          ...previous,
                          tax_allocations: previous.tax_allocations.map(
                            (row, index) =>
                              index === allocationIndex
                                ? { ...row, dpp_amount: value.toString() }
                                : row,
                          ),
                        }))
                      }
                      min={0}
                      size="sm"
                    />
                  </FormControl>
                  <FormControl isRequired>
                    <FormLabel fontSize="xs">Tarif PPN (%)</FormLabel>
                    <NumberInput
                      value={allocation.ppn_rate}
                      onChange={(value) =>
                        setFormData((previous) => ({
                          ...previous,
                          tax_allocations: previous.tax_allocations.map(
                            (row, index) =>
                              index === allocationIndex
                                ? { ...row, ppn_rate: value }
                                : row,
                          ),
                        }))
                      }
                      min={0}
                      max={100}
                      step={0.01}
                      size="sm"
                    >
                      <NumberInputField />
                      <NumberInputStepper>
                        <NumberIncrementStepper />
                        <NumberDecrementStepper />
                      </NumberInputStepper>
                    </NumberInput>
                  </FormControl>
                  <FormControl isRequired>
                    <FormLabel fontSize="xs">PPN pada faktur (Rp)</FormLabel>
                    <CurrencyInput
                      value={parsePurchaseNumericInput(allocation.ppn_amount)}
                      onChange={(value) =>
                        setFormData((previous) => ({
                          ...previous,
                          tax_allocations: previous.tax_allocations.map(
                            (row, index) =>
                              index === allocationIndex
                                ? { ...row, ppn_amount: value.toString() }
                                : row,
                          ),
                        }))
                      }
                      min={0}
                      size="sm"
                    />
                    {Math.abs(ppnDifference) > 1 && (
                      <FormHelperText fontSize="xs" color="orange.600">
                        Selisih dengan DPP × tarif: {formatCurrency(ppnDifference)}. Isi catatan alasan.
                      </FormHelperText>
                    )}
                  </FormControl>
                  <FormControl isRequired>
                    <FormLabel fontSize="xs">Nomor faktur pajak</FormLabel>
                    <Input
                      size="sm"
                      value={allocation.tax_invoice_number}
                      onChange={(event) => {
                        const nextAllocations = formData.tax_allocations.map(
                          (row, index) =>
                            index === allocationIndex
                              ? {
                                  ...row,
                                  tax_invoice_number: event.target.value,
                                }
                              : row,
                        );
                        // A queued file is tied to the old invoice number.
                        // Remove it when that number is no longer referenced,
                        // so it cannot be uploaded against the wrong invoice.
                        pruneQueuedTaxInvoiceFiles(nextAllocations);
                        setFormData((previous) => ({
                          ...previous,
                          tax_allocations: nextAllocations,
                        }));
                      }}
                    />
                  </FormControl>
                  <FormControl isRequired>
                    <FormLabel fontSize="xs">Tanggal faktur pajak</FormLabel>
                    <Input
                      type="date"
                      size="sm"
                      value={allocation.tax_invoice_date}
                      onChange={(event) =>
                        setFormData((previous) => ({
                          ...previous,
                          tax_allocations: previous.tax_allocations.map(
                            (row, index) =>
                              index === allocationIndex
                                ? {
                                    ...row,
                                    tax_invoice_date: event.target.value,
                                  }
                                : row,
                          ),
                        }))
                      }
                    />
                  </FormControl>
                </SimpleGrid>
                <Checkbox
                  mt={3}
                  isChecked={allocation.is_creditable}
                  onChange={(event) =>
                    setFormData((previous) => ({
                      ...previous,
                      tax_allocations: previous.tax_allocations.map(
                        (row, index) =>
                          index === allocationIndex
                            ? {
                                ...row,
                                is_creditable: event.target.checked,
                              }
                            : row,
                      ),
                    }))
                  }
                >
                  <Text fontSize="sm">PPN dapat dikreditkan (masuk PPN Masukan)</Text>
                </Checkbox>
                {!allocation.is_creditable && (
                  <Text fontSize="xs" color="orange.700" mt={1}>
                    PPN tidak dapat dikreditkan akan ditambahkan ke biaya atau nilai item sumber oleh sistem.
                  </Text>
                )}
                <FormControl mt={3} isRequired={Math.abs(ppnDifference) > 1}>
                  <FormLabel fontSize="xs">Catatan / alasan selisih</FormLabel>
                  <Textarea
                    size="sm"
                    rows={2}
                    placeholder="Wajib jika nominal faktur berbeda dari perhitungan DPP × tarif"
                    value={allocation.notes}
                    onChange={(event) =>
                      setFormData((previous) => ({
                        ...previous,
                        tax_allocations: previous.tax_allocations.map(
                          (row, index) =>
                            index === allocationIndex
                              ? { ...row, notes: event.target.value }
                              : row,
                        ),
                      }))
                    }
                  />
                </FormControl>
                <FormControl
                  mt={3}
                  isRequired={
                    !hasSavedTaxInvoiceForAllocation &&
                    queuedTaxInvoiceFilesForAllocation.length === 0
                  }
                >
                  <FormLabel fontSize="xs">Lampiran faktur pajak</FormLabel>
                  <Input
                    type="file"
                    accept={TAX_INVOICE_ACCEPT}
                    multiple
                    onChange={(event) =>
                      handleTaxInvoiceFilesChange(allocationIndex, event)
                    }
                    isDisabled={!taxInvoiceReference}
                    size="sm"
                  />
                  <FormHelperText fontSize="xs">
                    {taxInvoiceReference
                      ? `File ini akan diikat ke nomor faktur ${taxInvoiceReference}. PDF/JPG/PNG/WebP, maksimal 20 MB per file.`
                      : "Isi nomor faktur pajak terlebih dahulu sebelum memilih file."}
                  </FormHelperText>
                  {hasSavedTaxInvoiceForAllocation && (
                    <Badge colorScheme="green" mt={2}>
                      Faktur pajak tersimpan untuk {taxInvoiceReference}
                    </Badge>
                  )}
                  {queuedTaxInvoiceFilesForAllocation.length > 0 && (
                    <VStack align="start" spacing={1} mt={2}>
                      {queuedTaxInvoiceFilesForAllocation.map((entry) => (
                        <HStack
                          key={`${entry.referenceNumber}-${entry.file.name}-${entry.file.size}-${entry.file.lastModified}`}
                          spacing={2}
                        >
                          <Badge
                            colorScheme="blue"
                            maxW="420px"
                            whiteSpace="normal"
                          >
                            {entry.file.name} ({formatFileSize(entry.file.size)})
                          </Badge>
                          <IconButton
                            aria-label={`Hapus ${entry.file.name}`}
                            size="xs"
                            variant="ghost"
                            colorScheme="red"
                            icon={<FiTrash2 />}
                            onClick={() =>
                              setTaxInvoiceFiles((previous) =>
                                previous.filter(
                                  (candidate) => candidate !== entry,
                                ),
                              )
                            }
                          />
                        </HStack>
                      ))}
                    </VStack>
                  )}
                </FormControl>
              </Box>
            );
          })}

          <Button
            size="sm"
            variant="outline"
            colorScheme="blue"
            alignSelf="start"
            leftIcon={<FiPlus />}
            onClick={() =>
              setFormData((previous) => ({
                ...previous,
                tax_allocations: [
                  ...previous.tax_allocations,
                  createPurchaseTaxAllocationFormData(),
                ],
              }))
            }
          >
            Tambah faktur / komponen PPN
          </Button>

          <Flex justify="flex-end">
            <Text fontSize="sm" fontWeight="semibold" color="blue.700">
              Total DPP: {formatCurrency(totalDPP)} · Total PPN: {formatCurrency(totalPPN)}
            </Text>
          </Flex>
        </VStack>
      </Box>
    );
  };

  // Handle edit purchase
  const handleEdit = async (purchase: Purchase) => {
    try {
      // Fetch detailed purchase data for editing
      const detailResponse = await purchaseService.getById(purchase.id);
      // Tax invoices are stored as purchase documents rather than embedded in
      // the normal detail preload. Load them so an existing special-VAT draft
      // is not forced to upload the same document again on every edit.
      detailResponse.documents = await purchaseService
        .listDocuments(purchase.id)
        .catch(() => detailResponse.documents || []);
      let activeRevision: PurchasePrePostingRevision | null = null;
      if (
        (detailResponse.status || "").toUpperCase() ===
        "PENDING_FINANCE_REVISION"
      ) {
        const revisions = await purchaseService.listPrePostingRevisions(
          detailResponse.id,
        );
        activeRevision =
          revisions.find((revision) => revision.status === "OPEN_FOR_FINANCE") ||
          null;
        if (!activeRevision) {
          throw new Error(
            "Ruang lingkup revisi aktif tidak ditemukan. Muat ulang purchase atau minta Finance Manager membuka revisi kembali.",
          );
        }
        if (getPurchasePrePostingRevisionEditScopes(activeRevision).size === 0) {
          throw new Error(
            "Ruang lingkup revisi aktif tidak valid. Minta Finance Manager membuka revisi dengan bagian yang jelas.",
          );
        }
      }

      setSelectedPurchase(detailResponse);
      setActivePrePostingRevision(activeRevision);
      setPaymentProofFile(null);
      setTaxInvoiceFiles([]);
      setConfirmProvisionalPaymentProof(false);
      shouldHydrateCreatePpnRateRef.current = false;

      // Set form data for editing
      setFormData({
        vendor_id: detailResponse.vendor_id?.toString() || "",
        purchase_request_id:
          detailResponse.purchase_request_id?.toString() || "",
        project_id: detailResponse.project_id?.toString() || "",
        date: detailResponse.date.split("T")[0], // Format for date input
        due_date: detailResponse.due_date
          ? detailResponse.due_date.split("T")[0]
          : "",
        notes: detailResponse.notes || "",
        discount: detailResponse.discount?.toString() || "0",
        tax: detailResponse.tax?.toString() || "0",
        // Tax additions (Penambahan)
        ppn_rate:
          detailResponse.ppn_rate?.toString() || defaultTaxRate.toString(),
        vat_treatment: getPurchaseVATTreatment(detailResponse),
        tax_allocations: (detailResponse.tax_allocations || []).map(
          (allocation) =>
            mapPurchaseTaxAllocationToFormData(
              allocation,
              detailResponse.purchase_items,
            ),
        ),
        other_tax_additions:
          detailResponse.other_tax_additions?.toString() || "0",
        freight_cost: detailResponse.freight_cost?.toString() || "0",
        other_cost_amount: detailResponse.other_cost_amount?.toString() || "0",
        other_cost_description: detailResponse.other_cost_description || "",
        other_cost_account_id:
          detailResponse.other_cost_account_id?.toString() || "",
        // Tax deductions (Pemotongan)
        pph21_rate: detailResponse.pph21_rate?.toString() || "0",
        pph23_rate: detailResponse.pph23_rate?.toString() || "0",
        other_tax_deductions:
          detailResponse.other_tax_deductions?.toString() || "0",
        // Payment method fields
        payment_method: detailResponse.payment_method || "CREDIT",
        bank_account_id: detailResponse.bank_account_id?.toString() || "",
        credit_account_id: detailResponse.credit_account_id?.toString() || "",
        payment_reference: detailResponse.payment_reference || "",
        payment_terms: mapPaymentTermsToFormData(detailResponse.payment_terms),
        items: detailResponse.purchase_items?.map(
          mapPurchaseItemToFormData,
        ) || [
          createPurchaseItemFormData({
            product_id: "2",
            unit_price: "1000",
            expense_account_id: "1",
          }),
        ],
      });

      await Promise.all([
        fetchVendors(),
        fetchPurchaseRequests(detailResponse.id),
        fetchProjects(),
        fetchProductsList(),
        fetchExpenseAccounts(),
        fetchBankAccounts(),
        fetchCreditAccounts(),
      ]);
      onEditOpen();
    } catch (err: any) {
      setActivePrePostingRevision(null);
      toast({
        title: "Error",
        description:
          err?.response?.data?.error ||
          err?.message ||
          "Failed to fetch purchase details for editing",
        status: "error",
        duration: 3000,
        isClosable: true,
      });
    }
  };

  // Handle Finance Tax/Payment Config (read-only items, only tax & payment editable)
  const handleFinanceTaxConfig = async (purchase: Purchase) => {
    try {
      const detailResponse = await purchaseService.getById(purchase.id);
      setFinanceTaxPurchase(detailResponse);
      setFinanceTaxForm({
        ppn_rate:
          detailResponse.ppn_rate?.toString() ?? defaultTaxRate.toString(),
        other_tax_additions:
          detailResponse.other_tax_additions?.toString() ?? "0",
        freight_cost: detailResponse.freight_cost?.toString() ?? "0",
        other_cost_amount: detailResponse.other_cost_amount?.toString() ?? "0",
        other_cost_description: detailResponse.other_cost_description || "",
        other_cost_account_id:
          detailResponse.other_cost_account_id?.toString() || "",
        pph21_rate: detailResponse.pph21_rate?.toString() ?? "0",
        pph23_rate: detailResponse.pph23_rate?.toString() ?? "0",
        other_tax_deductions:
          detailResponse.other_tax_deductions?.toString() ?? "0",
        payment_method: detailResponse.payment_method || "CREDIT",
        bank_account_id: detailResponse.bank_account_id?.toString() || "",
        credit_account_id: detailResponse.credit_account_id?.toString() || "",
        payment_reference: detailResponse.payment_reference || "",
      });
      await fetchBankAccounts();
      await fetchCreditAccounts();
      onFinanceTaxOpen();
    } catch (err: any) {
      toast({
        title: "Error",
        description: "Gagal memuat detail purchase",
        status: "error",
        duration: 3000,
        isClosable: true,
      });
    }
  };

  // Calculate total payment amount including taxes for balance validation
  const calculateFinanceTaxTotal = () => {
    if (!financeTaxPurchase) return 0;
    const netBeforeTax =
      financeTaxPurchase.net_before_tax || financeTaxPurchase.total_amount || 0;
    const ppnRate = parsePurchaseRateInput(financeTaxForm.ppn_rate);
    const otherTaxAdditions =
      parseFloat(financeTaxForm.other_tax_additions) || 0;
    const freightCost = parseFloat(financeTaxForm.freight_cost) || 0;
    const otherCostAmount = parseFloat(financeTaxForm.other_cost_amount) || 0;
    const pph21Rate = parsePurchaseRateInput(financeTaxForm.pph21_rate);
    const pph23Rate = parsePurchaseRateInput(financeTaxForm.pph23_rate);
    const otherTaxDeductions =
      parseFloat(financeTaxForm.other_tax_deductions) || 0;

    const ppnAmount =
      financeTaxPurchase.vat_treatment === "COMPONENT_DPP_NILAI_LAIN"
        ? financeTaxPurchase.ppn_amount || 0
        : financeTaxPurchase.vat_treatment === "NONE"
          ? 0
          : netBeforeTax * (ppnRate / 100);
    const pph21Amount = netBeforeTax * (pph21Rate / 100);
    const pph23Amount = netBeforeTax * (pph23Rate / 100);

    return (
      netBeforeTax +
      freightCost +
      otherCostAmount +
      ppnAmount +
      otherTaxAdditions -
      pph21Amount -
      pph23Amount -
      otherTaxDeductions
    );
  };

  // Check if selected bank/cash account has sufficient balance
  const getSelectedBankAccount = (): BankAccount | undefined => {
    if (!financeTaxForm.bank_account_id) return undefined;
    return getEligibleBankAccounts().find(
      (a) => a.id.toString() === financeTaxForm.bank_account_id,
    );
  };

  const getEligibleBankAccounts = (): BankAccount[] => {
    if (financeTaxForm.payment_method === "CASH") {
      return bankAccounts.filter((a) => a.type === "CASH");
    }
    if (
      financeTaxForm.payment_method === "BANK_TRANSFER" ||
      financeTaxForm.payment_method === "CHECK"
    ) {
      return bankAccounts.filter((a) => a.type === "BANK");
    }
    return [];
  };

  const getPPhPaymentBankAccounts = (): BankAccount[] =>
    bankAccounts.filter((account) => {
      const currency = (account.currency || "IDR").toUpperCase();
      return currency === "IDR" && ["CASH", "BANK"].includes(account.type);
    });

  const isBalanceInsufficient = (): boolean => {
    const paymentMethod = financeTaxForm.payment_method;
    if (paymentMethod === "CREDIT") return false;
    const selectedAccount = getSelectedBankAccount();
    if (!selectedAccount) return false;
    const totalPayment = calculateFinanceTaxTotal();
    return getAccountBookBalance(selectedAccount) < totalPayment;
  };

  // Get accounts with sufficient balance for recommendations
  const getSufficientAccounts = (): BankAccount[] => {
    const totalPayment = calculateFinanceTaxTotal();
    return getEligibleBankAccounts().filter(
      (a) => getAccountBookBalance(a) >= totalPayment,
    );
  };

  const getAccountingCOAPaymentMethod = () =>
    isPendingFinalApprovalPurchase(accountingCOAPurchase)
      ? accountingCOAForm.payment_method
      : accountingCOAPurchase?.payment_method || "CREDIT";

  const calculateAccountingFinalReviewTotal = () => {
    if (!accountingCOAPurchase) return 0;
    const netBeforeTax =
      accountingCOAPurchase.net_before_tax ||
      accountingCOAPurchase.total_amount ||
      0;
    const ppnRate = parsePurchaseRateInput(accountingCOAForm.ppn_rate);
    const otherTaxAdditions =
      parseFloat(accountingCOAForm.other_tax_additions) || 0;
    const freightCost = parseFloat(accountingCOAForm.freight_cost) || 0;
    const otherCostAmount =
      parseFloat(accountingCOAForm.other_cost_amount) || 0;
    const pph21Rate = parsePurchaseRateInput(accountingCOAForm.pph21_rate);
    const pph23Rate = parsePurchaseRateInput(accountingCOAForm.pph23_rate);
    const otherTaxDeductions =
      parseFloat(accountingCOAForm.other_tax_deductions) || 0;

    return (
      netBeforeTax +
      freightCost +
      otherCostAmount +
      (accountingCOAPurchase.vat_treatment === "COMPONENT_DPP_NILAI_LAIN"
        ? accountingCOAPurchase.ppn_amount || 0
        : accountingCOAPurchase.vat_treatment === "NONE"
          ? 0
          : netBeforeTax * (ppnRate / 100)) +
      otherTaxAdditions -
      netBeforeTax * (pph21Rate / 100) -
      netBeforeTax * (pph23Rate / 100) -
      otherTaxDeductions
    );
  };

  const getAccountingFinalReviewEligibleBankAccounts = (): BankAccount[] => {
    if (accountingCOAForm.payment_method === "CASH") {
      return bankAccounts.filter((a) => a.type === "CASH");
    }
    if (
      accountingCOAForm.payment_method === "BANK_TRANSFER" ||
      accountingCOAForm.payment_method === "CHECK"
    ) {
      return bankAccounts.filter((a) => a.type === "BANK");
    }
    return [];
  };

  const getAccountingFinalReviewSelectedBankAccount = ():
    | BankAccount
    | undefined => {
    if (!accountingCOAForm.bank_account_id) return undefined;
    return getAccountingFinalReviewEligibleBankAccounts().find(
      (a) => a.id.toString() === accountingCOAForm.bank_account_id,
    );
  };

  const getAccountingCOAJournalCreditLabel = () => {
    if (getAccountingCOAPaymentMethod() === "CREDIT") {
      const creditAccount = creditAccounts.find(
        (account) =>
          account.id.toString() === accountingCOAForm.credit_account_id,
      );
      return creditAccount
        ? `${creditAccount.code} - ${creditAccount.name}`
        : "Pilih akun Utang Usaha";
    }

    const bankAccount = bankAccounts.find(
      (account) =>
        account.id.toString() === accountingCOAForm.bank_account_id,
    );
    return bankAccount
      ? `${bankAccount.code} - ${bankAccount.name}`
      : "Pilih akun Kas/Bank";
  };

  const isAccountingFinalReviewBalanceInsufficient = (): boolean => {
    const paymentMethod = accountingCOAForm.payment_method;
    if (paymentMethod === "CREDIT") return false;
    const selectedAccount = getAccountingFinalReviewSelectedBankAccount();
    if (!selectedAccount) return false;
    return (
      getAccountBookBalance(selectedAccount) < calculateAccountingFinalReviewTotal()
    );
  };

  const handleOpenPurchasePPhPayment = async (purchase: Purchase) => {
    const pphStatus = getPurchasePPhStatus(purchase);
    if (pphStatus.totalAmount <= 0) {
      toast({
        title: "Tidak ada PPh",
        description: "Purchase ini tidak memiliki PPh 21/23 untuk dibayar.",
        status: "info",
        duration: 3000,
        isClosable: true,
      });
      return;
    }
    if (pphStatus.outstandingAmount <= 0) {
      toast({
        title: "PPh sudah dibayar",
        description: "Tidak ada sisa PPh yang perlu disetorkan.",
        status: "success",
        duration: 3000,
        isClosable: true,
      });
      return;
    }

    if (bankAccounts.length === 0) {
      await fetchBankAccounts();
    }

    setSelectedPurchaseForPPh(purchase);
    setPPhPaymentForm({
      payment_date: formatDateForInput(new Date()),
      amount: pphStatus.outstandingAmount.toString(),
      cash_bank_id: "",
      reference: "",
      notes: `Pembayaran PPh purchase ${purchase.code}`,
    });
    onPPhPaymentOpen();
  };

  const handleSubmitPurchasePPhPayment = async () => {
    if (!selectedPurchaseForPPh) return;

    const amount = Number(pphPaymentForm.amount || 0);
    const pphStatus = getPurchasePPhStatus(selectedPurchaseForPPh);
    const cashBankId = Number(pphPaymentForm.cash_bank_id || 0);
    const selectedCashBank = getPPhPaymentBankAccounts().find(
      (account) => account.id === cashBankId,
    );

    if (!pphPaymentForm.payment_date) {
      toast({
        title: "Tanggal wajib diisi",
        status: "error",
        duration: 3000,
        isClosable: true,
      });
      return;
    }
    if (amount <= 0 || amount > pphStatus.outstandingAmount + 1) {
      toast({
        title: "Nominal PPh tidak valid",
        description: `Nominal harus lebih besar dari 0 dan maksimal ${formatCurrency(pphStatus.outstandingAmount)}.`,
        status: "error",
        duration: 4000,
        isClosable: true,
      });
      return;
    }
    if (!cashBankId || !selectedCashBank) {
      toast({
        title: "Pilih kas/bank",
        description: "Pilih akun kas/bank IDR untuk setoran PPh.",
        status: "error",
        duration: 4000,
        isClosable: true,
      });
      return;
    }
    if (getAccountBookBalance(selectedCashBank) + 1 < amount) {
      toast({
        title: "Saldo kas/bank tidak cukup",
        description: `Saldo tersedia ${formatBankAccountSummary(selectedCashBank)}.`,
        status: "error",
        duration: 5000,
        isClosable: true,
      });
      return;
    }

    try {
      setSavingPPhPayment(true);
      await purchaseService.payPurchasePPh(selectedPurchaseForPPh.id, {
        payment_date: pphPaymentForm.payment_date,
        amount,
        cash_bank_id: cashBankId,
        reference: pphPaymentForm.reference.trim(),
        notes: pphPaymentForm.notes.trim(),
      });
      toast({
        title: "PPh purchase berhasil dibayar",
        description: "Status PPh purchase sudah diperbarui.",
        status: "success",
        duration: 4000,
        isClosable: true,
      });
      onPPhPaymentClose();
      setSelectedPurchaseForPPh(null);
      await fetchPurchases();
    } catch (error: any) {
      toast({
        title: "Gagal bayar PPh purchase",
        description:
          error.response?.data?.details ||
          error.response?.data?.error ||
          error.message ||
          "Pembayaran PPh purchase belum bisa diproses.",
        status: "error",
        duration: 6000,
        isClosable: true,
      });
    } finally {
      setSavingPPhPayment(false);
    }
  };

  // Save Finance Tax/Payment Config (only tax + payment fields, NO items)
  // NOTE: Approval is handled separately via "Action Required" button (supports escalation to Director)
  const handleSaveFinanceTax = async () => {
    if (!financeTaxPurchase) return;

    // Guard: block save if selected bank/cash has insufficient balance
    if (isBalanceInsufficient()) {
      const selectedAccount = getSelectedBankAccount();
      toast({
        title: "Saldo Tidak Mencukupi",
        description: `Saldo ${selectedAccount?.name} (${formatBankAccountSummary(selectedAccount)}) tidak mencukupi untuk pembayaran ${formatCurrency(calculateFinanceTaxTotal())}. Silakan pilih akun lain.`,
        status: "error",
        duration: 5000,
        isClosable: true,
      });
      return;
    }
    try {
      setSavingFinanceTax(true);
      const payload: any = {
        ...(financeTaxPurchase.vat_treatment === "COMPONENT_DPP_NILAI_LAIN"
          ? { vat_treatment: financeTaxPurchase.vat_treatment }
          : {
              ppn_rate: parsePurchaseRateInput(
                financeTaxForm.ppn_rate,
                defaultTaxRate,
              ),
            }),
        other_tax_additions:
          parseFloat(financeTaxForm.other_tax_additions) || 0,
        freight_cost: parseFloat(financeTaxForm.freight_cost) || 0,
        other_cost_amount: parseFloat(financeTaxForm.other_cost_amount) || 0,
        other_cost_description:
          financeTaxForm.other_cost_description.trim() || undefined,
        other_cost_account_id:
          canSelectAccountFromCOA && financeTaxForm.other_cost_account_id
            ? parseInt(financeTaxForm.other_cost_account_id, 10)
            : undefined,
        pph21_rate: parsePurchaseRateInput(financeTaxForm.pph21_rate),
        pph23_rate: parsePurchaseRateInput(financeTaxForm.pph23_rate),
        other_tax_deductions:
          parseFloat(financeTaxForm.other_tax_deductions) || 0,
        payment_method: financeTaxForm.payment_method,
        bank_account_id: financeTaxForm.bank_account_id
          ? parseInt(financeTaxForm.bank_account_id)
          : undefined,
        credit_account_id:
          canSelectAccountFromCOA && financeTaxForm.credit_account_id
            ? parseInt(financeTaxForm.credit_account_id)
            : undefined,
        payment_reference: financeTaxForm.payment_reference,
        // NOTE: No items sent — backend will skip item update
      };

      await purchaseService.update(financeTaxPurchase.id, payload);

      toast({
        title: "Berhasil",
        description: `Konfigurasi pajak & pembayaran untuk ${financeTaxPurchase.code} berhasil disimpan. Gunakan tombol "Action Required" untuk approve.`,
        status: "success",
        duration: 5000,
        isClosable: true,
      });

      onFinanceTaxClose();
      await fetchPurchases();
    } catch (err: any) {
      const errorMessage =
        err.response?.data?.message ||
        err.response?.data?.error ||
        err.message ||
        "An error occurred";
      toast({
        title: "Error",
        description: errorMessage,
        status: "error",
        duration: 5000,
        isClosable: true,
      });
    } finally {
      setSavingFinanceTax(false);
    }
  };

  const handleAccountingCOAConfig = async (purchase: Purchase) => {
    try {
      const detailResponse = await purchaseService.getById(purchase.id);
      setAccountingCOAPurchase(detailResponse);
      setAccountingCOAForm({
        ppn_rate:
          detailResponse.ppn_rate?.toString() ?? defaultTaxRate.toString(),
        other_tax_additions:
          detailResponse.other_tax_additions?.toString() ?? "0",
        freight_cost: detailResponse.freight_cost?.toString() ?? "0",
        other_cost_amount: detailResponse.other_cost_amount?.toString() ?? "0",
        other_cost_description: detailResponse.other_cost_description || "",
        other_cost_account_id:
          detailResponse.other_cost_account_id?.toString() || "",
        pph21_rate: detailResponse.pph21_rate?.toString() ?? "0",
        pph23_rate: detailResponse.pph23_rate?.toString() ?? "0",
        other_tax_deductions:
          detailResponse.other_tax_deductions?.toString() ?? "0",
        payment_method: detailResponse.payment_method || "CREDIT",
        bank_account_id: detailResponse.bank_account_id?.toString() || "",
        credit_account_id: detailResponse.credit_account_id?.toString() || "",
        payment_reference: detailResponse.payment_reference || "",
        items: (detailResponse.purchase_items || []).map((item) => ({
          purchase_item_id: item.id,
          label: getPurchaseItemDisplayName(item),
          quantity: item.quantity,
          total_price: item.total_price || item.quantity * item.unit_price,
          expense_account_id: item.expense_account_id?.toString() || "",
        })),
      });
      await fetchBankAccounts();
      await fetchExpenseAccounts();
      await fetchCreditAccounts();
      onAccountingCOAOpen();
    } catch (err: any) {
      toast({
        title: "Error",
        description:
          err.response?.data?.error ||
          err.message ||
          "Gagal memuat detail purchase untuk input COA",
        status: "error",
        duration: 4000,
        isClosable: true,
      });
    }
  };

  const isPendingFinalApprovalPurchase = (purchase?: Purchase | null) =>
    (purchase?.status || "").toUpperCase() === "PENDING_FINAL_APPROVAL";

  const handleSaveAccountingCOA = async () => {
    if (!accountingCOAPurchase) return;
    const isFinanceManagerFinalReview =
      isPendingFinalApprovalPurchase(accountingCOAPurchase) &&
      isFinanceManagerRole(normalizeRole(user?.role as any));
    const accountingPaymentMethod = getAccountingCOAPaymentMethod();

    const missingItem = accountingCOAForm.items.find(
      (item) => !item.expense_account_id,
    );
    if (missingItem) {
      toast({
        title: "COA Belum Lengkap",
        description: `Pilih COA untuk ${missingItem.label}.`,
        status: "warning",
        duration: 4000,
        isClosable: true,
      });
      return;
    }

    if (
      accountingPaymentMethod === "CREDIT" &&
      !accountingCOAForm.credit_account_id
    ) {
      toast({
        title: "COA Hutang Belum Dipilih",
        description: "Purchase kredit wajib memiliki akun hutang/liability.",
        status: "warning",
        duration: 4000,
        isClosable: true,
      });
      return;
    }

    if (
      isFinanceManagerFinalReview &&
      accountingPaymentMethod !== "CREDIT" &&
      !accountingCOAForm.bank_account_id
    ) {
      toast({
        title: "Akun Bank/Kas Belum Dipilih",
        description: "Pilih akun bank/kas untuk metode pembayaran ini.",
        status: "warning",
        duration: 4000,
        isClosable: true,
      });
      return;
    }

    if (
      isFinanceManagerFinalReview &&
      isAccountingFinalReviewBalanceInsufficient()
    ) {
      const selectedAccount = getAccountingFinalReviewSelectedBankAccount();
      toast({
        title: "Saldo Tidak Mencukupi",
        description: `Saldo ${selectedAccount?.name} (${formatBankAccountSummary(selectedAccount)}) tidak mencukupi untuk pembayaran ${formatCurrency(calculateAccountingFinalReviewTotal())}.`,
        status: "error",
        duration: 5000,
        isClosable: true,
      });
      return;
    }

    try {
      setSavingAccountingCOA(true);
      if (isFinanceManagerFinalReview) {
        await purchaseService.updateFinalReviewConfig(accountingCOAPurchase.id, {
          ...(accountingCOAPurchase.vat_treatment ===
          "COMPONENT_DPP_NILAI_LAIN"
            ? { vat_treatment: accountingCOAPurchase.vat_treatment }
            : {
                ppn_rate: parsePurchaseRateInput(
                  accountingCOAForm.ppn_rate,
                  defaultTaxRate,
                ),
              }),
          other_tax_additions:
            parseFloat(accountingCOAForm.other_tax_additions) || 0,
          freight_cost: parseFloat(accountingCOAForm.freight_cost) || 0,
          other_cost_amount:
            parseFloat(accountingCOAForm.other_cost_amount) || 0,
          other_cost_description:
            accountingCOAForm.other_cost_description.trim() || undefined,
          other_cost_account_id:
            accountingCOAForm.other_cost_account_id
              ? parseInt(accountingCOAForm.other_cost_account_id, 10)
              : undefined,
          pph21_rate: parsePurchaseRateInput(accountingCOAForm.pph21_rate),
          pph23_rate: parsePurchaseRateInput(accountingCOAForm.pph23_rate),
          other_tax_deductions:
            parseFloat(accountingCOAForm.other_tax_deductions) || 0,
          payment_method: accountingPaymentMethod,
          bank_account_id:
            accountingPaymentMethod !== "CREDIT" &&
            accountingCOAForm.bank_account_id
              ? parseInt(accountingCOAForm.bank_account_id, 10)
              : undefined,
          credit_account_id:
            accountingPaymentMethod === "CREDIT" &&
            accountingCOAForm.credit_account_id
              ? parseInt(accountingCOAForm.credit_account_id, 10)
              : undefined,
          payment_reference: accountingCOAForm.payment_reference,
        });
      }

      const updatedPurchase = await purchaseService.completeAccountingCOA(accountingCOAPurchase.id, {
        credit_account_id: accountingCOAForm.credit_account_id
          ? parseInt(accountingCOAForm.credit_account_id, 10)
          : undefined,
        items: accountingCOAForm.items.map((item) => ({
          purchase_item_id: item.purchase_item_id,
          expense_account_id: parseInt(item.expense_account_id, 10),
        })),
      });

      if (isFinanceManagerFinalReview) {
        const finalizedPurchase = await purchaseService.finalApproveAfterCOA(
          accountingCOAPurchase.id,
          {
            comments:
              "Final approval Finance Manager setelah review/koreksi GL/COA",
          },
        );

        toast({
          title: language === "id" ? "Pembelian disetujui" : "Purchase approved",
          description:
            language === "id" ? "Pajak, pembayaran, dan akun tersimpan. Jurnal pembelian sudah dibukukan." : "Tax, payment and accounts saved. The purchase journal was posted.",
          status: "success",
          duration: 5000,
          isClosable: true,
        });

        if (selectedPurchase?.id === accountingCOAPurchase.id) {
          setSelectedPurchase(finalizedPurchase);
        }
      } else {
        toast({
          title: "COA Berhasil Disimpan",
          description:
            "Purchase sekarang menunggu final approval Finance Manager sebelum jurnal diposting.",
          status: "success",
          duration: 5000,
          isClosable: true,
        });

        if (selectedPurchase?.id === accountingCOAPurchase.id) {
          setSelectedPurchase(updatedPurchase);
        }
      }

      onAccountingCOAClose();
      await fetchPurchases();
    } catch (err: any) {
      toast({
        title: "Gagal Finalisasi COA",
        description:
          err.response?.data?.error ||
          err.response?.data?.message ||
          err.message ||
          "Terjadi kesalahan saat finalisasi COA accounting",
        status: "error",
        duration: 6000,
        isClosable: true,
      });
    } finally {
      setSavingAccountingCOA(false);
    }
  };

  const handleFinalApprovePurchase = async (purchase: Purchase) => {
    try {
      const result = await purchaseService.finalApproveAfterCOA(purchase.id, {
        comments:
          "Final approval Finance Manager setelah Accounting melengkapi GL/COA",
      });

      toast({
        title: language === "id" ? "Pembelian disetujui" : "Purchase approved",
        description:
          language === "id" ? "Jurnal pembelian, stok, dan utang sudah diperbarui." : "Purchase journal, inventory and payables updated.",
        status: "success",
        duration: 5000,
        isClosable: true,
      });

      if (selectedPurchase?.id === purchase.id) {
        setSelectedPurchase(result);
      }
      await fetchPurchases();
    } catch (err: any) {
      toast({
        title: "Gagal Final Approval",
        description:
          err.response?.data?.error ||
          err.response?.data?.message ||
          err.message ||
          "Final approval purchase belum bisa diproses.",
        status: "error",
        duration: 6000,
        isClosable: true,
      });
    }
  };

  // Handle create new purchase
  const handleCreate = async () => {
    // Reset form data
    shouldHydrateCreatePpnRateRef.current = true;
    setFormData({
      vendor_id: "",
      purchase_request_id: "",
      project_id: "",
      date: formatDateForInput(new Date()), // Today's date
      due_date: "",
      notes: "",
      discount: "0",

      // Legacy tax field
      tax: "0",

      // Tax additions (Penambahan)
      ppn_rate: defaultTaxRate.toString(),
      vat_treatment: "STANDARD",
      tax_allocations: [],
      other_tax_additions: "0",
      freight_cost: "0",
      other_cost_amount: "0",
      other_cost_description: "",
      other_cost_account_id: "",

      // Tax deductions (Pemotongan)
      pph21_rate: "0",
      pph23_rate: "0",
      other_tax_deductions: "0",

      // Payment method fields
      payment_method: "CREDIT",
      bank_account_id: "",
      credit_account_id: "",
      payment_reference: "",
      payment_terms: [],

      items: [],
    });
    setSelectedPurchase(null);
    setPaymentProofFile(null);
    setTaxInvoiceFiles([]);
    await fetchVendors(); // Load vendors for dropdown
    await fetchPurchaseRequests(); // Load Purchase Requests
    await fetchProjects(); // Load Projects
    await fetchProductsList(); // Load products for dropdown
    await fetchExpenseAccounts(); // Load expense accounts for dropdown
    await fetchBankAccounts(); // Load bank accounts for dropdown
    await fetchCreditAccounts(); // Load credit accounts (liability) for dropdown
    await fetchAssetCategories(); // Load asset categories for fixed asset items
    onCreateOpen();
  };

  const getPaymentTermSummary = () => {
    const purchaseTotal = calculatePurchaseFormGrandTotal(formData);
    const termTotal = roundPurchaseAmount(
      formData.payment_terms.reduce(
        (sum, term) => sum + parsePurchaseNumericInput(term.amount),
        0,
      ),
    );
    return {
      purchaseTotal,
      termTotal,
      difference: roundPurchaseAmount(purchaseTotal - termTotal),
    };
  };

  const addPaymentTermRow = () => {
    const { purchaseTotal, termTotal } = getPaymentTermSummary();
    const remaining = roundPurchaseAmount(Math.max(purchaseTotal - termTotal, 0));
    const nextSequence = formData.payment_terms.length + 1;
    setFormData((prev) => ({
      ...prev,
      payment_terms: [
        ...prev.payment_terms,
        {
          sequence: nextSequence,
          amount: (remaining > 0 ? remaining : purchaseTotal).toString(),
          due_date: prev.due_date || prev.date,
          description: `Termin ${nextSequence}`,
        },
      ],
    }));
  };

  const updatePaymentTermRow = (
    index: number,
    field: "amount" | "due_date" | "description",
    value: string,
  ) => {
    setFormData((prev) => ({
      ...prev,
      payment_terms: prev.payment_terms.map((term, termIndex) =>
        termIndex === index
          ? {
              ...term,
              [field]: value,
            }
          : term,
      ),
    }));
  };

  const removePaymentTermRow = (index: number) => {
    setFormData((prev) => ({
      ...prev,
      payment_terms: prev.payment_terms
        .filter((_, termIndex) => termIndex !== index)
        .map((term, termIndex) => ({
          ...term,
          sequence: termIndex + 1,
          description: term.description || `Termin ${termIndex + 1}`,
        })),
    }));
  };

  const buildPaymentTermsPayload = (paymentMethod: string) => {
    if (paymentMethod !== "CREDIT") {
      return undefined;
    }

    const purchaseTotal = calculatePurchaseFormGrandTotal(formData);
    const cleanTerms = formData.payment_terms.filter(
      (term) =>
        parsePurchaseNumericInput(term.amount) > 0 ||
        term.due_date ||
        term.description.trim(),
    );

    const termsToValidate =
      cleanTerms.length > 0
        ? cleanTerms
        : [
            {
              sequence: 1,
              amount: purchaseTotal.toString(),
              due_date: formData.due_date || formData.date,
              description: "Termin 1",
            },
          ];

    for (const term of termsToValidate) {
      if (parsePurchaseNumericInput(term.amount) <= 0) {
        throw new Error("Nominal setiap termin harus lebih dari 0.");
      }
      if (!term.due_date) {
        throw new Error("Tanggal jatuh tempo setiap termin wajib diisi.");
      }
    }

    const termTotal = roundPurchaseAmount(
      termsToValidate.reduce(
        (sum, term) => sum + parsePurchaseNumericInput(term.amount),
        0,
      ),
    );
    if (Math.abs(termTotal - purchaseTotal) > 0.01) {
      throw new Error(
        `Total termin ${formatCurrency(termTotal)} harus sama dengan total purchase ${formatCurrency(purchaseTotal)}.`,
      );
    }

    return termsToValidate.map((term, index) => ({
      sequence: index + 1,
      amount: parsePurchaseNumericInput(term.amount),
      due_date: `${term.due_date}T00:00:00Z`,
      description: term.description.trim() || `Termin ${index + 1}`,
    }));
  };

  const renderCreditPaymentTerms = () => {
    if (formData.payment_method !== "CREDIT") return null;

    const { purchaseTotal, termTotal, difference } = getPaymentTermSummary();
    const hasTerms = formData.payment_terms.length > 0;
    const isBalanced = Math.abs(difference) <= 0.01 || !hasTerms;

    return (
      <Box
        mt={4}
        p={4}
        borderWidth="1px"
        borderRadius="md"
        borderColor={borderColor}
        bg={notesBoxBg}
      >
        <HStack justify="space-between" align="start" mb={3}>
          <Box>
            <Text fontSize="sm" fontWeight="semibold" color={textPrimary}>
              {localText("Termin pembelian kredit","Credit payment schedule")}
            </Text>
            <Text fontSize="xs" color={textSecondary}>
              {localText("Atur jadwal pembayaran pemasok. Jurnal utang tetap menggunakan nilai total pembelian.","Set the supplier payment schedule. The payable is posted for the full purchase amount.")}
            </Text>
          </Box>
          <Button size="sm" leftIcon={<FiPlus />} onClick={addPaymentTermRow}>
            {localText("Tambah termin","Add installment")}
          </Button>
        </HStack>

        {!hasTerms ? (
          <Alert status="info" borderRadius="md" mb={3}>
            <AlertIcon />
            <Text fontSize="sm">
              {localText("Jika dikosongkan, sistem membuat satu termin sebesar","If left blank, one installment will be created for")}{" "}
              {formatCurrency(purchaseTotal)}.
            </Text>
          </Alert>
        ) : (
          <VStack spacing={3} align="stretch">
            {formData.payment_terms.map((term, index) => (
              <SimpleGrid
                key={`${term.sequence}-${index}`}
                columns={{ base: 1, md: 12 }}
                spacing={3}
                alignItems="end"
              >
                <FormControl gridColumn={{ base: "auto", md: "span 2" }}>
                  <FormLabel fontSize="xs">{localText("Termin","Installment")}</FormLabel>
                  <Input
                    size="sm"
                    value={term.description}
                    onChange={(e) =>
                      updatePaymentTermRow(index, "description", e.target.value)
                    }
                    placeholder={localText("Termin", "Installment") + " " + (index + 1)}
                  />
                </FormControl>
                <FormControl gridColumn={{ base: "auto", md: "span 4" }}>
                  <FormLabel fontSize="xs">{localText("Nominal","Amount")}</FormLabel>
                  <Input
                    size="sm"
                    value={term.amount}
                    onChange={(e) =>
                      updatePaymentTermRow(index, "amount", e.target.value)
                    }
                    placeholder="0"
                    textAlign="right"
                  />
                </FormControl>
                <FormControl gridColumn={{ base: "auto", md: "span 4" }}>
                  <FormLabel fontSize="xs">{localText("Jatuh tempo","Due date")}</FormLabel>
                  <Input
                    size="sm"
                    type="date"
                    value={term.due_date}
                    onChange={(e) =>
                      updatePaymentTermRow(index, "due_date", e.target.value)
                    }
                  />
                </FormControl>
                <IconButton
                  aria-label={localText("Hapus termin","Remove installment")}
                  icon={<FiTrash2 />}
                  size="sm"
                  variant="outline"
                  colorScheme="red"
                  gridColumn={{ base: "auto", md: "span 2" }}
                  onClick={() => removePaymentTermRow(index)}
                />
              </SimpleGrid>
            ))}
          </VStack>
        )}

        <SimpleGrid columns={{ base: 1, md: 3 }} spacing={3} mt={4}>
          <Box>
            <Text fontSize="xs" color={textSecondary}>
              {localText("Total pembelian","Total Purchase")}
            </Text>
            <Text fontSize="sm" fontWeight="bold">
              {formatCurrency(purchaseTotal)}
            </Text>
          </Box>
          <Box>
            <Text fontSize="xs" color={textSecondary}>
              {localText("Total termin","Installment total")}
            </Text>
            <Text fontSize="sm" fontWeight="bold">
              {formatCurrency(termTotal || purchaseTotal)}
            </Text>
          </Box>
          <Box>
            <Text fontSize="xs" color={textSecondary}>
              {localText("Selisih","Difference")}
            </Text>
            <Badge colorScheme={isBalanced ? "green" : "red"}>
              {hasTerms ? formatCurrency(difference) : localText("Otomatis satu termin","One automatic installment")}
            </Badge>
          </Box>
        </SimpleGrid>
      </Box>
    );
  };

  // Handle save for both create and edit
  const handleSave = async () => {
    if (
      isScopedPrePostingRevisionEdit &&
      !hasEditableScopedPrePostingRevisionScope
    ) {
      toast({
        title: "Tidak ada field yang dapat diubah",
        description:
          "Proyek pada purchase yang terhubung ke PR mengikuti PR dan tidak dapat diubah dari revisi purchase.",
        status: "info",
        duration: 5000,
        isClosable: true,
      });
      return;
    }

    const shouldUpdateVendor = revisionScopeAllows("VENDOR");
    const shouldUpdateTransactionDate = revisionScopeAllows("TRANSACTION_DATE");
    const shouldUpdateItems = revisionScopeAllows("ITEMS_AND_AMOUNT");
    const shouldUpdateTaxAndCost = revisionScopeAllows("TAX_AND_COST");
    const shouldUpdatePaymentConfiguration = revisionScopeAllows(
      "PAYMENT_CONFIGURATION",
    );
    // A tax/cost correction can change the payable total of a credit purchase
    // even when Finance Manager did not open the payment-method fields. Keep
    // the existing term schedule intact by revalidating and resending it; do
    // not send any payment-method/account/reference field in that case.
    const shouldSyncPaymentTermsWithTaxAndCost =
      !shouldUpdatePaymentConfiguration &&
      shouldUpdateTaxAndCost &&
      formData.payment_method === "CREDIT";
    const shouldValidatePaymentTerms =
      shouldUpdatePaymentConfiguration || shouldSyncPaymentTermsWithTaxAndCost;
    const shouldUpdateOther = revisionScopeAllows("OTHER");
    const shouldUpdateStandaloneProject =
      revisionScopeAllows("PROJECT") && !isLinkedPurchaseRequest;

    if (
      isScopedPrePostingRevisionEdit &&
      shouldUpdateItems &&
      formData.vat_treatment === "COMPONENT_DPP_NILAI_LAIN" &&
      !shouldUpdateTaxAndCost
    ) {
      toast({
        title: "Ruang lingkup revisi belum lengkap",
        description:
          "Perubahan item pada Purchase dengan PPN berdasarkan komponen harus sekaligus membuka ruang lingkup Pajak atau biaya.",
        status: "warning",
        duration: 5000,
        isClosable: true,
      });
      return;
    }

    if (shouldUpdateVendor && !formData.vendor_id) {
      toast({
        title: "Error",
        description: "Please select a vendor",
        status: "error",
        duration: 3000,
        isClosable: true,
      });
      return;
    }

    if (shouldUpdateItems && formData.items.length === 0) {
      toast({
        title: "Error",
        description: "Please add at least one item",
        status: "error",
        duration: 3000,
        isClosable: true,
      });
      return;
    }

    const isEditingDraftPurchase =
      !!selectedPurchase &&
      ["DRAFT", "PENDING_FINANCE_REVISION"].includes(
        (selectedPurchase.status || "").toUpperCase(),
      );
    const shouldRequireItemAccount =
      canSelectAccountFromCOA &&
      canListExpenseAccounts &&
      expenseAccounts.length > 0 &&
      !isEditingDraftPurchase;

    // Validate all items based on item_type
    const invalidItems = shouldUpdateItems
      ? formData.items.filter((item) => {
      const quantity = parseFloat(item.quantity);
      const unitPrice = parseFloat(item.unit_price);
      const amortizationMonth = parseInt(item.amortization_month || "0", 10);
      const hasValidQuantity = Number.isFinite(quantity) && quantity > 0;
      const hasValidUnitPrice = Number.isFinite(unitPrice) && unitPrice >= 0;

      if (!hasValidQuantity || !hasValidUnitPrice) {
        return true;
      }

      if (item.item_type === "ASSET") {
        // Asset items require: description, asset_category_id, quantity
        return !item.description?.trim() || !item.asset_category_id;
      }
      if (item.item_type === "PREPAID") {
        // Prepaid items require COA only for roles that are allowed to choose COA.
        return (
          !item.description?.trim() ||
          (shouldRequireItemAccount &&
            !resolvePurchaseItemExpenseAccountId(item)) ||
          amortizationMonth < 1 ||
          amortizationMonth > 120
        );
      }
      if (item.item_type === "EXPENSE") {
        return (
          !item.description?.trim() ||
          (shouldRequireItemAccount &&
            !resolvePurchaseItemExpenseAccountId(item))
        );
      }
      // Inventory items require COA only for roles that are allowed to choose COA.
      return (
        !item.product_id ||
        (shouldRequireItemAccount && !resolvePurchaseItemExpenseAccountId(item))
      );
        })
      : [];

    if (invalidItems.length > 0) {
      const assetInvalid = invalidItems.some((i) => i.item_type === "ASSET");
      const prepaidInvalid = invalidItems.some(
        (i) => i.item_type === "PREPAID",
      );
      const expenseInvalid = invalidItems.some(
        (i) => i.item_type === "EXPENSE",
      );

      let errorMsg = "Please fill in all required fields for each item";
      if (assetInvalid)
        errorMsg = "Item Aset Tetap: Nama aset dan Kategori Aset harus diisi.";
      else if (prepaidInvalid)
        errorMsg = shouldRequireItemAccount
          ? "Item Prepaid: Deskripsi dan Akun harus diisi."
          : "Item Prepaid: Deskripsi dan durasi amortisasi 1-120 bulan harus diisi.";
      else if (expenseInvalid)
        errorMsg = shouldRequireItemAccount
          ? "Item Beban/Jasa: Deskripsi dan akun beban harus diisi."
          : "Item Beban/Jasa: Deskripsi harus diisi.";

      toast({
        title: "Error",
        description: errorMsg,
        status: "error",
        duration: 4000,
        isClosable: true,
      });
      return;
    }

    if (shouldUpdateTaxAndCost) {
      const componentVATError = validateComponentVAT();
      if (componentVATError) {
        toast({
          title: "Konfigurasi PPN belum lengkap",
          description: componentVATError,
          status: "warning",
          duration: 5000,
          isClosable: true,
        });
        return;
      }
    }

    if (
      shouldUpdatePaymentConfiguration &&
      canSelectAccountFromCOA &&
      isFinanceOrAdmin &&
      formData.payment_method === "CREDIT" &&
      !formData.credit_account_id
    ) {
      toast({
        title: "Error",
        description: "Please select a liability account for credit purchases",
        status: "error",
        duration: 4000,
        isClosable: true,
      });
      return;
    }

    if (
      shouldUpdatePaymentConfiguration &&
      isFinanceOrAdmin &&
      formData.payment_method !== "CREDIT" &&
      !formData.bank_account_id
    ) {
      toast({
        title: "Error",
        description: `Please select a ${formData.payment_method === "CASH" ? "cash" : "bank"} account for this payment method`,
        status: "error",
        duration: 4000,
        isClosable: true,
      });
      return;
    }

    if (
      requiresPaymentProofVendorChangeConfirmation &&
      !confirmProvisionalPaymentProof
    ) {
      toast({
        title: "Konfirmasi bukti pembayaran diperlukan",
        description:
          "Centang konfirmasi bahwa bukti pembayaran yang tersimpan akan diverifikasi kembali untuk vendor baru.",
        status: "warning",
        duration: 5000,
        isClosable: true,
      });
      return;
    }

    const normalizedPaymentPreview = shouldUpdatePaymentConfiguration
      ? normalizePurchasePaymentFields(formData, formData.payment_method)
      : null;
    const normalizedPaymentMethodPreview =
      normalizedPaymentPreview?.payment_method;
    const existingPaymentProof = getPurchasePaymentProofRecord(selectedPurchase);
    if (
      shouldUpdatePaymentConfiguration &&
      requiresPaymentProofFile(normalizedPaymentMethodPreview || "") &&
      !paymentProofFile &&
      !existingPaymentProof
    ) {
      toast({
        title: "Bukti pembayaran bank wajib diunggah",
        description:
          "Upload slip/transfer proof sebelum menyimpan purchase dengan metode Bank Transfer atau Check.",
        status: "warning",
        duration: 4500,
        isClosable: true,
      });
      return;
    }

    let paymentTermsPayload:
      | Array<{
          sequence: number;
          amount: number;
          due_date: string;
          description: string;
        }>
      | undefined;
    try {
      const paymentMethodForTerms = shouldUpdatePaymentConfiguration
        ? normalizedPaymentMethodPreview
        : formData.payment_method;
      if (
        shouldSyncPaymentTermsWithTaxAndCost &&
        formData.payment_terms.length === 0
      ) {
        throw new Error(
          "Jadwal termin kredit belum termuat. Muat ulang Purchase sebelum mengubah pajak atau biaya agar jadwal yang ada tidak terganti.",
        );
      }
      if (shouldValidatePaymentTerms && paymentMethodForTerms) {
        paymentTermsPayload = buildPaymentTermsPayload(
          paymentMethodForTerms,
        );
      }
    } catch (termError: any) {
      toast({
        title: "Termin pembayaran belum valid",
        description:
          termError?.message ||
          "Periksa kembali nominal dan tanggal jatuh tempo termin.",
        status: "warning",
        duration: 5000,
        isClosable: true,
      });
      return;
    }

    try {
      setLoading(true);

      // An OPEN_FOR_FINANCE revision must send only its FM-approved fields.
      // In particular, omitting `items` prevents a vendor-only correction from
      // replacing purchase items or recalculating an unrelated configuration.
      const payload: any = {};
      const normalizedPayment = shouldUpdatePaymentConfiguration
        ? normalizePurchasePaymentFields(formData, formData.payment_method)
        : null;
      const normalizedPaymentMethod = normalizedPayment?.payment_method;

      if (shouldUpdateVendor) {
        payload.vendor_id = parseInt(formData.vendor_id, 10);
      }

      if (shouldUpdateTransactionDate) {
        payload.date = formData.date
          ? `${formData.date}T00:00:00Z`
          : new Date().toISOString();
        payload.due_date = formData.due_date
          ? `${formData.due_date}T00:00:00Z`
          : undefined;
      }

      if (shouldUpdateOther) {
        payload.notes = formData.notes;
      }

      if (shouldUpdateItems) {
        payload.discount = parsePurchaseRateInput(formData.discount);
        payload.items = formData.items.map((item) => ({
          item_type: item.item_type || "INVENTORY",
          is_fixed_asset: item.item_type === "ASSET",
          description: item.description || "",
          asset_category_id: item.asset_category_id
            ? parseInt(item.asset_category_id, 10)
            : undefined,
          product_id: item.product_id
            ? parseInt(item.product_id, 10)
            : undefined,
          purchase_request_item_id: item.purchase_request_item_id
            ? parseInt(item.purchase_request_item_id, 10)
            : undefined,
          amortization_month:
            item.item_type === "PREPAID"
              ? parseInt(item.amortization_month, 10) || 0
              : 0,
          quantity: parseFloat(item.quantity),
          unit_price: parseFloat(item.unit_price),
          discount: parseFloat(item.discount) || 0,
          tax: parseFloat(item.tax) || 0,
          expense_account_id: resolvePurchaseItemExpenseAccountId(item),
        }));
      }

      if (shouldUpdateTaxAndCost) {
        // Do not overload the legacy `tax` field. Special VAT is driven by
        // server-validated component allocations, while normal VAT keeps the
        // existing global-rate behaviour.
        payload.vat_treatment = formData.vat_treatment;
        if (formData.vat_treatment === "COMPONENT_DPP_NILAI_LAIN") {
          payload.tax_allocations = buildTaxAllocationsPayload(
            shouldUpdateItems || !selectedPurchase,
          );
        } else {
          payload.tax_allocations = [];
          payload.ppn_rate =
            formData.vat_treatment === "NONE"
              ? 0
              : parsePurchaseRateInput(formData.ppn_rate, defaultTaxRate);
        }
        payload.other_tax_additions =
          parseFloat(formData.other_tax_additions) || 0;
        payload.freight_cost = parseFloat(formData.freight_cost) || 0;
        payload.other_cost_amount =
          parseFloat(formData.other_cost_amount) || 0;
        payload.other_cost_description =
          formData.other_cost_description.trim() || undefined;
        payload.other_cost_account_id =
          canSelectAccountFromCOA && formData.other_cost_account_id
            ? parseInt(formData.other_cost_account_id, 10)
            : undefined;
        payload.pph21_rate = parsePurchaseRateInput(formData.pph21_rate);
        payload.pph23_rate = parsePurchaseRateInput(formData.pph23_rate);
        payload.other_tax_deductions =
          parseFloat(formData.other_tax_deductions) || 0;
      }

      if (
        shouldUpdatePaymentConfiguration &&
        normalizedPayment &&
        normalizedPaymentMethod
      ) {
        payload.payment_method = normalizedPaymentMethod;
        payload.bank_account_id =
          normalizedPaymentMethod === "CREDIT" ||
          !normalizedPayment.bank_account_id
            ? undefined
            : parseInt(normalizedPayment.bank_account_id, 10);
        payload.credit_account_id =
          normalizedPaymentMethod === "CREDIT" &&
          canSelectAccountFromCOA &&
          normalizedPayment.credit_account_id
            ? parseInt(normalizedPayment.credit_account_id, 10)
            : undefined;
        payload.payment_reference =
          normalizedPaymentMethod === "BANK_TRANSFER" ||
          normalizedPaymentMethod === "CHECK"
            ? normalizedPayment.payment_reference.trim()
            : "";
        payload.payment_terms = paymentTermsPayload;
      }
      if (
        shouldSyncPaymentTermsWithTaxAndCost &&
        paymentTermsPayload
      ) {
        // This is intentionally limited to the existing CREDIT schedule. The
        // backend accepts it as a dependent TAX_AND_COST update, while the
        // payment method, accounts, and reference remain outside this scope.
        payload.payment_terms = paymentTermsPayload;
      }

      if (isScopedPrePostingRevisionEdit) {
        // A linked PR remains the source of truth for its project. Only a
        // standalone PO can change or clear its project during this revision.
        if (
          shouldUpdateStandaloneProject &&
          isScopedStandaloneProjectChanged
        ) {
          if (formData.project_id) {
            payload.project_id = parseInt(formData.project_id, 10);
          } else {
            payload.clear_project = true;
          }
        }

        if (
          requiresPaymentProofVendorChangeConfirmation &&
          confirmProvisionalPaymentProof
        ) {
          payload.confirm_provisional_payment_proof = true;
        }
      } else {
        // Preserve existing draft edit/create behavior outside the controlled
        // Finance revision workflow.
        if (formData.purchase_request_id) {
          payload.purchase_request_id = parseInt(
            formData.purchase_request_id,
            10,
          );
        }
        if (formData.project_id) {
          payload.project_id = parseInt(formData.project_id, 10);
        }
      }

      let response;

      if (selectedPurchase) {
        // Update existing purchase
        response = await purchaseService.update(selectedPurchase.id, payload);
        if (paymentProofFile && shouldUpdatePaymentConfiguration) {
          await purchaseService.uploadPaymentProof(response.id, paymentProofFile);
        }
        let taxInvoiceUploadError: unknown = null;
        try {
          await uploadQueuedTaxInvoices(response.id);
        } catch (uploadError) {
          taxInvoiceUploadError = uploadError;
        }
        toast({
          title: t("common.success"),
          description: taxInvoiceUploadError
            ? `Purchase ${response.code} tersimpan, tetapi upload faktur pajak gagal. Buka kembali draft ini dan upload faktur sebelum submit approval.`
            : paymentProofFile
              ? `Purchase ${response.code} updated dan bukti pembayaran bank tersimpan`
              : `Purchase ${response.code} updated successfully`,
          status: "success",
          duration: 3000,
          isClosable: true,
        });
        setPaymentProofFile(null);
        closeEditPurchase();
      } else {
        // Create new purchase
        response = await purchaseService.create(payload);
        if (paymentProofFile) {
          await purchaseService.uploadPaymentProof(response.id, paymentProofFile);
        }
        let taxInvoiceUploadError: unknown = null;
        try {
          await uploadQueuedTaxInvoices(response.id);
        } catch (uploadError) {
          taxInvoiceUploadError = uploadError;
        }
        toast({
          title: t("common.success"),
          description: taxInvoiceUploadError
            ? (language === "id" ? `Draf ${response.code} tersimpan. Unggah ulang faktur pajak sebelum mengajukan persetujuan.` : `Draft ${response.code} saved. Upload the tax invoice again before submitting.`)
            : (language === "id"
                ? `Draf pembelian ${response.code} tersimpan.${paymentProofFile ? " Bukti pembayaran tersimpan." : ""} Ajukan untuk persetujuan setelah diperiksa.`
                : `Purchase draft ${response.code} saved.${paymentProofFile ? " Payment proof saved." : ""} Submit for approval after review.`),
          status: "success",
          duration: 5000,
          isClosable: true,
        });
        setPaymentProofFile(null);
        onCreateClose();

        // NOTE: Purchase is now created as DRAFT - Employee must manually submit for approval
        // This allows Employee to review the purchase details before submitting
      }

      // Refresh the list
      await fetchPurchases();
    } catch (err: any) {
      console.error("Error saving purchase:", err);
      const errorMessage =
        err.response?.data?.message ||
        err.response?.data?.error ||
        err.message ||
        "An error occurred";
      toast({
        title: "Error",
        description: errorMessage,
        status: "error",
        duration: 5000,
        isClosable: true,
      });
    } finally {
      setLoading(false);
    }
  };

  // Handle duplicate purchase
  const handleDuplicate = async (purchase: Purchase) => {
    try {
      setLoading(true);
      // Fetch detailed purchase data for duplication
      const detailResponse = await purchaseService.getById(purchase.id);

      // A duplicated purchase carries its own rate, so it must not be
      // replaced by a late-arriving default setting.
      shouldHydrateCreatePpnRateRef.current = false;
      // Set form data for NEW purchase (cleared ID, cleared status-related fields)
      setFormData({
        vendor_id: detailResponse.vendor_id?.toString() || "",
        purchase_request_id: "",
        project_id: detailResponse.project_id?.toString() || "",
        date: formatDateForInput(new Date()), // Use today's date
        due_date: "", // Clear due date
        notes: detailResponse.notes || "",
        discount: detailResponse.discount?.toString() || "0",
        tax: detailResponse.tax?.toString() || "0",
        // Tax additions
        ppn_rate:
          detailResponse.ppn_rate?.toString() || defaultTaxRate.toString(),
        vat_treatment: getPurchaseVATTreatment(detailResponse),
        tax_allocations: (detailResponse.tax_allocations || []).map(
          (allocation) => {
            const formAllocation = mapPurchaseTaxAllocationToFormData(
              allocation,
              detailResponse.purchase_items,
            );
            return {
              ...formAllocation,
              id: undefined,
              purchase_item_id: undefined,
              tax_invoice_number: "",
              tax_invoice_date: "",
              notes: "",
            };
          },
        ),
        other_tax_additions:
          detailResponse.other_tax_additions?.toString() || "0",
        freight_cost: detailResponse.freight_cost?.toString() || "0",
        other_cost_amount: detailResponse.other_cost_amount?.toString() || "0",
        other_cost_description: detailResponse.other_cost_description || "",
        other_cost_account_id:
          detailResponse.other_cost_account_id?.toString() || "",
        // Tax deductions
        pph21_rate: detailResponse.pph21_rate?.toString() || "0",
        pph23_rate: detailResponse.pph23_rate?.toString() || "0",
        other_tax_deductions:
          detailResponse.other_tax_deductions?.toString() || "0",
        // Payment method fields
        payment_method: detailResponse.payment_method || "CREDIT",
        bank_account_id: detailResponse.bank_account_id?.toString() || "",
        credit_account_id: detailResponse.credit_account_id?.toString() || "",
        payment_reference: "", // Clear payment reference
        payment_terms: mapPaymentTermsToFormData(detailResponse.payment_terms),
        items:
          detailResponse.purchase_items?.map((item) => ({
            ...mapPurchaseItemToFormData(item),
            purchase_request_item_id: "",
          })) || [],
      });

      // Reset selected purchase so it treats it as NEW
      setSelectedPurchase(null);
      setPaymentProofFile(null);
      setTaxInvoiceFiles([]);

      // We can run these in parallel to speed up
      await Promise.all([
        fetchVendors(),
        fetchPurchaseRequests(),
        fetchProjects(),
        fetchProductsList(),
        fetchExpenseAccounts(),
        fetchBankAccounts(),
        fetchCreditAccounts(),
      ]);

      onCreateOpen();

      toast({
        title: t("common.duplicate"),
        description: t("purchases.messages.duplicateSuccess"),
        status: "info",
        duration: 3000,
        isClosable: true,
      });
    } catch (error) {
      console.error("Error duplicating purchase:", error);
      toast({
        title: "Error",
        description: "Failed to duplicate purchase data",
        status: "error",
        duration: 3000,
        isClosable: true,
      });
    } finally {
      setLoading(false);
    }
  };

  const getCurrentApprovalStepInfo = (purchase?: Purchase | null) => {
    const steps = purchase?.approval_request?.approval_steps || [];
    const activeStep =
      steps.find(
        (step) =>
          step.is_active && (step.status || "").toUpperCase() === "PENDING",
      ) ||
      steps.find((step) => (step.status || "").toUpperCase() === "PENDING");

    if (!activeStep?.step?.approver_role) {
      return null;
    }

    const stepName = activeStep.step.step_name || "";

    return {
      step_name: stepName,
      approver_role: normalizeRole(activeStep.step.approver_role),
      step_order: activeStep.step.step_order,
      is_escalated: stepName.toLowerCase().includes("escalated"),
    };
  };

  const canCurrentUserActOnPurchase = (purchase?: Purchase | null) => {
    const roleNorm = normalizeRole(user?.role as any);
    if (!purchase || !roleNorm) return false;

    const approvalStatus = (purchase.approval_status || "").toUpperCase();
    const purchaseStatus = (purchase.status || "").toUpperCase();

    if (purchaseStatus === "PENDING_FINAL_APPROVAL") {
      return isFinanceManagerRole(roleNorm);
    }

    if (purchaseStatus === "PENDING_FINANCE_REVISION") {
      return isFinanceStaffRole(roleNorm) || roleNorm === "admin";
    }

    if (
      approvalStatus === "APPROVED" ||
      approvalStatus === "REJECTED" ||
      purchaseStatus === "CANCELLED"
    ) {
      return false;
    }

    if (purchaseStatus === "DRAFT") {
      return isFinanceManagerRole(roleNorm);
    }

    const activeStep = getCurrentApprovalStepInfo(purchase);
    if (!activeStep?.approver_role) {
      return false;
    }

    return workflowRoleMatchesUserRole(activeStep.approver_role, roleNorm);
  };

  // Smart Action Button Logic
  const getActionButtonProps = (purchase: Purchase) => {
    const roleNorm = normalizeRole(user?.role as any);
    const status = (purchase.approval_status || "").toUpperCase();
    const purchaseStatus = (purchase.status || "").toUpperCase();
    const activeStep = getCurrentApprovalStepInfo(purchase);
    const isFinanceStaffRevision =
      purchaseStatus === "PENDING_FINANCE_REVISION";
    const canActOnDraftApproval =
      (purchaseStatus === "DRAFT" || isFinanceStaffRevision) &&
      canCurrentUserActOnPurchase(purchase);
    const isUserTurn =
      purchaseStatus === "DRAFT" || isFinanceStaffRevision
        ? canActOnDraftApproval
        : purchaseStatus === "PENDING_FINAL_APPROVAL"
          ? isFinanceManagerRole(roleNorm)
        : workflowRoleMatchesUserRole(activeStep?.approver_role, roleNorm);

    if (purchaseStatus === "PENDING_FINAL_APPROVAL") {
      return isFinanceManagerRole(roleNorm)
        ? {
            text: "Review & Finalisasi",
            icon: <FiCheckCircle />,
            colorScheme: "purple",
            variant: "solid",
          }
        : {
            text: "Menunggu Finalisasi",
            icon: <FiClock />,
            colorScheme: "purple",
            variant: "outline",
          };
    }

    // Completed states
    if (
      status === "APPROVED" ||
      status === "REJECTED" ||
      purchaseStatus === "CANCELLED"
    ) {
      return {
        text: "View",
        icon: <FiEye />,
        colorScheme: "gray",
        variant: "outline",
      };
    }

    if (isFinanceStaffRevision) {
      return canActOnDraftApproval
        ? {
            text: "Submit Ulang",
            icon: <FiAlertCircle />,
            colorScheme: "blue",
            variant: "solid",
          }
        : {
            text: "Menunggu Revisi Finance",
            icon: <FiClock />,
            colorScheme: "blue",
            variant: "outline",
          };
    }

    if (purchaseStatus === "DRAFT" && !canActOnDraftApproval) {
      return {
        text: "Submit for Approval",
        icon: <FiAlertCircle />,
        colorScheme: "blue",
        variant: "solid",
      };
    }

    // User's turn to act
    if (isUserTurn) {
      // Show appropriate text based on escalation
      const actionText = activeStep?.is_escalated
        ? "Action Required (Escalated)"
        : "Action Required";
      return {
        text: actionText,
        icon: <FiAlertCircle />,
        colorScheme: "orange",
        variant: "solid",
      };
    }

    // Waiting for others - show who needs to act
    if (status === "PENDING" || purchaseStatus === "PENDING_APPROVAL") {
      if (activeStep) {
        const waitingForRole =
          activeStep.approver_role === "finance"
            ? "Finance Manager"
            : activeStep.approver_role === "purchase_finance_staff"
              ? "Finance Staff"
            : activeStep.approver_role === "director"
              ? "Director"
              : activeStep.approver_role === "admin"
                ? "Admin"
                : "Approval";

        const waitingText = activeStep.is_escalated
          ? `Waiting for ${waitingForRole} (Escalated)`
          : `Waiting for ${waitingForRole}`;
        return {
          text: waitingText,
          icon: <FiClock />,
          colorScheme: "blue",
          variant: "outline",
        };
      }
      return {
        text: "Review Progress",
        icon: <FiClock />,
        colorScheme: "blue",
        variant: "outline",
      };
    }

    return {
      text: "View",
      icon: <FiEye />,
      colorScheme: "gray",
      variant: "outline",
    };
  };

  // Action buttons for each row
  const renderActions = (purchase: Purchase) => {
    const actionProps = getActionButtonProps(purchase);
    const roleNorm = normalizeRole(user?.role as any);
    const purchaseStatus = (purchase.status || "").toUpperCase();
    const pphStatus = getPurchasePPhStatus(purchase);
    const financeCanConfigurePurchase =
      (roleNorm === "admin" || isFinanceOperationalRole) &&
      ((purchaseStatus === "DRAFT" && canCurrentUserActOnPurchase(purchase)) ||
        purchaseStatus === "PENDING" ||
        purchaseStatus === "PENDING_APPROVAL");
    const accountingCanCompleteCOA =
      canEdit &&
      ((purchaseStatus === "PENDING_ACCOUNTING" &&
        (roleNorm === "admin" || isAccounting)) ||
        (purchaseStatus === "PENDING_FINAL_APPROVAL" &&
          isFinanceManagerRole(roleNorm)));
    const financeManagerCanFinalApprove =
      canApprove &&
      purchaseStatus === "PENDING_FINAL_APPROVAL" &&
      isFinanceManagerRole(roleNorm);
    const canEditDraftPurchase =
      ["DRAFT", "PENDING_FINANCE_REVISION"].includes(purchaseStatus) &&
      (roleNorm === "admin" || roleNorm === "finance_staff");

    return (
      <HStack
        spacing={2}
        justify="flex-end"
        align="center"
        flexWrap="wrap"
        maxW="280px"
        ml="auto"
      >
        {canEditDraftPurchase && (
          <Button
            size="sm"
            colorScheme="blue"
            variant="outline"
            leftIcon={<FiEdit />}
            onClick={() => handleEdit(purchase)}
            fontWeight="medium"
            _hover={{
              transform: "translateY(-1px)",
              boxShadow: "md",
            }}
          >
            {t("purchases.edit")}
          </Button>
        )}

        {/* Smart Single Action Button */}
        <Button
          size="sm"
          variant={actionProps.variant}
          colorScheme={actionProps.colorScheme}
          leftIcon={actionProps.icon}
          maxW="190px"
          minH="36px"
          whiteSpace="normal"
          lineHeight="1.15"
          onClick={() => {
            // A returned pre-posting revision follows the same normal approval flow.
            if (
              ["DRAFT", "PENDING_FINANCE_REVISION"].includes(
                purchaseStatus,
              ) &&
              ["Submit for Approval", "Submit Ulang"].includes(
                actionProps.text,
              )
            ) {
              handleSubmitForApproval(purchase.id);
            } else if (financeManagerCanFinalApprove) {
              handleAccountingCOAConfig(purchase);
            } else {
              setSelectedPurchase(purchase);
              onViewOpen();
            }
          }}
          fontWeight={actionProps.variant === "solid" ? "semibold" : "medium"}
          _hover={{
            transform: "translateY(-1px)",
            boxShadow: "md",
          }}
        >
          {actionLabels[actionProps.text] || actionProps.text}
        </Button>

        {/* Finance/Admin: Edit Tax & Payment button for PENDING purchases (read-only items) */}
        {financeCanConfigurePurchase && (
          <Button
            size="sm"
            colorScheme="teal"
            variant="outline"
            leftIcon={<FiEdit />}
            onClick={() => handleFinanceTaxConfig(purchase)}
            fontWeight="medium"
            _hover={{
              transform: "translateY(-1px)",
              boxShadow: "md",
            }}
          >
            {localText("Atur pajak dan pembayaran","Set tax and payment")}
          </Button>
        )}

        {accountingCanCompleteCOA && purchaseStatus !== "PENDING_FINAL_APPROVAL" && (
          <Button
            size="sm"
            colorScheme="orange"
            variant="solid"
            leftIcon={<FiEdit />}
            onClick={() => handleAccountingCOAConfig(purchase)}
            fontWeight="semibold"
            _hover={{
              transform: "translateY(-1px)",
              boxShadow: "md",
            }}
          >
            {localText("Lengkapi akun","Assign accounts")}
          </Button>
        )}

        {/* Record Payment button for APPROVED or PAID CREDIT purchases with outstanding amount */}
        {(purchaseStatus === "APPROVED" ||
          purchaseStatus === "PAID" ||
          purchaseStatus === "COMPLETED") &&
          purchaseService.canReceivePayment(purchase) &&
          (roleNorm === "admin" ||
            isFinanceOperationalRole ||
            roleNorm === "director") && (
            <Button
              size="sm"
              colorScheme="blue"
              variant="solid"
              leftIcon={<Icon as={FiPlus} />}
              onClick={() => handleRecordPayment(purchase)}
              fontWeight="semibold"
              _hover={{
                transform: "translateY(-1px)",
                boxShadow: "md",
              }}
            >
              {localText("Catat pembayaran","Record Payment")}
            </Button>
          )}

        {(purchaseStatus === "APPROVED" ||
          purchaseStatus === "PAID" ||
          purchaseStatus === "COMPLETED") &&
          pphStatus.outstandingAmount > 0 &&
          (roleNorm === "admin" ||
            isFinanceOperationalRole ||
            roleNorm === "director") && (
            <Button
              size="sm"
              colorScheme="orange"
              variant="outline"
              leftIcon={<FiDollarSign />}
              onClick={() => handleOpenPurchasePPhPayment(purchase)}
              fontWeight="semibold"
              _hover={{
                transform: "translateY(-1px)",
                boxShadow: "md",
              }}
            >
              {localText("Bayar PPh","Pay withholding tax")}
            </Button>
          )}

        {/* Create Receipt button for approved/paid/completed purchases with remaining receiptable quantity */}
        {(purchaseStatus === "APPROVED" ||
          purchaseStatus === "PAID" ||
          purchaseStatus === "COMPLETED") &&
          canEdit &&
          (roleNorm === "inventory_manager" ||
            roleNorm === "admin" ||
            roleNorm === "director" ||
            isFinanceOperationalRole) &&
          purchaseHasReceiptableItems(purchase) &&
          !fullyReceivedPurchases.has(purchase.id) && (
            <Button
              size="sm"
              colorScheme="green"
              variant="solid"
              leftIcon={<FiPackage />}
              onClick={() => handleCreateReceipt(purchase)}
              fontWeight="semibold"
              _hover={{
                transform: "translateY(-1px)",
                boxShadow: "md",
              }}
            >
              {localText("Catat penerimaan","Create Receipt")}
            </Button>
          )}

        {/* View Receipts button only for purchases that can have goods receipts */}
        {(roleNorm === "admin" ||
          isFinanceOperationalRole ||
          roleNorm === "director" ||
          roleNorm === "inventory_manager" ||
          roleNorm === "employee") &&
          purchaseHasReceiptableItems(purchase) && (
            <Button
              size="sm"
              colorScheme="blue"
              variant="outline"
              leftIcon={<FiFileText />}
              onClick={() => handleViewReceipts(purchase)}
              fontWeight="medium"
              _hover={{
                transform: "translateY(-1px)",
                boxShadow: "md",
              }}
            >
              {localText("Daftar penerimaan","Receipts")}
            </Button>
          )}

        {["APPROVED","PAID","COMPLETED"].includes(purchaseStatus) && (roleNorm==="admin"||isFinanceManagerRole(roleNorm)) && purchaseHasReceiptableItems(purchase) &&
          <Button variant="outline" size="xs" colorScheme="orange" onClick={()=>setReturnPO(purchase)}>{localText("Retur pemasok","Supplier return")}</Button>}
        {/* View Journal Entries button for APPROVED or PAID purchases - for users with report view permissions */}
        {(purchaseStatus === "APPROVED" ||
          purchaseStatus === "PAID" ||
          purchaseStatus === "COMPLETED") &&
          (roleNorm === "admin" ||
            isFinanceOperationalRole ||
            roleNorm === "director") && (
            <Button
              size="sm"
              colorScheme="purple"
              variant="outline"
              leftIcon={<FiFileText />}
              onClick={() => {
                setSelectedPurchaseForJournal(purchase);
                onJournalOpen();
              }}
              fontWeight="medium"
              _hover={{
                transform: "translateY(-1px)",
                boxShadow: "md",
              }}
            >
              {t("purchases.viewJournal")}
            </Button>
          )}

        {/* Delete button for ADMIN - can delete any status */}
        {normalizeRole(user?.role as any) === "admin" && (
          <Button
            size="sm"
            colorScheme="red"
            variant="outline"
            leftIcon={<FiTrash2 />}
            onClick={() => handleDelete(purchase.id)}
          >
            {t("purchases.delete")}
          </Button>
        )}

        {/* Delete button removed for DIRECTOR role per requirement */}
      </HStack>
    );
  };

  const purchaseTotalRows = pagination.total || purchases.length;
  const purchaseTotalPages = Math.max(
    pagination.totalPages ||
      Math.ceil(purchaseTotalRows / (pagination.limit || 10)) ||
      1,
    1,
  );
  const purchaseStartRow =
    purchaseTotalRows > 0 ? (pagination.page - 1) * pagination.limit + 1 : 0;
  const purchaseEndRow = Math.min(
    pagination.page * pagination.limit,
    purchaseTotalRows,
  );

  if (loading) {
    return (
      <ProtectedModule module="purchases">
        <CompanyTypeGuard moduleName="Purchases">
          <SimpleLayout>
            <Box>
              <Text>{t("purchases.loadingPurchases")}</Text>
            </Box>
          </SimpleLayout>
        </CompanyTypeGuard>
      </ProtectedModule>
    );
  }

  return (
    <ProtectedModule module="purchases">
      <CompanyTypeGuard moduleName="Purchases">
        <SimpleLayout>
          {returnPO && <SupplierReturn id={returnPO.id} code={returnPO.code} vendor={returnPO.vendor?.name} close={()=>setReturnPO(null)} refresh={()=>void fetchPurchases()}/>}
          <Box bg={bgColor} minH="100vh" p={6}>
            <VStack spacing={6} align="stretch">
              {/* Enhanced Header */}
              <Card
                bg={cardBg}
                borderWidth="1px"
                borderColor={borderColor}
                boxShadow="sm"
                borderRadius="lg"
                mb={2}
              >
                <CardBody p={6}>
                  <Flex
                    justify="space-between"
                    align="center"
                    wrap="wrap"
                    gap={4}
                  >
                    <VStack align="start" spacing={1}>
                      <Heading size="xl" color={headingColor} fontWeight="600">
                        {t("purchases.title") || "Purchase Management"}
                      </Heading>
                      <Text fontSize="md" color={textSecondary}>
                        {t("purchases.manageTransactions")}
                      </Text>
                    </VStack>

                    <HStack spacing={3}>
                      <Tooltip label={t("purchases.refreshData")}>
                        <IconButton
                          aria-label={t("purchases.refresh")}
                          icon={<FiRefreshCw />}
                          variant="ghost"
                          onClick={handleRefresh}
                          isLoading={loading}
                          _hover={{
                            bg: hoverBg,
                            transform: "translateY(-1px)",
                            boxShadow: "md",
                          }}
                          transition="all 0.2s ease"
                        />
                      </Tooltip>

                      <Menu strategy="fixed">
                        <MenuButton
                          as={Button}
                          leftIcon={<FiDownload />}
                          colorScheme="green"
                          variant="outline"
                          size="md"
                          _hover={{
                            bg: hoverBg,
                            borderColor: hoverBorder,
                            transform: "translateY(-1px)",
                          }}
                          transition="all 0.2s ease"
                        >
                          {t("purchases.exportReport")}
                        </MenuButton>
                        <MenuList
                          zIndex={10001}
                          boxShadow="lg"
                          border="1px solid"
                          borderColor={borderColor}
                          bg={cardBg}
                          minW="160px"
                          maxW="240px"
                        >
                          <MenuItem
                            onClick={handleExportPDF}
                            icon={<FiFileText />}
                          >
                            {t("purchases.exportPDF")}
                          </MenuItem>
                          <MenuItem
                            onClick={handleExportCSV}
                            icon={<FiDownload />}
                          >
                            {t("purchases.exportCSV")}
                          </MenuItem>
                        </MenuList>
                      </Menu>

                      {canCreate && (
                        <Button
                          leftIcon={<FiPlus />}
                          colorScheme="blue"
                          size="md"
                          px={6}
                          fontWeight="medium"
                          onClick={handleCreate}
                          _hover={{
                            transform: "translateY(-1px)",
                            boxShadow: "lg",
                          }}
                        >
                          {t("purchases.createPurchase")}
                        </Button>
                      )}
                    </HStack>
                  </Flex>
                </CardBody>
              </Card>

              {/* Enhanced Statistics Cards */}
              <Grid
                templateColumns="repeat(auto-fit, minmax(280px, 1fr))"
                gap={6}
              >
                <Card
                  bg={cardBg}
                  borderWidth="1px"
                  borderColor={borderColor}
                  boxShadow="sm"
                  borderRadius="lg"
                  _hover={{
                    boxShadow: "md",
                    transform: "translateY(-2px)",
                    transition: "all 0.2s ease",
                  }}
                  transition="all 0.2s ease"
                >
                  <CardBody p={6}>
                    <Flex align="center" justify="space-between">
                      <Stat>
                        <StatLabel
                          color={textSecondary}
                          fontSize="sm"
                          fontWeight="medium"
                          mb={2}
                        >
                          {t("purchases.totalPurchases")}
                        </StatLabel>
                        <StatNumber
                          color={headingColor}
                          fontSize="2xl"
                          fontWeight="bold"
                        >
                          {stats.total}
                        </StatNumber>
                      </Stat>
                      <Box
                        p={3}
                        borderRadius="lg"
                        bg={statBgColors.blue}
                        color={statColors.blue}
                      >
                        <FiRefreshCw size={20} />
                      </Box>
                    </Flex>
                  </CardBody>
                </Card>

                <Card
                  bg={cardBg}
                  borderWidth="1px"
                  borderColor={borderColor}
                  boxShadow="sm"
                  borderRadius="lg"
                  _hover={{
                    boxShadow: "md",
                    transform: "translateY(-2px)",
                    transition: "all 0.2s ease",
                  }}
                  transition="all 0.2s ease"
                >
                  <CardBody p={6}>
                    <Flex align="center" justify="space-between">
                      <Stat>
                        <StatLabel
                          color={textSecondary}
                          fontSize="sm"
                          fontWeight="medium"
                          mb={2}
                        >
                          {t("purchases.pendingApproval")}
                        </StatLabel>
                        <StatNumber
                          color={statColors.orange}
                          fontSize="2xl"
                          fontWeight="bold"
                        >
                          {stats.needingApproval}
                        </StatNumber>
                      </Stat>
                      <Box
                        p={3}
                        borderRadius="lg"
                        bg={statBgColors.orange}
                        color={statColors.orange}
                      >
                        <FiClock size={20} />
                      </Box>
                    </Flex>
                  </CardBody>
                </Card>

                <Card
                  bg={cardBg}
                  borderWidth="1px"
                  borderColor={borderColor}
                  boxShadow="sm"
                  borderRadius="lg"
                  _hover={{
                    boxShadow: "md",
                    transform: "translateY(-2px)",
                    transition: "all 0.2s ease",
                  }}
                  transition="all 0.2s ease"
                >
                  <CardBody p={6}>
                    <Flex align="center" justify="space-between">
                      <Stat>
                        <StatLabel
                          color={textSecondary}
                          fontSize="sm"
                          fontWeight="medium"
                          mb={2}
                        >
                          {t("purchases.approved")}
                        </StatLabel>
                        <StatNumber
                          color={statColors.green}
                          fontSize="2xl"
                          fontWeight="bold"
                        >
                          {stats.approved}
                        </StatNumber>
                      </Stat>
                      <Box
                        p={3}
                        borderRadius="lg"
                        bg={statBgColors.green}
                        color={statColors.green}
                      >
                        <FiCheckCircle size={20} />
                      </Box>
                    </Flex>
                  </CardBody>
                </Card>

                <Card
                  bg={cardBg}
                  borderWidth="1px"
                  borderColor={borderColor}
                  boxShadow="sm"
                  borderRadius="lg"
                  _hover={{
                    boxShadow: "md",
                    transform: "translateY(-2px)",
                    transition: "all 0.2s ease",
                  }}
                  transition="all 0.2s ease"
                >
                  <CardBody p={6}>
                    <Flex align="center" justify="space-between">
                      <Stat>
                        <StatLabel
                          color={textSecondary}
                          fontSize="sm"
                          fontWeight="medium"
                          mb={2}
                        >
                          {t("purchases.rejected")}
                        </StatLabel>
                        <StatNumber
                          color={statColors.red}
                          fontSize="2xl"
                          fontWeight="bold"
                        >
                          {stats.rejected}
                        </StatNumber>
                      </Stat>
                      <Box
                        p={3}
                        borderRadius="lg"
                        bg={statBgColors.red}
                        color={statColors.red}
                      >
                        <FiXCircle size={20} />
                      </Box>
                    </Flex>
                  </CardBody>
                </Card>

                <Card
                  bg={cardBg}
                  borderWidth="1px"
                  borderColor={borderColor}
                  boxShadow="sm"
                  borderRadius="lg"
                  _hover={{
                    boxShadow: "md",
                    transform: "translateY(-2px)",
                    transition: "all 0.2s ease",
                  }}
                  transition="all 0.2s ease"
                >
                  <CardBody p={6}>
                    <Flex align="center" justify="space-between">
                      <Stat>
                        <StatLabel
                          color={textSecondary}
                          fontSize="sm"
                          fontWeight="medium"
                          mb={2}
                        >
                          {t("purchases.totalValue")}
                        </StatLabel>
                        <StatNumber
                          color={headingColor}
                          fontSize="lg"
                          fontWeight="bold"
                        >
                          {formatCurrency(stats.totalValue || 0)}
                        </StatNumber>
                      </Stat>
                      <Box
                        p={3}
                        borderRadius="lg"
                        bg={statBgColors.purple}
                        color={statColors.purple}
                      >
                        <FiAlertCircle size={20} />
                      </Box>
                    </Flex>
                  </CardBody>
                </Card>

                <Card
                  bg={cardBg}
                  borderWidth="1px"
                  borderColor={borderColor}
                  boxShadow="sm"
                  borderRadius="lg"
                  _hover={{
                    boxShadow: "md",
                    transform: "translateY(-2px)",
                    transition: "all 0.2s ease",
                  }}
                  transition="all 0.2s ease"
                >
                  <CardBody p={6}>
                    <Flex align="center" justify="space-between">
                      <Stat>
                        <StatLabel
                          color={textSecondary}
                          fontSize="sm"
                          fontWeight="medium"
                          mb={2}
                        >
                          {t("purchases.totalApprovedAmount")}
                        </StatLabel>
                        <StatNumber
                          color={headingColor}
                          fontSize="lg"
                          fontWeight="bold"
                        >
                          {formatCurrency(stats.totalApprovedAmount || 0)}
                        </StatNumber>
                      </Stat>
                      <Box
                        p={3}
                        borderRadius="lg"
                        bg={statBgColors.purple}
                        color={statColors.purple}
                      >
                        <FiAlertCircle size={20} />
                      </Box>
                    </Flex>
                  </CardBody>
                </Card>

                <Card
                  bg={cardBg}
                  borderWidth="1px"
                  borderColor={borderColor}
                  boxShadow="sm"
                  borderRadius="lg"
                  _hover={{
                    boxShadow: "md",
                    transform: "translateY(-2px)",
                    transition: "all 0.2s ease",
                  }}
                  transition="all 0.2s ease"
                >
                  <CardBody p={6}>
                    <Flex align="center" justify="space-between">
                      <Stat>
                        <StatLabel
                          color={textSecondary}
                          fontSize="sm"
                          fontWeight="medium"
                          mb={2}
                        >
                          {t("purchases.totalPaid")}
                        </StatLabel>
                        <StatNumber
                          color={statColors.green}
                          fontSize="lg"
                          fontWeight="bold"
                        >
                          {formatCurrency(stats.totalPaid || 0)}
                        </StatNumber>
                      </Stat>
                      <Box
                        p={3}
                        borderRadius="lg"
                        bg={statBgColors.green}
                        color={statColors.green}
                      >
                        <FiCheckCircle size={20} />
                      </Box>
                    </Flex>
                  </CardBody>
                </Card>

                <Card
                  bg={cardBg}
                  borderWidth="1px"
                  borderColor={borderColor}
                  boxShadow="sm"
                  borderRadius="lg"
                  _hover={{
                    boxShadow: "md",
                    transform: "translateY(-2px)",
                    transition: "all 0.2s ease",
                  }}
                  transition="all 0.2s ease"
                >
                  <CardBody p={6}>
                    <Flex align="center" justify="space-between">
                      <Stat>
                        <StatLabel
                          color={textSecondary}
                          fontSize="sm"
                          fontWeight="medium"
                          mb={2}
                        >
                          {t("purchases.outstandingAmount")}
                        </StatLabel>
                        <StatNumber
                          color={statColors.orange}
                          fontSize="lg"
                          fontWeight="bold"
                        >
                          {formatCurrency(stats.totalOutstanding || 0)}
                        </StatNumber>
                      </Stat>
                      <Box
                        p={3}
                        borderRadius="lg"
                        bg={statBgColors.orange}
                        color={statColors.orange}
                      >
                        <FiClock size={20} />
                      </Box>
                    </Flex>
                  </CardBody>
                </Card>
              </Grid>

              {error && (
                <Alert status="error">
                  <AlertIcon />
                  <AlertTitle>Error!</AlertTitle>
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}

              {accountingMonitoringEnabled && (
                <Card
                  mb={6}
                  bg={filters.accounting_status ? statBgColors.orange : cardBg}
                  borderWidth="1px"
                  borderColor={
                    filters.accounting_status ? "orange.200" : borderColor
                  }
                  boxShadow="sm"
                >
                  <CardBody>
                    <Flex
                      gap={4}
                      align={{ base: "stretch", lg: "center" }}
                      justify="space-between"
                      direction={{ base: "column", lg: "row" }}
                    >
                      <Box>
                        <HStack spacing={3} mb={2}>
                          <Box
                            p={2}
                            borderRadius="lg"
                            bg={statBgColors.orange}
                            color={statColors.orange}
                          >
                            <FiFileText size={18} />
                          </Box>
                          <Heading size="sm">{localText("Pemantauan akuntansi","Accounting overview")}</Heading>
                          <Badge colorScheme="orange" variant="subtle">
                            {localText("Siap dipetakan ke akun","Ready for account mapping")}
                          </Badge>
                        </HStack>
                        <Text fontSize="sm" color={textSecondary}>
                          {localText("Lihat pembelian yang disetujui manajer keuangan dan masih perlu dipetakan ke akun buku besar.","Review purchases approved by the finance manager that still need ledger accounts.")}
                        </Text>
                      </Box>

                      <HStack spacing={2} wrap="wrap">
                        <Badge colorScheme="blue" px={3} py={1}>
                          {pagination.total} {localText("data ditampilkan","records shown")}
                        </Badge>
                        <Button
                          size="sm"
                          colorScheme="orange"
                          leftIcon={<FiClock />}
                          onClick={() =>
                            handleApplyAccountingMonitoring(
                              "READY_FOR_COA",
                              true,
                            )
                          }
                        >
                          {localText("Siap dipetakan bulan ini","Ready this month")}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          leftIcon={<FiCheckCircle />}
                          onClick={() =>
                            handleApplyAccountingMonitoring(
                              "APPROVED_BY_FINANCE",
                              true,
                            )
                          }
                        >
                          {localText("Disetujui manajer keuangan","Finance manager approved")}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          colorScheme="purple"
                          leftIcon={<FiCheckCircle />}
                          onClick={() =>
                            handleApplyAccountingMonitoring(
                              "PENDING_FINAL_APPROVAL",
                              true,
                            )
                          }
                        >
                          {localText("Menunggu persetujuan akhir","Pending final approval")}
                        </Button>
                      </HStack>
                    </Flex>
                  </CardBody>
                </Card>
              )}

              {/* Search and Filters */}
              <Card mb={6}>
                <CardBody>
                  <Flex gap={4} align="end" wrap="wrap">
                    <Box flex="1" minW="300px">
                      <Text
                        fontSize="sm"
                        fontWeight="medium"
                        mb={2}
                        color={textSecondary}
                      >
                        {t("purchases.searchTransactions")}
                      </Text>
                      <InputGroup>
                        <InputLeftElement pointerEvents="none">
                          <FiSearch color={textSecondary} />
                        </InputLeftElement>
                        <Input
                          placeholder={t("purchases.searchPlaceholder")}
                          value={searchInput}
                          onChange={(e) => handleSearchChange(e.target.value)}
                          bg={cardBg}
                        />
                      </InputGroup>
                    </Box>

                    <Box minW={{ base: "100%", md: "260px" }}>
                      <Text
                        fontSize="sm"
                        fontWeight="medium"
                        mb={2}
                        color={textSecondary}
                      >
                        {t("purchases.filterByVendor")}
                      </Text>
                      <SearchableSelect
                        options={vendors.map((vendor) => ({
                          id: vendor.id,
                          code: vendor.code,
                          name: vendor.name,
                          active: true,
                        }))}
                        placeholder={t("purchases.allVendors")}
                        value={filters.vendor_id || ""}
                        onChange={(value) =>
                          handleFilterChange({
                            vendor_id: value ? value.toString() : "",
                          })
                        }
                        isLoading={loadingVendors}
                        displayFormat={(vendor) =>
                          vendor.code
                            ? `${vendor.code} - ${vendor.name}`
                            : vendor.name
                        }
                        size="md"
                      />
                    </Box>

                    <Box minW="160px">
                      <Text
                        fontSize="sm"
                        fontWeight="medium"
                        mb={2}
                        color={textSecondary}
                      >
                        {localText("Proyek","Project")}
                      </Text>
                      <Select
                        placeholder={localText("Semua proyek","All Projects")}
                        value={filters.project_id || ""}
                        onChange={(e) =>
                          handleFilterChange({ project_id: e.target.value })
                        }
                        bg={cardBg}
                      >
                        {projects.map((proj) => (
                          <option key={proj.id} value={proj.id.toString()}>
                            {proj.name}
                          </option>
                        ))}
                      </Select>
                    </Box>

                    <Box minW="160px">
                      <Text
                        fontSize="sm"
                        fontWeight="medium"
                        mb={2}
                        color={textSecondary}
                      >
                        {t("purchases.filterByStatus")}
                      </Text>
                      <Select
                        placeholder={t("purchases.allStatuses")}
                        value={filters.status || ""}
                        onChange={(e) =>
                          handleFilterChange({
                            status: e.target.value,
                            accounting_status: "",
                          })
                        }
                        bg={cardBg}
                      >
                        <option value="">{t("purchases.allStatuses")}</option>
                        <option value="draft">{t("purchases.draft")}</option>
                        <option value="pending_approval">
                          {t("purchases.pendingApprovalStatus")}
                        </option>
                        <option value="pending_accounting">
                          {localText("Menunggu akuntansi","Pending accounting")}
                        </option>
                        <option value="pending_final_approval">
                          {localText("Menunggu persetujuan akhir","Pending final approval")}
                        </option>
                        <option value="approved">
                          {t("purchases.approved")}
                        </option>
                        <option value="cancelled">
                          {t("purchases.cancelled")}
                        </option>
                      </Select>
                    </Box>

                    <Box minW="160px">
                      <Text
                        fontSize="sm"
                        fontWeight="medium"
                        mb={2}
                        color={textSecondary}
                      >
                        {localText("Sisa utang","Outstanding")}
                      </Text>
                      <Select
                        placeholder={localText("Semua","All")}
                        value={
                          filters.outstanding === true
                            ? "true"
                            : filters.outstanding === false
                              ? "false"
                              : ""
                        }
                        onChange={(e) => {
                          const val = e.target.value;
                          handleFilterChange({
                            outstanding:
                              val === "true"
                                ? true
                                : val === "false"
                                  ? false
                                  : undefined,
                          });
                        }}
                        bg={cardBg}
                      >
                        <option value="">{localText("Semua","All")}</option>
                        <option value="true">{localText("Belum lunas","Outstanding")}</option>
                      </Select>
                    </Box>

                    {accountingMonitoringEnabled && (
                      <Box minW="220px">
                        <Text
                          fontSize="sm"
                          fontWeight="medium"
                          mb={2}
                          color={textSecondary}
                        >
                          {localText("Pemantauan akuntansi","Accounting overview")}
                        </Text>
                        <Select
                          placeholder={localText("Semua pembelian","All purchases")}
                          value={filters.accounting_status || ""}
                          onChange={(e) =>
                            handleFilterChange({
                              accounting_status: e.target.value,
                              status: "",
                              approval_status: "",
                            })
                          }
                          bg={cardBg}
                        >
                          <option value="">{localText("Semua pembelian","All purchases")}</option>
                          <option value="READY_FOR_COA">
                            {localText("Siap dipetakan ke akun","Ready for account mapping")}
                          </option>
                          <option value="APPROVED_BY_FINANCE">
                            {localText("Disetujui manajer keuangan","Finance manager approved")}
                          </option>
                          <option value="PENDING_FINAL_APPROVAL">
                            {localText("Menunggu persetujuan akhir","Pending final approval")}
                          </option>
                          <option value="COA_COMPLETED">{localText("Akun lengkap","Accounts assigned")}</option>
                        </Select>
                      </Box>
                    )}

                    <Box minW="160px">
                      <Text
                        fontSize="sm"
                        fontWeight="medium"
                        mb={2}
                        color={textSecondary}
                      >
                        {t("purchases.approvalStatus")}
                      </Text>
                      <Select
                        placeholder={t("purchases.allApprovalStatuses")}
                        value={filters.approval_status || ""}
                        onChange={(e) =>
                          handleFilterChange({
                            approval_status: e.target.value,
                            accounting_status: "",
                          })
                        }
                        bg={cardBg}
                      >
                        <option value="">
                          {t("purchases.allApprovalStatuses")}
                        </option>
                        <option value="not_required">
                          {t("purchases.notRequired")}
                        </option>
                        <option value="pending">
                          {t("purchases.pending")}
                        </option>
                        <option value="approved">
                          {t("purchases.approved")}
                        </option>
                        <option value="rejected">
                          {t("purchases.rejected")}
                        </option>
                      </Select>
                    </Box>

                    <Box minW="160px">
                      <Text
                        fontSize="sm"
                        fontWeight="medium"
                        mb={2}
                        color={textSecondary}
                      >
                        {t("purchases.startDate")}
                      </Text>
                      <Input
                        type="date"
                        value={filters.start_date || ""}
                        onChange={(e) =>
                          handleFilterChange({ start_date: e.target.value })
                        }
                        bg={cardBg}
                      />
                    </Box>

                    <Box minW="160px">
                      <Text
                        fontSize="sm"
                        fontWeight="medium"
                        mb={2}
                        color={textSecondary}
                      >
                        {t("purchases.endDate")}
                      </Text>
                      <Input
                        type="date"
                        value={filters.end_date || ""}
                        onChange={(e) =>
                          handleFilterChange({ end_date: e.target.value })
                        }
                        bg={cardBg}
                      />
                    </Box>

                    <Button
                      leftIcon={<FiFilter />}
                      variant="outline"
                      onClick={handleClearFilters}
                    >
                      {t("purchases.clearFilters")}
                    </Button>
                  </Flex>
                </CardBody>
              </Card>

              {/* Main Data Table */}
              <EnhancedPurchaseTable
                purchases={purchases}
                loading={loading}
                onViewDetails={handleView}
                onEdit={canEdit ? handleEdit : undefined}
                onSubmitForApproval={handleSubmitForApproval}
                onDelete={canDelete ? handleDelete : undefined}
                onDuplicate={canEdit ? handleDuplicate : undefined}
                renderActions={renderActions}
                title={t("purchases.purchaseTransactions")}
                formatCurrency={formatCurrency}
                formatDate={formatDate}
                canEdit={canEdit}
                canDelete={canDelete}
                userRole={normalizeRole(user?.role as any)}
              />

              {purchaseTotalRows > 0 && (
                <Flex
                  mt={4}
                  px={4}
                  py={3}
                  borderWidth="1px"
                  borderColor={borderColor}
                  borderRadius="md"
                  bg={cardBg}
                  align={{ base: "stretch", md: "center" }}
                  justify="space-between"
                  direction={{ base: "column", md: "row" }}
                  gap={3}
                >
                  <Text fontSize="sm" color={textSecondary}>
                    {localText("Menampilkan","Showing")} {purchaseStartRow}–{purchaseEndRow} {localText("dari","of")} {purchaseTotalRows} {localText("pembelian","purchases")}
                  </Text>
                  <Flex align="center" gap={2} wrap="wrap">
                    <Text fontSize="sm" color={textSecondary}>
                      {localText("Baris","Rows")}
                    </Text>
                    <Select
                      size="sm"
                      maxW="90px"
                      value={pagination.limit}
                      onChange={(e) =>
                        handlePageSizeChange(Number(e.target.value))
                      }
                      isDisabled={loading}
                    >
                      <option value={10}>10</option>
                      <option value={25}>25</option>
                      <option value={50}>50</option>
                    </Select>
                    <Button
                      size="sm"
                      variant="outline"
                      leftIcon={<FiChevronLeft />}
                      onClick={() => handlePageChange(pagination.page - 1)}
                      isDisabled={loading || pagination.page <= 1}
                    >
                      {localText("Sebelumnya","Prev")}
                    </Button>
                    <Text fontSize="sm" color={textSecondary}>
                      {localText("Halaman","Page")} {pagination.page} / {purchaseTotalPages}
                    </Text>
                    <Button
                      size="sm"
                      variant="outline"
                      rightIcon={<FiChevronRight />}
                      onClick={() => handlePageChange(pagination.page + 1)}
                      isDisabled={
                        loading ||
                        pagination.page >= purchaseTotalPages
                      }
                    >
                      {localText("Berikutnya","Next")}
                    </Button>
                  </Flex>
                </Flex>
              )}

              {/* View Purchase Modal */}
              <Modal isOpen={isViewOpen} onClose={onViewClose} size="xl">
                <ModalOverlay />
                <ModalContent
                  bg={modalContentBg}
                  maxH="calc(100vh - 32px)"
                  display="flex"
                  flexDirection="column"
                  overflow="hidden"
                >
                  <ModalHeader
                    bg={modalHeaderBg}
                    borderBottomWidth={1}
                    borderColor={borderColor}
                  >
                    {t("purchases.viewPurchase")} - {selectedPurchase?.code}
                  </ModalHeader>
                  <ModalCloseButton />
                  <ModalBody flex="1" minH="0" overflowY="auto">
                    {selectedPurchase && (
                      <VStack spacing={6} align="stretch">
                        {/* Show rejection alert for cancelled/rejected purchases */}
                        {(selectedPurchase.status === "CANCELLED" ||
                          selectedPurchase.approval_status === "REJECTED") && (
                          <Alert status="error" variant="left-accent">
                            <AlertIcon />
                            <VStack align="start" spacing={1}>
                              <AlertTitle>
                                {selectedPurchase.status === "CANCELLED"
                                  ? t("purchases.purchaseCancelled")
                                  : t("purchases.purchaseRejected")}
                              </AlertTitle>
                              <AlertDescription>
                                {selectedPurchase.status === "CANCELLED"
                                  ? t("purchases.purchaseCancelledDesc")
                                  : t("purchases.purchaseRejectedDesc")}
                              </AlertDescription>
                            </VStack>
                          </Alert>
                        )}

                        {/* Basic Info */}
                        <SimpleGrid columns={2} spacing={4}>
                          <FormControl>
                            <FormLabel>{t("purchases.purchaseCode")}</FormLabel>
                            <Text fontWeight="medium">
                              {selectedPurchase.code}
                            </Text>
                          </FormControl>

                          <FormControl>
                            <FormLabel>{t("purchases.vendor")}</FormLabel>
                            <Text fontWeight="medium">
                              {selectedPurchase.vendor?.name || "N/A"}
                            </Text>
                          </FormControl>

                          <FormControl>
                            <FormLabel>Proyek</FormLabel>
                            <Text fontWeight="medium" overflowWrap="anywhere">
                              {selectedPurchase.project
                                ? `${selectedPurchase.project.code} - ${selectedPurchase.project.name}`
                                : selectedPurchase.purchase_request?.project
                                  ? `${selectedPurchase.purchase_request.project.code} - ${selectedPurchase.purchase_request.project.name}`
                                  : "Tidak dialokasikan ke proyek"}
                            </Text>
                          </FormControl>

                          {selectedPurchase.purchase_request_id && (
                            <>
                              <FormControl>
                                <FormLabel>Judul PR</FormLabel>
                                <Text fontWeight="medium">
                                  {selectedPurchase.purchase_request?.title ||
                                    "-"}
                                </Text>
                              </FormControl>

                              <FormControl>
                                <FormLabel>Divisi Pengaju</FormLabel>
                                <Text fontWeight="medium">
                                  {selectedPurchase.purchase_request
                                    ?.department || "-"}
                                </Text>
                              </FormControl>
                            </>
                          )}

                          <FormControl>
                            <FormLabel>{t("purchases.date")}</FormLabel>
                            <Text fontWeight="medium">
                              {new Date(
                                selectedPurchase.date,
                              ).toLocaleDateString("id-ID")}
                            </Text>
                          </FormControl>

                          <FormControl>
                            <FormLabel>{t("purchases.totalAmount")}</FormLabel>
                            <Text fontWeight="medium" color="green.500">
                              {formatCurrency(selectedPurchase.total_amount)}
                            </Text>
                          </FormControl>

                          <FormControl>
                            <FormLabel>{t("purchases.status")}</FormLabel>
                            <Badge
                              colorScheme={getStatusColor(
                                selectedPurchase.status,
                              )}
                              variant="subtle"
                              w="fit-content"
                            >
                              {selectedPurchase.status
                                .replace("_", " ")
                                .toUpperCase()}
                            </Badge>
                          </FormControl>

                          <FormControl>
                            <FormLabel>
                              {t("purchases.approvalStatus")}
                            </FormLabel>
                            <Badge
                              colorScheme={getApprovalStatusColor(
                                selectedPurchase.approval_status,
                              )}
                              variant="subtle"
                              w="fit-content"
                            >
                              {selectedPurchase.approval_status
                                .replace("_", " ")
                                .toUpperCase()}
                            </Badge>
                          </FormControl>
                        </SimpleGrid>

                        {/* Payment Information */}
                        {selectedPurchase.payment_method && (
                          <Box>
                            <FormLabel mb={3}>
                              {t("purchases.paymentInformation")}
                            </FormLabel>
                            <SimpleGrid columns={3} spacing={4}>
                              <FormControl>
                                <FormLabel fontSize="sm">
                                  {t("purchases.paymentMethod")}
                                </FormLabel>
                                <Badge
                                  colorScheme={
                                    selectedPurchase.payment_method === "CREDIT"
                                      ? "orange"
                                      : selectedPurchase.payment_method ===
                                          "CASH"
                                        ? "green"
                                        : selectedPurchase.payment_method ===
                                            "BANK_TRANSFER"
                                          ? "blue"
                                          : selectedPurchase.payment_method ===
                                              "CHECK"
                                            ? "purple"
                                            : "gray"
                                  }
                                  variant="subtle"
                                  w="fit-content"
                                >
                                  {selectedPurchase.payment_method.replace(
                                    "_",
                                    " ",
                                  )}
                                </Badge>
                              </FormControl>

                              {selectedPurchase.bank_account_id && (
                                <FormControl>
                                  <FormLabel fontSize="sm">
                                    {t("purchases.bankAccount")}
                                  </FormLabel>
                                  <Text fontWeight="medium">
                                    {(() => {
                                      // Prefer relation from backend if available
                                      const relatedAccount: any = (
                                        selectedPurchase as any
                                      ).bank_account;
                                      const accountFromList = bankAccounts.find(
                                        (account) =>
                                          account.id ===
                                          selectedPurchase.bank_account_id,
                                      );
                                      const name =
                                        relatedAccount?.name ||
                                        accountFromList?.name;
                                      const code =
                                        relatedAccount?.code ||
                                        accountFromList?.code;
                                      if (!name && !code)
                                        return "Unknown Account";
                                      if (name && code)
                                        return `${name} (${code})`;
                                      return name || code || "Unknown Account";
                                    })()}
                                  </Text>
                                </FormControl>
                              )}

	                              {selectedPurchase.payment_reference && (
	                                <FormControl>
	                                  <FormLabel fontSize="sm">
	                                    {t("purchases.paymentReference")}
                                  </FormLabel>
                                  <Text fontWeight="medium">
                                    {selectedPurchase.payment_reference}
	                                  </Text>
	                                </FormControl>
	                              )}

	                              {(selectedPurchase.other_cost_amount || 0) >
	                                0 && (
	                                <>
	                                  <FormControl>
	                                    <FormLabel fontSize="sm">
	                                      {localText("Biaya lain-lain","Other costs")}
	                                    </FormLabel>
	                                    <Text fontWeight="medium">
	                                      {formatCurrency(
	                                        selectedPurchase.other_cost_amount ||
	                                          0,
	                                      )}
	                                    </Text>
	                                  </FormControl>
	                                  <FormControl>
	                                    <FormLabel fontSize="sm">
	                                      {localText("Keterangan biaya lain-lain","Other cost description")}
	                                    </FormLabel>
	                                    <Text
	                                      fontWeight="medium"
	                                      overflowWrap="anywhere"
	                                    >
	                                      {selectedPurchase.other_cost_description ||
	                                        "Biaya lain-lain pembelian"}
	                                    </Text>
	                                  </FormControl>
	                                  <FormControl>
	                                    <FormLabel fontSize="sm">
	                                      COA Biaya Lain-lain
	                                    </FormLabel>
	                                    <Text
	                                      fontWeight="medium"
	                                      overflowWrap="anywhere"
	                                    >
	                                      {selectedPurchase.other_cost_account
	                                        ? `${selectedPurchase.other_cost_account.code} - ${selectedPurchase.other_cost_account.name}`
	                                        : "Default 6106"}
	                                    </Text>
	                                  </FormControl>
	                                </>
	                              )}
	                            </SimpleGrid>
                            {selectedPurchase.payment_method === "CREDIT" &&
                              (selectedPurchase.payment_terms?.length || 0) >
                                0 && (
                                <Box
                                  mt={4}
                                  p={3}
                                  borderWidth="1px"
                                  borderRadius="md"
                                  borderColor={borderColor}
                                  bg={notesBoxBg}
                                >
                                  <HStack justify="space-between" mb={3}>
                                    <Text fontWeight="semibold">
                                      Termin Pembayaran
                                    </Text>
                                    <Badge colorScheme="orange">
                                      {selectedPurchase.payment_terms?.length}{" "}
                                      TERMIN
                                    </Badge>
                                  </HStack>
                                  <VStack align="stretch" spacing={2}>
                                    {selectedPurchase.payment_terms?.map(
                                      (term) => {
                                        const termPayments = (
                                          selectedPurchase.purchase_payments ||
                                          []
                                        ).filter(
                                          (payment) =>
                                            getPaymentTermId(payment) === term.id,
                                        );

                                        return (
                                          <Box
                                            key={term.id}
                                            p={3}
                                            borderWidth="1px"
                                            borderColor={borderColor}
                                            borderRadius="md"
                                            bg={cardBg}
                                          >
                                            <SimpleGrid
                                              columns={{ base: 1, md: 5 }}
                                              spacing={3}
                                              fontSize="sm"
                                            >
                                              <Box>
                                                <Text
                                                  color={textSecondary}
                                                  fontSize="xs"
                                                >
                                                  {localText("Termin","Installment")}
                                                </Text>
                                                <Text fontWeight="semibold">
                                                  {term.description ||
                                                    `Termin ${term.sequence}`}
                                                </Text>
                                              </Box>
                                              <Box>
                                                <Text
                                                  color={textSecondary}
                                                  fontSize="xs"
                                                >
                                                  {localText("Nominal","Amount")}
                                                </Text>
                                                <Text fontWeight="semibold">
                                                  {formatCurrency(term.amount)}
                                                </Text>
                                              </Box>
                                              <Box>
                                                <Text
                                                  color={textSecondary}
                                                  fontSize="xs"
                                                >
                                                  Terbayar
                                                </Text>
                                                <Text>
                                                  {formatCurrency(
                                                    term.paid_amount || 0,
                                                  )}
                                                </Text>
                                              </Box>
                                              <Box>
                                                <Text
                                                  color={textSecondary}
                                                  fontSize="xs"
                                                >
                                                  Sisa
                                                </Text>
                                                <Text fontWeight="semibold">
                                                  {formatCurrency(
                                                    term.outstanding_amount ??
                                                      term.amount,
                                                  )}
                                                </Text>
                                              </Box>
                                              <Box>
                                                <Text
                                                  color={textSecondary}
                                                  fontSize="xs"
                                                >
                                                  {localText("Jatuh tempo","Due date")}
                                                </Text>
                                                <Text>
                                                  {term.due_date
                                                    ? new Date(
                                                        term.due_date,
                                                      ).toLocaleDateString(
                                                        "id-ID",
                                                      )
                                                    : "-"}
                                                </Text>
                                                <Badge
                                                  mt={1}
                                                  colorScheme={
                                                    term.status === "PAID"
                                                      ? "green"
                                                      : term.status === "PARTIAL"
                                                        ? "orange"
                                                        : "yellow"
                                                  }
                                                >
                                                  {term.status}
                                                </Badge>
                                              </Box>
                                            </SimpleGrid>

                                            <Box
                                              mt={3}
                                              pt={3}
                                              borderTopWidth="1px"
                                              borderColor={borderColor}
                                            >
                                              <HStack
                                                justify="space-between"
                                                align="start"
                                                spacing={2}
                                                flexWrap="wrap"
                                              >
                                                <Text
                                                  fontSize="sm"
                                                  fontWeight="semibold"
                                                >
                                                  Riwayat Pembayaran Termin
                                                </Text>
                                                <Badge colorScheme="blue">
                                                  {termPayments.length} PEMBAYARAN
                                                </Badge>
                                              </HStack>

                                              {termPayments.length === 0 ? (
                                                <Text
                                                  mt={2}
                                                  fontSize="sm"
                                                  color={textSecondary}
                                                >
                                                  Belum ada pembayaran yang
                                                  dicatat untuk termin ini.
                                                </Text>
                                              ) : (
                                                <VStack
                                                  mt={2}
                                                  align="stretch"
                                                  spacing={3}
                                                >
                                                  {termPayments.map(
                                                    (payment) => {
                                                      const hasProof = Boolean(
                                                        payment.payment_proof_file_path,
                                                      );
                                                      const proofReviewStatus = (
                                                        payment.payment_proof_review_status ||
                                                        "PENDING"
                                                      ).toUpperCase();
                                                      const paymentId =
                                                        getLinkedPaymentId(payment);
                                                      const paymentIsCompleted =
                                                        String(
                                                          payment.payment?.status ||
                                                            "",
                                                        ).toUpperCase() ===
                                                        "COMPLETED";
                                                      const canUploadProof =
                                                        canUploadCreditPaymentProofForPurchase(
                                                          selectedPurchase,
                                                        ) &&
                                                        Boolean(paymentId) &&
                                                        paymentIsCompleted;
                                                      const canReviewProof =
                                                        hasProof &&
                                                        proofReviewStatus ===
                                                          "PENDING" &&
                                                        (roleNorm === "admin" ||
                                                          isFinanceManagerRole(
                                                            roleNorm,
                                                          ));
                                                      const selectedProofFile =
                                                        creditPaymentProofFiles[
                                                          payment.id
                                                        ];

                                                      return (
                                                        <Box
                                                          key={payment.id}
                                                          pt={3}
                                                          borderTopWidth="1px"
                                                          borderColor={borderColor}
                                                        >
                                                          <Flex
                                                            gap={3}
                                                            align={{
                                                              base: "stretch",
                                                              md: "flex-start",
                                                            }}
                                                            justify="space-between"
                                                            direction={{
                                                              base: "column",
                                                              md: "row",
                                                            }}
                                                          >
                                                            <Box minW={0} flex="1">
                                                              <HStack
                                                                spacing={2}
                                                                flexWrap="wrap"
                                                              >
                                                                <Text
                                                                  fontSize="sm"
                                                                  fontWeight="semibold"
                                                                >
                                                                  {payment.payment_number ||
                                                                    `Pembayaran #${payment.id}`}
                                                                </Text>
                                                                <Badge
                                                                  colorScheme={
                                                                    hasProof
                                                                      ? proofReviewStatus ===
                                                                        "APPROVED"
                                                                        ? "green"
                                                                        : proofReviewStatus ===
                                                                            "REJECTED"
                                                                          ? "red"
                                                                          : "yellow"
                                                                      : "gray"
                                                                  }
                                                                >
                                                                  {hasProof
                                                                    ? proofReviewStatus
                                                                    : "BUKTI BELUM DIUNGGAH"}
                                                                </Badge>
                                                              </HStack>
                                                              <Text
                                                                mt={1}
                                                                fontSize="xs"
                                                                color={textSecondary}
                                                              >
                                                                {payment.date
                                                                  ? new Date(
                                                                      payment.date,
                                                                    ).toLocaleDateString(
                                                                      "id-ID",
                                                                    )
                                                                  : "-"}{" "}
                                                                - {formatCurrency(payment.amount)}
                                                              </Text>
                                                              {hasProof && (
                                                                <Text
                                                                  mt={1}
                                                                  fontSize="xs"
                                                                  color={textSecondary}
                                                                  overflowWrap="anywhere"
                                                                >
                                                                  {payment.payment_proof_file_name ||
                                                                    "Bukti pembayaran"}
                                                                </Text>
                                                              )}
                                                              {payment.payment_proof_uploaded_at && (
                                                                <Text
                                                                  mt={1}
                                                                  fontSize="xs"
                                                                  color={textSecondary}
                                                                >
                                                                  Diunggah{" "}
                                                                  {new Date(
                                                                    payment.payment_proof_uploaded_at,
                                                                  ).toLocaleString(
                                                                    "id-ID",
                                                                  )}
                                                                </Text>
                                                              )}
                                                            </Box>

                                                            {hasProof && (
                                                              <VStack
                                                                align={{
                                                                  base: "stretch",
                                                                  md: "flex-end",
                                                                }}
                                                                spacing={2}
                                                                minW={{
                                                                  base: "100%",
                                                                  md: "auto",
                                                                }}
                                                              >
                                                                <Button
                                                                  size="sm"
                                                                  colorScheme="green"
                                                                  variant="outline"
                                                                  leftIcon={<FiDownload />}
                                                                  onClick={() =>
                                                                    handleDownloadPaymentProof(
                                                                      payment,
                                                                    )
                                                                  }
                                                                >
                                                                  Download
                                                                </Button>
                                                                {canReviewProof && (
                                                                  <HStack
                                                                    spacing={2}
                                                                    flexWrap="wrap"
                                                                  >
                                                                    <Button
                                                                      size="xs"
                                                                      colorScheme="green"
                                                                      leftIcon={<FiCheckCircle />}
                                                                      isLoading={
                                                                        reviewingPaymentProofId ===
                                                                        payment.id
                                                                      }
                                                                      onClick={() =>
                                                                        handleReviewPaymentProofForPurchase(
                                                                          payment,
                                                                          "APPROVED",
                                                                        )
                                                                      }
                                                                    >
                                                                      Approve Bukti
                                                                    </Button>
                                                                    <Button
                                                                      size="xs"
                                                                      colorScheme="red"
                                                                      variant="outline"
                                                                      leftIcon={<FiXCircle />}
                                                                      isLoading={
                                                                        reviewingPaymentProofId ===
                                                                        payment.id
                                                                      }
                                                                      onClick={() =>
                                                                        handleReviewPaymentProofForPurchase(
                                                                          payment,
                                                                          "REJECTED",
                                                                        )
                                                                      }
                                                                    >
                                                                      Reject
                                                                    </Button>
                                                                  </HStack>
                                                                )}
                                                              </VStack>
                                                            )}
                                                          </Flex>

                                                          {canUploadProof && (
                                                            <Flex
                                                              mt={3}
                                                              gap={2}
                                                              align={{
                                                                base: "stretch",
                                                                md: "center",
                                                              }}
                                                              direction={{
                                                                base: "column",
                                                                md: "row",
                                                              }}
                                                            >
                                                              <Box flex="1" minW={0}>
                                                                <Input
                                                                  key={`${payment.id}-${payment.payment_proof_file_path || "no-proof"}`}
                                                                  type="file"
                                                                  accept={
                                                                    PAYMENT_PROOF_ACCEPT
                                                                  }
                                                                  size="sm"
                                                                  pt={1}
                                                                  onChange={(event) =>
                                                                    setCreditPaymentProofFiles(
                                                                      (current) => ({
                                                                        ...current,
                                                                        [payment.id]:
                                                                          event.target.files?.[0] ||
                                                                          null,
                                                                      }),
                                                                    )
                                                                  }
                                                                />
                                                                {selectedProofFile && (
                                                                  <Text
                                                                    mt={1}
                                                                    fontSize="xs"
                                                                    color={textSecondary}
                                                                    overflowWrap="anywhere"
                                                                  >
                                                                    File dipilih: {selectedProofFile.name}
                                                                  </Text>
                                                                )}
                                                              </Box>
                                                              <Button
                                                                size="sm"
                                                                colorScheme="blue"
                                                                leftIcon={<FiUpload />}
                                                                flexShrink={0}
                                                                isDisabled={
                                                                  !selectedProofFile
                                                                }
                                                                isLoading={
                                                                  uploadingCreditPaymentProofId ===
                                                                  payment.id
                                                                }
                                                                onClick={() =>
                                                                  handleUploadCreditPaymentProof(
                                                                    selectedPurchase,
                                                                    payment,
                                                                  )
                                                                }
                                                              >
                                                                {hasProof
                                                                  ? "Ganti Bukti"
                                                                  : "Upload Bukti"}
                                                              </Button>
                                                            </Flex>
                                                          )}
                                                          {!paymentIsCompleted && (
                                                            <Text
                                                              mt={2}
                                                              fontSize="xs"
                                                              color={textSecondary}
                                                            >
                                                              Bukti dapat diunggah setelah
                                                              pembayaran tercatat.
                                                            </Text>
                                                          )}
                                                        </Box>
                                                      );
                                                    },
                                                  )}
                                                </VStack>
                                              )}
                                            </Box>
                                          </Box>
                                        );
                                      },
                                    )}
                                  </VStack>
                                </Box>
                              )}
                            {selectedPurchase.payment_method !== "CREDIT" && (() => {
                              const paymentProof =
                                getPurchasePaymentProofRecord(selectedPurchase);
                              if (!paymentProof) {
                                return (
                                  selectedPurchase.payment_method !==
                                    "CREDIT" && (
                                    <Alert mt={4} status="warning">
                                      <AlertIcon />
                                      <AlertDescription>
                                        Bukti pembayaran bank belum diunggah.
                                      </AlertDescription>
                                    </Alert>
                                  )
                                );
                              }
                              const proofReviewStatus = (
                                paymentProof.payment_proof_review_status ||
                                "PENDING"
                              ).toUpperCase();
                              const canReviewPaymentProof =
                                proofReviewStatus === "PENDING" &&
                                (roleNorm === "admin" ||
                                  isFinanceManagerRole(roleNorm));

                              return (
                                <Box
                                  mt={4}
                                  p={3}
                                  borderWidth="1px"
                                  borderRadius="md"
                                  borderColor={borderColor}
                                  bg={notesBoxBg}
                                >
                                  <HStack
                                    justify="space-between"
                                    align="start"
                                    spacing={3}
                                    flexWrap="wrap"
                                  >
                                    <Box minW={0} flex="1">
                                      <HStack spacing={2} mb={1}>
                                        <Icon as={FiFileText} />
                                        <Text fontWeight="semibold">
                                          Bukti Pembayaran Bank
                                        </Text>
                                      </HStack>
                                      <Text
                                        fontSize="sm"
                                        color={textSecondary}
                                        maxW="100%"
                                        overflowWrap="anywhere"
                                        wordBreak="break-word"
                                        noOfLines={3}
                                      >
                                        {paymentProof.payment_proof_file_name ||
                                          paymentProof.payment_number}
                                      </Text>
                                      {paymentProof.payment_proof_uploaded_at && (
                                        <Text
                                          fontSize="xs"
                                          color={textSecondary}
                                          mt={1}
                                        >
                                          Diunggah{" "}
                                          {new Date(
                                            paymentProof.payment_proof_uploaded_at,
                                          ).toLocaleString("id-ID")}
                                        </Text>
                                      )}
                                      <Badge
                                        mt={2}
                                        colorScheme={
                                          proofReviewStatus === "APPROVED"
                                            ? "green"
                                            : proofReviewStatus === "REJECTED"
                                              ? "red"
                                              : "yellow"
                                        }
                                      >
                                        {proofReviewStatus}
                                      </Badge>
                                    </Box>
                                    <VStack
                                      align={{ base: "stretch", sm: "flex-end" }}
                                      spacing={2}
                                      minW={{ base: "100%", sm: "auto" }}
                                    >
                                      <Button
                                        size="sm"
                                        colorScheme="green"
                                        variant="outline"
                                        leftIcon={<FiDownload />}
                                        onClick={() =>
                                          handleDownloadPaymentProof(paymentProof)
                                        }
                                      >
                                        Download
                                      </Button>
                                      {canReviewPaymentProof && (
                                        <HStack spacing={2} flexWrap="wrap">
                                          <Button
                                            size="xs"
                                            colorScheme="green"
                                            leftIcon={<FiCheckCircle />}
                                            isLoading={
                                              reviewingPaymentProofId ===
                                              paymentProof.id
                                            }
                                            onClick={() =>
                                              handleReviewPaymentProofForPurchase(
                                                paymentProof,
                                                "APPROVED",
                                              )
                                            }
                                          >
                                            Approve Bukti
                                          </Button>
                                          <Button
                                            size="xs"
                                            colorScheme="red"
                                            variant="outline"
                                            leftIcon={<FiXCircle />}
                                            isLoading={
                                              reviewingPaymentProofId ===
                                              paymentProof.id
                                            }
                                            onClick={() =>
                                              handleReviewPaymentProofForPurchase(
                                                paymentProof,
                                                "REJECTED",
                                              )
                                            }
                                          >
                                            Reject
                                          </Button>
                                        </HStack>
                                      )}
                                    </VStack>
                                  </HStack>
                                </Box>
                              );
                            })()}
                            {renderExistingPurchasePaymentProofUpload(
                              selectedPurchase,
                            )}
                          </Box>
                        )}

                        {selectedPurchase.purchase_request_id && (
                          <Box
                            p={4}
                            borderWidth="1px"
                            borderRadius="md"
                            borderColor={borderColor}
                            bg={notesBoxBg}
                          >
                            {(() => {
                              const realizationDocuments =
                                getPurchaseRequestRealizationDocuments(
                                  selectedPurchase,
                                );

                              return (
                                <VStack align="stretch" spacing={3}>
                                  <Flex
                                    justify="space-between"
                                    align={{ base: "flex-start", sm: "center" }}
                                    direction={{ base: "column", sm: "row" }}
                                    gap={2}
                                  >
                                    <HStack spacing={2} minW={0}>
                                      <Icon as={FiFileText} color="green.500" />
                                      <Text fontWeight="semibold">
                                        Dokumen Realisasi PIC dari PR
                                      </Text>
                                      <Badge colorScheme="green">
                                        {realizationDocuments.length} file
                                      </Badge>
                                    </HStack>
                                    <Text
                                      fontSize="xs"
                                      color={textSecondary}
                                      overflowWrap="anywhere"
                                    >
                                      {selectedPurchase.purchase_request
                                        ?.pr_number || "PR terkait"}
                                    </Text>
                                  </Flex>

                                  {realizationDocuments.length > 0 ? (
                                    <VStack align="stretch" spacing={2}>
                                      {realizationDocuments.map((document) => {
                                        const uploaderName =
                                          getUploaderDisplayName(document);

                                        return (
                                          <Flex
                                            key={document.id}
                                            align={{
                                              base: "stretch",
                                              sm: "center",
                                            }}
                                            justify="space-between"
                                            direction={{
                                              base: "column",
                                              sm: "row",
                                            }}
                                            gap={3}
                                            p={3}
                                            borderWidth="1px"
                                            borderRadius="md"
                                            borderColor={borderColor}
                                          >
                                            <HStack
                                              align="flex-start"
                                              spacing={3}
                                              minW={0}
                                              flex="1"
                                            >
                                              <Icon
                                                as={FiFileText}
                                                color="green.500"
                                                mt={1}
                                                flexShrink={0}
                                              />
                                              <Box minW={0}>
                                                <Text
                                                  fontWeight="medium"
                                                  overflowWrap="anywhere"
                                                  wordBreak="break-word"
                                                  noOfLines={2}
                                                >
                                                  {document.file_name}
                                                </Text>
                                                <Text
                                                  fontSize="xs"
                                                  color={textSecondary}
                                                  overflowWrap="anywhere"
                                                >
                                                  {formatFileSize(
                                                    document.file_size,
                                                  )}
                                                  {uploaderName
                                                    ? ` - diunggah oleh ${uploaderName}`
                                                    : ""}
                                                </Text>
                                                {document.created_at && (
                                                  <Text
                                                    fontSize="xs"
                                                    color={textSecondary}
                                                    mt={1}
                                                  >
                                                    {new Date(
                                                      document.created_at,
                                                    ).toLocaleString("id-ID")}
                                                  </Text>
                                                )}
                                              </Box>
                                            </HStack>

                                            <Button
                                              onClick={() =>
                                                handleDownloadPurchaseRequestDocument(
                                                  document,
                                                )
                                              }
                                              leftIcon={<FiDownload />}
                                              size="sm"
                                              variant="outline"
                                              colorScheme="green"
                                              w={{ base: "100%", sm: "auto" }}
                                            >
                                              Buka
                                            </Button>
                                          </Flex>
                                        );
                                      })}
                                    </VStack>
                                  ) : (
                                    <Alert status="info" variant="left-accent">
                                      <AlertIcon />
                                      <AlertDescription>
                                        Belum ada dokumen realisasi PIC yang
                                        diunggah di PR terkait.
                                      </AlertDescription>
                                    </Alert>
                                  )}
                                </VStack>
                              );
                            })()}
                          </Box>
                        )}

                        {/* Notes */}
                        {selectedPurchase.notes && (
                          <FormControl>
                            <FormLabel>{t("purchases.notes")}</FormLabel>
                            <Text
                              p={3}
                              bg={notesBoxBg}
                              borderRadius="md"
                              border="1px solid"
                              borderColor={borderColor}
                              color={textPrimary}
                            >
                              {selectedPurchase.notes}
                            </Text>
                          </FormControl>
                        )}

                        <PurchasePrePostingRevisionPanel
                          purchase={selectedPurchase}
                          onChanged={async () => {
                            const detailResponse =
                              await purchaseService.getById(
                                selectedPurchase.id,
                              );
                            setSelectedPurchase(detailResponse);
                            await fetchPurchases();
                          }}
                        />

                        <PurchaseCOARevisionPanel
                          purchase={selectedPurchase}
                          onChanged={async () => {
                            const detailResponse =
                              await purchaseService.getById(
                                selectedPurchase.id,
                              );
                            setSelectedPurchase(detailResponse);
                            await fetchPurchases();
                          }}
                        />

                        <Box
                          borderWidth="1px"
                          borderColor={borderColor}
                          borderRadius="md"
                          p={4}
                        >
                          <PostedTransactionCorrectionsPanel
                            target={{
                              purchaseId: selectedPurchase.id,
                              code: selectedPurchase.code,
                              allowCreate: ["APPROVED", "COMPLETED", "PAID"].includes(
                                (selectedPurchase.status || "").toUpperCase(),
                              ),
                            }}
                            onChanged={() => {
                              void purchaseService
                                .getById(selectedPurchase.id)
                                .then((detailResponse) => {
                                  setSelectedPurchase(detailResponse);
                                })
                                .catch(() => undefined);
                              void fetchPurchases();
                            }}
                          />
                        </Box>

                        {/* Approval Panel */}
                        <ApprovalPanel
                          purchaseId={selectedPurchase.id}
                          approvalStatus={selectedPurchase.approval_status}
                          purchaseStatus={selectedPurchase.status}
                          approvalSteps={
                            selectedPurchase.approval_request?.approval_steps ||
                            []
                          }
                          purchaseAmount={selectedPurchase.total_amount}
                          canApprove={canCurrentUserActOnPurchase(
                            selectedPurchase,
                          )}
                          onApprove={async (
                            comments?: string,
                            requiresDirector?: boolean,
                          ) => {
                            if (!selectedPurchase) return;
                            try {
                              if (
                                (selectedPurchase.status || "").toUpperCase() ===
                                "PENDING_FINAL_APPROVAL"
                              ) {
                                await handleFinalApprovePurchase(
                                  selectedPurchase,
                                );
                                return;
                              }

                              const roleNorm = normalizeRole(
                                user?.role as unknown as string,
                              );
                              const activeStep =
                                getCurrentApprovalStepInfo(selectedPurchase);
                              const canEscalateToDirector =
                                isFinanceManagerRole(roleNorm) &&
                                activeStep?.approver_role === "finance";
                              // Call API to approve with escalation parameter
                              const result =
                                await approvalService.approvePurchase(
                                  selectedPurchase.id,
                                  {
                                    comments: comments || "",
                                    escalate_to_director:
                                      Boolean(
                                        requiresDirector &&
                                          canEscalateToDirector,
                                      ),
                                  },
                                );

                              // Handle different approval outcomes
                              if (result.escalated) {
                                toast({
                                  title: "Approved & Escalated",
                                  description:
                                    result.message ||
                                    "Purchase approved by Finance and escalated to Director for final approval",
                                  status: "info",
                                  duration: 5000,
                                  isClosable: true,
                                });

                                // Send notification to directors
                                await notifyDirectors(selectedPurchase);
                              } else {
                                toast({
                                  title: "Approved",
                                  description:
                                    result.message ||
                                    "Purchase approved successfully",
                                  status: "success",
                                  duration: 3000,
                                  isClosable: true,
                                });
                              }

                              // Refresh purchase data
                              const detailResponse =
                                await purchaseService.getById(
                                  selectedPurchase.id,
                                );
                              setSelectedPurchase(detailResponse);
                              await fetchPurchases();
                              // Don't close modal - let user see the updated history with comments
                            } catch (err: any) {
                              toast({
                                title: "Error",
                                description:
                                  err.response?.data?.message ||
                                  err.response?.data?.error ||
                                  "Failed to approve",
                                status: "error",
                                duration: 5000,
                                isClosable: true,
                              });
                            }
                          }}
                          onReject={async (comments: string) => {
                            if (!selectedPurchase) return;
                            if (!comments || comments.trim() === "") {
                              toast({
                                title: "Komentar diperlukan",
                                description: "Mohon isi alasan penolakan.",
                                status: "warning",
                                duration: 3000,
                                isClosable: true,
                              });
                              return;
                            }
                            try {
                              await approvalService.rejectPurchase(
                                selectedPurchase.id,
                                { comments },
                              );
                              toast({
                                title: "Rejected",
                                description: "Purchase rejected successfully",
                                status: "warning",
                                duration: 3000,
                                isClosable: true,
                              });
                              const detailResponse =
                                await purchaseService.getById(
                                  selectedPurchase.id,
                                );
                              setSelectedPurchase(detailResponse);
                              await fetchPurchases();
                              // Don't close modal - let user see the updated history with rejection comments
                            } catch (err: any) {
                              toast({
                                title: "Error",
                                description:
                                  err.response?.data?.message ||
                                  "Failed to reject",
                                status: "error",
                                duration: 5000,
                                isClosable: true,
                              });
                            }
                          }}
                        />

                        {/* Items */}
                        {selectedPurchase.purchase_items &&
                          selectedPurchase.purchase_items.length > 0 && (
                            <FormControl>
                              <FormLabel>
                                {t("purchases.purchaseItems")}
                              </FormLabel>
                              <TableContainer>
                                <Table size="sm" bg={tableBg}>
                                  <Thead bg={tableHeaderBg}>
                                    <Tr>
                                      <Th>{t("purchases.product")}</Th>
                                      <Th isNumeric>
                                        {t("purchases.quantity")}
                                      </Th>
                                      <Th isNumeric>
                                        {t("purchases.unitPrice")}
                                      </Th>
                                      <Th isNumeric>{t("purchases.total")}</Th>
                                    </Tr>
                                  </Thead>
                                  <Tbody>
                                    {selectedPurchase.purchase_items.map(
                                      (item: any, index: number) => (
                                        <Tr key={index}>
                                          <Td>
                                            {item.item_type === "ASSET" ||
                                            item.is_fixed_asset
                                              ? `${item.description || "Unknown Asset"} (Aset Tetap)`
                                              : getPurchaseItemDisplayName(item)}
                                          </Td>
                                          <Td isNumeric>{item.quantity}</Td>
                                          <Td isNumeric>
                                            {formatCurrency(item.unit_price)}
                                          </Td>
                                          <Td isNumeric>
                                            {formatCurrency(
                                              item.quantity * item.unit_price,
                                            )}
                                          </Td>
                                        </Tr>
                                      ),
                                    )}
                                  </Tbody>
                                </Table>
                              </TableContainer>
                            </FormControl>
                          )}
                      </VStack>
                    )}
                  </ModalBody>
                  <ModalFooter>
                    <HStack>
                      <Button onClick={onViewClose}>
                        {t("purchases.close")}
                      </Button>
                    </HStack>
                  </ModalFooter>
                </ModalContent>
              </Modal>

              {/* Edit Purchase Modal */}
              <Modal
                isOpen={isEditOpen}
                onClose={closeEditPurchase}
                size="2xl"
                scrollBehavior="inside"
              >
                <ModalOverlay />
                <ModalContent bg={modalContentBg} maxW="95vw" maxH="95vh">
                  <ModalHeader
                    bg={modalHeaderBg}
                    borderBottomWidth={1}
                    borderColor={borderColor}
                  >
                    Edit Purchase - {selectedPurchase?.code}
                  </ModalHeader>
                  <ModalCloseButton />
                  <ModalBody overflowY="auto" px={{ base: 4, md: 6 }} pb={2}>
                    <VStack spacing={4} align="stretch">
                      {isScopedPrePostingRevisionEdit && (
                        <Alert status="info" variant="left-accent" borderRadius="md">
                          <AlertIcon />
                          <Box>
                            <AlertTitle fontSize="sm">
                              Revisi terbatas sesuai persetujuan Finance Manager
                            </AlertTitle>
                            <AlertDescription fontSize="sm">
                              Hanya bagian berikut yang dapat diubah: {" "}
                              {activePrePostingRevisionScopeLabels.join(", ") ||
                                "tidak ada"}.
                            </AlertDescription>
                          </Box>
                        </Alert>
                      )}

                      {revisionScopeAllows("TRANSACTION_DATE") && (
                        <Card>
                        <CardHeader pb={3}>
                          <Text
                            fontSize="md"
                            fontWeight="semibold"
                            color={textPrimary}
                          >
                            Informasi Transaksi
                          </Text>
                        </CardHeader>
                        <CardBody pt={0}>
                          <SimpleGrid columns={{ base: 1, md: 2 }} spacing={4}>
                            <FormControl isRequired>
                              <FormLabel fontSize="sm" fontWeight="medium">
                                Tanggal Pembelian
                              </FormLabel>
                              <Input
                                type="date"
                                size="sm"
                                value={formData.date}
                                onChange={(e) =>
                                  setFormData({
                                    ...formData,
                                    date: e.target.value,
                                  })
                                }
                                bg={inputBg}
                                color={inputTextColor}
                                borderColor={inputBorderColor}
                                _hover={{ borderColor: inputHoverBorder }}
                                _focusVisible={fieldFocusStyles}
                              />
                            </FormControl>

                            <FormControl>
                              <FormLabel fontSize="sm" fontWeight="medium">
                                Tanggal Jatuh Tempo
                              </FormLabel>
                              <Input
                                type="date"
                                size="sm"
                                value={formData.due_date}
                                onChange={(e) =>
                                  setFormData({
                                    ...formData,
                                    due_date: e.target.value,
                                  })
                                }
                                bg={inputBg}
                                color={inputTextColor}
                                borderColor={inputBorderColor}
                                _hover={{ borderColor: inputHoverBorder }}
                                _focusVisible={fieldFocusStyles}
                              />
                            </FormControl>
                          </SimpleGrid>
                        </CardBody>
                        </Card>
                      )}

                      {isScopedPrePostingRevisionEdit &&
                        (revisionScopeAllows("VENDOR") ||
                          revisionScopeAllows("PROJECT")) && (
                          <Card>
                            <CardHeader pb={3}>
                              <Text
                                fontSize="md"
                                fontWeight="semibold"
                                color={textPrimary}
                              >
                                Identitas Purchase
                              </Text>
                            </CardHeader>
                            <CardBody pt={0}>
                              <VStack spacing={4} align="stretch">
                                {revisionScopeAllows("VENDOR") && (
                                  <FormControl isRequired>
                                    <FormLabel
                                      fontSize="sm"
                                      fontWeight="medium"
                                    >
                                      {localText("Pemasok","Vendor")}
                                    </FormLabel>
                                    <SearchableSelect
                                      options={vendors.map((vendor) => ({
                                        id: vendor.id,
                                        code: vendor.code,
                                        name: vendor.name,
                                        active: true,
                                      }))}
                                      placeholder={localText("Cari atau pilih pemasok","Search or select a supplier")}
                                      value={formData.vendor_id}
                                      onChange={(value) =>
                                        setFormData((previous) => ({
                                          ...previous,
                                          vendor_id: value
                                            ? value.toString()
                                            : "",
                                        }))
                                      }
                                      isLoading={loadingVendors}
                                      displayFormat={(vendor) =>
                                        vendor.code
                                          ? `${vendor.name} (${vendor.code})`
                                          : vendor.name
                                      }
                                      size="sm"
                                    />
                                    <FormHelperText fontSize="xs">
                                      Perubahan vendor hanya berlaku pada
                                      purchase ini dan tercatat dalam riwayat
                                      revisi.
                                    </FormHelperText>
                                  </FormControl>
                                )}

                                {isVendorDifferentFromLinkedPurchaseRequest && (
                                  <Alert
                                    status="warning"
                                    variant="left-accent"
                                    borderRadius="md"
                                  >
                                    <AlertIcon />
                                    <AlertDescription fontSize="sm">
                                      Vendor purchase berbeda dengan vendor PR
                                      {selectedPurchaseRequestVendor
                                        ? ` (${selectedPurchaseRequestVendor.name})`
                                        : ""}
                                      . PR tidak diubah; pastikan perubahan
                                      vendor ini memang sudah disetujui Finance
                                      Manager.
                                    </AlertDescription>
                                  </Alert>
                                )}

                                {requiresPaymentProofVendorChangeConfirmation && (
                                  <Alert
                                    status="warning"
                                    variant="left-accent"
                                    borderRadius="md"
                                  >
                                    <AlertIcon />
                                    <Box>
                                      <AlertTitle fontSize="sm">
                                        Verifikasi bukti pembayaran diperlukan
                                      </AlertTitle>
                                      <AlertDescription fontSize="sm">
                                        {hasPreliminaryEditPaymentProof
                                          ? "Ada bukti pembayaran sementara yang belum tertaut ke pembayaran."
                                          : "Ada bukti pembayaran yang sudah tersimpan."}{" "}
                                        Pastikan bukti tersebut masih sesuai
                                        dengan vendor baru sebelum menyimpan.
                                      </AlertDescription>
                                      <Checkbox
                                        mt={2}
                                        isChecked={
                                          confirmProvisionalPaymentProof
                                        }
                                        onChange={(event) =>
                                          setConfirmProvisionalPaymentProof(
                                            event.target.checked,
                                          )
                                        }
                                      >
                                        <Text fontSize="sm">
                                          Saya sudah memverifikasi bukti
                                          pembayaran untuk perubahan vendor ini.
                                        </Text>
                                      </Checkbox>
                                    </Box>
                                  </Alert>
                                )}

                                {revisionScopeAllows("PROJECT") && (
                                  <FormControl>
                                    <FormLabel
                                      fontSize="sm"
                                      fontWeight="medium"
                                    >
                                      Proyek
                                    </FormLabel>
                                    {isLinkedPurchaseRequest ? (
                                      <Box
                                        p={3}
                                        borderWidth="1px"
                                        borderColor={inputBorderColor}
                                        borderRadius="md"
                                        bg={inputBg}
                                      >
                                        <Text fontSize="sm" fontWeight="medium">
                                          {selectedPurchase?.purchase_request
                                            ?.project
                                            ? `${selectedPurchase.purchase_request.project.name} (${selectedPurchase.purchase_request.project.code})`
                                            : "Tidak ada proyek pada Purchase Request"}
                                        </Text>
                                        <Text
                                          mt={1}
                                          fontSize="xs"
                                          color={textSecondary}
                                        >
                                          Purchase ini terhubung ke PR. Proyek
                                          diwariskan dari PR dan tidak dapat
                                          diubah dari revisi purchase.
                                        </Text>
                                      </Box>
                                    ) : loadingProjects ? (
                                      <Spinner size="sm" />
                                    ) : (
                                      <Select
                                        placeholder="Tanpa proyek"
                                        value={formData.project_id}
                                        onChange={(event) =>
                                          setFormData((previous) => ({
                                            ...previous,
                                            project_id: event.target.value,
                                          }))
                                        }
                                        size="sm"
                                        bg={inputBg}
                                        color={inputTextColor}
                                        borderColor={inputBorderColor}
                                        _hover={{
                                          borderColor: inputHoverBorder,
                                        }}
                                        _focusVisible={fieldFocusStyles}
                                      >
                                        {scopedStandaloneProjectOptions.map(
                                          (project) => {
                                            const isCurrentInactiveProject =
                                              project.id?.toString() ===
                                                formData.project_id &&
                                              (project.status || "")
                                                .toString()
                                                .toUpperCase() !== "ACTIVE";

                                            return (
                                              <option
                                                key={project.id}
                                                value={project.id}
                                              >
                                                {project.name} ({project.code})
                                                {isCurrentInactiveProject
                                                  ? " — status nonaktif (proyek saat ini)"
                                                  : ""}
                                              </option>
                                            );
                                          },
                                        )}
                                      </Select>
                                    )}
                                    {!isLinkedPurchaseRequest && (
                                      <FormHelperText fontSize="xs">
                                        Kosongkan untuk melepas proyek dari
                                        purchase standalone ini.
                                      </FormHelperText>
                                    )}
                                  </FormControl>
                                )}
                              </VStack>
                            </CardBody>
                          </Card>
                        )}

                      {isScopedPrePostingRevisionEdit &&
                        revisionScopeAllows("ITEMS_AND_AMOUNT") && (
                          <Card>
                            <CardHeader pb={3}>
                              <Flex justify="space-between" align="center">
                                <Text
                                  fontSize="md"
                                  fontWeight="semibold"
                                  color={textPrimary}
                                >
                                  Item dan Nominal
                                </Text>
                                <Badge colorScheme="blue">
                                  Revisi disetujui
                                </Badge>
                              </Flex>
                            </CardHeader>
                            <CardBody pt={0}>
                              <VStack spacing={4} align="stretch">
                                <Alert
                                  status="info"
                                  variant="left-accent"
                                  borderRadius="md"
                                >
                                  <AlertIcon />
                                  <AlertDescription fontSize="sm">
                                    Jenis item serta produk/deskripsi dikunci
                                    untuk menjaga keterlacakan purchase. Anda
                                    dapat menyesuaikan qty, harga satuan,
                                    diskon baris, dan diskon purchase.
                                  </AlertDescription>
                                </Alert>
                                <FormControl>
                                  <FormLabel fontSize="sm">
                                    Diskon Purchase (%)
                                  </FormLabel>
                                  <NumberInput
                                    value={formData.discount}
                                    onChange={(value) =>
                                      setFormData((previous) => ({
                                        ...previous,
                                        discount: value,
                                      }))
                                    }
                                    size="sm"
                                    min={0}
                                    max={100}
                                    step={0.1}
                                  >
                                    <NumberInputField />
                                    <NumberInputStepper>
                                      <NumberIncrementStepper />
                                      <NumberDecrementStepper />
                                    </NumberInputStepper>
                                  </NumberInput>
                                </FormControl>
                                <TableContainer>
                                  <Table size="sm">
                                    <Thead bg={tableHeaderBg}>
                                      <Tr>
                                        <Th>Item</Th>
                                        <Th isNumeric>{localText("Jumlah","Qty")}</Th>
                                        <Th isNumeric>Harga Satuan</Th>
                                        <Th isNumeric>Diskon</Th>
                                        <Th isNumeric>Total Baris</Th>
                                      </Tr>
                                    </Thead>
                                    <Tbody>
                                      {formData.items.map((item, index) => {
                                        const product = products.find(
                                          (candidate) =>
                                            candidate.id?.toString() ===
                                            item.product_id,
                                        );
                                        const itemLabel =
                                          item.item_type === "INVENTORY"
                                            ? product?.name ||
                                              (item.product_id
                                                ? `Produk #${item.product_id}`
                                                : "Produk tidak ditemukan")
                                            : item.description ||
                                              "Item tanpa deskripsi";
                                        const quantity =
                                          parseFloat(item.quantity) || 0;
                                        const unitPrice =
                                          parseFloat(item.unit_price) || 0;
                                        const lineDiscount =
                                          parseFloat(item.discount) || 0;
                                        const lineTotal = Math.max(
                                          quantity * unitPrice - lineDiscount,
                                          0,
                                        );

                                        return (
                                          <Tr key={`${item.product_id}-${index}`}>
                                            <Td>
                                              <Text fontSize="sm">
                                                {itemLabel}
                                              </Text>
                                              <Text
                                                fontSize="xs"
                                                color={textSecondary}
                                              >
                                                {item.item_type || "INVENTORY"}
                                              </Text>
                                            </Td>
                                            <Td isNumeric minW="112px">
                                              <NumberInput
                                                value={item.quantity}
                                                onChange={(value) => {
                                                  const items = [
                                                    ...formData.items,
                                                  ];
                                                  items[index] = {
                                                    ...items[index],
                                                    quantity: value,
                                                  };
                                                  setFormData((previous) => ({
                                                    ...previous,
                                                    items,
                                                  }));
                                                }}
                                                min={1}
                                                precision={0}
                                                size="sm"
                                              >
                                                <NumberInputField textAlign="right" />
                                              </NumberInput>
                                            </Td>
                                            <Td isNumeric minW="160px">
                                              <CurrencyInput
                                                value={unitPrice}
                                                onChange={(value) => {
                                                  const items = [
                                                    ...formData.items,
                                                  ];
                                                  items[index] = {
                                                    ...items[index],
                                                    unit_price:
                                                      value.toString(),
                                                  };
                                                  setFormData((previous) => ({
                                                    ...previous,
                                                    items,
                                                  }));
                                                }}
                                                min={0}
                                                size="sm"
                                              />
                                            </Td>
                                            <Td isNumeric minW="140px">
                                              <CurrencyInput
                                                value={lineDiscount}
                                                onChange={(value) => {
                                                  const items = [
                                                    ...formData.items,
                                                  ];
                                                  items[index] = {
                                                    ...items[index],
                                                    discount:
                                                      value.toString(),
                                                  };
                                                  setFormData((previous) => ({
                                                    ...previous,
                                                    items,
                                                  }));
                                                }}
                                                min={0}
                                                size="sm"
                                              />
                                            </Td>
                                            <Td isNumeric>
                                              <Text fontSize="sm" fontWeight="medium">
                                                {formatCurrency(lineTotal)}
                                              </Text>
                                            </Td>
                                          </Tr>
                                        );
                                      })}
                                    </Tbody>
                                  </Table>
                                </TableContainer>
                              </VStack>
                            </CardBody>
                          </Card>
                        )}

                      {isScopedPrePostingRevisionEdit &&
                        revisionScopeAllows("OTHER") && (
                          <Card>
                            <CardHeader pb={3}>
                              <Text
                                fontSize="md"
                                fontWeight="semibold"
                                color={textPrimary}
                              >
                                Catatan Purchase
                              </Text>
                            </CardHeader>
                            <CardBody pt={0}>
                              <FormControl>
                                <FormLabel fontSize="sm">
                                  Catatan
                                </FormLabel>
                                <Textarea
                                  value={formData.notes}
                                  onChange={(event) =>
                                    setFormData((previous) => ({
                                      ...previous,
                                      notes: event.target.value,
                                    }))
                                  }
                                  placeholder="Tambahkan atau perbarui catatan purchase"
                                  size="sm"
                                  bg={inputBg}
                                  color={inputTextColor}
                                  borderColor={inputBorderColor}
                                  _hover={{ borderColor: inputHoverBorder }}
                                  _focusVisible={fieldFocusStyles}
                                />
                              </FormControl>
                            </CardBody>
                          </Card>
                        )}

                      {/* Tax Configuration Section */}
                      {revisionScopeAllows("TAX_AND_COST") && (
                        <Card>
                        <CardHeader pb={3}>
                          <Text
                            fontSize="md"
                            fontWeight="semibold"
                            color={textPrimary}
                          >
                            {localText("💰 Pengaturan pajak","💰 Tax Configuration")}
                          </Text>
                        </CardHeader>
                        <CardBody pt={0}>
                          <VStack spacing={4} align="stretch">
                            {/* Tax Additions (Penambahan) */}
                            <Box>
                              <Text
                                fontSize="sm"
                                fontWeight="medium"
                                color={statColors.green}
                                mb={3}
                              >
                                {localText("➕ Penambahan pajak","➕ Tax additions")}
                              </Text>
                              <FormControl mb={4}>
                                <FormLabel fontSize="sm">
                                  {localText("Perlakuan PPN","VAT treatment")}
                                </FormLabel>
                                <Select
                                  value={formData.vat_treatment}
                                  onChange={(event) => {
                                    const vatTreatment = event.target
                                      .value as PurchaseVATTreatment;
                                    if (
                                      vatTreatment !==
                                      "COMPONENT_DPP_NILAI_LAIN"
                                    ) {
                                      setTaxInvoiceFiles([]);
                                    }
                                    setFormData((previous) => ({
                                      ...previous,
                                      vat_treatment: vatTreatment,
                                      ppn_rate:
                                        vatTreatment === "NONE"
                                          ? "0"
                                          : vatTreatment === "STANDARD" &&
                                              previous.vat_treatment === "NONE"
                                            ? defaultTaxRate.toString()
                                            : previous.ppn_rate ||
                                              defaultTaxRate.toString(),
                                      tax_allocations:
                                        vatTreatment ===
                                        "COMPONENT_DPP_NILAI_LAIN"
                                          ? previous.tax_allocations
                                          : [],
                                    }));
                                  }}
                                  size="sm"
                                >
                                  <option value="STANDARD">
                                    {localText("PPN standar dari seluruh subtotal","Standard VAT on the full subtotal")}
                                  </option>
                                  <option value="NONE">{localText("Tanpa PPN","No VAT")}</option>
                                  <option value="COMPONENT_DPP_NILAI_LAIN">
                                    {localText("PPN berdasarkan komponen / DPP Nilai Lain","VAT by component or alternative tax base")}
                                  </option>
                                </Select>
                              </FormControl>
                              <SimpleGrid
                                columns={{ base: 1, md: 3 }}
                                spacing={4}
                              >
                                <FormControl>
                                  <FormLabel fontSize="sm">
                                    {localText("Tarif PPN (%)","VAT rate (%)")}
                                  </FormLabel>
                                  <NumberInput
                                    value={formData.ppn_rate}
                                    isDisabled={
                                      formData.vat_treatment !== "STANDARD"
                                    }
                                    onChange={handlePpnRateChange}
                                    size="sm"
                                    min={0}
                                    max={100}
                                    step={0.1}
                                  >
                                    <NumberInputField placeholder="11" />
                                    <NumberInputStepper>
                                      <NumberIncrementStepper />
                                      <NumberDecrementStepper />
                                    </NumberInputStepper>
                                  </NumberInput>
                                  <FormHelperText fontSize="xs">
                                    {localText("Pajak Pertambahan Nilai","Value added tax")}
                                  </FormHelperText>
                                </FormControl>

                                <FormControl>
                                  <FormLabel fontSize="sm">
                                    {localText("Tambahan pajak lain (%)","Other Tax Additions (%)")}
                                  </FormLabel>
                                  <NumberInput
                                    value={formData.other_tax_additions}
                                    onChange={(value) =>
                                      setFormData({
                                        ...formData,
                                        other_tax_additions: value,
                                      })
                                    }
                                    size="sm"
                                    min={0}
                                    max={100}
                                    step={0.1}
                                  >
                                    <NumberInputField placeholder="0" />
                                    <NumberInputStepper>
                                      <NumberIncrementStepper />
                                      <NumberDecrementStepper />
                                    </NumberInputStepper>
                                  </NumberInput>
                                  <FormHelperText fontSize="xs">
                                    {localText("Pajak tambahan lainnya (opsional)","Additional taxes (optional)")}
                                  </FormHelperText>
                                </FormControl>

                                <FormControl>
                                  <FormLabel fontSize="sm">
                                    {localText("Biaya pengiriman","Freight")}
                                  </FormLabel>
                                  <CurrencyInput
                                    value={
                                      parseFloat(formData.freight_cost) || 0
                                    }
                                    onChange={(value) =>
                                      setFormData({
                                        ...formData,
                                        freight_cost: value.toString(),
                                      })
                                    }
                                    placeholder="0"
                                    size="sm"
                                    min={0}
                                  />
                                  <FormHelperText fontSize="xs">
                                    {localText("Dimasukkan ke nilai persediaan atau HPP.","Included in inventory valuation or cost of goods sold.")}
                                  </FormHelperText>
                                </FormControl>

                                <FormControl>
                                  <FormLabel fontSize="sm">
                                    {localText("Biaya lain-lain","Other costs")}
                                  </FormLabel>
                                  <CurrencyInput
                                    value={
                                      parseFloat(formData.other_cost_amount) ||
                                      0
                                    }
                                    onChange={(value) =>
                                      setFormData({
                                        ...formData,
                                        other_cost_amount: value.toString(),
                                      })
                                    }
                                    placeholder="0"
                                    size="sm"
                                    min={0}
                                  />
                                  <FormHelperText fontSize="xs">
                                    {localText("Misalnya meterai dan biaya bank. Masukkan ongkir secara terpisah.","For example, stamp duty and bank fees. Enter freight separately.")}
                                  </FormHelperText>
                                </FormControl>

                                <FormControl>
                                  <FormLabel fontSize="sm">
                                    {localText("Keterangan biaya lain-lain","Other cost description")}
                                  </FormLabel>
                                  <Input
                                    value={formData.other_cost_description}
                                    onChange={(e) =>
                                      setFormData({
                                        ...formData,
                                        other_cost_description: e.target.value,
                                      })
                                    }
                                    placeholder={localText("Misalnya biaya meterai","For example, stamp duty")}
                                    size="sm"
                                  />
                                </FormControl>

                                {canSelectAccountFromCOA && (
                                  <FormControl>
                                    <FormLabel fontSize="sm">
                                      {localText("Akun biaya lain-lain","Other cost account")}
                                    </FormLabel>
                                    <Select
                                      value={formData.other_cost_account_id}
                                      onChange={(e) =>
                                        setFormData({
                                          ...formData,
                                          other_cost_account_id: e.target.value,
                                        })
                                      }
                                      size="sm"
                                      placeholder="Default 6106"
                                      disabled={loadingExpenseAccounts}
                                    >
                                      {otherCostExpenseAccounts.map(
                                        (account) => (
                                          <option
                                            key={account.id}
                                            value={account.id?.toString()}
                                          >
                                            {account.code} - {account.name}
                                          </option>
                                        ),
                                      )}
                                    </Select>
                                    <FormHelperText fontSize="xs">
                                      Kosongkan untuk memakai default 6106.
                                    </FormHelperText>
                                  </FormControl>
                                )}
                              </SimpleGrid>
                              {renderComponentVATConfiguration()}
                            </Box>

                            <Divider />

                            {/* Tax Deductions (Pemotongan) */}
                            <Box>
                              <Text
                                fontSize="sm"
                                fontWeight="medium"
                                color={statColors.red}
                                mb={3}
                              >
                                {localText("➖ Pemotongan pajak","➖ Tax deductions")}
                              </Text>
                              <SimpleGrid columns={3} spacing={4}>
                                <FormControl>
                                  <FormLabel fontSize="sm">
                                    {localText("Tarif PPh 21 (%)","PPh 21 rate (%)")}
                                  </FormLabel>
                                  <NumberInput
                                    value={formData.pph21_rate}
                                    onChange={(value) =>
                                      setFormData({
                                        ...formData,
                                        pph21_rate: value,
                                      })
                                    }
                                    size="sm"
                                    min={0}
                                    max={100}
                                    step={0.1}
                                  >
                                    <NumberInputField placeholder="0" />
                                    <NumberInputStepper>
                                      <NumberIncrementStepper />
                                      <NumberDecrementStepper />
                                    </NumberInputStepper>
                                  </NumberInput>
                                  <FormHelperText fontSize="xs">
                                    Pajak Penghasilan Pasal 21
                                  </FormHelperText>
                                </FormControl>

                                <FormControl>
                                  <FormLabel fontSize="sm">
                                    {localText("Tarif PPh 23 (%)","PPh 23 rate (%)")}
                                  </FormLabel>
                                  <NumberInput
                                    value={formData.pph23_rate}
                                    onChange={(value) =>
                                      setFormData({
                                        ...formData,
                                        pph23_rate: value,
                                      })
                                    }
                                    size="sm"
                                    min={0}
                                    max={100}
                                    step={0.1}
                                  >
                                    <NumberInputField placeholder="0" />
                                    <NumberInputStepper>
                                      <NumberIncrementStepper />
                                      <NumberDecrementStepper />
                                    </NumberInputStepper>
                                  </NumberInput>
                                  <FormHelperText fontSize="xs">
                                    Pajak Penghasilan Pasal 23
                                  </FormHelperText>
                                </FormControl>

                                <FormControl>
                                  <FormLabel fontSize="sm">
                                    {localText("Potongan pajak lain (%)","Other Tax Deductions (%)")}
                                  </FormLabel>
                                  <NumberInput
                                    value={formData.other_tax_deductions}
                                    onChange={(value) =>
                                      setFormData({
                                        ...formData,
                                        other_tax_deductions: value,
                                      })
                                    }
                                    size="sm"
                                    min={0}
                                    max={100}
                                    step={0.1}
                                  >
                                    <NumberInputField placeholder="0" />
                                    <NumberInputStepper>
                                      <NumberIncrementStepper />
                                      <NumberDecrementStepper />
                                    </NumberInputStepper>
                                  </NumberInput>
                                  <FormHelperText fontSize="xs">
                                    {localText("Potongan pajak lainnya (opsional)","Other tax deductions (optional)")}
                                  </FormHelperText>
                                </FormControl>
                              </SimpleGrid>
                            </Box>

                            {/* Tax Summary Calculation */}
                            {formData.items.length > 0 && (
                              <Box
                                mt={4}
                                p={4}
                                bg={notesBoxBg}
                                borderRadius="md"
                                border="1px solid"
                                borderColor={borderColor}
                              >
                                <VStack spacing={2} align="stretch">
                                  <Text
                                    fontSize="sm"
                                    fontWeight="semibold"
                                    color={textPrimary}
                                  >
                                    {localText("Ringkasan pajak","Tax Summary:")}
                                  </Text>
                                  {(() => {
                                    const subtotal = formData.items.reduce(
                                      (total, item) => {
                                        const qty = parseFloat(
                                          item.quantity || "0",
                                        );
                                        const price = parseFloat(
                                          item.unit_price || "0",
                                        );
                                        const discount = parseFloat(
                                          item.discount || "0",
                                        );
                                        const itemSubtotal =
                                          (isNaN(qty) ? 0 : qty) *
                                          (isNaN(price) ? 0 : price);
                                        const lineTotal =
                                          itemSubtotal -
                                          (isNaN(discount) ? 0 : discount);
                                        return total + lineTotal;
                                      },
                                      0,
                                    );

                                    const discount =
                                      parsePurchaseRateInput(
                                        formData.discount,
                                      ) / 100;
                                    const discountedSubtotal =
                                      subtotal * (1 - discount);

                                    const ppnAmount =
                                      calculatePurchaseFormPPNAmount(
                                        formData,
                                        discountedSubtotal,
                                      );
                                    const otherAdditions =
                                      (discountedSubtotal *
                                        (parseFloat(
                                          formData.other_tax_additions,
                                        ) || 0)) /
                                      100;
                                    const totalAdditions =
                                      ppnAmount + otherAdditions;
                                    const freightCost =
                                      parseFloat(formData.freight_cost) || 0;
                                    const otherCostAmount =
                                      parseFloat(formData.other_cost_amount) ||
                                      0;

                                    const pph21Amount =
                                      (discountedSubtotal *
                                        parsePurchaseRateInput(
                                          formData.pph21_rate,
                                        )) /
                                      100;
                                    const pph23Amount =
                                      (discountedSubtotal *
                                        parsePurchaseRateInput(
                                          formData.pph23_rate,
                                        )) /
                                      100;
                                    const otherDeductions =
                                      (discountedSubtotal *
                                        (parseFloat(
                                          formData.other_tax_deductions,
                                        ) || 0)) /
                                      100;
                                    const totalDeductions =
                                      pph21Amount +
                                      pph23Amount +
                                      otherDeductions;

                                    const grossBeforePPh =
                                      discountedSubtotal +
                                      freightCost +
                                      otherCostAmount +
                                      totalAdditions;
                                    const finalTotal =
                                      grossBeforePPh - totalDeductions;

                                    return (
                                      <SimpleGrid
                                        columns={2}
                                        spacing={4}
                                        fontSize="xs"
                                      >
                                        <VStack align="start" spacing={1}>
                                          <Text color={textSecondary}>
                                            Subtotal: {formatCurrency(subtotal)}
                                          </Text>
                                          <Text color={textSecondary}>
                                            {localText("Diskon","Discount")} ({formData.discount}%): -
                                            {formatCurrency(
                                              subtotal * discount,
                                            )}
                                          </Text>
                                          <Text color={textSecondary}>
                                            {localText("Setelah diskon","After discount")}:{" "}
                                            {formatCurrency(discountedSubtotal)}
                                          </Text>
                                          <Text
                                            color={statColors.blue}
                                            fontWeight="semibold"
                                          >
                                            {localText("Nilai barang sebelum PPh","Items before withholding")}:{" "}
                                            {formatCurrency(discountedSubtotal)}
                                          </Text>
                                        </VStack>

                                        <VStack align="start" spacing={1}>
                                          <Text color={statColors.green}>
                                            {formData.vat_treatment ===
                                            "COMPONENT_DPP_NILAI_LAIN"
                                              ? "+ PPN berdasarkan komponen: "
                                              : `+ ${localText("PPN", "VAT")} (${formData.ppn_rate}%): `}
                                            {formatCurrency(ppnAmount)}
                                          </Text>
                                          {parseFloat(
                                            formData.other_tax_additions,
                                          ) > 0 && (
                                            <Text color={statColors.green}>
                                              + Other Additions (
                                              {formData.other_tax_additions}%):{" "}
                                              {formatCurrency(otherAdditions)}
                                            </Text>
                                          )}
                                          {freightCost > 0 && (
                                            <Text color={statColors.green}>
                                              + Freight / Pengiriman:{" "}
                                              {formatCurrency(freightCost)}
                                            </Text>
                                          )}
                                          {otherCostAmount > 0 && (
                                            <Text color={statColors.green}>
                                              + Biaya Lain-lain:{" "}
                                              {formatCurrency(otherCostAmount)}
                                            </Text>
                                          )}
                                          {parsePurchaseRateInput(
                                            formData.pph21_rate,
                                          ) >
                                            0 && (
                                            <Text color={statColors.red}>
                                              - PPh 21 ({formData.pph21_rate}%):{" "}
                                              {formatCurrency(pph21Amount)}
                                            </Text>
                                          )}
                                          {parsePurchaseRateInput(
                                            formData.pph23_rate,
                                          ) >
                                            0 && (
                                            <Text color={statColors.red}>
                                              - PPh 23 ({formData.pph23_rate}%):{" "}
                                              {formatCurrency(pph23Amount)}
                                            </Text>
                                          )}
                                          {parseFloat(
                                            formData.other_tax_deductions,
                                          ) > 0 && (
                                            <Text color={statColors.red}>
                                              - Other Deductions (
                                              {formData.other_tax_deductions}%):{" "}
                                              {formatCurrency(otherDeductions)}
                                            </Text>
                                          )}
                                          <Text color={textSecondary}>
                                            {localText("Tagihan sebelum PPh","Invoice before withholding")}:{" "}
                                            {formatCurrency(grossBeforePPh)}
                                          </Text>
                                          <Text color={statColors.red}>
                                            {localText("Potongan PPh","Income tax withheld")}: -
                                            {formatCurrency(totalDeductions)}
                                          </Text>
                                          <Text
                                            fontWeight="bold"
                                            color={statColors.blue}
                                            borderTop="1px solid"
                                            borderColor={borderColor}
                                            pt={1}
                                          >
                                            {localText("Pembayaran bersih ke pemasok","Net supplier payment")}:{" "}
                                            {formatCurrency(finalTotal)}
                                          </Text>
                                        </VStack>
                                      </SimpleGrid>
                                    );
                                  })()}
                                </VStack>
                              </Box>
                            )}
                          </VStack>
                        </CardBody>
                        </Card>
                      )}

                      {/* Payment Method Section */}
                      {revisionScopeAllows("PAYMENT_CONFIGURATION") && (
                        <Card>
                        <CardHeader pb={3}>
                          <Text
                            fontSize="md"
                            fontWeight="semibold"
                            color={textPrimary}
                          >
                            {localText("💳 Metode pembayaran","💳 Payment Method")}
                          </Text>
                        </CardHeader>
                        <CardBody pt={0}>
                          <SimpleGrid columns={2} spacing={4}>
                            <FormControl isRequired>
                              <FormLabel fontSize="sm" fontWeight="medium">
                                {localText("Metode pembayaran","Payment Method")}
                              </FormLabel>
                              <Select
                                value={formData.payment_method}
                                onChange={(e) => {
                                  setFormData(
                                    normalizePurchasePaymentFields(
                                      formData,
                                      e.target.value,
                                    ),
                                  );
                                }}
                                size="sm"
                              >
                                <option value="CREDIT">{localText("Kredit","Credit")}</option>
                                <option value="CASH">{localText("Tunai","Cash")}</option>
                                <option value="BANK_TRANSFER">
                                  {localText("Transfer bank","Bank Transfer")}
                                </option>
                                <option value="CHECK">{localText("Cek","Check")}</option>
                              </Select>
                              <FormHelperText fontSize="xs">
                                {formData.payment_method === "CREDIT" &&
                                  localText("Pembelian kredit dibayar sesuai jatuh tempo","Purchase on credit - payment due later")}
                                {formData.payment_method === "CASH" &&
                                  localText("Pembayaran tunai langsung","Direct cash payment")}
                                {formData.payment_method === "BANK_TRANSFER" &&
                                  localText("Transfer antarbank","Electronic bank transfer")}
                                {formData.payment_method === "CHECK" &&
                                  localText("Pembayaran dengan cek","Payment by check")}
                              </FormHelperText>
                            </FormControl>

                            {/* Cash/Bank Account dropdown for Bank Transfer, Cash, Check */}
                            {formData.payment_method !== "CREDIT" && (
                              <FormControl isRequired>
                                <FormLabel fontSize="sm" fontWeight="medium">
                                  {formData.payment_method === "CASH"
                                    ? localText("Akun kas","Cash Account")
                                    : localText("Rekening bank","Bank Account")}
                                </FormLabel>
                                <Select
                                  value={formData.bank_account_id}
                                  onChange={(e) =>
                                    setFormData({
                                      ...formData,
                                      bank_account_id: e.target.value,
                                    })
                                  }
                                  size="sm"
                                  disabled={loadingBankAccounts}
                                  placeholder={
                                    loadingBankAccounts
                                      ? localText("Memuat akun...","Loading accounts...")
                                      : formData.payment_method === "CASH"
                                        ? localText("Pilih akun kas","Select cash account")
                                        : localText("Pilih rekening bank","Select bank account")
                                  }
                                >
                                  {bankAccounts
                                    .filter((account) => {
                                      // Filter berdasarkan payment method
                                      if (formData.payment_method === "CASH") {
                                        return account.type === "CASH";
                                      } else {
                                        return account.type === "BANK";
                                      }
                                    })
                                    .map((account) => (
                                      <option
                                        key={account.id}
                                        value={account.id.toString()}
                                      >
                                        {account.name} ({account.code}) -{" "}
                                        {account.currency}{" "}
                                        {account.balance?.toLocaleString() ||
                                          "0"}
                                      </option>
                                    ))}
                                </Select>
                                <FormHelperText fontSize="xs">
                                  Required: Select{" "}
                                  {formData.payment_method === "CASH"
                                    ? "cash"
                                    : "bank"}{" "}
                                  account for payment processing
                                </FormHelperText>
                              </FormControl>
                            )}

                            {/* Credit Account dropdown for Credit payment */}
                            {formData.payment_method === "CREDIT" && (
                              <FormControl isRequired={canSelectAccountFromCOA}>
                                <FormLabel fontSize="sm" fontWeight="medium">
                                  {localText("Akun utang","Liability Account")}
                                </FormLabel>
                                {canSelectAccountFromCOA ? (
                                  <Select
                                    value={formData.credit_account_id}
                                    onChange={(e) =>
                                      setFormData({
                                        ...formData,
                                        credit_account_id: e.target.value,
                                      })
                                    }
                                    size="sm"
                                    disabled={loadingCreditAccounts}
                                    placeholder={
                                      loadingCreditAccounts
                                        ? localText("Memuat akun...","Loading accounts...")
                                        : localText("Pilih akun utang","Select liability account")
                                    }
                                  >
                                    {creditAccounts.map((account) => (
                                      <option
                                        key={account.id}
                                        value={account.id?.toString()}
                                      >
                                        {account.code} - {account.name}
                                      </option>
                                    ))}
                                  </Select>
                                ) : (
                                  <Box
                                    p={3}
                                    borderWidth="1px"
                                    borderColor={inputBorderColor}
                                    borderRadius="md"
                                    bg={inputBg}
                                  >
                                    <Text fontSize="xs" fontWeight="semibold">
                                      {localText("Akun utang belum dipilih","No liability account selected")}
                                    </Text>
                                    <Text fontSize="xs" color={textSecondary}>
                                      {localText("Staf akuntansi akan memilih akun setelah manajer keuangan memberikan persetujuan.","Accounting will assign the account after finance manager approval.")}
                                    </Text>
                                  </Box>
                                )}
                                <FormHelperText fontSize="xs">
                                  {canSelectAccountFromCOA
                                    ? localText("Pilih akun utang untuk mencatat pembelian kredit","Required: Select liability account for tracking credit purchases")
                                    : localText("Akun harus terisi sebelum persetujuan akhir.","An account is required before final approval.")}
                                </FormHelperText>
                              </FormControl>
                            )}
                          </SimpleGrid>

                          {renderCreditPaymentTerms()}

                          {/* Payment Reference (for non-credit and non-cash payments) */}
                          {formData.payment_method !== "CREDIT" &&
                            formData.payment_method !== "CASH" && (
                              <FormControl mt={4}>
                                <FormLabel fontSize="sm" fontWeight="medium">
                                  {localText("Referensi pembayaran","Payment Reference")}
                                </FormLabel>
                                <Input
                                  value={formData.payment_reference}
                                  onChange={(e) =>
                                    setFormData({
                                      ...formData,
                                      payment_reference: e.target.value,
                                    })
                                  }
                                  placeholder={
                                    formData.payment_method === "CHECK"
                                      ? localText("Nomor cek","Check number")
                                      : formData.payment_method ===
                                          "BANK_TRANSFER"
                                        ? localText("ID transaksi atau nomor referensi","Transaction ID or reference number")
                                        : localText("Nomor referensi pembayaran","Payment reference number")
                                  }
                                  size="sm"
                                />
                                <FormHelperText fontSize="xs">
                                  {localText("Referensi opsional untuk melacak pembayaran ini","Optional reference for tracking this payment")}
                                </FormHelperText>
                              </FormControl>
                            )}
                          {renderPaymentProofUpload(selectedPurchase)}
                        </CardBody>
                        </Card>
                      )}
                    </VStack>
                  </ModalBody>
                  <ModalFooter>
                    <HStack spacing={3}>
                      <Button variant="ghost" onClick={closeEditPurchase}>
                        {localText("Batal","Cancel")}
                      </Button>
                      <Button
                        colorScheme="blue"
                        onClick={handleSave}
                        isDisabled={
                          isScopedPrePostingRevisionEdit &&
                          !hasEditableScopedPrePostingRevisionScope
                        }
                      >
                        {isScopedPrePostingRevisionEdit &&
                        !hasEditableScopedPrePostingRevisionScope
                          ? "Tidak ada perubahan yang dapat disimpan"
                          : "Update Purchase"}
                      </Button>
                    </HStack>
                  </ModalFooter>
                </ModalContent>
              </Modal>

              {/* Create Purchase Modal */}
              <Modal isOpen={isCreateOpen} onClose={onCreateClose} size="6xl">
                <ModalOverlay />
                <ModalContent maxW="95vw" maxH="95vh" bg={modalContentBg}>
                  <ModalHeader
                    bg={modalHeaderBg}
                    borderRadius="md"
                    mx={4}
                    mt={4}
                    mb={2}
                    borderBottomWidth={1}
                    borderColor={borderColor}
                  >
                    <HStack>
                      <Box
                        w={1}
                        h={6}
                        bg={statColors.blue}
                        borderRadius="full"
                      />
                      <Text
                        fontSize="lg"
                        fontWeight="bold"
                        color={statColors.blue}
                      >
                        {localText("Buat pembelian","Create New Purchase")}
                      </Text>
                    </HStack>
                  </ModalHeader>
                  <ModalCloseButton top={6} right={6} />
                  <ModalBody overflowY="auto" px={6} pb={2}>
                    <VStack spacing={6} align="stretch">
                      {/* Basic Information Section */}
                      <Card>
                        <CardHeader pb={3}>
                          <Text
                            fontSize="md"
                            fontWeight="semibold"
                            color={textPrimary}
                          >
                            📋 Basic Information
                          </Text>
                        </CardHeader>
                        <CardBody pt={0}>
                          <SimpleGrid
                            columns={{ base: 1, md: 2, lg: 3 }}
                            spacing={4}
                          >
                            <FormControl>
                              <FormLabel fontSize="sm" fontWeight="medium">
                                {t("purchases.purchaseCode")}
                              </FormLabel>
                              <Input
                                value={t("purchases.autoGenerated")}
                                isReadOnly
                                bg={readOnlyInputBg}
                                borderColor={inputBorderColor}
                                size="sm"
                                color={helperTextColor}
                              />
                              <FormHelperText
                                fontSize="xs"
                                color={helperTextColor}
                              >
                                {t("purchases.autoGeneratedDesc")}
                              </FormHelperText>
                            </FormControl>

                            <FormControl isRequired>
                              <FormLabel fontSize="sm" fontWeight="medium">
                                {localText("Pemasok","Vendor")}
                              </FormLabel>
                              <HStack spacing={2}>
                                <Box flex={1}>
                                  <SearchableSelect
                                    options={vendors.map((vendor) => ({
                                      id: vendor.id,
                                      code: vendor.code,
                                      name: vendor.name,
                                      active: true,
                                    }))}
                                    placeholder={localText("Cari atau pilih pemasok","Search or select a supplier")}
                                    value={formData.vendor_id}
                                    onChange={(value) =>
                                      setFormData((prev) => ({
                                        ...prev,
                                        vendor_id: value ? value.toString() : "",
                                      }))
                                    }
                                    isLoading={loadingVendors}
                                    displayFormat={(vendor) =>
                                      vendor.code
                                        ? `${vendor.name} (${vendor.code})`
                                        : vendor.name
                                    }
                                    size="sm"
                                  />
                                </Box>
                                <IconButton
                                  aria-label="Add new vendor"
                                  icon={<FiPlus />}
                                  size="sm"
                                  colorScheme="green"
                                  variant="outline"
                                  onClick={onAddVendorOpen}
                                  title="Add New Vendor"
                                  _hover={{ bg: greenButtonHoverBg }}
                                />
                              </HStack>
                            </FormControl>

                            <FormControl>
                              <FormLabel fontSize="sm" fontWeight="medium">
                                {localText("Permintaan pembelian","Purchase Request")}
                              </FormLabel>
                              {loadingPRs ? (
                                <Spinner size="sm" />
                              ) : (
                                <SearchableSelect
                                  options={purchaseRequests.map(
                                    getPurchaseRequestSearchOption,
                                  )}
                                  placeholder={localText("Pilih permintaan pembelian (opsional)","Select PR (Optional)")}
                                  value={formData.purchase_request_id}
                                  onChange={(value) => {
                                    const selectedPrId = value.toString();
                                    const selectedPr = purchaseRequests.find(
                                      (pr) => pr.id.toString() === selectedPrId,
                                    );
                                    const approvedItems =
                                      getSelectablePurchaseRequestItems(
                                        selectedPr,
                                        selectedPurchase?.id ?? null,
                                      );
                                    const purchaseItemsFromPr =
                                      approvedItems.map((item) =>
                                        mapPurchaseRequestItemToFormData(
                                          item,
                                          defaultExpenseAccountId,
                                        ),
                                      );
                                    const selectedPrTitle =
                                      getPurchaseRequestTitle(selectedPr);
                                    const selectedPrVendorId =
                                      selectedPr?.vendor_id ??
                                      selectedPr?.vendor?.id ??
                                      null;

                                    setFormData((prev) => ({
                                      ...prev,
                                      purchase_request_id: selectedPrId,
                                      vendor_id:
                                        selectedPrId && selectedPrVendorId
                                          ? selectedPrVendorId.toString()
                                          : prev.vendor_id,
                                      project_id: selectedPr?.project_id
                                        ? selectedPr.project_id.toString()
                                        : prev.project_id,
                                      due_date:
                                        selectedPrId && selectedPr?.due_date
                                          ? getDateInputValue(
                                              selectedPr.due_date,
                                            )
                                          : prev.due_date,
                                      items: selectedPrId
                                        ? purchaseItemsFromPr
                                        : prev.items.filter(
                                            (item) =>
                                              !item.purchase_request_item_id,
                                          ),
                                      notes: selectedPr?.notes
                                        ? `Dari PR: ${selectedPr.pr_number}${
                                            selectedPrTitle
                                              ? ` - ${selectedPrTitle}`
                                              : ""
                                          }. ${selectedPr.notes}`
                                        : prev.notes,
                                    }));
                                  }}
                                  size="sm"
                                  isLoading={loadingPRs}
                                  displayFormat={(option) => {
                                    const purchaseRequest =
                                      purchaseRequests.find(
                                        (pr) => pr.id === option.id,
                                      );
                                    return purchaseRequest
                                      ? getPurchaseRequestOptionLabel(
                                          purchaseRequest,
                                        )
                                      : `${option.code} - ${option.name}`;
                                  }}
                                />
                              )}
                              <FormHelperText
                                fontSize="xs"
                                color={warningTextColor}
                              >
                                {selectedPurchaseRequest
                                  ? selectablePurchaseRequestItems.length > 0
                                    ? `${selectablePurchaseRequestItems.length} item approved dari PR ini otomatis dimuat ke form purchase.`
                                    : "Tidak ada item approved yang belum dipakai dari PR ini."
                                  : localText("Nilai tidak boleh melebihi batas permintaan pembelian","Warning: Amount cannot exceed PR limit")}
                              </FormHelperText>
                            </FormControl>

                            <FormControl>
                              <FormLabel fontSize="sm" fontWeight="medium">
                                {localText("Proyek","Project")}
                              </FormLabel>
                              {loadingProjects ? (
                                <Spinner size="sm" />
                              ) : (
                                <Select
                                  placeholder={localText("Pilih proyek (opsional)","Select Project (Optional)")}
                                  value={formData.project_id}
                                  onChange={(e) =>
                                    setFormData({
                                      ...formData,
                                      project_id: e.target.value,
                                    })
                                  }
                                  size="sm"
                                  bg={inputBg}
                                  color={inputTextColor}
                                  borderColor={inputBorderColor}
                                  _hover={{ borderColor: inputHoverBorder }}
                                  _focusVisible={fieldFocusStyles}
                                  _placeholder={{
                                    color: inputPlaceholderColor,
                                  }}
                                >
                                  {projects.map((proj) => (
                                    <option key={proj.id} value={proj.id}>
                                      {proj.name} ({proj.code})
                                    </option>
                                  ))}
                                </Select>
                              )}
                            </FormControl>

                            <FormControl isRequired>
                              <FormLabel fontSize="sm" fontWeight="medium">
                                {localText("Tanggal pembelian","Purchase Date")}
                              </FormLabel>
                              <Input
                                type="date"
                                size="sm"
                                value={formData.date}
                                onChange={(e) =>
                                  setFormData({
                                    ...formData,
                                    date: e.target.value,
                                  })
                                }
                                bg={inputBg}
                                color={inputTextColor}
                                borderColor={inputBorderColor}
                                _hover={{ borderColor: inputHoverBorder }}
                                _focusVisible={fieldFocusStyles}
                              />
                            </FormControl>

                            <FormControl>
                              <FormLabel fontSize="sm" fontWeight="medium">
                                {localText("Jatuh tempo","Due Date")}
                              </FormLabel>
                              <Input
                                type="date"
                                size="sm"
                                value={formData.due_date}
                                onChange={(e) =>
                                  setFormData({
                                    ...formData,
                                    due_date: e.target.value,
                                  })
                                }
                                bg={inputBg}
                                color={inputTextColor}
                                borderColor={inputBorderColor}
                                _hover={{ borderColor: inputHoverBorder }}
                                _focusVisible={fieldFocusStyles}
                              />
                            </FormControl>
                          </SimpleGrid>

                          <SimpleGrid columns={2} spacing={4} mt={4}>
                            <FormControl>
                              <FormLabel fontSize="sm" fontWeight="medium">
                                {localText("Diskon (%)","Discount (%)")}
                              </FormLabel>
                              <NumberInput
                                value={formData.discount}
                                onChange={(value) =>
                                  setFormData({ ...formData, discount: value })
                                }
                                size="sm"
                                min={0}
                                max={100}
                              >
                                <NumberInputField
                                  placeholder="0"
                                  bg={inputBg}
                                  color={inputTextColor}
                                  borderColor={inputBorderColor}
                                  _hover={{ borderColor: inputHoverBorder }}
                                  _focusVisible={fieldFocusStyles}
                                />
                                <NumberInputStepper>
                                  <NumberIncrementStepper />
                                  <NumberDecrementStepper />
                                </NumberInputStepper>
                              </NumberInput>
                              <FormHelperText
                                fontSize="xs"
                                color={helperTextColor}
                              >
                                {localText("Masukkan persentase diskon atas subtotal (0–100)","Enter the subtotal discount percentage (0–100)")}
                              </FormHelperText>
                            </FormControl>

                            <FormControl>
                              <FormLabel fontSize="sm" fontWeight="medium">
                                {localText("Catatan","Notes")}
                              </FormLabel>
                              <Textarea
                                value={formData.notes}
                                onChange={(e) =>
                                  setFormData({
                                    ...formData,
                                    notes: e.target.value,
                                  })
                                }
                                placeholder={localText("Tulis catatan atau keterangan...","Enter any notes or descriptions...")}
                                rows={3}
                                size="sm"
                                resize="vertical"
                                bg={inputBg}
                                color={inputTextColor}
                                borderColor={inputBorderColor}
                                _hover={{ borderColor: inputHoverBorder }}
                                _focusVisible={fieldFocusStyles}
                                _placeholder={{ color: inputPlaceholderColor }}
                              />
                            </FormControl>
                          </SimpleGrid>
                        </CardBody>
                      </Card>

                      {/* Purchase Items Section */}
                      <Card>
                        <CardHeader pb={3}>
                          <Flex justify="space-between" align="center">
                            <Text
                              fontSize="md"
                              fontWeight="semibold"
                              color={textPrimary}
                            >
                              {localText("🛒 Barang pembelian","🛒 Purchase Items")}
                            </Text>
                            <Button
                              size="sm"
                              leftIcon={<FiPlus />}
                              colorScheme="blue"
                              variant="outline"
                              onClick={() => {
                                setFormData({
                                  ...formData,
                                  items: [
                                    ...formData.items,
                                    createPurchaseItemFormData({
                                      expense_account_id:
                                        isServiceCompany &&
                                        expenseAccounts.length > 0
                                          ? expenseAccounts[0].id!.toString()
                                          : "",
                                    }),
                                  ],
                                });
                              }}
                            >
                              {localText("Tambah barang","Add Item")}
                            </Button>
                          </Flex>
                        </CardHeader>
                        <CardBody pt={0}>
                          <Box overflow="visible">
                            <Table size="sm" variant="simple">
                              <Thead bg={tableHeaderBg}>
                                <Tr>
                                  <Th
                                    fontSize="xs"
                                    fontWeight="semibold"
                                    color={textSecondary}
                                    w="130px"
                                  >
                                    {localText("Jenis barang","Item type")}
                                  </Th>
                                  <Th
                                    fontSize="xs"
                                    fontWeight="semibold"
                                    color={textSecondary}
                                  >
                                    {localText("Produk atau deskripsi aset","Product or asset description")}
                                  </Th>
                                  <Th
                                    fontSize="xs"
                                    fontWeight="semibold"
                                    color={textSecondary}
                                    isNumeric
                                  >
                                    {localText("Jumlah","Qty")}
                                  </Th>
                                  <Th
                                    fontSize="xs"
                                    fontWeight="semibold"
                                    color={textSecondary}
                                    isNumeric
                                  >
                                    {localText("Harga satuan (Rp)","Unit Price (IDR)")}
                                  </Th>
                                  <Th
                                    fontSize="xs"
                                    fontWeight="semibold"
                                    color={textSecondary}
                                    isNumeric
                                  >
                                    {localText("Diskon (Rp)","Discount (IDR)")}
                                  </Th>
                                  <Th
                                    fontSize="xs"
                                    fontWeight="semibold"
                                    color={textSecondary}
                                  >
                                    {isServiceCompany
                                      ? "Akun Beban *"
                                      : localText("Akun","Account")}
                                  </Th>
                                  <Th
                                    fontSize="xs"
                                    fontWeight="semibold"
                                    color={textSecondary}
                                    isNumeric
                                  >
                                    {localText("Total baris (Rp)","Line Total (IDR)")}
                                  </Th>
                                  <Th
                                    fontSize="xs"
                                    fontWeight="semibold"
                                    color={textSecondary}
                                    w="60px"
                                  >
                                    {localText("Aksi","Action")}
                                  </Th>
                                </Tr>
                              </Thead>
                              <Tbody>
                                {formData.items.length === 0 ? (
                                  <Tr>
                                    <Td colSpan={8} textAlign="center" py={8}>
                                      <VStack spacing={2}>
                                        <Text
                                          fontSize="sm"
                                          color={textSecondary}
                                        >
                                          {localText("Belum ada barang","No items added yet")}
                                        </Text>
                                        <Text
                                          fontSize="xs"
                                          color={textSecondary}
                                        >
                                          Click &quot;Add Item&quot; button to
                                          start adding purchase items
                                        </Text>
                                      </VStack>
                                    </Td>
                                  </Tr>
                                ) : (
                                  formData.items.map((item, index) => (
                                    <Tr key={index} _hover={{ bg: hoverBg }}>
                                      {/* Kolom Tipe Item - Dropdown (Select) diganti dari Radio */}
                                      <Td verticalAlign="top" pt={4}>
                                        <Select
                                          value={item.item_type || "INVENTORY"}
                                          onChange={(e) => {
                                            const val = e.target.value;
                                            const items = [...formData.items];
                                            items[index] = {
                                              ...items[index],
                                              item_type: val,
                                              is_fixed_asset: val === "ASSET",
                                              // Reset fields saat ganti tipe
                                              product_id:
                                                val !== "INVENTORY"
                                                  ? ""
                                                  : items[index].product_id,
                                              description:
                                                val === "INVENTORY"
                                                  ? ""
                                                  : items[index].description,
                                              asset_category_id:
                                                val === "ASSET"
                                                  ? items[index]
                                                      .asset_category_id
                                                  : "",
                                              amortization_month: "",
                                            };
                                            setFormData({ ...formData, items });
                                          }}
                                          size="sm"
                                          w="130px"
                                          fontSize="xs"
                                          fontWeight="medium"
                                          cursor="pointer"
                                          bg={
                                            item.item_type === "PREPAID"
                                              ? prepaidTypeBg
                                              : item.item_type === "ASSET"
                                                ? assetTypeBg
                                                : inventoryTypeBg
                                          }
                                          borderColor={
                                            item.item_type === "PREPAID"
                                              ? prepaidTypeBorder
                                              : item.item_type === "ASSET"
                                                ? assetTypeBorder
                                                : inventoryTypeBorder
                                          }
                                          color={
                                            item.item_type === "PREPAID"
                                              ? prepaidTypeText
                                              : item.item_type === "ASSET"
                                                ? assetTypeText
                                                : inventoryTypeText
                                          }
                                          _hover={{
                                            bg:
                                              item.item_type === "PREPAID"
                                                ? prepaidTypeHoverBg
                                                : item.item_type === "ASSET"
                                                  ? assetTypeHoverBg
                                                  : inventoryTypeHoverBg,
                                          }}
                                          _focusVisible={fieldFocusStyles}
                                        >
                                          <option value="INVENTORY">
                                            {localText("📦 Persediaan","📦 Inventory")}
                                          </option>
                                          <option value="ASSET">
                                            {localText("🏢 Aset tetap","🏢 Fixed asset")}
                                          </option>
                                          <option value="PREPAID">
                                            {localText("⏳ Beban dibayar di muka","⏳ Prepaid Expense")}
                                          </option>
                                          <option value="EXPENSE">
                                            {localText("Beban atau jasa lainnya","Other expenses or services")}
                                          </option>
                                        </Select>
                                      </Td>

                                      {/* Kolom Produk / Deskripsi Aset / Prepaid - Kondisional */}
                                      <Td
                                        minW="220px"
                                        verticalAlign="top"
                                        pt={3}
                                      >
                                        {item.item_type === "EXPENSE" ? (
                                          <Input
                                            placeholder="Nama beban/jasa, contoh: Jasa servis AC"
                                            value={item.description}
                                            onChange={(e) => {
                                              const items = [...formData.items];
                                              items[index] = {
                                                ...items[index],
                                                description: e.target.value,
                                              };
                                              setFormData({ ...formData, items });
                                            }}
                                            size="sm"
                                            bg={inputBg}
                                            color={inputTextColor}
                                            borderColor={inputBorderColor}
                                            _hover={{
                                              borderColor: inputHoverBorder,
                                            }}
                                            _focusVisible={fieldFocusStyles}
                                            _placeholder={{
                                              color: inputPlaceholderColor,
                                            }}
                                          />
                                        ) : item.item_type === "ASSET" ? (
                                          /* === ASSET MODE: Input Deskripsi + Kategori Aset === */
                                          <VStack spacing={2} align="stretch">
                                            <Input
                                              placeholder="Nama aset (cth: Laptop Dell, AC Daikin)"
                                              value={item.description}
                                              onChange={(e) => {
                                                const items = [
                                                  ...formData.items,
                                                ];
                                                items[index] = {
                                                  ...items[index],
                                                  description: e.target.value,
                                                };
                                                setFormData({
                                                  ...formData,
                                                  items,
                                                });
                                              }}
                                              size="sm"
                                              bg={inputBg}
                                              color={inputTextColor}
                                              borderColor={assetTypeBorder}
                                              _hover={{
                                                borderColor: inputHoverBorder,
                                              }}
                                              _focusVisible={fieldFocusStyles}
                                              _placeholder={{
                                                color: inputPlaceholderColor,
                                              }}
                                            />
                                            <Select
                                              placeholder="Pilih Kategori Aset"
                                              value={item.asset_category_id}
                                              onChange={(e) => {
                                                const items = [
                                                  ...formData.items,
                                                ];
                                                items[index] = {
                                                  ...items[index],
                                                  asset_category_id:
                                                    e.target.value,
                                                };
                                                setFormData({
                                                  ...formData,
                                                  items,
                                                });
                                              }}
                                              size="sm"
                                              bg={inputBg}
                                              color={inputTextColor}
                                              borderColor={assetTypeBorder}
                                              _hover={{
                                                borderColor: inputHoverBorder,
                                              }}
                                              _focusVisible={fieldFocusStyles}
                                              _placeholder={{
                                                color: inputPlaceholderColor,
                                              }}
                                              isDisabled={
                                                loadingAssetCategories
                                              }
                                            >
                                              {assetCategories.map((cat) => (
                                                <option
                                                  key={cat.id}
                                                  value={cat.id?.toString()}
                                                >
                                                  {cat.code} - {cat.name}
                                                </option>
                                              ))}
                                            </Select>
                                            <Badge
                                              colorScheme="orange"
                                              fontSize="2xs"
                                              px={2}
                                              py={0.5}
                                              borderRadius="md"
                                              w="fit-content"
                                            >
                                              Aset akan otomatis terdaftar
                                              dengan status PENDING
                                            </Badge>
                                          </VStack>
                                        ) : item.item_type === "PREPAID" ? (
                                          /* === PREPAID MODE: Input Deskripsi + Durasi Amortisasi === */
                                          <VStack spacing={2} align="stretch">
                                            <Input
                                              placeholder="Nama Kontrak/Sewa (cth: Sewa Ruko 1 Tahun)"
                                              value={item.description}
                                              onChange={(e) => {
                                                const items = [
                                                  ...formData.items,
                                                ];
                                                items[index] = {
                                                  ...items[index],
                                                  description: e.target.value,
                                                };
                                                setFormData({
                                                  ...formData,
                                                  items,
                                                });
                                              }}
                                              size="sm"
                                              bg={inputBg}
                                              color={inputTextColor}
                                              borderColor={prepaidTypeBorder}
                                              _hover={{
                                                borderColor: inputHoverBorder,
                                              }}
                                              _focusVisible={fieldFocusStyles}
                                              _placeholder={{
                                                color: inputPlaceholderColor,
                                              }}
                                            />
                                            <InputGroup size="sm">
                                              <NumberInput
                                                min={1}
                                                max={120}
                                                keepWithinRange={false}
                                                clampValueOnBlur={false}
                                                value={item.amortization_month}
                                                onChange={(val) => {
                                                  const items = [
                                                    ...formData.items,
                                                  ];
                                                  items[index] = {
                                                    ...items[index],
                                                    amortization_month: val,
                                                  };
                                                  setFormData({
                                                    ...formData,
                                                    items,
                                                  });
                                                }}
                                                w="full"
                                                borderColor={prepaidTypeBorder}
                                              >
                                                <NumberInputField
                                                  pl="1.5rem"
                                                  pr="3.5rem"
                                                  placeholder="1-120"
                                                  bg={inputBg}
                                                  color={inputTextColor}
                                                  borderColor={
                                                    prepaidTypeBorder
                                                  }
                                                  _hover={{
                                                    borderColor:
                                                      inputHoverBorder,
                                                  }}
                                                  _focusVisible={
                                                    fieldFocusStyles
                                                  }
                                                  _placeholder={{
                                                    color:
                                                      inputPlaceholderColor,
                                                  }}
                                                />
                                                <NumberInputStepper>
                                                  <NumberIncrementStepper />
                                                  <NumberDecrementStepper />
                                                </NumberInputStepper>
                                              </NumberInput>
                                              <InputLeftElement
                                                width="1.5rem"
                                                justifyContent="center"
                                              >
                                                <Text
                                                  fontSize="xs"
                                                  color={helperTextColor}
                                                >
                                                  ⏱️
                                                </Text>
                                              </InputLeftElement>
                                              <Box
                                                position="absolute"
                                                right="2rem"
                                                top="50%"
                                                transform="translateY(-50%)"
                                                zIndex={1}
                                                pointerEvents="none"
                                              >
                                                <Text
                                                  fontSize="xs"
                                                  color={helperTextColor}
                                                  fontWeight="medium"
                                                >
                                                  Bln
                                                </Text>
                                              </Box>
                                            </InputGroup>
                                            <Badge
                                              colorScheme="purple"
                                              fontSize="2xs"
                                              px={2}
                                              py={0.5}
                                              borderRadius="md"
                                              w="fit-content"
                                              alignSelf="flex-start"
                                            >
                                              Amortisasi berjalan otomatis
                                              setelah bayar
                                            </Badge>
                                          </VStack>
                                        ) : /* === INVENTORY MODE: Select Produk (seperti sebelumnya) === */
                                        loadingProducts ? (
                                          <Flex
                                            align="center"
                                            justify="center"
                                            h="32px"
                                          >
                                            <Spinner size="sm" />
                                          </Flex>
                                        ) : (
                                          <HStack spacing={2}>
                                            <Select
                                              placeholder={
                                                isServiceCompany
                                                  ? "Pilih Produk/Jasa"
                                                  : localText("Pilih produk","Select product")
                                              }
                                              value={item.product_id}
                                              onChange={(e) => {
                                                const items = [
                                                  ...formData.items,
                                                ];
                                                items[index] = {
                                                  ...items[index],
                                                  product_id: e.target.value,
                                                };
                                                // Auto-fill unit price from product purchase_price if available
                                                const selectedProduct =
                                                  products.find(
                                                    (p) =>
                                                      p.id?.toString() ===
                                                      e.target.value,
                                                  );
                                                if (
                                                  selectedProduct &&
                                                  selectedProduct.purchase_price
                                                ) {
                                                  items[index] = {
                                                    ...items[index],
                                                    unit_price:
                                                      selectedProduct.purchase_price.toString(),
                                                  };
                                                }
                                                setFormData({
                                                  ...formData,
                                                  items,
                                                });
                                              }}
                                              size="sm"
                                              maxW="280px"
                                              bg={inputBg}
                                              color={inputTextColor}
                                              borderColor={inputBorderColor}
                                              _hover={{
                                                borderColor: inputHoverBorder,
                                              }}
                                              _focusVisible={fieldFocusStyles}
                                              _placeholder={{
                                                color: inputPlaceholderColor,
                                              }}
                                            >
                                              {products.map((p) => (
                                                <option
                                                  key={p.id}
                                                  value={p.id?.toString()}
                                                >
                                                  {isServiceCompany
                                                    ? `${p?.code} - ${p?.name}`
                                                    : `${p?.code || p?.id} - ${p?.name || p?.code}`}
                                                </option>
                                              ))}
                                            </Select>
                                            <IconButton
                                              aria-label="Add new product"
                                              icon={<FiPlus />}
                                              size="sm"
                                              colorScheme="blue"
                                              variant="outline"
                                              onClick={onAddProductOpen}
                                              title="Add New Product"
                                              _hover={{ bg: blueButtonHoverBg }}
                                            />
                                          </HStack>
                                        )}
                                      </Td>

                                      {/* Kolom Qty */}
                                      <Td isNumeric verticalAlign="top" pt={3}>
                                        <FormControl>
                                          <NumberInput
                                            size="sm"
                                            min={1}
                                            value={item.quantity}
                                            onChange={(valueString) => {
                                              const items = [...formData.items];
                                              items[index] = {
                                                ...items[index],
                                                quantity: valueString,
                                              };
                                              setFormData({
                                                ...formData,
                                                items,
                                              });
                                            }}
                                            maxW="80px"
                                          >
                                            <NumberInputField
                                              textAlign="right"
                                              fontSize="sm"
                                              bg={inputBg}
                                              color={inputTextColor}
                                              borderColor={inputBorderColor}
                                              _hover={{
                                                borderColor: inputHoverBorder,
                                              }}
                                              _focusVisible={fieldFocusStyles}
                                              _placeholder={{
                                                color: inputPlaceholderColor,
                                              }}
                                            />
                                            <NumberInputStepper>
                                              <NumberIncrementStepper />
                                              <NumberDecrementStepper />
                                            </NumberInputStepper>
                                          </NumberInput>
                                        </FormControl>
                                      </Td>

                                      {/* Kolom Unit Price */}
                                      <Td isNumeric verticalAlign="top" pt={3}>
                                        <Box maxW="160px">
                                          <CurrencyInput
                                            value={
                                              parseFloat(item.unit_price) || 0
                                            }
                                            onChange={(value) => {
                                              const items = [...formData.items];
                                              items[index] = {
                                                ...items[index],
                                                unit_price: value.toString(),
                                              };
                                              setFormData({
                                                ...formData,
                                                items,
                                              });
                                            }}
                                            placeholder="Rp 10.000"
                                            size="sm"
                                            min={0}
                                            showLabel={false}
                                          />
                                        </Box>
                                      </Td>

                                      {/* Kolom Discount */}
                                      <Td isNumeric verticalAlign="top" pt={3}>
                                        <Box maxW="140px">
                                          <CurrencyInput
                                            value={
                                              parseFloat(item.discount) || 0
                                            }
                                            onChange={(value) => {
                                              const items = [...formData.items];
                                              items[index] = {
                                                ...items[index],
                                                discount: value.toString(),
                                              };
                                              setFormData({
                                                ...formData,
                                                items,
                                              });
                                            }}
                                            placeholder="Rp 0"
                                            size="sm"
                                            min={0}
                                            showLabel={false}
                                          />
                                        </Box>
                                      </Td>

                                      {/* Kolom Account - Hidden for ASSET type */}
                                      <Td
                                        minW="240px"
                                        verticalAlign="top"
                                        pt={3}
                                      >
                                        {item.item_type === "ASSET" &&
                                        canSelectAccountFromCOA ? (
                                          <Box maxW="240px">
                                            <SearchableSelect
                                              options={expenseAccounts
                                                .filter((acc) => {
                                                  const code = acc.code || "";
                                                  const name = (
                                                    acc.name || ""
                                                  ).toLowerCase();
                                                  return (
                                                    (code.startsWith("15") &&
                                                      code.length >= 4) ||
                                                    [
                                                      "1501",
                                                      "1502",
                                                      "1503",
                                                      "1504",
                                                      "1505",
                                                      "1509",
                                                    ].includes(code) ||
                                                    name.includes(
                                                      "fixed asset",
                                                    ) ||
                                                    name.includes(
                                                      "asset tetap",
                                                    ) ||
                                                    name.includes(
                                                      "peralatan",
                                                    ) ||
                                                    name.includes("mesin") ||
                                                    name.includes("printer") ||
                                                    name.includes("komputer") ||
                                                    name.includes(
                                                      "equipment",
                                                    ) ||
                                                    name.includes(
                                                      "furniture",
                                                    ) ||
                                                    name.includes(
                                                      "kendaraan",
                                                    ) ||
                                                    name.includes("bangunan") ||
                                                    name.includes("gedung")
                                                  );
                                                })
                                                .map((acc) => ({
                                                  id: acc.id!,
                                                  code: acc.code,
                                                  name: acc.name,
                                                  active: acc.is_active,
                                                }))}
                                              value={item.expense_account_id}
                                              onChange={(val) => {
                                                const items = [
                                                  ...formData.items,
                                                ];
                                                items[index] = {
                                                  ...items[index],
                                                  expense_account_id:
                                                    val.toString(),
                                                };
                                                setFormData({
                                                  ...formData,
                                                  items,
                                                });
                                              }}
                                              placeholder="Pilih Akun Aset Tetap..."
                                              isLoading={loadingExpenseAccounts}
                                              isDisabled={
                                                item.item_type !== "ASSET"
                                              }
                                              displayFormat={(option) =>
                                                `${option.code} - ${option.name}`
                                              }
                                            />
                                          </Box>
                                        ) : item.item_type === "PREPAID" &&
                                          canSelectAccountFromCOA ? (
                                          /* === PREPAID MODE: Show Current Asset / Prepaid accounts only === */
                                          <Box maxW="240px">
                                            <SearchableSelect
                                              options={expenseAccounts
                                                .filter((acc) => {
                                                  const code = acc.code || "";
                                                  const name = (
                                                    acc.name || ""
                                                  ).toLowerCase();
                                                  // Current Asset / Prepaid accounts (Beban Dibayar Dimuka)
                                                  // Typically codes 1104, 1105, 1106, or other current asset codes
                                                  const isPrepaidAsset =
                                                    code.startsWith("1104") ||
                                                    code.startsWith("1105") ||
                                                    code.startsWith("1106") ||
                                                    code.startsWith("1107") ||
                                                    code.startsWith("1108") ||
                                                    code.startsWith("1109") ||
                                                    name.includes("prepaid") ||
                                                    name.includes(
                                                      "dibayar dimuka",
                                                    ) ||
                                                    name.includes(
                                                      "uang muka",
                                                    ) ||
                                                    name.includes(
                                                      "bayar dimuka",
                                                    ) ||
                                                    name.includes(
                                                      "sewa dibayar",
                                                    ) ||
                                                    name.includes(
                                                      "asuransi dibayar",
                                                    );
                                                  // Also include generic current asset accounts (11xx) that are not inventory (1103) or cash (1101/1102)
                                                  const isOtherCurrentAsset =
                                                    code.startsWith("11") &&
                                                    code.length >= 4 &&
                                                    !code.startsWith("1101") &&
                                                    !code.startsWith("1102") &&
                                                    !code.startsWith("1103");
                                                  return (
                                                    isPrepaidAsset ||
                                                    isOtherCurrentAsset
                                                  );
                                                })
                                                .map((acc) => ({
                                                  id: acc.id!,
                                                  code: acc.code,
                                                  name: acc.name,
                                                  active: acc.is_active,
                                                }))}
                                              value={item.expense_account_id}
                                              onChange={(val) => {
                                                const items = [
                                                  ...formData.items,
                                                ];
                                                items[index] = {
                                                  ...items[index],
                                                  expense_account_id:
                                                    val.toString(),
                                                };
                                                setFormData({
                                                  ...formData,
                                                  items,
                                                });
                                              }}
                                              placeholder="Pilih Akun Aset Lancar (Prepaid)..."
                                              isLoading={loadingExpenseAccounts}
                                              displayFormat={(option) =>
                                                `${option.code} - ${option.name}`
                                              }
                                            />
                                          </Box>
                                        ) : canListExpenseAccounts &&
                                          canSelectAccountFromCOA ? (
                                          <Box maxW="240px">
                                            <SearchableSelect
                                              options={expenseAccounts.map(
                                                (acc) => ({
                                                  id: acc.id!,
                                                  code: acc.code,
                                                  name: acc.name,
                                                  active: acc.is_active,
                                                }),
                                              )}
                                              value={item.expense_account_id}
                                              onChange={(value) => {
                                                const items = [
                                                  ...formData.items,
                                                ];
                                                items[index] = {
                                                  ...items[index],
                                                  expense_account_id:
                                                    value.toString(),
                                                };
                                                setFormData({
                                                  ...formData,
                                                  items,
                                                });
                                              }}
                                              placeholder="Pilih akun..."
                                              isLoading={loadingExpenseAccounts}
                                              displayFormat={(option) =>
                                                `${option.code} - ${option.name}`
                                              }
                                            />
                                          </Box>
                                        ) : (
                                          <Box
                                            maxW="240px"
                                            p={3}
                                            borderWidth="1px"
                                            borderColor={inputBorderColor}
                                            borderRadius="md"
                                            bg={inputBg}
                                          >
                                            <Text
                                              fontSize="xs"
                                              fontWeight="semibold"
                                              color={inputTextColor}
                                            >
                                              {localText("Akun belum dipilih","No account selected")}
                                            </Text>
                                            <Text
                                              fontSize="xs"
                                              color={textSecondary}
                                              mt={1}
                                            >
                                              {localText("Staf akuntansi atau manajer keuangan dapat memilih akun setelah pembelian dibuat.","Accounting or the finance manager can assign the account after the purchase is created.")}
                                            </Text>
                                          </Box>
                                        )}
                                      </Td>

                                      {/* Kolom Line Total */}
                                      <Td isNumeric verticalAlign="top" pt={3}>
                                        <Text
                                          fontSize="sm"
                                          fontWeight="medium"
                                          color={statColors.green}
                                        >
                                          {(() => {
                                            const qty = parseFloat(
                                              item.quantity || "0",
                                            );
                                            const price = parseFloat(
                                              item.unit_price || "0",
                                            );
                                            const discount = parseFloat(
                                              item.discount || "0",
                                            );
                                            const subtotal =
                                              (isNaN(qty) ? 0 : qty) *
                                              (isNaN(price) ? 0 : price);
                                            const lineTotal =
                                              subtotal -
                                              (isNaN(discount) ? 0 : discount);
                                            return formatCurrency(lineTotal);
                                          })()}
                                        </Text>
                                      </Td>

                                      {/* Kolom Action */}
                                      <Td verticalAlign="top" pt={3}>
                                        <IconButton
                                          aria-label="Remove item"
                                          size="sm"
                                          colorScheme="red"
                                          variant="ghost"
                                          icon={<FiTrash2 />}
                                          onClick={() => {
                                            const items = [...formData.items];
                                            items.splice(index, 1);
                                            setFormData({ ...formData, items });
                                          }}
                                          _hover={{ bg: redButtonHoverBg }}
                                        />
                                      </Td>
                                    </Tr>
                                  ))
                                )}
                              </Tbody>
                            </Table>
                          </Box>

                          {/* Summary Row */}
                          {formData.items.length > 0 && (
                            <Box
                              mt={4}
                              p={4}
                              bg={statBgColors.blue}
                              borderRadius="md"
                              borderLeft="4px solid"
                              borderLeftColor={statColors.blue}
                            >
                              <Flex justify="space-between" align="center">
                                <Text
                                  fontSize="sm"
                                  fontWeight="medium"
                                  color={textPrimary}
                                >
                                  {localText("Jumlah baris","Total items")}: {formData.items.length}
                                </Text>
                                <Text
                                  fontSize="lg"
                                  fontWeight="bold"
                                  color={statColors.blue}
                                >
                                  Subtotal:{" "}
                                  {formatCurrency(
                                    formData.items.reduce((total, item) => {
                                      const qty = parseFloat(
                                        item.quantity || "0",
                                      );
                                      const price = parseFloat(
                                        item.unit_price || "0",
                                      );
                                      const discount = parseFloat(
                                        item.discount || "0",
                                      );
                                      const subtotal =
                                        (isNaN(qty) ? 0 : qty) *
                                        (isNaN(price) ? 0 : price);
                                      const lineTotal =
                                        subtotal -
                                        (isNaN(discount) ? 0 : discount);
                                      return total + lineTotal;
                                    }, 0),
                                  )}
                                </Text>
                              </Flex>
                            </Box>
                          )}

                          <FormControl>
                            <FormHelperText
                              mt={3}
                              fontSize="xs"
                              color={helperTextColor}
                            >
                              {localText("📌 Tambahkan minimal satu barang dan lengkapi semua kolom wajib.","📌 Add at least one item and complete the required fields.")}
                            </FormHelperText>
                          </FormControl>
                        </CardBody>
                      </Card>

                      {/* Employee Info Banner */}
                      {!isFinanceOrAdmin && (
                        <Box
                          p={4}
                          bg={employeeInfoBg}
                          borderRadius="md"
                          border="1px solid"
                          borderColor={employeeInfoBorder}
                        >
                          <Text
                            fontSize="sm"
                            color={employeeInfoText}
                            fontWeight="medium"
                          >
                            ℹ️ Konfigurasi Pajak dan Metode Pembayaran akan
                            diatur oleh Finance saat proses approval. Default:
                            PPN 11%, Metode Pembayaran Credit.
                          </Text>
                        </Box>
                      )}

                      {/* Tax Configuration Section — Finance/Admin only */}
                      {isFinanceOrAdmin && (
                        <Card>
                          <CardHeader pb={3}>
                            <Text
                              fontSize="md"
                              fontWeight="semibold"
                              color={textPrimary}
                            >
                              {localText("💰 Pengaturan pajak","💰 Tax Configuration")}
                            </Text>
                          </CardHeader>
                          <CardBody pt={0}>
                            <VStack spacing={4} align="stretch">
                              {/* Tax Additions (Penambahan) */}
                              <Box>
                                <Text
                                  fontSize="sm"
                                  fontWeight="medium"
                                  color={statColors.green}
                                  mb={3}
                              >
                                {localText("➕ Penambahan pajak","➕ Tax additions")}
                              </Text>
                              <FormControl mb={4}>
                                <FormLabel fontSize="sm">
                                  {localText("Perlakuan PPN","VAT treatment")}
                                </FormLabel>
                                <Select
                                  value={formData.vat_treatment}
                                  onChange={(event) => {
                                    const vatTreatment = event.target
                                      .value as PurchaseVATTreatment;
                                    if (
                                      vatTreatment !==
                                      "COMPONENT_DPP_NILAI_LAIN"
                                    ) {
                                      setTaxInvoiceFiles([]);
                                    }
                                    setFormData((previous) => ({
                                      ...previous,
                                      vat_treatment: vatTreatment,
                                      ppn_rate:
                                        vatTreatment === "NONE"
                                          ? "0"
                                          : vatTreatment === "STANDARD" &&
                                              previous.vat_treatment === "NONE"
                                            ? defaultTaxRate.toString()
                                            : previous.ppn_rate ||
                                              defaultTaxRate.toString(),
                                      tax_allocations:
                                        vatTreatment ===
                                        "COMPONENT_DPP_NILAI_LAIN"
                                          ? previous.tax_allocations
                                          : [],
                                    }));
                                  }}
                                  size="sm"
                                  bg={inputBg}
                                  color={inputTextColor}
                                  borderColor={inputBorderColor}
                                  _hover={{ borderColor: inputHoverBorder }}
                                  _focusVisible={fieldFocusStyles}
                                >
                                  <option value="STANDARD">
                                    {localText("PPN standar dari seluruh subtotal","Standard VAT on the full subtotal")}
                                  </option>
                                  <option value="NONE">{localText("Tanpa PPN","No VAT")}</option>
                                  <option value="COMPONENT_DPP_NILAI_LAIN">
                                    {localText("PPN berdasarkan komponen / DPP Nilai Lain","VAT by component or alternative tax base")}
                                  </option>
                                </Select>
                              </FormControl>
                              <SimpleGrid
                                  columns={{ base: 1, md: 3 }}
                                  spacing={4}
                                >
                                  <FormControl>
                                    <FormLabel fontSize="sm">
                                      {localText("Tarif PPN (%)","VAT rate (%)")}
                                    </FormLabel>
                                    <NumberInput
                                      value={formData.ppn_rate}
                                      isDisabled={
                                        formData.vat_treatment !== "STANDARD"
                                      }
                                      onChange={handlePpnRateChange}
                                      size="sm"
                                      min={0}
                                      max={100}
                                      step={0.1}
                                    >
                                      <NumberInputField
                                        placeholder="11"
                                        bg={inputBg}
                                        color={inputTextColor}
                                        borderColor={inputBorderColor}
                                        _hover={{
                                          borderColor: inputHoverBorder,
                                        }}
                                        _focusVisible={fieldFocusStyles}
                                        _placeholder={{
                                          color: inputPlaceholderColor,
                                        }}
                                      />
                                      <NumberInputStepper>
                                        <NumberIncrementStepper />
                                        <NumberDecrementStepper />
                                      </NumberInputStepper>
                                    </NumberInput>
                                    <FormHelperText
                                      fontSize="xs"
                                      color={helperTextColor}
                                    >
                                      {localText("Pajak Pertambahan Nilai","Value added tax")}
                                    </FormHelperText>
                                  </FormControl>

                                  <FormControl>
                                    <FormLabel fontSize="sm">
                                      {localText("Tambahan pajak lain (%)","Other Tax Additions (%)")}
                                    </FormLabel>
                                    <NumberInput
                                      value={formData.other_tax_additions}
                                      onChange={(value) =>
                                        setFormData({
                                          ...formData,
                                          other_tax_additions: value,
                                        })
                                      }
                                      size="sm"
                                      min={0}
                                      max={100}
                                      step={0.1}
                                    >
                                      <NumberInputField
                                        placeholder="0"
                                        bg={inputBg}
                                        color={inputTextColor}
                                        borderColor={inputBorderColor}
                                        _hover={{
                                          borderColor: inputHoverBorder,
                                        }}
                                        _focusVisible={fieldFocusStyles}
                                        _placeholder={{
                                          color: inputPlaceholderColor,
                                        }}
                                      />
                                      <NumberInputStepper>
                                        <NumberIncrementStepper />
                                        <NumberDecrementStepper />
                                      </NumberInputStepper>
                                    </NumberInput>
                                    <FormHelperText
                                      fontSize="xs"
                                      color={helperTextColor}
                                    >
                                      {localText("Pajak tambahan lainnya (opsional)","Additional taxes (optional)")}
                                    </FormHelperText>
                                  </FormControl>

                                  <FormControl>
                                    <FormLabel fontSize="sm">
                                      {localText("Biaya pengiriman","Freight")}
                                    </FormLabel>
                                    <CurrencyInput
                                      value={
                                        parseFloat(formData.freight_cost) || 0
                                      }
                                      onChange={(value) =>
                                        setFormData({
                                          ...formData,
                                          freight_cost: value.toString(),
                                        })
                                      }
                                      placeholder="0"
                                      size="sm"
                                      min={0}
                                    />
                                  <FormHelperText
                                    fontSize="xs"
                                    color={helperTextColor}
                                  >
                                    {localText("Dimasukkan ke nilai persediaan atau HPP.","Included in inventory valuation or cost of goods sold.")}
                                  </FormHelperText>
                                </FormControl>

                                  <FormControl>
                                    <FormLabel fontSize="sm">
                                      {localText("Biaya lain-lain","Other costs")}
                                    </FormLabel>
                                    <CurrencyInput
                                      value={
                                        parseFloat(
                                          formData.other_cost_amount,
                                        ) || 0
                                      }
                                      onChange={(value) =>
                                        setFormData({
                                          ...formData,
                                          other_cost_amount: value.toString(),
                                        })
                                      }
                                      placeholder="0"
                                      size="sm"
                                      min={0}
                                    />
                                    <FormHelperText
                                      fontSize="xs"
                                      color={helperTextColor}
                                    >
                                      {localText("Misalnya meterai dan biaya bank. Masukkan ongkir secara terpisah.","For example, stamp duty and bank fees. Enter freight separately.")}
                                    </FormHelperText>
                                  </FormControl>

                                  <FormControl>
                                    <FormLabel fontSize="sm">
                                      {localText("Keterangan biaya lain-lain","Other cost description")}
                                    </FormLabel>
                                    <Input
                                      value={formData.other_cost_description}
                                      onChange={(e) =>
                                        setFormData({
                                          ...formData,
                                          other_cost_description:
                                            e.target.value,
                                        })
                                      }
                                      placeholder={localText("Misalnya biaya meterai","For example, stamp duty")}
                                      size="sm"
                                      bg={inputBg}
                                      color={inputTextColor}
                                      borderColor={inputBorderColor}
                                      _hover={{ borderColor: inputHoverBorder }}
                                      _focusVisible={fieldFocusStyles}
                                      _placeholder={{
                                        color: inputPlaceholderColor,
                                      }}
                                    />
                                  </FormControl>

                                  {canSelectAccountFromCOA && (
                                    <FormControl>
                                      <FormLabel fontSize="sm">
                                        {localText("Akun biaya lain-lain","Other cost account")}
                                      </FormLabel>
                                      <Select
                                        value={formData.other_cost_account_id}
                                        onChange={(e) =>
                                          setFormData({
                                            ...formData,
                                            other_cost_account_id:
                                              e.target.value,
                                          })
                                        }
                                        size="sm"
                                        placeholder="Default 6106"
                                        disabled={loadingExpenseAccounts}
                                        bg={inputBg}
                                        color={inputTextColor}
                                        borderColor={inputBorderColor}
                                        _hover={{
                                          borderColor: inputHoverBorder,
                                        }}
                                        _focusVisible={fieldFocusStyles}
                                      >
                                        {otherCostExpenseAccounts.map(
                                          (account) => (
                                            <option
                                              key={account.id}
                                              value={account.id?.toString()}
                                            >
                                              {account.code} - {account.name}
                                            </option>
                                          ),
                                        )}
                                      </Select>
                                      <FormHelperText
                                        fontSize="xs"
                                        color={helperTextColor}
                                      >
                                        Kosongkan untuk memakai default 6106.
                                      </FormHelperText>
                                    </FormControl>
                                  )}
                                </SimpleGrid>
                                {renderComponentVATConfiguration()}
                              </Box>

                              <Divider />

                              {/* Tax Deductions (Pemotongan) */}
                              <Box>
                                <Text
                                  fontSize="sm"
                                  fontWeight="medium"
                                  color={statColors.red}
                                  mb={3}
                                >
                                  {localText("➖ Pemotongan pajak","➖ Tax deductions")}
                                </Text>
                                <SimpleGrid columns={3} spacing={4}>
                                  <FormControl>
                                    <FormLabel fontSize="sm">
                                      {localText("Tarif PPh 21 (%)","PPh 21 rate (%)")}
                                    </FormLabel>
                                    <NumberInput
                                      value={formData.pph21_rate}
                                      onChange={(value) =>
                                        setFormData({
                                          ...formData,
                                          pph21_rate: value,
                                        })
                                      }
                                      size="sm"
                                      min={0}
                                      max={100}
                                      step={0.1}
                                    >
                                      <NumberInputField
                                        placeholder="2"
                                        bg={inputBg}
                                        color={inputTextColor}
                                        borderColor={inputBorderColor}
                                        _hover={{
                                          borderColor: inputHoverBorder,
                                        }}
                                        _focusVisible={fieldFocusStyles}
                                        _placeholder={{
                                          color: inputPlaceholderColor,
                                        }}
                                      />
                                      <NumberInputStepper>
                                        <NumberIncrementStepper />
                                        <NumberDecrementStepper />
                                      </NumberInputStepper>
                                    </NumberInput>
                                    <FormHelperText
                                      fontSize="xs"
                                      color={helperTextColor}
                                    >
                                      {localText("Isi tarif PPh 21 jika berlaku.","Enter the PPh 21 rate if applicable.")}
                                    </FormHelperText>
                                  </FormControl>

                                  <FormControl>
                                    <FormLabel fontSize="sm">
                                      {localText("Tarif PPh 23 (%)","PPh 23 rate (%)")}
                                    </FormLabel>
                                    <NumberInput
                                      value={formData.pph23_rate}
                                      onChange={(value) =>
                                        setFormData({
                                          ...formData,
                                          pph23_rate: value,
                                        })
                                      }
                                      size="sm"
                                      min={0}
                                      max={100}
                                      step={0.1}
                                    >
                                      <NumberInputField
                                        placeholder="2"
                                        bg={inputBg}
                                        color={inputTextColor}
                                        borderColor={inputBorderColor}
                                        _hover={{
                                          borderColor: inputHoverBorder,
                                        }}
                                        _focusVisible={fieldFocusStyles}
                                        _placeholder={{
                                          color: inputPlaceholderColor,
                                        }}
                                      />
                                      <NumberInputStepper>
                                        <NumberIncrementStepper />
                                        <NumberDecrementStepper />
                                      </NumberInputStepper>
                                    </NumberInput>
                                    <FormHelperText
                                      fontSize="xs"
                                      color={helperTextColor}
                                    >
                                      {localText("Isi tarif PPh 23 jika berlaku.","Enter the PPh 23 rate if applicable.")}
                                    </FormHelperText>
                                  </FormControl>

                                  <FormControl>
                                    <FormLabel fontSize="sm">
                                      {localText("Potongan pajak lain (%)","Other Tax Deductions (%)")}
                                    </FormLabel>
                                    <NumberInput
                                      value={formData.other_tax_deductions}
                                      onChange={(value) =>
                                        setFormData({
                                          ...formData,
                                          other_tax_deductions: value,
                                        })
                                      }
                                      size="sm"
                                      min={0}
                                      max={100}
                                      step={0.1}
                                    >
                                      <NumberInputField
                                        placeholder="0"
                                        bg={inputBg}
                                        color={inputTextColor}
                                        borderColor={inputBorderColor}
                                        _hover={{
                                          borderColor: inputHoverBorder,
                                        }}
                                        _focusVisible={fieldFocusStyles}
                                        _placeholder={{
                                          color: inputPlaceholderColor,
                                        }}
                                      />
                                      <NumberInputStepper>
                                        <NumberIncrementStepper />
                                        <NumberDecrementStepper />
                                      </NumberInputStepper>
                                    </NumberInput>
                                    <FormHelperText
                                      fontSize="xs"
                                      color={helperTextColor}
                                    >
                                      {localText("Potongan pajak lainnya (opsional)","Other tax deductions (optional)")}
                                    </FormHelperText>
                                  </FormControl>
                                </SimpleGrid>
                              </Box>

                              {/* Tax Summary Calculation */}
                              {formData.items.length > 0 && (
                                <Box
                                  mt={4}
                                  p={4}
                                  bg={notesBoxBg}
                                  borderRadius="md"
                                  border="1px solid"
                                  borderColor={borderColor}
                                >
                                  <VStack spacing={2} align="stretch">
                                    <Text
                                      fontSize="sm"
                                      fontWeight="semibold"
                                      color={textPrimary}
                                    >
                                      {localText("Ringkasan pajak","Tax Summary:")}
                                    </Text>
                                    {(() => {
                                      const subtotal = formData.items.reduce(
                                        (total, item) => {
                                          const qty = parseFloat(
                                            item.quantity || "0",
                                          );
                                          const price = parseFloat(
                                            item.unit_price || "0",
                                          );
                                          const discount = parseFloat(
                                            item.discount || "0",
                                          );
                                          const itemSubtotal =
                                            (isNaN(qty) ? 0 : qty) *
                                            (isNaN(price) ? 0 : price);
                                          const lineTotal =
                                            itemSubtotal -
                                            (isNaN(discount) ? 0 : discount);
                                          return total + lineTotal;
                                        },
                                        0,
                                      );

                                      const discount =
                                        parsePurchaseRateInput(
                                          formData.discount,
                                        ) / 100;
                                      const discountedSubtotal =
                                        subtotal * (1 - discount);

                                      const ppnAmount =
                                        calculatePurchaseFormPPNAmount(
                                          formData,
                                          discountedSubtotal,
                                        );
                                      const otherAdditions =
                                        (discountedSubtotal *
                                          (parseFloat(
                                            formData.other_tax_additions,
                                          ) || 0)) /
                                        100;
                                      const totalAdditions =
                                        ppnAmount + otherAdditions;
                                      const freightCost =
                                        parseFloat(formData.freight_cost) || 0;
                                      const otherCostAmount =
                                        parseFloat(
                                          formData.other_cost_amount,
                                        ) || 0;

                                      const pph21Amount =
                                        (discountedSubtotal *
                                          parsePurchaseRateInput(
                                            formData.pph21_rate,
                                          )) /
                                        100;
                                      const pph23Amount =
                                        (discountedSubtotal *
                                          parsePurchaseRateInput(
                                            formData.pph23_rate,
                                          )) /
                                        100;
                                      const otherDeductions =
                                        (discountedSubtotal *
                                          (parseFloat(
                                            formData.other_tax_deductions,
                                          ) || 0)) /
                                        100;
                                      const totalDeductions =
                                        pph21Amount +
                                        pph23Amount +
                                        otherDeductions;

                                      const grossBeforePPh =
                                        discountedSubtotal +
                                        freightCost +
                                        otherCostAmount +
                                        totalAdditions;
                                      const finalTotal =
                                        grossBeforePPh - totalDeductions;

                                      return (
                                        <SimpleGrid
                                          columns={2}
                                          spacing={4}
                                          fontSize="xs"
                                        >
                                          <VStack align="start" spacing={1}>
                                            <Text color={textSecondary}>
                                              Subtotal:{" "}
                                              {formatCurrency(subtotal)}
                                            </Text>
                                            <Text color={textSecondary}>
                                              {localText("Diskon","Discount")} ({formData.discount}%): -
                                              {formatCurrency(
                                                subtotal * discount,
                                              )}
                                            </Text>
                                            <Text color={textSecondary}>
                                              {localText("Setelah diskon","After discount")}:{" "}
                                              {formatCurrency(
                                                discountedSubtotal,
                                              )}
                                            </Text>
                                            <Text
                                              color={statColors.blue}
                                              fontWeight="semibold"
                                            >
                                              {localText("Nilai barang sebelum PPh","Items before withholding")}:{" "}
                                              {formatCurrency(
                                                discountedSubtotal,
                                              )}
                                            </Text>
                                          </VStack>

                                          <VStack align="start" spacing={1}>
                                            <Text color={statColors.green}>
                                              {formData.vat_treatment ===
                                              "COMPONENT_DPP_NILAI_LAIN"
                                                ? "+ PPN berdasarkan komponen: "
                                                : `+ ${localText("PPN", "VAT")} (${formData.ppn_rate}%): `}
                                              {formatCurrency(ppnAmount)}
                                            </Text>
                                            {parseFloat(
                                              formData.other_tax_additions,
                                            ) > 0 && (
                                              <Text color={statColors.green}>
                                                + Other Additions (
                                                {formData.other_tax_additions}
                                                %):{" "}
                                                {formatCurrency(otherAdditions)}
                                              </Text>
                                            )}
                                            {freightCost > 0 && (
                                              <Text color={statColors.green}>
                                                + Freight / Pengiriman:{" "}
                                                {formatCurrency(freightCost)}
                                              </Text>
                                            )}
                                            {otherCostAmount > 0 && (
                                              <Text color={statColors.green}>
                                                + Biaya Lain-lain:{" "}
                                                {formatCurrency(
                                                  otherCostAmount,
                                                )}
                                              </Text>
                                            )}
                                            {parsePurchaseRateInput(
                                              formData.pph21_rate,
                                            ) >
                                              0 && (
                                              <Text color={statColors.red}>
                                                - PPh 21 ({formData.pph21_rate}
                                                %):{" "}
                                                {formatCurrency(pph21Amount)}
                                              </Text>
                                            )}
                                            {parsePurchaseRateInput(
                                              formData.pph23_rate,
                                            ) >
                                              0 && (
                                              <Text color={statColors.red}>
                                                - PPh 23 ({formData.pph23_rate}
                                                %):{" "}
                                                {formatCurrency(pph23Amount)}
                                              </Text>
                                            )}
                                            {parseFloat(
                                              formData.other_tax_deductions,
                                            ) > 0 && (
                                              <Text color={statColors.red}>
                                                - Other Deductions (
                                                {formData.other_tax_deductions}
                                                %):{" "}
                                                {formatCurrency(
                                                  otherDeductions,
                                                )}
                                              </Text>
                                            )}
                                            <Text color={textSecondary}>
                                              {localText("Tagihan sebelum PPh","Invoice before withholding")}:{" "}
                                              {formatCurrency(grossBeforePPh)}
                                            </Text>
                                            <Text color={statColors.red}>
                                              {localText("Potongan PPh","Income tax withheld")}: -
                                              {formatCurrency(totalDeductions)}
                                            </Text>
                                            <Text
                                              fontWeight="bold"
                                              color={statColors.blue}
                                              borderTop="1px solid"
                                              borderColor={borderColor}
                                              pt={1}
                                            >
                                              {localText("Pembayaran bersih ke pemasok","Net supplier payment")}:{" "}
                                              {formatCurrency(finalTotal)}
                                            </Text>
                                          </VStack>
                                        </SimpleGrid>
                                      );
                                    })()}
                                  </VStack>
                                </Box>
                              )}
                            </VStack>
                          </CardBody>
                        </Card>
                      )}

                      {/* Payment Method Section — Finance/Admin only */}
                      {isFinanceOrAdmin && (
                        <Card>
                          <CardHeader pb={3}>
                            <Text
                              fontSize="md"
                              fontWeight="semibold"
                              color={textPrimary}
                            >
                              {localText("💳 Metode pembayaran","💳 Payment Method")}
                            </Text>
                          </CardHeader>
                          <CardBody pt={0}>
                            <SimpleGrid columns={2} spacing={4}>
                              <FormControl isRequired>
                                <FormLabel fontSize="sm" fontWeight="medium">
                                  {localText("Metode pembayaran","Payment Method")}
                                </FormLabel>
                                <Select
                                  value={formData.payment_method}
                                  onChange={(e) => {
                                    setFormData(
                                      normalizePurchasePaymentFields(
                                        formData,
                                        e.target.value,
                                      ),
                                    );
                                  }}
                                  size="sm"
                                >
                                  <option value="CREDIT">{localText("Kredit","Credit")}</option>
                                  <option value="CASH">{localText("Tunai","Cash")}</option>
                                  <option value="BANK_TRANSFER">
                                    {localText("Transfer bank","Bank Transfer")}
                                  </option>
                                  <option value="CHECK">{localText("Cek","Check")}</option>
                                </Select>
                                <FormHelperText fontSize="xs">
                                  {formData.payment_method === "CREDIT" &&
                                    localText("Pembelian kredit dibayar sesuai jatuh tempo","Purchase on credit - payment due later")}
                                  {formData.payment_method === "CASH" &&
                                    localText("Pembayaran tunai langsung","Direct cash payment")}
                                  {formData.payment_method ===
                                    "BANK_TRANSFER" &&
                                    localText("Transfer antarbank","Electronic bank transfer")}
                                  {formData.payment_method === "CHECK" &&
                                    localText("Pembayaran dengan cek","Payment by check")}
                                </FormHelperText>
                              </FormControl>

                              {/* Cash/Bank Account dropdown for Bank Transfer, Cash, Check */}
                              {formData.payment_method !== "CREDIT" && (
                                <FormControl isRequired>
                                  <FormLabel fontSize="sm" fontWeight="medium">
                                    {formData.payment_method === "CASH"
                                      ? localText("Akun kas","Cash Account")
                                      : localText("Rekening bank","Bank Account")}
                                  </FormLabel>
                                  <Select
                                    value={formData.bank_account_id}
                                    onChange={(e) =>
                                      setFormData({
                                        ...formData,
                                        bank_account_id: e.target.value,
                                      })
                                    }
                                    size="sm"
                                    disabled={loadingBankAccounts}
                                    placeholder={
                                      loadingBankAccounts
                                        ? localText("Memuat akun...","Loading accounts...")
                                        : formData.payment_method === "CASH"
                                          ? localText("Pilih akun kas","Select cash account")
                                          : localText("Pilih rekening bank","Select bank account")
                                    }
                                  >
                                    {bankAccounts
                                      .filter((account) => {
                                        // Filter berdasarkan payment method
                                        if (
                                          formData.payment_method === "CASH"
                                        ) {
                                          return account.type === "CASH";
                                        } else {
                                          return account.type === "BANK";
                                        }
                                      })
                                      .map((account) => (
                                        <option
                                          key={account.id}
                                          value={account.id.toString()}
                                        >
                                          {account.name} ({account.code}) -{" "}
                                          {account.currency}{" "}
                                          {account.balance?.toLocaleString() ||
                                            "0"}
                                        </option>
                                      ))}
                                  </Select>
                                  <FormHelperText fontSize="xs">
                                    Required: Select{" "}
                                    {formData.payment_method === "CASH"
                                      ? "cash"
                                      : "bank"}{" "}
                                    account for payment processing
                                  </FormHelperText>
                                </FormControl>
                              )}

                              {/* Credit Account dropdown for Credit payment */}
                              {formData.payment_method === "CREDIT" && (
                                <FormControl
                                  isRequired={canSelectAccountFromCOA}
                                >
                                  <FormLabel fontSize="sm" fontWeight="medium">
                                    {localText("Akun utang","Liability Account")}
                                  </FormLabel>
                                  {canSelectAccountFromCOA ? (
                                    <Select
                                      value={formData.credit_account_id}
                                      onChange={(e) =>
                                        setFormData({
                                          ...formData,
                                          credit_account_id: e.target.value,
                                        })
                                      }
                                      size="sm"
                                      disabled={loadingCreditAccounts}
                                      placeholder={
                                        loadingCreditAccounts
                                          ? localText("Memuat akun...","Loading accounts...")
                                          : localText("Pilih akun utang","Select liability account")
                                      }
                                    >
                                      {creditAccounts.map((account) => (
                                        <option
                                          key={account.id}
                                          value={account.id?.toString()}
                                        >
                                          {account.code} - {account.name}
                                        </option>
                                      ))}
                                    </Select>
                                  ) : (
                                    <Box
                                      p={3}
                                      borderWidth="1px"
                                      borderColor={inputBorderColor}
                                      borderRadius="md"
                                      bg={inputBg}
                                    >
                                      <Text fontSize="xs" fontWeight="semibold">
                                        {localText("Akun utang belum dipilih","No liability account selected")}
                                      </Text>
                                      <Text fontSize="xs" color={textSecondary}>
                                        {localText("Staf akuntansi akan memilih akun setelah manajer keuangan memberikan persetujuan.","Accounting will assign the account after finance manager approval.")}
                                      </Text>
                                    </Box>
                                  )}
                                  <FormHelperText fontSize="xs">
                                    {canSelectAccountFromCOA
                                      ? localText("Pilih akun utang untuk mencatat pembelian kredit","Required: Select liability account for tracking credit purchases")
                                      : localText("Akun harus terisi sebelum persetujuan akhir.","An account is required before final approval.")}
                                  </FormHelperText>
                                </FormControl>
                              )}
                            </SimpleGrid>

                            {renderCreditPaymentTerms()}

                            {/* Payment Reference (for non-credit and non-cash payments) */}
                            {formData.payment_method !== "CREDIT" &&
                              formData.payment_method !== "CASH" && (
                                <FormControl mt={4}>
                                  <FormLabel fontSize="sm" fontWeight="medium">
                                    {localText("Referensi pembayaran","Payment Reference")}
                                  </FormLabel>
                                  <Input
                                    value={formData.payment_reference}
                                    onChange={(e) =>
                                      setFormData({
                                        ...formData,
                                        payment_reference: e.target.value,
                                      })
                                    }
                                    placeholder={
                                      formData.payment_method === "CHECK"
                                        ? localText("Nomor cek","Check number")
                                        : formData.payment_method ===
                                            "BANK_TRANSFER"
                                          ? localText("ID transaksi atau nomor referensi","Transaction ID or reference number")
                                          : localText("Nomor referensi pembayaran","Payment reference number")
                                    }
                                    size="sm"
                                  />
                                  <FormHelperText fontSize="xs">
                                    {localText("Referensi opsional untuk melacak pembayaran ini","Optional reference for tracking this payment")}
                                  </FormHelperText>
                                </FormControl>
                              )}
                            {renderPaymentProofUpload(null)}
                          </CardBody>
                        </Card>
                      )}
                    </VStack>
                  </ModalBody>
                  <ModalFooter>
                    <HStack spacing={3}>
                      <Button variant="ghost" onClick={onCreateClose}>
                        {localText("Batal","Cancel")}
                      </Button>
                      <Button colorScheme="blue" onClick={handleSave}>
                        {localText("Buat pembelian","Create Purchase")}
                      </Button>
                    </HStack>
                  </ModalFooter>
                </ModalContent>
              </Modal>

              {/* Add Vendor Modal */}
              <Modal
                isOpen={isAddVendorOpen}
                onClose={onAddVendorClose}
                size="lg"
              >
                <ModalOverlay />
                <ModalContent bg={modalContentBg}>
                  <ModalHeader
                    bg={modalHeaderBg}
                    borderBottomWidth={1}
                    borderColor={borderColor}
                  >
                    <HStack>
                      <Box
                        w={1}
                        h={6}
                        bg={statColors.green}
                        borderRadius="full"
                      />
                      <Text
                        fontSize="lg"
                        fontWeight="bold"
                        color={statColors.green}
                      >
                        Add New Vendor
                      </Text>
                    </HStack>
                  </ModalHeader>
                  <ModalCloseButton />
                  <ModalBody>
                    <VStack spacing={4} align="stretch">
                      <SimpleGrid columns={2} spacing={4}>
                        <FormControl isRequired>
                          <FormLabel fontSize="sm">Vendor Name</FormLabel>
                          <Input
                            size="sm"
                            placeholder="Enter vendor name"
                            value={newVendorData.name}
                            maxLength={100}
                            onChange={(e) =>
                              setNewVendorData({
                                ...newVendorData,
                                name: e.target.value,
                              })
                            }
                          />
                        </FormControl>

                        <FormControl>
                          <FormLabel fontSize="sm">Vendor Code</FormLabel>
                          <Input
                            size="sm"
                            placeholder="Auto-generated if empty"
                            value={newVendorData.code}
                            maxLength={20}
                            onChange={(e) =>
                              setNewVendorData({
                                ...newVendorData,
                                code: e.target.value,
                              })
                            }
                          />
                        </FormControl>
                      </SimpleGrid>

                      <SimpleGrid columns={2} spacing={4}>
                        <FormControl isRequired>
                          <FormLabel fontSize="sm">Email</FormLabel>
                          <Input
                            size="sm"
                            type="email"
                            placeholder="vendor@company.com"
                            value={newVendorData.email}
                            maxLength={100}
                            onChange={(e) =>
                              setNewVendorData({
                                ...newVendorData,
                                email: e.target.value,
                              })
                            }
                          />
                        </FormControl>

                        <FormControl>
                          <FormLabel fontSize="sm">Phone</FormLabel>
                          <Input
                            size="sm"
                            placeholder="Enter phone number"
                            value={newVendorData.phone}
                            maxLength={20}
                            onChange={(e) =>
                              setNewVendorData({
                                ...newVendorData,
                                phone: e.target.value,
                              })
                            }
                          />
                        </FormControl>
                      </SimpleGrid>

                      <SimpleGrid columns={2} spacing={4}>
                        <FormControl>
                          <FormLabel fontSize="sm">Mobile</FormLabel>
                          <Input
                            size="sm"
                            placeholder="Enter mobile number"
                            value={newVendorData.mobile}
                            maxLength={20}
                            onChange={(e) =>
                              setNewVendorData({
                                ...newVendorData,
                                mobile: e.target.value,
                              })
                            }
                          />
                        </FormControl>

                        <FormControl>
                          <FormLabel fontSize="sm">PIC Name</FormLabel>
                          <Input
                            size="sm"
                            placeholder="Person in charge"
                            value={newVendorData.pic_name}
                            maxLength={100}
                            onChange={(e) =>
                              setNewVendorData({
                                ...newVendorData,
                                pic_name: e.target.value,
                              })
                            }
                          />
                        </FormControl>
                      </SimpleGrid>

                      <FormControl>
                        <FormLabel fontSize="sm">Vendor ID</FormLabel>
                        <Input
                          size="sm"
                          placeholder="External vendor ID (optional)"
                          value={newVendorData.external_id}
                          maxLength={50}
                          onChange={(e) =>
                            setNewVendorData({
                              ...newVendorData,
                              external_id: e.target.value,
                            })
                          }
                        />
                      </FormControl>

                      <FormControl>
                        <FormLabel fontSize="sm">Address</FormLabel>
                        <Textarea
                          size="sm"
                          placeholder="Enter vendor address"
                          rows={3}
                          value={newVendorData.address}
                          onChange={(e) =>
                            setNewVendorData({
                              ...newVendorData,
                              address: e.target.value,
                            })
                          }
                        />
                      </FormControl>

                      <FormControl>
                        <FormLabel fontSize="sm">{localText("Catatan","Notes")}</FormLabel>
                        <Textarea
                          size="sm"
                          placeholder="Additional notes (optional)"
                          rows={2}
                          value={newVendorData.notes}
                          onChange={(e) =>
                            setNewVendorData({
                              ...newVendorData,
                              notes: e.target.value,
                            })
                          }
                        />
                      </FormControl>
                    </VStack>
                  </ModalBody>
                  <ModalFooter>
                    <HStack spacing={3}>
                      <Button
                        variant="ghost"
                        onClick={() => {
                          setNewVendorData({
                            name: "",
                            code: "",
                            email: "",
                            phone: "",
                            mobile: "",
                            address: "",
                            pic_name: "",
                            external_id: "",
                            notes: "",
                          });
                          onAddVendorClose();
                        }}
                        disabled={savingVendor}
                      >
                        {localText("Batal","Cancel")}
                      </Button>
                      <Button
                        colorScheme="green"
                        onClick={handleAddVendor}
                        isLoading={savingVendor}
                        loadingText="Creating..."
                      >
                        Create Vendor
                      </Button>
                    </HStack>
                  </ModalFooter>
                </ModalContent>
              </Modal>

              {/* Add Product Modal */}
              <Modal
                isOpen={isAddProductOpen}
                onClose={onAddProductClose}
                size="lg"
              >
                <ModalOverlay />
                <ModalContent bg={modalContentBg}>
                  <ModalHeader
                    bg={modalHeaderBg}
                    borderBottomWidth={1}
                    borderColor={borderColor}
                  >
                    <HStack>
                      <Box
                        w={1}
                        h={6}
                        bg={statColors.blue}
                        borderRadius="full"
                      />
                      <Text
                        fontSize="lg"
                        fontWeight="bold"
                        color={statColors.blue}
                      >
                        Add New Product
                      </Text>
                    </HStack>
                  </ModalHeader>
                  <ModalCloseButton />
                  <ModalBody>
                    <VStack spacing={4} align="stretch">
                      <FormControl isRequired>
                        <FormLabel fontSize="sm">Product Name</FormLabel>
                        <Input
                          size="sm"
                          placeholder="Enter product name"
                          value={newProductData.name}
                          onChange={(e) =>
                            setNewProductData({
                              ...newProductData,
                              name: e.target.value,
                            })
                          }
                        />
                      </FormControl>

                      <FormControl>
                        <FormLabel fontSize="sm">Product Code</FormLabel>
                        <Input
                          size="sm"
                          placeholder="Enter product code (optional)"
                          value={newProductData.code}
                          onChange={(e) =>
                            setNewProductData({
                              ...newProductData,
                              code: e.target.value,
                            })
                          }
                        />
                      </FormControl>

                      <FormControl>
                        <FormLabel fontSize="sm">Description</FormLabel>
                        <Textarea
                          size="sm"
                          placeholder="Enter product description"
                          value={newProductData.description}
                          onChange={(e) =>
                            setNewProductData({
                              ...newProductData,
                              description: e.target.value,
                            })
                          }
                        />
                      </FormControl>

                      <SimpleGrid columns={3} spacing={4}>
                        <FormControl isRequired>
                          <FormLabel fontSize="sm">Unit</FormLabel>
                          <Input
                            size="sm"
                            placeholder="e.g., pcs, kg, box"
                            value={newProductData.unit}
                            onChange={(e) =>
                              setNewProductData({
                                ...newProductData,
                                unit: e.target.value,
                              })
                            }
                          />
                        </FormControl>

                        <FormControl>
                          <FormLabel fontSize="sm">
                            Purchase Price (IDR)
                          </FormLabel>
                          <CurrencyInput
                            value={
                              parseFloat(newProductData.purchase_price) || 0
                            }
                            onChange={(value) =>
                              setNewProductData({
                                ...newProductData,
                                purchase_price: value.toString(),
                              })
                            }
                            placeholder="Rp 10.000"
                            size="sm"
                            min={0}
                            showLabel={false}
                          />
                        </FormControl>

                        <FormControl>
                          <FormLabel fontSize="sm">Sale Price (IDR)</FormLabel>
                          <CurrencyInput
                            value={parseFloat(newProductData.sale_price) || 0}
                            onChange={(value) =>
                              setNewProductData({
                                ...newProductData,
                                sale_price: value.toString(),
                              })
                            }
                            placeholder="Rp 15.000"
                            size="sm"
                            min={0}
                            showLabel={false}
                          />
                        </FormControl>
                      </SimpleGrid>
                    </VStack>
                  </ModalBody>
                  <ModalFooter>
                    <HStack spacing={3} w="100%">
                      <Button
                        variant="ghost"
                        onClick={() => {
                          setNewProductData({
                            name: "",
                            code: "",
                            description: "",
                            unit: "",
                            purchase_price: "0",
                            sale_price: "0",
                          });
                          onAddProductClose();
                        }}
                        flex={1}
                      >
                        {localText("Batal","Cancel")}
                      </Button>
                      <Button
                        colorScheme="blue"
                        onClick={handleAddProduct}
                        isLoading={savingProduct}
                        loadingText="Creating..."
                        flex={1}
                      >
                        Create Product
                      </Button>
                    </HStack>
                  </ModalFooter>
                </ModalContent>
              </Modal>

              {/* Create Receipt Modal */}
              <Modal isOpen={isReceiptOpen} onClose={onReceiptClose} size="xl">
                <ModalOverlay />
                <ModalContent bg={modalContentBg}>
                  <ModalHeader
                    bg={modalHeaderBg}
                    borderBottomWidth={1}
                    borderColor={borderColor}
                  >
                    <HStack>
                      <Box
                        w={1}
                        h={6}
                        bg={statColors.green}
                        borderRadius="full"
                      />
                      <Text
                        fontSize="lg"
                        fontWeight="bold"
                        color={statColors.green}
                      >
                        {localText("Catat penerimaan barang","Create goods receipt")} · {selectedPurchase?.code}
                      </Text>
                    </HStack>
                  </ModalHeader>
                  <ModalCloseButton />
                  <ModalBody>
                    {selectedPurchase && (
                      <VStack spacing={6} align="stretch">
                        {/* Purchase Info */}
                        <Card variant="outline">
                          <CardBody p={4}>
                            <SimpleGrid columns={3} spacing={4}>
                              <FormControl>
                                <FormLabel fontSize="sm">
                                  {localText("Kode pembelian","Purchase Code")}
                                </FormLabel>
                                <Text fontWeight="medium">
                                  {selectedPurchase.code}
                                </Text>
                              </FormControl>
                              <FormControl>
                                <FormLabel fontSize="sm">{localText("Pemasok","Vendor")}</FormLabel>
                                <Text fontWeight="medium">
                                  {selectedPurchase.vendor?.name || "N/A"}
                                </Text>
                              </FormControl>
                              <FormControl>
                                <FormLabel fontSize="sm">
                                  {localText("Jumlah total","Total Amount")}
                                </FormLabel>
                                <Text fontWeight="medium" color="green.500">
                                  {formatCurrency(
                                    selectedPurchase.total_amount,
                                  )}
                                </Text>
                              </FormControl>
                            </SimpleGrid>
                          </CardBody>
                        </Card>

                        {/* Receipt Details */}
                        <SimpleGrid columns={2} spacing={4}>
                          <FormControl isRequired>
                            <FormLabel fontSize="sm">{localText("Tanggal penerimaan","Received Date")}</FormLabel>
                            <Input
                              type="date"
                              size="sm"
                              value={receiptFormData.received_date}
                              onChange={(e) =>
                                setReceiptFormData({
                                  ...receiptFormData,
                                  received_date: e.target.value,
                                })
                              }
                            />
                          </FormControl>
                          <FormControl>
                            <FormLabel fontSize="sm">{localText("Catatan penerimaan","Receipt Notes")}</FormLabel>
                            <Input
                              size="sm"
                              placeholder={localText("Catatan umum penerimaan","General notes for this receipt")}
                              value={receiptFormData.notes}
                              onChange={(e) =>
                                setReceiptFormData({
                                  ...receiptFormData,
                                  notes: e.target.value,
                                })
                              }
                            />
                          </FormControl>
                        </SimpleGrid>

                        {/* Receipt Items */}
                        <FormControl>
                          <FormLabel fontSize="sm">{localText("Barang diterima","Receipt Items")}</FormLabel>
                          <TableContainer>
                            <Table size="sm" bg={tableBg}>
                              <Thead bg={tableHeaderBg}>
                                <Tr>
                                  <Th fontSize="xs">{localText("Produk","Product")}</Th>
                                  <Th fontSize="xs" isNumeric>
                                    {localText("Dipesan","Ordered Qty")}
                                  </Th>
                                  <Th fontSize="xs" isNumeric>
                                    {localText("Diterima","Received Qty")}
                                  </Th>
                                  <Th fontSize="xs">{localText("Kondisi","Condition")}</Th>
                                  <Th fontSize="xs">{localText("Nomor seri","Serial Number")}</Th>
                                  <Th fontSize="xs">{localText("Catatan","Notes")}</Th>
                                </Tr>
                              </Thead>
                              <Tbody>
                                {receiptFormData.receipt_items.map(
                                  (receiptItem, index) => {
                                    const purchaseItem =
                                      selectedPurchase.purchase_items?.find(
                                        (item) =>
                                          item.id ===
                                          receiptItem.purchase_item_id,
                                      );
                                    return (
                                      <Tr key={receiptItem.purchase_item_id}>
                                        <Td fontSize="sm">
                                          {purchaseItem
                                            ? getPurchaseItemDisplayName(
                                                purchaseItem,
                                              )
                                            : "Item tidak ditemukan"}
                                        </Td>
                                        <Td fontSize="sm" isNumeric>
                                          {purchaseItem?.quantity || 0}
                                        </Td>
                                        <Td>
                                          <FormControl>
                                            <NumberInput
                                              size="sm"
                                              min={1}
                                              max={
                                                remainingQtyMap[
                                                  purchaseItem?.id as number
                                                ] ??
                                                (purchaseItem?.quantity || 0)
                                              }
                                              value={
                                                receiptItem.quantity_received
                                              }
                                              onChange={(_, value) => {
                                                const newItems = [
                                                  ...receiptFormData.receipt_items,
                                                ];
                                                const maxQty =
                                                  remainingQtyMap[
                                                    purchaseItem?.id as number
                                                  ] ??
                                                  (purchaseItem?.quantity || 1);
                                                const nextQty = Number.isFinite(
                                                  value,
                                                )
                                                  ? Math.min(
                                                      Math.max(value, 1),
                                                      Math.max(maxQty, 1),
                                                    )
                                                  : 1;
                                                newItems[
                                                  index
                                                ].quantity_received = nextQty;
                                                setReceiptFormData({
                                                  ...receiptFormData,
                                                  receipt_items: newItems,
                                                });
                                              }}
                                            >
                                              <NumberInputField />
                                              <NumberInputStepper>
                                                <NumberIncrementStepper />
                                                <NumberDecrementStepper />
                                              </NumberInputStepper>
                                            </NumberInput>
                                          </FormControl>
                                        </Td>
                                        <Td>
                                          <Select
                                            size="sm"
                                            value={receiptItem.condition}
                                            onChange={(e) => {
                                              const newItems = [
                                                ...receiptFormData.receipt_items,
                                              ];
                                              newItems[index].condition =
                                                e.target.value;
                                              setReceiptFormData({
                                                ...receiptFormData,
                                                receipt_items: newItems,
                                              });
                                            }}
                                          >
                                            <option value="GOOD">{localText("Baik","Good")}</option>
                                            <option value="DAMAGED">
                                              {localText("Rusak","Damaged")}
                                            </option>
                                            <option value="DEFECTIVE">
                                              {localText("Cacat","Defective")}
                                            </option>
                                          </Select>
                                        </Td>
                                        {/* Serial Number */}
                                        <Td>
                                          <Input
                                            size="sm"
                                            placeholder={localText("Nomor seri atau rangka","Serial/Chassis number")}
                                            value={
                                              receiptItem.serial_number || ""
                                            }
                                            onChange={(e) => {
                                              const newItems = [
                                                ...receiptFormData.receipt_items,
                                              ];
                                              newItems[index].serial_number =
                                                e.target.value;
                                              setReceiptFormData({
                                                ...receiptFormData,
                                                receipt_items: newItems,
                                              });
                                            }}
                                          />
                                        </Td>

                                        {/* Notes */}
                                        <Td>
                                          <Input
                                            size="sm"
                                            placeholder={localText("Catatan barang","Item notes")}
                                            value={receiptItem.notes}
                                            onChange={(e) => {
                                              const newItems = [
                                                ...receiptFormData.receipt_items,
                                              ];
                                              newItems[index].notes =
                                                e.target.value;
                                              setReceiptFormData({
                                                ...receiptFormData,
                                                receipt_items: newItems,
                                              });
                                            }}
                                          />
                                        </Td>
                                      </Tr>
                                    );
                                  },
                                )}
                              </Tbody>
                            </Table>
                          </TableContainer>
                        </FormControl>

                        <Alert status="info" variant="left-accent">
                          <AlertIcon />
                          <VStack align="start" spacing={1}>
                            <AlertTitle fontSize="sm">
                              {localText("Informasi penerimaan","Receipt Information")}
                            </AlertTitle>
                            <AlertDescription fontSize="xs">
                              {localText("Stok dan aset tetap tercatat saat pembelian disetujui. Penerimaan mengonfirmasi jumlah barang yang tiba. Atur penyusutan di menu Aset.","Approval records stock and fixed assets. This receipt confirms delivered quantities. Set depreciation under Assets.")}
                            </AlertDescription>
                          </VStack>
                        </Alert>
                      </VStack>
                    )}
                  </ModalBody>
                  <ModalFooter>
                    <HStack spacing={3} w="100%">
                      <Button
                        variant="ghost"
                        onClick={() => {
                          setReceiptFormData({
                            received_date: new Date()
                              .toISOString()
                              .split("T")[0],
                            notes: "",
                            receipt_items: [],
                          });
                          onReceiptClose();
                        }}
                        disabled={savingReceipt}
                        flex={1}
                      >
                        {localText("Batal","Cancel")}
                      </Button>
                      <Button
                        colorScheme="green"
                        onClick={handleSaveReceipt}
                        isLoading={savingReceipt}
                        loadingText="Creating Receipt..."
                        flex={1}
                        leftIcon={<FiPackage />}
                      >
                        {localText("Catat penerimaan","Create Receipt")}
                      </Button>
                    </HStack>
                  </ModalFooter>
                </ModalContent>
              </Modal>

              {/* Receipts Modal */}
              <Modal
                isOpen={isReceiptsOpen}
                onClose={onReceiptsClose}
                size="4xl"
              >
                <ModalOverlay />
                <ModalContent>
                  <ModalHeader>
                    <HStack>
                      <Icon as={FiPackage} />
                      <VStack align="start" spacing={0}>
                        <Text fontWeight="bold">
                          {localText("Penerimaan untuk","Receipts for")} {selectedPurchaseForReceipts?.code}
                        </Text>
                        <Text fontSize="sm" opacity={0.8}>
                          {localText("Pemasok","Vendor")} · {selectedPurchaseForReceipts?.vendor?.name}
                        </Text>
                      </VStack>
                    </HStack>
                  </ModalHeader>
                  <ModalCloseButton />
                  <ModalBody>
                    {loadingReceipts ? (
                      <VStack spacing={4}>
                        <Spinner size="lg" />
                        <Text>{localText("Memuat penerimaan...","Loading receipts...")}</Text>
                      </VStack>
                    ) : (
                      <Box>
                        {receipts.length === 0 ? (
                          <Alert status="info">
                            <AlertIcon />
                            <Text>
                              {localText("Belum ada penerimaan untuk pembelian ini.","No completed receipts found for this purchase.")}
                            </Text>
                          </Alert>
                        ) : (
                          <TableContainer>
                            <Table size="sm">
                              <Thead>
                                <Tr>
                                  <Th>{localText("Nomor penerimaan","Receipt #")}</Th>
                                  <Th>{localText("Tanggal","Date")}</Th>
                                  <Th>{localText("Penerima","Received By")}</Th>
                                  <Th>Status</Th>
                                  <Th>{localText("Barang","Items")}</Th>
                                  <Th>{localText("Aksi","Actions")}</Th>
                                </Tr>
                              </Thead>
                              <Tbody>
                                {receipts.map((receipt) => (
                                  <Tr key={receipt.id}>
                                    <Td fontWeight="medium">
                                      {receipt.receipt_number}
                                    </Td>
                                    <Td>{formatDate(receipt.received_date)}</Td>
                                    <Td>{getReceiverName(receipt.receiver)}</Td>
                                    <Td>
                                      <Badge
                                        colorScheme={getStatusColor(
                                          receipt.status,
                                        )}
                                      >
                                        {receipt.status==="COMPLETE"?localText("Lengkap","Complete"):receipt.status==="PARTIAL"?localText("Sebagian","Partial"):receipt.status}
                                      </Badge>
                                    </Td>
                                    <Td>
                                      {(receipt.receipt_items || []).reduce(
                                        (sum: number, it: any) =>
                                          sum + (it.quantity_received || 0),
                                        0,
                                      )}
                                    </Td>
                                    <Td>
                                      <IconButton
                                        aria-label={localText("Unduh PDF penerimaan","Download Receipt PDF")}
                                        icon={<FiDownload />}
                                        size="sm"
                                        colorScheme="blue"
                                        variant="ghost"
                                        onClick={() =>
                                          handleDownloadReceiptPDF(
                                            receipt.id,
                                            receipt.receipt_number,
                                          )
                                        }
                                        title={localText("Unduh penerimaan sebagai PDF","Download this receipt as PDF")}
                                      />
                                    </Td>
                                  </Tr>
                                ))}
                              </Tbody>
                            </Table>
                          </TableContainer>
                        )}
                      </Box>
                    )}
                  </ModalBody>
                  <ModalFooter>
                    <HStack spacing={3} w="100%">
                      {receipts.length > 0 && (
                        <Button
                          leftIcon={<FiDownload />}
                          colorScheme="green"
                          onClick={() =>
                            selectedPurchaseForReceipts &&
                            handleDownloadAllReceiptsPDF(
                              selectedPurchaseForReceipts,
                            )
                          }
                          flex={1}
                        >
                          {localText("Unduh penerimaan","Download Receipts")}
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        onClick={onReceiptsClose}
                        flex={receipts.length > 0 ? 0 : 1}
                      >
                        {localText("Tutup","Close")}
                      </Button>
                    </HStack>
                  </ModalFooter>
                </ModalContent>
              </Modal>

              {/* Journal Entries Modal */}
              <PurchaseJournalEntriesModal
                isOpen={isJournalOpen}
                onClose={onJournalClose}
                purchase={selectedPurchaseForJournal}
              />

              <Modal
                isOpen={isPPhPaymentOpen}
                onClose={() => {
                  if (!savingPPhPayment) {
                    onPPhPaymentClose();
                  }
                }}
                size="2xl"
                scrollBehavior="inside"
              >
                <ModalOverlay />
                <ModalContent>
                  <ModalHeader>
                    Bayar PPh Purchase {selectedPurchaseForPPh?.code || ""}
                  </ModalHeader>
                  <ModalCloseButton isDisabled={savingPPhPayment} />
                  <ModalBody>
                    {selectedPurchaseForPPh && (
                      <VStack spacing={5} align="stretch">
                        {(() => {
                          const pphStatus = getPurchasePPhStatus(
                            selectedPurchaseForPPh,
                          );
                          return (
                            <SimpleGrid
                              columns={{ base: 1, md: 3 }}
                              spacing={4}
                            >
                              <Card variant="outline">
                                <CardBody>
                                  <Stat>
                                    <StatLabel>Total PPh</StatLabel>
                                    <StatNumber color="orange.500">
                                      {formatCurrency(pphStatus.totalAmount)}
                                    </StatNumber>
                                  </Stat>
                                </CardBody>
                              </Card>
                              <Card variant="outline">
                                <CardBody>
                                  <Stat>
                                    <StatLabel>Sudah Dibayar</StatLabel>
                                    <StatNumber color="green.500">
                                      {formatCurrency(pphStatus.paidAmount)}
                                    </StatNumber>
                                  </Stat>
                                </CardBody>
                              </Card>
                              <Card variant="outline">
                                <CardBody>
                                  <Stat>
                                    <StatLabel>Sisa PPh</StatLabel>
                                    <StatNumber color="red.500">
                                      {formatCurrency(
                                        pphStatus.outstandingAmount,
                                      )}
                                    </StatNumber>
                                  </Stat>
                                </CardBody>
                              </Card>
                            </SimpleGrid>
                          );
                        })()}

                        <Alert status="info" borderRadius="md">
                          <AlertIcon />
                          <Box>
                            <AlertTitle fontSize="sm">
                              Setoran PPh memakai kas/bank
                            </AlertTitle>
                            <AlertDescription fontSize="sm">
                              Jurnal yang dibuat: Dr Hutang PPh, Cr Kas/Bank.
                              Status PPh di tabel purchase akan berubah setelah
                              pembayaran tersimpan.
                            </AlertDescription>
                          </Box>
                        </Alert>

                        <SimpleGrid columns={{ base: 1, md: 2 }} spacing={4}>
                          <FormControl isRequired>
                            <FormLabel>Tanggal Bayar PPh</FormLabel>
                            <Input
                              type="date"
                              value={pphPaymentForm.payment_date}
                              onChange={(event) =>
                                setPPhPaymentForm((prev) => ({
                                  ...prev,
                                  payment_date: event.target.value,
                                }))
                              }
                            />
                          </FormControl>

                          <FormControl isRequired>
                            <FormLabel>Nominal PPh</FormLabel>
                            <NumberInput
                              min={0}
                              precision={0}
                              value={pphPaymentForm.amount}
                              onChange={(valueString) =>
                                setPPhPaymentForm((prev) => ({
                                  ...prev,
                                  amount: valueString,
                                }))
                              }
                            >
                              <NumberInputField />
                              <NumberInputStepper>
                                <NumberIncrementStepper />
                                <NumberDecrementStepper />
                              </NumberInputStepper>
                            </NumberInput>
                          </FormControl>

                          <FormControl isRequired>
                            <FormLabel>Akun Kas/Bank</FormLabel>
                            <Select
                              placeholder={
                                loadingBankAccounts
                                  ? "Memuat kas/bank..."
                                  : "Pilih kas/bank IDR"
                              }
                              value={pphPaymentForm.cash_bank_id}
                              onChange={(event) =>
                                setPPhPaymentForm((prev) => ({
                                  ...prev,
                                  cash_bank_id: event.target.value,
                                }))
                              }
                              disabled={loadingBankAccounts}
                            >
                              {getPPhPaymentBankAccounts().map((account) => (
                                <option
                                  key={account.id}
                                  value={account.id.toString()}
                                >
                                  {account.code} - {account.name} (
                                  {formatBankAccountSummary(account)})
                                </option>
                              ))}
                            </Select>
                          </FormControl>

                          <FormControl>
                            <FormLabel>Referensi</FormLabel>
                            <Input
                              placeholder="NTPN / bukti bayar"
                              value={pphPaymentForm.reference}
                              onChange={(event) =>
                                setPPhPaymentForm((prev) => ({
                                  ...prev,
                                  reference: event.target.value,
                                }))
                              }
                            />
                          </FormControl>
                        </SimpleGrid>

                        <FormControl>
                          <FormLabel>Catatan</FormLabel>
                          <Textarea
                            value={pphPaymentForm.notes}
                            onChange={(event) =>
                              setPPhPaymentForm((prev) => ({
                                ...prev,
                                notes: event.target.value,
                              }))
                            }
                          />
                        </FormControl>
                      </VStack>
                    )}
                  </ModalBody>
                  <ModalFooter>
                    <Button
                      variant="ghost"
                      mr={3}
                      onClick={onPPhPaymentClose}
                      isDisabled={savingPPhPayment}
                    >
                      Batal
                    </Button>
                    <Button
                      colorScheme="orange"
                      leftIcon={<FiDollarSign />}
                      onClick={handleSubmitPurchasePPhPayment}
                      isLoading={savingPPhPayment}
                    >
                      {localText("Bayar PPh","Pay withholding tax")}
                    </Button>
                  </ModalFooter>
                </ModalContent>
              </Modal>

              {/* Payment Modal */}
              <PurchasePaymentForm
                isOpen={isPaymentOpen}
                onClose={onPaymentClose}
                purchase={selectedPurchaseForPayment}
                onSuccess={handlePaymentSuccess}
                cashBanks={cashBanks}
              />

              {/* Accounting COA Completion Modal */}
              <Modal
                isOpen={isAccountingCOAOpen}
                onClose={onAccountingCOAClose}
                size="6xl"
                scrollBehavior="inside"
              >
                <ModalOverlay bg="blackAlpha.600" backdropFilter="blur(4px)" />
                <ModalContent bg={modalBg} borderRadius="xl" maxH="90vh">
                  <ModalHeader
                    borderBottom="1px solid"
                    borderColor={borderColor}
                    pb={4}
                  >
                    <VStack align="start" spacing={1}>
                      <Heading size="md" color={headingColor}>
                        {isPendingFinalApprovalPurchase(accountingCOAPurchase)
                          ? "Review & Finalisasi GL/COA"
                          : "Lengkapi GL/COA Accounting"}
                      </Heading>
                      <Text fontSize="sm" color={textSecondary}>
                        {accountingCOAPurchase?.code} -{" "}
                        {accountingCOAPurchase?.vendor?.name || "N/A"}
                      </Text>
                    </VStack>
                  </ModalHeader>
                  <ModalCloseButton />
                  <ModalBody py={6}>
                    <VStack spacing={5} align="stretch">
                      <Alert status="info" borderRadius="lg">
                        <AlertIcon />
                        <Box>
                          <AlertTitle fontSize="sm">
                            {isPendingFinalApprovalPurchase(
                              accountingCOAPurchase,
                            )
                              ? "Review terakhir Finance Manager"
                              : "Purchase sudah disetujui Finance Manager"}
                          </AlertTitle>
                          <AlertDescription fontSize="sm">
                            {isPendingFinalApprovalPurchase(
                              accountingCOAPurchase,
                            )
                              ? "Koreksi akun hutang dan GL/COA debit jika input Finance Staff atau Accounting belum tepat. Saat tombol final ditekan, perubahan disimpan lalu jurnal diposting."
                              : "Posting jurnal, stok, payable/prepaid, dan fulfillment tetap ditahan setelah Accounting menyimpan GL/COA. Finance Manager perlu melakukan final approval sebelum jurnal diposting."}
                          </AlertDescription>
                        </Box>
                      </Alert>

                      <SimpleGrid columns={{ base: 1, md: 4 }} spacing={4}>
                        <Box>
                          <Text fontSize="xs" color={textSecondary}>
                            Tanggal
                          </Text>
                          <Text fontSize="sm" fontWeight="medium">
                            {accountingCOAPurchase?.date
                              ? formatDate(accountingCOAPurchase.date)
                              : "-"}
                          </Text>
                        </Box>
                        <Box>
                          <Text fontSize="xs" color={textSecondary}>
                            Metode Pembayaran
                          </Text>
                          <Text fontSize="sm" fontWeight="medium">
                            {getAccountingCOAPaymentMethod() || "-"}
                          </Text>
                        </Box>
                        <Box>
                          <Text fontSize="xs" color={textSecondary}>
                            Total
                          </Text>
                          <Text
                            fontSize="sm"
                            fontWeight="bold"
                            color="blue.600"
                          >
                            {formatCurrency(
                              accountingCOAPurchase?.total_amount || 0,
                            )}
                          </Text>
                        </Box>
                        <Box>
                          <Text fontSize="xs" color={textSecondary}>
                            Status
                          </Text>
                          <Badge
                            colorScheme={
                              isPendingFinalApprovalPurchase(
                                accountingCOAPurchase,
                              )
                                ? "purple"
                                : "orange"
                            }
                          >
                            {isPendingFinalApprovalPurchase(
                              accountingCOAPurchase,
                            )
                              ? "PENDING FINAL APPROVAL"
                              : "PENDING ACCOUNTING"}
                          </Badge>
                        </Box>
                      </SimpleGrid>

                      {isPendingFinalApprovalPurchase(
                        accountingCOAPurchase,
                      ) && (
                        <Box
                          borderWidth="1px"
                          borderColor={borderColor}
                          borderRadius="lg"
                          p={4}
                        >
                          <Text
                            fontWeight="bold"
                            mb={3}
                            color={headingColor}
                            fontSize="sm"
                          >
                            Review Pajak & Pembayaran
                          </Text>
                          <SimpleGrid columns={{ base: 1, md: 3 }} spacing={4}>
                            <FormControl>
                              <FormLabel fontSize="sm">{localText("Tarif PPN (%)","VAT rate (%)")}</FormLabel>
                              <Input
                                type="number"
                                step="0.01"
                                value={accountingCOAForm.ppn_rate}
                                onChange={(e) =>
                                  setAccountingCOAForm((prev) => ({
                                    ...prev,
                                    ppn_rate: e.target.value,
                                  }))
                                }
                              />
                            </FormControl>
                            <FormControl>
                              <FormLabel fontSize="sm">
                                Pajak Tambahan Lainnya
                              </FormLabel>
                              <Input
                                type="number"
                                step="0.01"
                                value={accountingCOAForm.other_tax_additions}
                                onChange={(e) =>
                                  setAccountingCOAForm((prev) => ({
                                    ...prev,
                                    other_tax_additions: e.target.value,
                                  }))
                                }
                              />
                            </FormControl>
                            <FormControl>
                              <FormLabel fontSize="sm">
                                {localText("Biaya pengiriman","Freight")}
                              </FormLabel>
                              <CurrencyInput
                                value={
                                  parseFloat(accountingCOAForm.freight_cost) ||
                                  0
                                }
                                onChange={(value) =>
                                  setAccountingCOAForm((prev) => ({
                                    ...prev,
                                    freight_cost: value.toString(),
                                  }))
                                }
                                placeholder="0"
                                size="sm"
                                min={0}
                              />
                            </FormControl>
                            <FormControl>
                              <FormLabel fontSize="sm">
                                {localText("Biaya lain-lain","Other costs")}
                              </FormLabel>
                              <CurrencyInput
                                value={
                                  parseFloat(
                                    accountingCOAForm.other_cost_amount,
                                  ) || 0
                                }
                                onChange={(value) =>
                                  setAccountingCOAForm((prev) => ({
                                    ...prev,
                                    other_cost_amount: value.toString(),
                                  }))
                                }
                                placeholder="0"
                                size="sm"
                                min={0}
                              />
                            </FormControl>
                            <FormControl>
                              <FormLabel fontSize="sm">
                                {localText("Keterangan biaya lain-lain","Other cost description")}
                              </FormLabel>
                              <Input
                                value={accountingCOAForm.other_cost_description}
                                onChange={(e) =>
                                  setAccountingCOAForm((prev) => ({
                                    ...prev,
                                    other_cost_description: e.target.value,
                                  }))
                                }
                                placeholder={localText("Misalnya biaya meterai","For example, stamp duty")}
                              />
                            </FormControl>
                            {canSelectAccountFromCOA && (
                              <FormControl>
                                <FormLabel fontSize="sm">
                                  {localText("Akun biaya lain-lain","Other cost account")}
                                </FormLabel>
                                <SearchableSelect
                                  options={toSearchableCOAOptions(
                                    otherCostExpenseAccounts,
                                  )}
                                  value={accountingCOAForm.other_cost_account_id}
                                  onChange={(value) =>
                                    setAccountingCOAForm((prev) => ({
                                      ...prev,
                                      other_cost_account_id: value.toString(),
                                    }))
                                  }
                                  placeholder="Default 6106"
                                  isLoading={loadingExpenseAccounts}
                                  displayFormat={(option) =>
                                    `${option.code} - ${option.name}`
                                  }
                                />
                              </FormControl>
                            )}
                            <FormControl>
                              <FormLabel fontSize="sm">
                                {localText("Tarif PPh 21 (%)","PPh 21 rate (%)")}
                              </FormLabel>
                              <Input
                                type="number"
                                step="0.01"
                                value={accountingCOAForm.pph21_rate}
                                onChange={(e) =>
                                  setAccountingCOAForm((prev) => ({
                                    ...prev,
                                    pph21_rate: e.target.value,
                                  }))
                                }
                              />
                            </FormControl>
                            <FormControl>
                              <FormLabel fontSize="sm">
                                {localText("Tarif PPh 23 (%)","PPh 23 rate (%)")}
                              </FormLabel>
                              <Input
                                type="number"
                                step="0.01"
                                value={accountingCOAForm.pph23_rate}
                                onChange={(e) =>
                                  setAccountingCOAForm((prev) => ({
                                    ...prev,
                                    pph23_rate: e.target.value,
                                  }))
                                }
                              />
                            </FormControl>
                            <FormControl>
                              <FormLabel fontSize="sm">
                                Potongan Pajak Lainnya
                              </FormLabel>
                              <Input
                                type="number"
                                step="0.01"
                                value={accountingCOAForm.other_tax_deductions}
                                onChange={(e) =>
                                  setAccountingCOAForm((prev) => ({
                                    ...prev,
                                    other_tax_deductions: e.target.value,
                                  }))
                                }
                              />
                            </FormControl>
                            <FormControl>
                              <FormLabel fontSize="sm">
                                Metode Pembayaran
                              </FormLabel>
                              <Select
                                value={accountingCOAForm.payment_method}
                                onChange={(e) =>
                                  setAccountingCOAForm((prev) => ({
                                    ...prev,
                                    payment_method: e.target.value,
                                    bank_account_id:
                                      e.target.value === "CREDIT"
                                        ? ""
                                        : prev.bank_account_id,
                                  }))
                                }
                              >
                                <option value="CREDIT">
                                  Kredit (Bayar Nanti)
                                </option>
                                <option value="CASH">Tunai</option>
                                <option value="BANK_TRANSFER">
                                  Transfer Bank
                                </option>
                                <option value="CHECK">Cek/Giro</option>
                              </Select>
                            </FormControl>
                            {accountingCOAForm.payment_method !== "CREDIT" && (
                              <FormControl
                                isRequired
                                isInvalid={isAccountingFinalReviewBalanceInsufficient()}
                              >
                                <FormLabel fontSize="sm">
                                  Akun Bank / Kas
                                </FormLabel>
                                <Select
                                  placeholder="Pilih Akun Bank/Kas"
                                  value={accountingCOAForm.bank_account_id}
                                  onChange={(e) =>
                                    setAccountingCOAForm((prev) => ({
                                      ...prev,
                                      bank_account_id: e.target.value,
                                    }))
                                  }
                                >
                                  {getAccountingFinalReviewEligibleBankAccounts().map(
                                    (account) => {
                                      const bookBalance =
                                        getAccountBookBalance(account);
                                      const isSufficient =
                                        bookBalance >=
                                        calculateAccountingFinalReviewTotal();
                                      return (
                                        <option
                                          key={account.id}
                                          value={account.id.toString()}
                                        >
                                          {account.name} ({account.code}) -{" "}
                                          {formatBankAccountSummary(account)}
                                          {!isSufficient ? " [KURANG]" : ""}
                                        </option>
                                      );
                                    },
                                  )}
                                </Select>
                              </FormControl>
                            )}
                            <FormControl>
                              <FormLabel fontSize="sm">
                                Referensi Pembayaran
                              </FormLabel>
                              <Input
                                placeholder="No. Transfer / No. Cek"
                                value={accountingCOAForm.payment_reference}
                                onChange={(e) =>
                                  setAccountingCOAForm((prev) => ({
                                    ...prev,
                                    payment_reference: e.target.value,
                                  }))
                                }
                              />
                            </FormControl>
                          </SimpleGrid>
                          {isAccountingFinalReviewBalanceInsufficient() && (
                            <Alert
                              status="error"
                              borderRadius="lg"
                              variant="left-accent"
                              mt={4}
                            >
                              <AlertIcon />
                              <AlertDescription fontSize="xs">
                                Saldo{" "}
                                {
                                  getAccountingFinalReviewSelectedBankAccount()
                                    ?.name
                                }{" "}
                                tidak mencukupi untuk pembayaran{" "}
                                {formatCurrency(
                                  calculateAccountingFinalReviewTotal(),
                                )}
                                .
                              </AlertDescription>
                            </Alert>
                          )}
                          <Flex justify="flex-end" mt={4}>
                            <Box textAlign="right">
                              <Text fontSize="xs" color={textSecondary}>
                                Total Setelah Review
                              </Text>
                              <Text
                                fontSize="md"
                                fontWeight="bold"
                                color="blue.600"
                              >
                                {formatCurrency(
                                  calculateAccountingFinalReviewTotal(),
                                )}
                              </Text>
                            </Box>
                          </Flex>
                        </Box>
                      )}

                      {getAccountingCOAPaymentMethod() === "CREDIT" && (
                        <FormControl isRequired>
                          <FormLabel fontSize="sm">
                            Akun Utang Usaha (Kredit)
                          </FormLabel>
                          <SearchableSelect
                            options={toSearchableCOAOptions(creditAccounts)}
                            placeholder="Pilih akun utang usaha"
                            value={accountingCOAForm.credit_account_id}
                            onChange={(value) =>
                              setAccountingCOAForm((prev) => ({
                                ...prev,
                                credit_account_id: value.toString(),
                              }))
                            }
                            isLoading={loadingCreditAccounts}
                            displayFormat={(option) =>
                              `${option.code} - ${option.name}`
                            }
                          />
                          <FormHelperText>
                            Digunakan sebagai sisi kredit untuk pembelian
                            kredit. Pelunasan dicatat kemudian melalui menu
                            Pembayaran.
                          </FormHelperText>
                        </FormControl>
                      )}

                      <Alert
                        status="info"
                        variant="left-accent"
                        borderRadius="lg"
                      >
                        <AlertIcon />
                        <Box>
                          <AlertTitle fontSize="sm">
                            Pratinjau jurnal utama
                          </AlertTitle>
                          <VStack align="start" spacing={1} mt={1}>
                            <HStack align="start" spacing={2}>
                              <Badge colorScheme="green">DEBIT</Badge>
                              <Text fontSize="sm">
                                Akun Beban/Aset sesuai setiap item pembelian
                              </Text>
                            </HStack>
                            <HStack align="start" spacing={2}>
                              <Badge colorScheme="red">KREDIT</Badge>
                              <Text fontSize="sm">
                                {getAccountingCOAJournalCreditLabel()}
                              </Text>
                            </HStack>
                            <Text fontSize="xs" color={textSecondary}>
                              {getAccountingCOAPaymentMethod() === "CREDIT"
                                ? "Pembelian kredit mencatat utang terlebih dahulu. Saat dibayar, jurnalnya Debit Utang Usaha dan Kredit Kas/Bank."
                                : "Pembayaran langsung mencatat Kredit Kas/Bank pada saat purchase difinalisasi."}{" "}
                              Pajak dan potongan mengikuti konfigurasi
                              pembayaran.
                            </Text>
                          </VStack>
                        </Box>
                      </Alert>

                      <Box
                        borderWidth="1px"
                        borderColor={borderColor}
                        borderRadius="lg"
                        overflow="hidden"
                      >
                        <TableContainer>
                          <Table size="sm">
                            <Thead bg={tableHeaderBg}>
                              <Tr>
                                <Th>Item</Th>
                                <Th isNumeric>{localText("Jumlah","Qty")}</Th>
                                <Th isNumeric>Total</Th>
                                <Th minW="320px">Akun Beban/Aset (Debit)</Th>
                              </Tr>
                            </Thead>
                            <Tbody>
                              {accountingCOAForm.items.map((item, index) => (
                                <Tr key={item.purchase_item_id}>
                                  <Td fontWeight="medium">{item.label}</Td>
                                  <Td isNumeric>{item.quantity}</Td>
                                  <Td isNumeric>
                                    {formatCurrency(item.total_price)}
                                  </Td>
                                  <Td>
                                    <SearchableSelect
                                      options={toSearchableCOAOptions(
                                        expenseAccounts,
                                      )}
                                      placeholder="Pilih akun beban/aset"
                                      value={item.expense_account_id}
                                      onChange={(value) =>
                                        setAccountingCOAForm((prev) => ({
                                          ...prev,
                                          items: prev.items.map((row, idx) =>
                                            idx === index
                                              ? {
                                                  ...row,
                                                  expense_account_id:
                                                    value.toString(),
                                                }
                                              : row,
                                          ),
                                        }))
                                      }
                                      isLoading={loadingExpenseAccounts}
                                      displayFormat={(option) =>
                                        `${option.code} - ${option.name}`
                                      }
                                    />
                                  </Td>
                                </Tr>
                              ))}
                            </Tbody>
                          </Table>
                        </TableContainer>
                      </Box>
                    </VStack>
                  </ModalBody>
                  <ModalFooter
                    borderTop="1px solid"
                    borderColor={borderColor}
                    pt={4}
                  >
                    <HStack spacing={3} w="full" justify="flex-end">
                      <Button
                        variant="ghost"
                        onClick={onAccountingCOAClose}
                        isDisabled={savingAccountingCOA}
                      >
                        Batal
                      </Button>
                      <Button
                        colorScheme={
                          isPendingFinalApprovalPurchase(accountingCOAPurchase)
                            ? "purple"
                            : "orange"
                        }
                        onClick={handleSaveAccountingCOA}
                        isLoading={savingAccountingCOA}
                        loadingText={
                          isPendingFinalApprovalPurchase(accountingCOAPurchase)
                            ? "Finalisasi..."
                            : "Menyimpan..."
                        }
                        leftIcon={<FiCheckCircle />}
                      >
                        {isPendingFinalApprovalPurchase(accountingCOAPurchase)
                          ? "Simpan & Finalisasi Jurnal"
                          : "Simpan COA"}
                      </Button>
                    </HStack>
                  </ModalFooter>
                </ModalContent>
              </Modal>

              {/* Finance Tax & Payment Configuration Modal (Read-Only Items) */}
              <Modal
                isOpen={isFinanceTaxOpen}
                onClose={onFinanceTaxClose}
                size="4xl"
                scrollBehavior="inside"
              >
                <ModalOverlay bg="blackAlpha.600" backdropFilter="blur(4px)" />
                <ModalContent bg={modalBg} borderRadius="xl" maxH="90vh">
                  <ModalHeader
                    borderBottom="1px solid"
                    borderColor={borderColor}
                    pb={4}
                  >
                    <VStack align="start" spacing={1}>
                      <Heading size="md" color={headingColor}>
                        Konfigurasi Pajak &amp; Pembayaran
                      </Heading>
                      <Text fontSize="sm" color={textSecondary}>
                        {financeTaxPurchase?.code} —{" "}
                        {financeTaxPurchase?.vendor?.name || "N/A"}
                      </Text>
                    </VStack>
                  </ModalHeader>
                  <ModalCloseButton />
                  <ModalBody py={6}>
                    <VStack spacing={6} align="stretch">
                      {/* Read-Only Purchase Summary */}
                      <Box
                        borderWidth="1px"
                        borderColor={borderColor}
                        borderRadius="lg"
                        p={4}
                        bg={modalHeaderBg}
                      >
                        <Text
                          fontWeight="bold"
                          mb={3}
                          color={headingColor}
                          fontSize="sm"
                        >
                          Ringkasan Purchase (Read-Only)
                        </Text>
                        <SimpleGrid
                          columns={{ base: 1, md: 3 }}
                          spacing={3}
                          mb={4}
                        >
                          <Box>
                            <Text fontSize="xs" color={textSecondary}>
                              Tanggal
                            </Text>
                            <Text fontSize="sm" fontWeight="medium">
                              {financeTaxPurchase?.date
                                ? formatDate(financeTaxPurchase.date)
                                : "-"}
                            </Text>
                          </Box>
                          <Box>
                            <Text fontSize="xs" color={textSecondary}>
                              Subtotal (Sebelum Diskon)
                            </Text>
                            <Text
                              fontSize="sm"
                              fontWeight="bold"
                              color="blue.600"
                            >
                              {formatCurrency(
                                financeTaxPurchase?.subtotal_before_discount ||
                                  0,
                              )}
                            </Text>
                          </Box>
                          <Box>
                            <Text fontSize="xs" color={textSecondary}>
                              Diskon
                            </Text>
                            <Text fontSize="sm" fontWeight="medium">
                              {financeTaxPurchase?.discount || 0}%
                            </Text>
                          </Box>
                        </SimpleGrid>

                        {/* Items Table (Read-Only) */}
                        <Text
                          fontSize="xs"
                          color={textSecondary}
                          mb={2}
                          fontWeight="semibold"
                        >
                          Item Pembelian
                        </Text>
                        <TableContainer>
                          <Table size="sm" variant="simple">
                            <Thead bg={tableHeaderBg}>
                              <Tr>
                                <Th fontSize="xs">Produk</Th>
                                <Th fontSize="xs" isNumeric>
                                  {localText("Jumlah","Qty")}
                                </Th>
                                <Th fontSize="xs" isNumeric>
                                  Harga Satuan
                                </Th>
                                <Th fontSize="xs" isNumeric>
                                  Total
                                </Th>
                              </Tr>
                            </Thead>
                            <Tbody>
                              {financeTaxPurchase?.purchase_items?.map(
                                (item: any, idx) => (
                                  <Tr key={idx}>
                                    <Td fontSize="sm">
                                      {getPurchaseItemDisplayName(item)}
                                    </Td>
                                    <Td fontSize="sm" isNumeric>
                                      {item.quantity}
                                    </Td>
                                    <Td fontSize="sm" isNumeric>
                                      {formatCurrency(item.unit_price)}
                                    </Td>
                                    <Td
                                      fontSize="sm"
                                      isNumeric
                                      fontWeight="medium"
                                    >
                                      {formatCurrency(item.total_price)}
                                    </Td>
                                  </Tr>
                                ),
                              )}
                            </Tbody>
                          </Table>
                        </TableContainer>
                        <Flex justify="flex-end" mt={3}>
                          <Box textAlign="right">
                            <Text fontSize="xs" color={textSecondary}>
                              Net Sebelum Pajak
                            </Text>
                            <Text
                              fontSize="md"
                              fontWeight="bold"
                              color={headingColor}
                            >
                              {formatCurrency(
                                financeTaxPurchase?.net_before_tax || 0,
                              )}
                            </Text>
                          </Box>
                        </Flex>
                      </Box>

                      {/* Editable: Tax Configuration */}
                      <Box
                        borderWidth="1px"
                        borderColor={borderColor}
                        borderRadius="lg"
                        p={4}
                      >
                        <Text
                          fontWeight="bold"
                          mb={3}
                          color={headingColor}
                          fontSize="sm"
                        >
                          Konfigurasi Pajak
                        </Text>
                        <SimpleGrid columns={{ base: 1, md: 3 }} spacing={4}>
                          <FormControl>
                            <FormLabel fontSize="sm">{localText("Tarif PPN (%)","VAT rate (%)")}</FormLabel>
                            <Input
                              type="number"
                              step="0.01"
                              value={financeTaxForm.ppn_rate}
                              onChange={(e) =>
                                setFinanceTaxForm((prev) => ({
                                  ...prev,
                                  ppn_rate: e.target.value,
                                }))
                              }
                              _hover={{ borderColor: inputHoverBorder }}
                              _focus={{
                                borderColor: inputFocusBorder,
                                boxShadow: inputFocusShadow,
                              }}
                            />
                            <FormHelperText fontSize="xs">
                              Contoh: 11 untuk PPN 11%
                            </FormHelperText>
                          </FormControl>
                          <FormControl>
                            <FormLabel fontSize="sm">
                              Pajak Tambahan Lainnya (Rp)
                            </FormLabel>
                            <Input
                              type="number"
                              step="0.01"
                              value={financeTaxForm.other_tax_additions}
                              onChange={(e) =>
                                setFinanceTaxForm((prev) => ({
                                  ...prev,
                                  other_tax_additions: e.target.value,
                                }))
                              }
                              _hover={{ borderColor: inputHoverBorder }}
                              _focus={{
                                borderColor: inputFocusBorder,
                                boxShadow: inputFocusShadow,
                              }}
                            />
                          </FormControl>
                          <FormControl>
                            <FormLabel fontSize="sm">
                              {localText("Biaya pengiriman","Freight")}
                            </FormLabel>
                            <CurrencyInput
                              value={
                                parseFloat(financeTaxForm.freight_cost) || 0
                              }
                              onChange={(value) =>
                                setFinanceTaxForm((prev) => ({
                                  ...prev,
                                  freight_cost: value.toString(),
                                }))
                              }
                              placeholder="0"
                              size="sm"
                              min={0}
                            />
                            <FormHelperText fontSize="xs">
                              Masuk ke nilai inventory dan HPP setelah purchase
                              diposting.
                            </FormHelperText>
                          </FormControl>
                          <FormControl>
                            <FormLabel fontSize="sm">{localText("Biaya lain-lain","Other costs")}</FormLabel>
                            <CurrencyInput
                              value={
                                parseFloat(financeTaxForm.other_cost_amount) ||
                                0
                              }
                              onChange={(value) =>
                                setFinanceTaxForm((prev) => ({
                                  ...prev,
                                  other_cost_amount: value.toString(),
                                }))
                              }
                              placeholder="0"
                              size="sm"
                              min={0}
                            />
                            <FormHelperText fontSize="xs">
                              {localText("Misalnya meterai dan biaya bank. Masukkan ongkir secara terpisah.","For example, stamp duty and bank fees. Enter freight separately.")}
                            </FormHelperText>
                          </FormControl>
                          <FormControl>
                            <FormLabel fontSize="sm">
                              {localText("Keterangan biaya lain-lain","Other cost description")}
                            </FormLabel>
                            <Input
                              value={financeTaxForm.other_cost_description}
                              onChange={(e) =>
                                setFinanceTaxForm((prev) => ({
                                  ...prev,
                                  other_cost_description: e.target.value,
                                }))
                              }
                              placeholder={localText("Misalnya biaya meterai","For example, stamp duty")}
                              _hover={{ borderColor: inputHoverBorder }}
                              _focus={{
                                borderColor: inputFocusBorder,
                                boxShadow: inputFocusShadow,
                              }}
                            />
                          </FormControl>
                          {canSelectAccountFromCOA && (
                            <FormControl>
                              <FormLabel fontSize="sm">
                                {localText("Akun biaya lain-lain","Other cost account")}
                              </FormLabel>
                              <Select
                                value={financeTaxForm.other_cost_account_id}
                                onChange={(e) =>
                                  setFinanceTaxForm((prev) => ({
                                    ...prev,
                                    other_cost_account_id: e.target.value,
                                  }))
                                }
                                placeholder="Default 6106"
                                disabled={loadingExpenseAccounts}
                              >
                                {otherCostExpenseAccounts.map((account) => (
                                  <option
                                    key={account.id}
                                    value={account.id?.toString()}
                                  >
                                    {account.code} - {account.name}
                                  </option>
                                ))}
                              </Select>
                              <FormHelperText fontSize="xs">
                                Kosongkan untuk memakai default 6106.
                              </FormHelperText>
                            </FormControl>
                          )}
                          <FormControl>
                            <FormLabel fontSize="sm">{localText("Tarif PPh 21 (%)","PPh 21 rate (%)")}</FormLabel>
                            <Input
                              type="number"
                              step="0.01"
                              value={financeTaxForm.pph21_rate}
                              onChange={(e) =>
                                setFinanceTaxForm((prev) => ({
                                  ...prev,
                                  pph21_rate: e.target.value,
                                }))
                              }
                              _hover={{ borderColor: inputHoverBorder }}
                              _focus={{
                                borderColor: inputFocusBorder,
                                boxShadow: inputFocusShadow,
                              }}
                            />
                          </FormControl>
                          <FormControl>
                            <FormLabel fontSize="sm">{localText("Tarif PPh 23 (%)","PPh 23 rate (%)")}</FormLabel>
                            <Input
                              type="number"
                              step="0.01"
                              value={financeTaxForm.pph23_rate}
                              onChange={(e) =>
                                setFinanceTaxForm((prev) => ({
                                  ...prev,
                                  pph23_rate: e.target.value,
                                }))
                              }
                              _hover={{ borderColor: inputHoverBorder }}
                              _focus={{
                                borderColor: inputFocusBorder,
                                boxShadow: inputFocusShadow,
                              }}
                            />
                          </FormControl>
                          <FormControl>
                            <FormLabel fontSize="sm">
                              Potongan Pajak Lainnya (Rp)
                            </FormLabel>
                            <Input
                              type="number"
                              step="0.01"
                              value={financeTaxForm.other_tax_deductions}
                              onChange={(e) =>
                                setFinanceTaxForm((prev) => ({
                                  ...prev,
                                  other_tax_deductions: e.target.value,
                                }))
                              }
                              _hover={{ borderColor: inputHoverBorder }}
                              _focus={{
                                borderColor: inputFocusBorder,
                                boxShadow: inputFocusShadow,
                              }}
                            />
                          </FormControl>
                        </SimpleGrid>
                      </Box>

                      {/* Editable: Payment Configuration */}
                      <Box
                        borderWidth="1px"
                        borderColor={borderColor}
                        borderRadius="lg"
                        p={4}
                      >
                        <Text
                          fontWeight="bold"
                          mb={3}
                          color={headingColor}
                          fontSize="sm"
                        >
                          Metode Pembayaran
                        </Text>
                        <SimpleGrid columns={{ base: 1, md: 2 }} spacing={4}>
                          <FormControl>
                            <FormLabel fontSize="sm">
                              Metode Pembayaran
                            </FormLabel>
                            <Select
                              value={financeTaxForm.payment_method}
                              onChange={(e) =>
                                setFinanceTaxForm((prev) => ({
                                  ...prev,
                                  payment_method: e.target.value,
                                  bank_account_id: "",
                                  credit_account_id: "",
                                }))
                              }
                              _hover={{ borderColor: inputHoverBorder }}
                              _focus={{
                                borderColor: inputFocusBorder,
                                boxShadow: inputFocusShadow,
                              }}
                            >
                              <option value="CREDIT">
                                Kredit (Bayar Nanti)
                              </option>
                              <option value="CASH">Tunai</option>
                              <option value="BANK_TRANSFER">
                                Transfer Bank
                              </option>
                              <option value="CHECK">Cek/Giro</option>
                            </Select>
                          </FormControl>

                          {(financeTaxForm.payment_method === "CASH" ||
                            financeTaxForm.payment_method === "BANK_TRANSFER" ||
                            financeTaxForm.payment_method === "CHECK") && (
                            <FormControl isInvalid={isBalanceInsufficient()}>
                              <FormLabel fontSize="sm">
                                Akun Bank / Kas
                              </FormLabel>
                              <Select
                                placeholder="Pilih Akun Bank/Kas"
                                value={financeTaxForm.bank_account_id}
                                onChange={(e) =>
                                  setFinanceTaxForm((prev) => ({
                                    ...prev,
                                    bank_account_id: e.target.value,
                                  }))
                                }
                                _hover={{ borderColor: inputHoverBorder }}
                                _focus={{
                                  borderColor: isBalanceInsufficient()
                                    ? "red.500"
                                    : inputFocusBorder,
                                  boxShadow: isBalanceInsufficient()
                                    ? "0 0 0 1px red"
                                    : inputFocusShadow,
                                }}
                                borderColor={
                                  isBalanceInsufficient()
                                    ? "red.500"
                                    : undefined
                                }
                              >
                                {getEligibleBankAccounts().map((account) => {
                                  const nativeBalance = account.balance ?? 0;
                                  const bookBalance =
                                    getAccountBookBalance(account);
                                  const totalPayment =
                                    calculateFinanceTaxTotal();
                                  const isSufficient =
                                    bookBalance >= totalPayment;
                                  return (
                                    <option
                                      key={account.id}
                                      value={account.id.toString()}
                                    >
                                      {account.name} ({account.code}) -{" "}
                                      {account.currency} | Saldo:{" "}
                                      {formatAccountBalance(
                                        nativeBalance,
                                        account.currency,
                                      )}
                                      {account.currency?.toUpperCase() !== "IDR"
                                        ? ` | Nilai buku: ${formatCurrency(bookBalance)}`
                                        : ""}
                                      {!isSufficient ? " [KURANG]" : ""}
                                    </option>
                                  );
                                })}
                              </Select>

                              {/* Show selected account balance info */}
                              {financeTaxForm.bank_account_id &&
                                getSelectedBankAccount() &&
                                !isBalanceInsufficient() && (
                                  <Text
                                    fontSize="xs"
                                    color="green.600"
                                    mt={1}
                                    fontWeight="medium"
                                  >
                                    Saldo tersedia:{" "}
                                    {formatAccountBalance(
                                      getSelectedBankAccount()?.balance ?? 0,
                                      getSelectedBankAccount()?.currency,
                                    )}{" "}
                                    (mencukupi)
                                  </Text>
                                )}
                            </FormControl>
                          )}

                          {/* Insufficient Balance Warning */}
                          {isBalanceInsufficient() && (
                            <Box gridColumn={{ md: "span 2" }}>
                              <Alert
                                status="error"
                                borderRadius="lg"
                                variant="left-accent"
                              >
                                <AlertIcon />
                                <Box flex="1">
                                  <AlertTitle fontSize="sm">
                                    Saldo Tidak Mencukupi
                                  </AlertTitle>
                                  <AlertDescription fontSize="xs">
                                    <Text>
                                      Saldo{" "}
                                      <strong>
                                        {getSelectedBankAccount()?.name}
                                      </strong>{" "}
                                      (
                                      {formatBankAccountSummary(
                                        getSelectedBankAccount(),
                                      )}
                                      ) tidak mencukupi untuk pembayaran sebesar{" "}
                                      <strong>
                                        {formatCurrency(
                                          calculateFinanceTaxTotal(),
                                        )}
                                      </strong>
                                      .
                                    </Text>
                                    <Text mt={1}>
                                      Kekurangan:{" "}
                                      <strong>
                                        {formatCurrency(
                                          calculateFinanceTaxTotal() -
                                            getAccountBookBalance(
                                              getSelectedBankAccount(),
                                            ),
                                        )}
                                      </strong>
                                    </Text>
                                  </AlertDescription>
                                </Box>
                              </Alert>

                              {/* Recommended accounts */}
                              {getSufficientAccounts().length > 0 ? (
                                <Box
                                  mt={3}
                                  p={3}
                                  bg="green.50"
                                  borderRadius="md"
                                  borderWidth="1px"
                                  borderColor="green.200"
                                >
                                  <Text
                                    fontSize="xs"
                                    fontWeight="bold"
                                    color="green.700"
                                    mb={2}
                                  >
                                    Rekomendasi akun dengan saldo mencukupi:
                                  </Text>
                                  <VStack align="stretch" spacing={1}>
                                    {getSufficientAccounts().map((account) => (
                                      <Flex
                                        key={account.id}
                                        justify="space-between"
                                        align="center"
                                        p={2}
                                        bg="white"
                                        borderRadius="md"
                                        borderWidth="1px"
                                        borderColor="green.100"
                                        cursor="pointer"
                                        _hover={{
                                          bg: "green.50",
                                          borderColor: "green.300",
                                        }}
                                        onClick={() =>
                                          setFinanceTaxForm((prev) => ({
                                            ...prev,
                                            bank_account_id:
                                              account.id.toString(),
                                          }))
                                        }
                                      >
                                        <Box>
                                          <Text
                                            fontSize="xs"
                                            fontWeight="medium"
                                          >
                                            {account.name} ({account.code})
                                          </Text>
                                          <Text fontSize="xs" color="gray.500">
                                            {account.currency}
                                          </Text>
                                        </Box>
                                        <Text
                                          fontSize="xs"
                                          fontWeight="bold"
                                          color="green.600"
                                        >
                                          {formatBankAccountSummary(account)}
                                        </Text>
                                      </Flex>
                                    ))}
                                  </VStack>
                                </Box>
                              ) : (
                                <Alert
                                  status="warning"
                                  borderRadius="lg"
                                  mt={3}
                                  variant="left-accent"
                                >
                                  <AlertIcon />
                                  <AlertDescription fontSize="xs">
                                    Tidak ada akun Bank/Kas yang memiliki saldo
                                    mencukupi (
                                    {formatCurrency(calculateFinanceTaxTotal())}
                                    ). Pertimbangkan menggunakan metode{" "}
                                    <strong>Kredit (Bayar Nanti)</strong> atau
                                    tambahkan dana ke salah satu akun terlebih
                                    dahulu.
                                  </AlertDescription>
                                </Alert>
                              )}
                            </Box>
                          )}

                          {financeTaxForm.payment_method === "CREDIT" &&
                            (canSelectAccountFromCOA ? (
                              <FormControl>
                                <FormLabel fontSize="sm">
                                  Akun Hutang (Liability)
                                </FormLabel>
                                <Select
                                  placeholder="Pilih Akun Hutang"
                                  value={financeTaxForm.credit_account_id}
                                  onChange={(e) =>
                                    setFinanceTaxForm((prev) => ({
                                      ...prev,
                                      credit_account_id: e.target.value,
                                    }))
                                  }
                                  _hover={{ borderColor: inputHoverBorder }}
                                  _focus={{
                                    borderColor: inputFocusBorder,
                                    boxShadow: inputFocusShadow,
                                  }}
                                >
                                  {creditAccounts.map((account) => (
                                    <option
                                      key={account.id}
                                      value={account.id.toString()}
                                    >
                                      {account.name} ({account.code})
                                    </option>
                                  ))}
                                </Select>
                              </FormControl>
                            ) : (
                              <Box
                                borderWidth="1px"
                                borderColor={borderColor}
                                borderRadius="md"
                                bg={inputBg}
                                p={3}
                              >
                                <Text fontSize="xs" fontWeight="semibold">
                                  COA Liability Menunggu Accounting
                                </Text>
                                <Text fontSize="xs" color={textSecondary}>
                                  Finance Staff dapat mengatur pajak dan metode
                                  pembayaran, tetapi GL/COA akan dilengkapi
                                  Accounting setelah approval Finance Manager.
                                </Text>
                              </Box>
                            ))}

                          <FormControl>
                            <FormLabel fontSize="sm">
                              Referensi Pembayaran
                            </FormLabel>
                            <Input
                              placeholder="No. Transfer / No. Cek"
                              value={financeTaxForm.payment_reference}
                              onChange={(e) =>
                                setFinanceTaxForm((prev) => ({
                                  ...prev,
                                  payment_reference: e.target.value,
                                }))
                              }
                              _hover={{ borderColor: inputHoverBorder }}
                              _focus={{
                                borderColor: inputFocusBorder,
                                boxShadow: inputFocusShadow,
                              }}
                            />
                          </FormControl>
                        </SimpleGrid>
                      </Box>
                    </VStack>
                  </ModalBody>
                  <ModalFooter
                    borderTop="1px solid"
                    borderColor={borderColor}
                    pt={4}
                  >
                    <HStack spacing={3} w="full" justify="flex-end">
                      <Button
                        variant="ghost"
                        onClick={onFinanceTaxClose}
                        isDisabled={savingFinanceTax}
                      >
                        Batal
                      </Button>
                      <Button
                        colorScheme={isBalanceInsufficient() ? "red" : "teal"}
                        onClick={() => handleSaveFinanceTax()}
                        isLoading={savingFinanceTax}
                        isDisabled={isBalanceInsufficient()}
                        loadingText="Menyimpan..."
                        leftIcon={<FiCheckCircle />}
                        title={
                          isBalanceInsufficient()
                            ? "Saldo akun bank/kas tidak mencukupi. Pilih akun lain atau gunakan metode Kredit."
                            : ""
                        }
                      >
                        {isBalanceInsufficient()
                          ? "Saldo Tidak Mencukupi"
                          : "Simpan Konfigurasi"}
                      </Button>
                    </HStack>
                  </ModalFooter>
                </ModalContent>
              </Modal>
            </VStack>
          </Box>
        </SimpleLayout>
      </CompanyTypeGuard>
    </ProtectedModule>
  );
};

export default PurchasesPage;
