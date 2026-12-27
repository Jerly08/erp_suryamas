import api from "./api";

/**
 * The promotion API intentionally lives behind a small, isolated service.  It
 * lets the demo UI evolve independently from the sales entry form and also
 * tolerates the header/rules response shape used by the promotion backend.
 */
const SALES_PROMOTIONS_ENDPOINT = "/api/v1/sales-promotions";

export type PromotionScope = "CUSTOMER" | "PRODUCT" | "INVOICE";
export type PromotionDiscountType = "PERCENTAGE" | "NOMINAL" | "CASHBACK_IMMEDIATE";

export interface SalesPromotionDiscountTier {
  value: number;
  discount_type: PromotionDiscountType;
  label?: string;
}

export interface SalesPromotion {
  id: number;
  name: string;
  description?: string;
  start_date: string;
  end_date: string;
  is_active: boolean;
  scopes: PromotionScope[];
  customer_ids: number[];
  product_ids: number[];
  invoice_ids: number[];
  minimum_exclusive?: boolean;
  minimum_amount: number;
  discount_type: PromotionDiscountType;
  discount_value: number;
  /** Human-readable tier text, for example: "25 + 10 + 5". */
  discount_display?: string;
  discount_tiers: SalesPromotionDiscountTier[];
  created_at?: string;
  updated_at?: string;
}

export interface SalesPromotionUpsertRequest {
  name: string;
  description?: string;
  start_date: string;
  end_date: string;
  is_active: boolean;
  scopes: PromotionScope[];
  customer_ids: number[];
  product_ids: number[];
  invoice_ids: number[];
  minimum_amount: number;
  minimum_exclusive?: boolean;
  discount_type: PromotionDiscountType;
  discount_value: number;
  discount_display?: string;
  discount_tiers?: SalesPromotionDiscountTier[];
}

/**
 * Payload accepted by the read-only promotion preview endpoint.  The sales
 * form uses this before a Sales Order is saved so the commercial result is
 * visible without mutating the draft or relying on a client-side rule engine.
 */
export interface SalesPromotionPreviewItemRequest {
  product_id: number;
  quantity: number;
  unit_price: number;
  /** Gross amount before the item-level manual discount. */
  line_amount: number;
  /** Optional manual item discount rate used by newer evaluators. */
  discount_percent?: number;
}

export interface SalesPromotionPreviewRequest {
  invoice_id?: number;
  customer_id: number;
  transaction_date?: string;
  invoice_subtotal: number;
  items: SalesPromotionPreviewItemRequest[];
  /** Optional global/manual document discount rate used by newer evaluators. */
  discount_percent?: number;
  /** Optional forward-compatible selector for a manually entered campaign. */
  promotion_code?: string;
}

export interface SalesPromotionPreviewApplication {
  promotion_id: number;
  promotion_code: string;
  promotion_name: string;
  scope: string;
  product_id?: number;
  discount_type: string;
  discount_display: string;
  discount_amount: number;
}

export interface SalesPromotionPreviewLineDiscount {
  /** Present on newer API versions; list order remains the fallback. */
  item_index?: number;
  product_id: number;
  line_amount: number;
  discount_amount: number;
}

/**
 * The current API returns the four required fields.  The optional totals make
 * the client compatible with a richer evaluator response without coupling the
 * form to a particular backend implementation.
 */
export interface SalesPromotionPreviewResult {
  applications: SalesPromotionPreviewApplication[];
  line_discounts: SalesPromotionPreviewLineDiscount[];
  /** Promotion-only header discount (legacy compact response). */
  invoice_discount_amount: number;
  /** Promotion-only aggregate discount (legacy compact response). */
  total_discount_amount: number;
  gross_subtotal?: number;
  manual_item_discount_amount?: number;
  manual_header_discount_amount?: number;
  line_promotion_discount_amount?: number;
  header_promotion_discount_amount?: number;
  /** Manual header discount plus header promotion discount. */
  header_discount_amount?: number;
  total_promotion_discount_amount?: number;
  net_before_tax?: number;
}

type UnknownRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is UnknownRecord =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

const asString = (value: unknown, fallback = ""): string =>
  typeof value === "string" ? value : fallback;

