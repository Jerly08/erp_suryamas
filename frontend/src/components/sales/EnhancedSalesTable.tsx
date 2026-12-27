"use client";

import React from "react";
import {
  Box,
  Button,
  Table,
  Thead,
  Tbody,
  Tr,
  Th,
  Td,
  Badge,
  Text,
  Flex,
  Menu,
  MenuButton,
  MenuList,
  MenuItem,
  MenuDivider,
  IconButton,
  Spinner,
  useColorModeValue,
  Card,
  CardHeader,
  CardBody,
  Heading,
} from "@chakra-ui/react";
import {
  FiMoreVertical,
  FiEye,
  FiEdit,
  FiCheck,
  FiX,
  FiDollarSign,
  FiDownload,
  FiTrash2,
  FiCopy,
  FiCornerUpLeft,
} from "react-icons/fi";
import { Sale } from "@/services/salesService";
import { useTranslation } from "@/hooks/useTranslation";
import { getSalePPhStatus } from "@/utils/taxPaymentStatus";

interface SalesTableProps {
  sales: Sale[];
  loading: boolean;
  onViewDetails: (sale: Sale) => void;
  onEdit?: (sale: Sale) => void;
  onConfirm?: (sale: Sale) => void;
  onCreateInvoice?: (sale: Sale) => void;
  onCancel?: (sale: Sale) => void;
  onPayment?: (sale: Sale) => void;
  onCreateCreditNote?: (sale: Sale) => void;
  onPPh23Settlement?: (sale: Sale) => void;
  onDelete?: (sale: Sale) => void;
  onDownloadInvoice?: (sale: Sale) => void;
  onCreateReceipt?: (sale: Sale) => void;
  onDuplicate?: (sale: Sale) => void;
  onCreditCorrection?: (sale: Sale) => void;
  onConvertConfirmedToCredit?: (sale: Sale) => void;
  title?: string;
  formatCurrency: (amount: number) => string;
  formatDate: (date: string) => string;
  canEdit?: boolean;
  canDelete?: boolean;
  totalCount?: number;
}