const asNumber = (value: unknown, fallback = 0): number => {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const asBoolean = (value: unknown, fallback = false): boolean => {
  if (typeof value === "boolean") return value;
  if (value === 1 || value === "1" || value === "true") return true;
  if (value === 0 || value === "0" || value === "false") return false;
  return fallback;
};

const asIdList = (value: unknown): number[] => {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => {
      if (isRecord(entry)) return asNumber(entry.id, NaN);
      return asNumber(entry, NaN);
    })
    .filter((id) => Number.isFinite(id) && id > 0);
};

const normalizeScope = (value: unknown): PromotionScope | null => {
  if (isRecord(value)) {
    return normalizeScope(value.scope ?? value.scope_type ?? value.name);
  }
  const normalized = asString(value).trim().toUpperCase();
  if (normalized === "CUSTOMER_PRODUCT") return "CUSTOMER";
  if (normalized === "CUSTOMER" || normalized === "PRODUCT" || normalized === "INVOICE") {
    return normalized;
  }
  return null;
};

const asScopes = (value: unknown): PromotionScope[] => {
  const values = Array.isArray(value) ? value : value ? [value] : [];
  return Array.from(
    new Set(values.map(normalizeScope).filter((scope): scope is PromotionScope => Boolean(scope))),
  );
};

const targetIds = (value: unknown, targetType: string): number[] => {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (target) =>
        isRecord(target) &&
        asString(target.target_type).trim().toUpperCase() === targetType,
    )
    .map((target) => asNumber((target as UnknownRecord).target_id, NaN))
    .filter((id) => Number.isFinite(id) && id > 0);
};

const normalizeDiscountType = (value: unknown): PromotionDiscountType => {
  const normalized = asString(value).trim().toUpperCase();
  if (normalized === "CASHBACK_IMMEDIATE") return normalized;
  return normalized === "NOMINAL" || normalized === "AMOUNT" || normalized === "FIXED"
    ? "NOMINAL"
    : "PERCENTAGE";
};

const asTiers = (
  value: unknown,
  fallbackDiscountType: PromotionDiscountType,
): SalesPromotionDiscountTier[] => {
  if (!Array.isArray(value)) return [];

  return value.reduce<SalesPromotionDiscountTier[]>((tiers, tier) => {
    if (!isRecord(tier)) return tiers;
    const tierValue = asNumber(
        tier.value ?? tier.discount_value ?? tier.amount ?? tier.percentage ?? tier.percent,
      NaN,
    );
    if (!Number.isFinite(tierValue)) return tiers;
    tiers.push({
      value: tierValue,
      discount_type: normalizeDiscountType(tier.discount_type ?? tier.type ?? fallbackDiscountType),
      label: asString(tier.label ?? tier.display ?? tier.name) || undefined,
    });
    return tiers;
  }, []);
};

const tierDisplay = (tiers: SalesPromotionDiscountTier[]): string =>
  tiers
    .map((tier) =>
      tier.discount_type === "PERCENTAGE" ? String(tier.value) : `Rp${tier.value}`,
    )
    .join(" + ");

/**
 * Unwrap API envelopes without assuming whether the backend returns a flat
 * promotion, {data: promotion}, {data: {promotion, rules}}, or an array.
 */
const unwrapEnvelope = (value: unknown): unknown => {
  if (!isRecord(value)) return value;

  if ("data" in value && value.data !== undefined) {
    return unwrapEnvelope(value.data);
  }
  if (isRecord(value.promotion)) {
    const promotion = value.promotion;
    // Some endpoints return { promotion: {...}, rules: [...] }. Preserve the
    // sibling rule collection while flattening the header for the UI.
    return {
      ...value,
      ...promotion,
      rules: promotion.rules ?? value.rules ?? value.promotion_rules,
      promotion_rules: promotion.promotion_rules ?? value.promotion_rules,
    };
  }
  return value;
};

const normalizePromotion = (value: unknown): SalesPromotion => {
  const promotion = isRecord(unwrapEnvelope(value)) ? (unwrapEnvelope(value) as UnknownRecord) : {};
  const nestedRules = Array.isArray(promotion.rules)
    ? promotion.rules
    : Array.isArray(promotion.promotion_rules)
      ? promotion.promotion_rules
      : [];
  const firstRule = nestedRules.find(isRecord) || {};

  const discountType = normalizeDiscountType(
    promotion.discount_type ?? (firstRule as UnknownRecord).discount_type ?? (firstRule as UnknownRecord).type,
  );
  const tiers = asTiers(
    promotion.discount_tiers ?? (firstRule as UnknownRecord).discount_tiers,
    discountType,
  );
  const scopesFromRules = nestedRules
    .map((rule) => (isRecord(rule) ? normalizeScope(rule.scope ?? rule.scope_type) : null))
    .filter((scope): scope is PromotionScope => Boolean(scope));

  const targets = promotion.targets;
  const customerIds = asIdList(
    promotion.customer_ids ?? promotion.customers ?? (firstRule as UnknownRecord).customer_ids,
  );
  const productIds = asIdList(
    promotion.product_ids ?? promotion.products ?? (firstRule as UnknownRecord).product_ids,
  );
  const invoiceIds = asIdList(
    promotion.invoice_ids ?? promotion.invoices ?? (firstRule as UnknownRecord).invoice_ids,
  );
  const normalizedCustomerIds = customerIds.length > 0 ? customerIds : targetIds(targets, "CUSTOMER");
  const normalizedProductIds = productIds.length > 0 ? productIds : targetIds(targets, "PRODUCT");
  const normalizedInvoiceIds = invoiceIds.length > 0 ? invoiceIds : targetIds(targets, "INVOICE");

  const scopes = Array.from(
    new Set([
      ...asScopes(promotion.scopes ?? promotion.scope ?? promotion.scope_type),
      ...scopesFromRules,
      ...(normalizedCustomerIds.length > 0 ? (["CUSTOMER"] as PromotionScope[]) : []),
      ...(normalizedProductIds.length > 0 ? (["PRODUCT"] as PromotionScope[]) : []),
      ...(normalizedInvoiceIds.length > 0 ? (["INVOICE"] as PromotionScope[]) : []),
    ]),
  );

  return {
    id: asNumber(promotion.id),
    name: asString(promotion.name ?? promotion.title),
    description: asString(promotion.description ?? promotion.notes) || undefined,
    start_date: asString(promotion.start_date ?? promotion.starts_at ?? promotion.valid_from),
    end_date: asString(promotion.end_date ?? promotion.ends_at ?? promotion.valid_until),
    is_active: asBoolean(promotion.is_active ?? promotion.active ?? promotion.enabled, true),
    scopes,
    customer_ids: normalizedCustomerIds,
    product_ids: normalizedProductIds,
    invoice_ids: normalizedInvoiceIds,
    minimum_exclusive: asBoolean(promotion.minimum_exclusive),
    minimum_amount: asNumber(
      promotion.minimum_amount ?? promotion.min_amount ?? (firstRule as UnknownRecord).minimum_amount,
    ),
    discount_type: discountType,
    discount_value: asNumber(
      promotion.discount_value ?? promotion.discount_amount ?? promotion.discount_percent ?? (firstRule as UnknownRecord).discount_value,
    ),
    discount_display:
      asString(promotion.discount_display ?? promotion.tier_display ?? (firstRule as UnknownRecord).discount_display) ||
      (tiers.length > 0 ? tierDisplay(tiers) : undefined),
    discount_tiers: tiers,
    created_at: asString(promotion.created_at) || undefined,
    updated_at: asString(promotion.updated_at) || undefined,
  };
};

const findCollection = (value: unknown): unknown[] => {
  if (Array.isArray(value)) return value;
  if (!isRecord(value)) return [];

  for (const key of ["data", "promotions", "sales_promotions", "items", "results"]) {
    const candidate = value[key];
    if (Array.isArray(candidate)) return candidate;
    if (isRecord(candidate)) {
      const nested = findCollection(candidate);
      if (nested.length > 0) return nested;
    }
  }

  return [];
};

const unwrapSingle = (value: unknown): SalesPromotion => normalizePromotion(value);

const unwrapPreviewEnvelope = (value: unknown): UnknownRecord => {
  let current = value;
  const visited = new Set<unknown>();

  while (isRecord(current) && "data" in current && current.data !== undefined) {
    if (visited.has(current)) break;
    visited.add(current);
    current = current.data;
  }

  if (isRecord(current) && isRecord(current.preview)) {
    current = current.preview;
  }

  return isRecord(current) ? current : {};
};