const EnhancedSalesTable: React.FC<SalesTableProps> = ({
  sales,
  loading,
  onViewDetails,
  onEdit,
  onConfirm,
  onCreateInvoice,
  onCancel,
  onPayment,
  onCreateCreditNote,
  onPPh23Settlement,
  onDelete,
  onDownloadInvoice,
  onCreateReceipt,
  onDuplicate,
  onCreditCorrection,
  onConvertConfirmedToCredit,
  title,
  formatCurrency,
  formatDate,
  canEdit = false,
  canDelete = false,
  totalCount,
}) => {
  const { t, language } = useTranslation();
  const idLocale = language === "id";
  const displayTitle = title || t("sales.title");

  // Lifecycle status determines which workflow actions are available. Keep it
  // verbatim: a confirmed sale must never be shown or treated as a draft.
  const getWorkflowStatus = (status: Sale["status"]) => status;

  const getDisplayStatus = (sale: Sale) =>
    sale.settlement_status || sale.status;

  const getDocumentTypeLabel = (type: Sale["type"]) => {
    switch (type) {
      case "QUOTATION":
        return t("sales.form.quotation");
      case "ORDER":
        return t("sales.salesOrder");
      case "INVOICE":
        return t("sales.invoice");
      default:
        return type;
    }
  };

  const getDocumentTypeColor = (type: Sale["type"]) => {
    switch (type) {
      case "QUOTATION":
        return "purple";
      case "ORDER":
        return "blue";
      case "INVOICE":
        return "green";
      default:
        return "gray";
    }
  };

  const getFulfillmentSummary = (sale: Sale) => {
    const items = sale.sale_items || sale.items || [];
    const pendingBackorder = items.reduce(
      (sum, item) => sum + (item.backorder_quantity || 0),
      0,
    );
    const fulfilledBackorder = items.reduce(
      (sum, item) =>
        sum +
        Math.max(
          (item.fulfilled_quantity || 0) - (item.available_quantity || 0),
          0,
        ),
      0,
    );
    const hasFutureFulfillment = items.some(
      (item) =>
        (item.backorder_quantity || 0) > 0 ||
        item.fulfillment_status === "PARTIAL_BACKORDER" ||
        item.fulfillment_status === "BACKORDERED",
    );

    if (hasFutureFulfillment) {
      return {
        label: idLocale ? "Menunggu stok" : "Future fulfillment",
        caption:
          fulfilledBackorder > 0
            ? `${pendingBackorder} qty menunggu stok, ${fulfilledBackorder} qty sudah terpenuhi`
            : `${pendingBackorder} qty menunggu pemenuhan stok/pembelian`,
        colorScheme: "orange" as const,
      };
    }

    if (fulfilledBackorder > 0) {
      return {
        label: idLocale ? "Terpenuhi" : "Fulfilled",
        caption: `${fulfilledBackorder} qty sudah dipenuhi`,
        colorScheme: "green" as const,
      };
    }

    return {
      label: idLocale ? "Stok siap" : "Ready stock",
      caption: "Semua qty tersedia saat invoicing",
      colorScheme: "green" as const,
    };
  };

  // Get status label with translation
  const getStatusLabel = (sale: Sale) => {
    const statusKey = getDisplayStatus(sale).toLowerCase();
    const translationKey = `sales.statuses.${statusKey}`;
    return t(translationKey);
  };

  // Theme colors
  const headingColor = useColorModeValue("gray.800", "var(--text-primary)");
  const tableBg = useColorModeValue("white", "var(--bg-secondary)");
  const borderColor = useColorModeValue("gray.200", "var(--border-color)");
  const textColor = useColorModeValue("gray.600", "var(--text-secondary)");
  const primaryTextColor = useColorModeValue("gray.800", "var(--text-primary)");
  const hoverBg = useColorModeValue("gray.50", "var(--bg-tertiary)");
  const theadBg = useColorModeValue("gray.50", "var(--bg-tertiary)");

  // Get status color based on status
  const getStatusColor = (status: string) => {
    switch (status?.toLowerCase()) {
      case "paid":
        return "green";
      case "credited":
        return "purple";
      case "partially_paid":
        return "orange";
      case "invoiced":
        return "blue";
      case "confirmed":
        return "purple";
      case "completed":
        return "green";
      case "pending":
        return "yellow";
      case "overdue":
        return "orange";
      case "draft":
        return "gray";
      case "cancelled":
        return "red";
      default:
        return "gray";
    }
  };

  return (
    <Card
      boxShadow="sm"
      borderRadius="lg"
      borderWidth="1px"
      borderColor={borderColor}
      position="relative"
      overflow="visible"
    >
      <CardHeader>
        <Flex justify="space-between" align="center">
          <Heading size="md" color={headingColor}>
            {displayTitle} ({totalCount ?? sales?.length ?? 0})
          </Heading>
        </Flex>
      </CardHeader>
      <CardBody p={0} position="relative" overflow="visible">
        {loading ? (
          <Flex justify="center" align="center" py={10}>
            <Spinner size="lg" color="var(--accent-color)" />
            <Text ml={4} color={textColor}>
              {t("common.table.loading")}
            </Text>
          </Flex>
        ) : sales.length === 0 ? (
          <Box p={8} textAlign="center">
            <Text color={textColor}>{t("common.table.emptyState")}</Text>
          </Box>
        ) : (
          <Box overflowX="auto" position="relative">
            <Table
              variant="simple"
              size="sm"
              sx={{
                "th, td": {
                  whiteSpace: "normal",
                  overflowWrap: "anywhere",
                  px: 3,
                },
              }}
            >
              <Thead bg={theadBg}>
                <Tr>
                  <Th py={3}>{idLocale ? "Dokumen" : "Document"}</Th>
                  <Th>{t("sales.table.status")}</Th>
                  <Th>{t("common.actions")}</Th>
                  <Th>{idLocale ? "Pelanggan" : "Customer"}</Th>
                  <Th isNumeric>
                    {idLocale ? "Total & sisa" : "Total & balance"}
                  </Th>
                </Tr>
              </Thead>
              <Tbody>
                {sales.map((sale, index) => {
                  const workflowStatus = getWorkflowStatus(sale.status);
                  const displayStatus = getDisplayStatus(sale);
                  const hasPostedInvoice =
                    !!sale.invoice_number ||
                    [
                      "INVOICED",
                      "PARTIALLY_PAID",
                      "PAID",
                      "OVERDUE",
                      "CREDITED",
                    ].includes(workflowStatus);
                  const canConfirmDocument =
                    workflowStatus === "DRAFT" && sale.type !== "INVOICE";
                  const canCreateInvoiceFromOrder =
                    workflowStatus === "CONFIRMED" && sale.type === "ORDER";
                  const canPostInvoice =
                    sale.type === "INVOICE" &&
                    (workflowStatus === "DRAFT" ||
                      workflowStatus === "CONFIRMED");
                  const fulfillment = getFulfillmentSummary(sale);
                  const pphStatus = getSalePPhStatus(sale);
                  const canAddPPh23 =
                    !!onPPh23Settlement &&
                    (sale.pph23_amount || 0) <= 0 &&
                    !sale.pph23_settlement_date &&
                    workflowStatus !== "DRAFT" &&
                    workflowStatus !== "CANCELLED";
                  const canPostPPh23 =
                    !!onPPh23Settlement &&
                    (sale.pph23_amount || 0) > 0 &&
                    !sale.pph23_settlement_date &&
                    workflowStatus !== "DRAFT" &&
                    workflowStatus !== "CANCELLED";
                  const canCreateCreditNote =
                    !!onCreateCreditNote &&
                    sale.type === "INVOICE" &&
                    ["INVOICED", "OVERDUE", "PARTIALLY_PAID"].includes(
                      workflowStatus,
                    ) &&
                    sale.outstanding_amount > 0.005;

                  return (
                    <Tr
                      key={sale.id}
                      _hover={{ bg: hoverBg }}
                      transition="all 0.2s ease"
                      borderBottom={
                        index === sales.length - 1 ? "none" : "1px solid"
                      }
                      borderColor={borderColor}
                    >
                      <Td borderColor={borderColor} py={3}>
                        <Badge
                          whiteSpace="normal"
                          colorScheme={getDocumentTypeColor(sale.type)}
                        >
                          {getDocumentTypeLabel(sale.type)}
                        </Badge>
                        <Text mt={1} fontWeight="semibold">
                          {sale.code}
                        </Text>
                        {sale.invoice_number && (
                          <Text mt={1}>{sale.invoice_number}</Text>
                        )}
                        <Text mt={1} fontSize="xs" color={textColor}>
                          {formatDate(sale.date)}
                        </Text>
                        {sale.source_order_id && (
                          <Button
                            as="a"
                            variant="link"
                            colorScheme="blue"
                            size="xs"
                            mt={1}
                            href={`/sales/${sale.source_order_id}`}
                          >
                            {idLocale ? "Pesanan asal" : "Source order"}
                          </Button>
                        )}
                      </Td>
                      <Td borderColor={borderColor}>
                        <Badge
                          whiteSpace="normal"
                          colorScheme={getStatusColor(displayStatus)}
                        >
                          {getStatusLabel(sale)}
                        </Badge>
                        <Text
                          fontSize="xs"
                          color={textColor}
                          mt={1}
                          title={fulfillment.caption}
                        >
                          {fulfillment.label}
                        </Text>
                        {fulfillment.colorScheme === "orange" && (
                          <Text fontSize="xs">{fulfillment.caption}</Text>
                        )}
                        {pphStatus.totalAmount > 0 && (
                          <Text fontSize="xs">
                            {pphStatus.label} ·{" "}
                            {formatCurrency(pphStatus.totalAmount)}
                            {pphStatus.outstandingAmount > 0 &&
                              " · " +
                                formatCurrency(pphStatus.outstandingAmount)}
                          </Text>
                        )}
                      </Td>
                      <Td borderColor={borderColor}>
                        <Flex align="center" gap={1} wrap="wrap">
                          <Button
                            variant="outline"
                            colorScheme="blue"
                            size="sm"
                            onClick={() => onViewDetails(sale)}
                          >
                            {idLocale ? "Detail" : "Details"}
                          </Button>
                          <Menu strategy="fixed" placement="bottom-end">
                            <MenuButton
                              as={IconButton}
                              icon={<FiMoreVertical />}
                              variant="ghost"
                              size="sm"
                              aria-label={t("common.actions")}
                              _hover={{ bg: hoverBg }}
                              data-testid={`actions-${sale.id}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                console.log(
                                  "Menu button clicked for sale:",
                                  sale.id,
                                );
                              }}
                            />
                            <MenuList
                              zIndex={9999}
                              bg={tableBg}
                              border="1px solid"
                              borderColor={borderColor}
                            >
                              {/* View Details - Always Available */}
                              <MenuItem
                                icon={<FiEye />}
                                onClick={() => {
                                  console.log(
                                    "View Details clicked for sale:",
                                    sale.id,
                                  );
                                  onViewDetails(sale);
                                }}
                              >
                                {t("common.buttons.viewDetails")}
                              </MenuItem>

                              {onCreditCorrection && sale.invoice_number && (
                                <MenuItem
                                  icon={<FiEdit />}
                                  onClick={() => onCreditCorrection(sale)}
                                >
                                  Koreksi Piutang Kredit Lama
                                </MenuItem>
                              )}

                              {onConvertConfirmedToCredit &&
                                sale.status === "CONFIRMED" &&
                                !sale.invoice_number && (
                                  <MenuItem
                                    icon={<FiEdit />}
                                    onClick={() =>
                                      onConvertConfirmedToCredit(sale)
                                    }
                                  >
                                    Ubah Menjadi Penjualan Kredit
                                  </MenuItem>
                                )}

                              {/* Duplicate Action */}
                              {onDuplicate && (
                                <MenuItem
                                  icon={<FiCopy />}
                                  onClick={() => {
                                    console.log(
                                      "Duplicate clicked for sale:",
                                      sale.id,
                                    );
                                    onDuplicate(sale);
                                  }}
                                >
                                  {t("common.duplicate")}
                                </MenuItem>
                              )}

                              {(workflowStatus === "DRAFT" ||
                                workflowStatus === "INVOICED") &&
                                canEdit &&
                                onEdit && (
                                  <MenuItem
                                    icon={<FiEdit />}
                                    onClick={() => {
                                      console.log(
                                        "Edit clicked for sale:",
                                        sale.id,
                                        "canEdit:",
                                        canEdit,
                                      );
                                      onEdit(sale);
                                    }}
                                  >
                                    {t("common.edit")}
                                  </MenuItem>
                                )}
                              {canConfirmDocument && onConfirm && (
                                <MenuItem
                                  icon={<FiCheck />}
                                  onClick={() => {
                                    console.log(
                                      "Confirm Sale clicked for sale:",
                                      sale.id,
                                    );
                                    onConfirm(sale);
                                  }}
                                >
                                  {sale.type === "QUOTATION"
                                    ? t("sales.detail.confirmQuotation")
                                    : t("sales.detail.confirmSale")}
                                </MenuItem>
                              )}
                              {canCreateInvoiceFromOrder && onCreateInvoice && (
                                <MenuItem
                                  icon={<FiCheck />}
                                  onClick={() => {
                                    console.log(
                                      "Create Invoice clicked for sale:",
                                      sale.id,
                                    );
                                    onCreateInvoice(sale);
                                  }}
                                >
                                  {t("sales.detail.createInvoice")}
                                </MenuItem>
                              )}
                              {canPostInvoice && onCreateInvoice && (
                                <MenuItem
                                  icon={<FiCheck />}
                                  onClick={() => {
                                    console.log(
                                      "Post Invoice clicked for sale:",
                                      sale.id,
                                    );
                                    onCreateInvoice(sale);
                                  }}
                                >
                                  {t("sales.detail.postInvoice")}
                                </MenuItem>
                              )}
                              {[
                                "INVOICED",
                                "OVERDUE",
                                "PARTIALLY_PAID",
                              ].includes(workflowStatus) &&
                                sale.outstanding_amount > 0 &&
                                canEdit &&
                                onPayment && (
                                  <MenuItem
                                    icon={<FiDollarSign />}
                                    onClick={() => onPayment(sale)}
                                  >
                                    {t("purchases.payment.recordPayment")}
                                  </MenuItem>
                                )}
                              {canCreateCreditNote && (
                                <MenuItem
                                  icon={<FiCornerUpLeft />}
                                  onClick={() => onCreateCreditNote?.(sale)}
                                >
                                  {t("sales.creditNote.create")}
                                </MenuItem>
                              )}
                              {canEdit && (canAddPPh23 || canPostPPh23) && (
                                <MenuItem
                                  icon={
                                    canAddPPh23 ? <FiDollarSign /> : <FiCheck />
                                  }
                                  onClick={() => onPPh23Settlement(sale)}
                                >
                                  {canAddPPh23
                                    ? "Tambah PPh23"
                                    : "Posting PPh23"}
                                </MenuItem>
                              )}
                              {workflowStatus !== "PAID" &&
                                workflowStatus !== "CREDITED" &&
                                workflowStatus !== "COMPLETED" &&
                                workflowStatus !== "CANCELLED" &&
                                onCancel && (
                                  <MenuItem
                                    icon={<FiX />}
                                    onClick={() => onCancel(sale)}
                                  >
                                    {t("common.cancel")}
                                  </MenuItem>
                                )}
                              {onDownloadInvoice &&
                                hasPostedInvoice &&
                                workflowStatus !== "CANCELLED" && (
                                  <MenuItem
                                    icon={<FiDownload />}
                                    onClick={() => {
                                      console.log(
                                        "Download Invoice clicked for sale:",
                                        sale.id,
                                      );
                                      onDownloadInvoice(sale);
                                    }}
                                  >
                                    {t("common.buttons.download")}
                                  </MenuItem>
                                )}
                              {/* Create Receipt visible when fully paid */}
                              {onCreateReceipt &&
                                hasPostedInvoice &&
                                (workflowStatus === "PAID" ||
                                  (sale.outstanding_amount === 0 &&
                                    workflowStatus !== "CREDITED")) && (
                                  <MenuItem
                                    icon={<FiDownload />}
                                    onClick={() => {
                                      console.log(
                                        "Create Receipt clicked for sale:",
                                        sale.id,
                                      );
                                      onCreateReceipt(sale);
                                    }}
                                  >
                                    {t("common.buttons.print")} (PDF)
                                  </MenuItem>
                                )}
                              {canDelete && onDelete && (
                                <>
                                  <MenuDivider />
                                  <MenuItem
                                    icon={<FiTrash2 />}
                                    color="red.500"
                                    onClick={() => {
                                      console.log(
                                        "Delete clicked for sale:",
                                        sale.id,
                                        "canDelete:",
                                        canDelete,
                                      );
                                      onDelete(sale);
                                    }}
                                  >
                                    {t("common.delete")}
                                  </MenuItem>
                                </>
                              )}

                              {/* Fallback if no actions available */}
                              {!canEdit &&
                                !canDelete &&
                                !onConfirm &&
                                !onCreateInvoice &&
                                !onCancel &&
                                !onDownloadInvoice && (
                                  <>
                                    <MenuDivider />
                                    <MenuItem
                                      isDisabled
                                      fontSize="xs"
                                      color="gray.500"
                                    >
                                      {t("common.table.noData")}
                                    </MenuItem>
                                  </>
                                )}
                            </MenuList>
                          </Menu>
                        </Flex>
                        {sale.linked_invoices
                          ?.filter((inv) => inv.status !== "CANCELLED")
                          .map((inv) => (
                            <Button
                              as="a"
                              variant="link"
                              colorScheme="blue"
                              size="xs"
                              mt={2}
                              key={inv.id}
                              href={`/sales/${inv.id}`}
                            >
                              {idLocale ? "Lihat faktur" : "View invoice"}{" "}
                              {inv.code}
                            </Button>
                          ))}
                      </Td>
                      <Td borderColor={borderColor}>
                        <Text fontWeight="medium" color={primaryTextColor}>
                          {sale.customer?.name || "—"}
                        </Text>
                        {sale.project && (
                          <Text fontSize="xs">{sale.project.name}</Text>
                        )}
                      </Td>
                      <Td borderColor={borderColor} isNumeric>
                        <Text fontWeight="semibold">
                          {formatCurrency(sale.total_amount)}
                        </Text>
                        {sale.type === "INVOICE" &&
                          workflowStatus !== "CANCELLED" && (
                            <Text color={textColor} mt={1} fontSize="xs">
                              {idLocale ? "Sisa" : "Due"}{" "}
                              {formatCurrency(sale.outstanding_amount)}
                            </Text>
                          )}
                      </Td>
                    </Tr>
                  );
                })}
              </Tbody>
            </Table>
          </Box>
        )}
      </CardBody>
    </Card>
  );
};

export default EnhancedSalesTable;