const normalizePreviewApplication = (
  value: unknown,
): SalesPromotionPreviewApplication => {
  const application = isRecord(value) ? value : {};
  const productID = asNumber(application.product_id, NaN);

  return {
    promotion_id: asNumber(application.promotion_id ?? application.id),
    promotion_code: asString(application.promotion_code ?? application.code),
    promotion_name: asString(application.promotion_name ?? application.name),
    scope: asString(application.scope),
    product_id: Number.isFinite(productID) && productID > 0 ? productID : undefined,
    discount_type: asString(application.discount_type ?? application.benefit_type),
    discount_display: asString(application.discount_display ?? application.display_text),
    discount_amount: asNumber(application.discount_amount),
  };
};

const normalizePreviewLineDiscount = (
  value: unknown,
): SalesPromotionPreviewLineDiscount => {
  const line = isRecord(value) ? value : {};
  const itemIndex = asNumber(line.item_index ?? line.index, NaN);

  return {
    item_index: Number.isFinite(itemIndex) && itemIndex >= 0 ? itemIndex : undefined,
    product_id: asNumber(line.product_id),
    line_amount: asNumber(line.line_amount ?? line.amount),
    discount_amount: asNumber(line.discount_amount),
  };
};

const normalizePreviewResult = (value: unknown): SalesPromotionPreviewResult => {
  const preview = unwrapPreviewEnvelope(value);
  const applications = Array.isArray(preview.applications)
    ? preview.applications.map(normalizePreviewApplication)
    : [];
  const lineDiscounts = Array.isArray(preview.line_discounts)
    ? preview.line_discounts.map(normalizePreviewLineDiscount)
    : [];

  return {
    applications,
    line_discounts: lineDiscounts,
    invoice_discount_amount: asNumber(preview.invoice_discount_amount),
    total_discount_amount: asNumber(
      preview.total_discount_amount ?? preview.total_promotion_discount_amount,
    ),
    gross_subtotal: isRecord(preview) && preview.gross_subtotal !== undefined
      ? asNumber(preview.gross_subtotal)
      : undefined,
    line_promotion_discount_amount: isRecord(preview) &&
      preview.line_promotion_discount_amount !== undefined
      ? asNumber(preview.line_promotion_discount_amount)
      : undefined,
    header_promotion_discount_amount: isRecord(preview) &&
      preview.header_promotion_discount_amount !== undefined
      ? asNumber(preview.header_promotion_discount_amount)
      : undefined,
    total_promotion_discount_amount: isRecord(preview) &&
      preview.total_promotion_discount_amount !== undefined
      ? asNumber(preview.total_promotion_discount_amount)
      : undefined,
    manual_item_discount_amount: isRecord(preview) &&
      preview.manual_item_discount_amount !== undefined
      ? asNumber(preview.manual_item_discount_amount)
      : undefined,
    manual_header_discount_amount: isRecord(preview) &&
      preview.manual_header_discount_amount !== undefined
      ? asNumber(preview.manual_header_discount_amount)
      : undefined,
    header_discount_amount: isRecord(preview) &&
      preview.header_discount_amount !== undefined
      ? asNumber(preview.header_discount_amount)
      : undefined,
    net_before_tax: isRecord(preview) && preview.net_before_tax !== undefined
      ? asNumber(preview.net_before_tax)
      : undefined,
  };
};

export const salesPromotionService = {
  async list(): Promise<SalesPromotion[]> {
    const response = await api.get(SALES_PROMOTIONS_ENDPOINT);
    return findCollection(response.data).map(normalizePromotion);
  },

  async create(payload: SalesPromotionUpsertRequest): Promise<SalesPromotion> {
    const response = await api.post(SALES_PROMOTIONS_ENDPOINT, payload);
    return unwrapSingle(response.data);
  },

  async update(id: number, payload: SalesPromotionUpsertRequest): Promise<SalesPromotion> {
    const response = await api.put(`${SALES_PROMOTIONS_ENDPOINT}/${id}`, payload);
    return unwrapSingle(response.data);
  },

  async remove(id: number): Promise<void> {
    await api.delete(`${SALES_PROMOTIONS_ENDPOINT}/${id}`);
  },

  async preview(
    payload: SalesPromotionPreviewRequest,
  ): Promise<SalesPromotionPreviewResult> {
    const response = await api.post(
      `${SALES_PROMOTIONS_ENDPOINT}/preview`,
      payload,
    );
    return normalizePreviewResult(response.data);
  },
};

export default salesPromotionService;
