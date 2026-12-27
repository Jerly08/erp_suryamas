'use client';

import React, { useState, useEffect } from 'react';
import {
  Modal,
  ModalOverlay,
  ModalContent,
  ModalHeader,
  ModalBody,
  ModalFooter,
  ModalCloseButton,
  Button,
  FormControl,
  FormLabel,
  FormErrorMessage,
  Input,
  Textarea,
  VStack,
  HStack,
  Text,
  Box,
  Divider,
  useToast,
  NumberInput,
  NumberInputField,
  NumberInputStepper,
  NumberIncrementStepper,
  NumberDecrementStepper,
  Table,
  Thead,
  Tbody,
  Tr,
  Th,
  Td,
  TableContainer,
  Switch,
  Badge,
  Alert,
  AlertIcon,
  AlertDescription,
  useColorModeValue
} from '@chakra-ui/react';
import { useForm, useFieldArray } from 'react-hook-form';
import { FiSave, FiX } from 'react-icons/fi';
import salesService, { Sale, SaleItem, SaleReturnRequest } from '../../services/salesService';
import { useTranslation } from '@/hooks/useTranslation';

interface SalesReturnFormProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: () => void;
  sale: Sale | null;
}

interface ReturnFormData {
  return_date: string;
  reason: string;
  notes: string;
  return_items: Array<{
    sale_item_id: number;
    quantity: number;
    reason: string;
    selected: boolean;
  }>;
}

const SalesReturnForm: React.FC<SalesReturnFormProps> = ({
  isOpen,
  onClose,
  onSave,
  sale
}) => {
  const [loading, setLoading] = useState(false);
  const toast = useToast();
  const { t, language } = useTranslation();
  // Keep every surface and text colour explicit here. The application has a
  // separate CSS-variable theme in addition to Chakra's colour mode, and the
  // previous hard-coded light surfaces made invoice data unreadable in dark
  // mode.
  const modalBg = useColorModeValue('white', 'var(--bg-secondary)');
  const headerBg = useColorModeValue('red.50', 'rgba(229, 62, 62, 0.16)');
  const surfaceBg = useColorModeValue('gray.50', 'var(--bg-tertiary)');
  const tableBg = useColorModeValue('white', 'var(--bg-secondary)');
  const inputBg = useColorModeValue('white', 'var(--bg-primary)');
  const borderColor = useColorModeValue('gray.200', 'var(--border-color)');
  const inputBorderColor = useColorModeValue('gray.300', 'var(--border-color)');
  const inputHoverBorderColor = useColorModeValue('gray.400', 'whiteAlpha.500');
  const primaryTextColor = useColorModeValue('gray.800', 'var(--text-primary)');
  const mutedTextColor = useColorModeValue('gray.600', 'var(--text-secondary)');
  const headingColor = useColorModeValue('gray.700', 'var(--text-primary)');
  const headerHeadingColor = useColorModeValue('red.700', 'red.200');
  const outstandingTextColor = useColorModeValue('orange.600', 'orange.300');
  const summaryBg = useColorModeValue('red.50', 'rgba(229, 62, 62, 0.16)');
  const summaryBorderColor = useColorModeValue('red.200', 'red.500');
  const summaryTextColor = useColorModeValue('red.600', 'red.200');
  const alertTextColor = useColorModeValue('gray.700', 'var(--text-primary)');
  const footerShadow = useColorModeValue(
    '0 -4px 12px rgba(0, 0, 0, 0.1)',
    '0 -4px 12px rgba(0, 0, 0, 0.35)'
  );

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    watch,
    control,
    formState: { errors }
  } = useForm<ReturnFormData>({
    defaultValues: {
      return_date: new Date().toISOString().split('T')[0],
      reason: '',
      notes: '',
      return_items: []
    }
  });

  const { update } = useFieldArray({
    control,
    name: 'return_items'
  });

  const watchReturnItems = watch('return_items');
  useEffect(() => {
    if (sale && isOpen) {
      // Initialize return items from sale items
      const returnItems = sale.sale_items?.map(item => ({
        sale_item_id: item.id || 0,
        quantity: 0,
        reason: '',
        selected: false
      })) || [];

      setValue('return_items', returnItems);
      setValue('return_date', new Date().toISOString().split('T')[0]);
      setValue('reason', '');
      setValue('notes', '');
    }
  }, [sale, isOpen, setValue]);

  const handleItemSelection = (index: number, selected: boolean) => {
    const currentItem = watchReturnItems[index];
    update(index, {
      ...currentItem,
      selected,
      quantity: selected ? 1 : 0
    });
  };

  const handleQuantityChange = (index: number, quantity: number) => {
    const currentItem = watchReturnItems[index];
    const saleItem = sale?.sale_items?.[index];
    const maxQuantity = getReturnableQuantity(saleItem);
    
    if (quantity > maxQuantity) {
      toast({
        title: t('sales.creditNote.invalidQuantity'),
        description: t('sales.creditNote.maximumReturnQuantity', { quantity: maxQuantity }),
        status: 'error',
        duration: 3000
      });
      return;
    }

    update(index, {
      ...currentItem,
      quantity: Math.max(0, quantity)
    });
  };

  const calculateReturnTotal = () => {
    if (!sale?.sale_items) return 0;
    
    return watchReturnItems.reduce((total, returnItem, index) => {
      if (!returnItem.selected || !returnItem.quantity) return total;
      
      const saleItem = sale.sale_items?.[index];
      if (!saleItem) return total;
      
      const itemTotal = getReturnUnitValue(saleItem) * returnItem.quantity;
      return total + itemTotal;
    }, 0);
  };

  const getSelectedItemsCount = () => {
    return watchReturnItems.filter(item => item.selected && item.quantity > 0).length;
  };

  const onSubmit = async (data: ReturnFormData) => {
    if (!sale) return;

    try {
      setLoading(true);

      const selectedItems = data.return_items.filter(item => item.selected && item.quantity > 0);
      
      if (selectedItems.length === 0) {
        toast({
          title: t('sales.creditNote.noItemsSelected'),
          description: t('sales.creditNote.selectAtLeastOneItem'),
          status: 'error',
          duration: 3000
        });
        return;
      }

      const returnData: SaleReturnRequest = {
        return_date: data.return_date, // Use correct backend field name
        type: 'CREDIT_NOTE',
        reason: data.reason,
        notes: data.notes,
        return_items: selectedItems.map(item => ({ // Use correct backend field name
          sale_item_id: item.sale_item_id,
          quantity: item.quantity,
          reason: item.reason
        }))
      };

      await salesService.createSaleReturn(sale.id, returnData);

      toast({
        title: t('sales.creditNote.created'),
        description: t('sales.creditNote.createdDescription'),
        status: 'success',
        duration: 3000
      });

      reset();
      onSave();
      onClose();
    } catch (error: any) {
      toast({
        title: t('sales.creditNote.createFailed'),
        description: error.response?.data?.error?.context?.details || error.response?.data?.message || t('sales.creditNote.createFailedFallback'),
        status: 'error',
        duration: 5000
      });
    } finally {
      setLoading(false);
    }
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat(language === 'id' ? 'id-ID' : 'en-US', {
      style: 'currency',
      currency: 'IDR',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0
    }).format(amount);
  };

  const getReturnableQuantity = (saleItem?: SaleItem) => {
    if (!saleItem) return 0;
    if (saleItem.product?.is_service) return saleItem.quantity;

    if ((saleItem.available_quantity || 0) > 0) {
      return Math.min(saleItem.quantity, saleItem.available_quantity || 0);
    }
    if (
      (saleItem.fulfilled_quantity || 0) > 0 &&
      (saleItem.backorder_quantity || 0) === 0
    ) {
      return Math.min(saleItem.quantity, saleItem.fulfilled_quantity || 0);
    }

    // Invoices created before fulfilment tracking was introduced do not carry
    // fulfilment fields. They are treated as fully delivered by the backend,
    // so keep the Credit Note form usable for those existing invoices too.
    if (
      (saleItem.backorder_quantity || 0) === 0 &&
      !saleItem.fulfillment_status
    ) {
      return saleItem.quantity;
    }
    return 0;
  };

  const getReturnUnitValue = (saleItem: SaleItem) => {
    if (saleItem.quantity <= 0) return saleItem.unit_price || 0;
    return saleItem.line_total / saleItem.quantity;
  };

  return (
    <Modal 
      isOpen={isOpen} 
      onClose={handleClose} 
      size="6xl" 
      isCentered
      closeOnOverlayClick={false}
    >
      <ModalOverlay bg="blackAlpha.700" backdropFilter="blur(4px)" />
      <ModalContent 
        maxH="95vh" 
        mx={4} 
        my={2} 
        borderRadius="xl"
        bg={modalBg}
        borderWidth="1px"
        borderColor={borderColor}
        color={primaryTextColor}
        shadow="2xl"
        overflow="hidden"
        display="flex"
        flexDirection="column"
      >
        <ModalHeader 
          bg={headerBg}
          borderBottomWidth={1} 
          borderColor={borderColor}
          pb={4}
          pt={6}
        >
          <HStack justify="space-between" align="center">
            <Box>
              <Text fontSize="xl" fontWeight="bold" color={headerHeadingColor}>
                {t('sales.creditNote.title')}
              </Text>
              <Text color={mutedTextColor} fontSize="sm" mt={1}>
                {t('sales.creditNote.subtitle')}
              </Text>
            </Box>
            <Badge colorScheme="red" variant="solid" px={3} py={1} borderRadius="md">
              {t('sales.creditNote.label')}
            </Badge>
          </HStack>
        </ModalHeader>
        <ModalCloseButton color={primaryTextColor} />

        <form onSubmit={handleSubmit(onSubmit)} style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
          <ModalBody 
            flex="1" 
            overflowY="auto" 
            px={6} 
            py={4}
          >
            <VStack spacing={6} align="stretch">
              {/* Sale Information */}
              {sale && (
                <Box p={4} bg={surfaceBg} border="1px" borderColor={borderColor} borderRadius="md">
                  <VStack align="stretch" spacing={2}>
                    <HStack justify="space-between">
                      <Text fontSize="sm" color={mutedTextColor}>{t('sales.creditNote.saleCode')}:</Text>
                      <Text fontWeight="medium" color={primaryTextColor}>{sale.code}</Text>
                    </HStack>
                    <HStack justify="space-between">
                      <Text fontSize="sm" color={mutedTextColor}>{t('sales.creditNote.customer')}:</Text>
                      <Text fontWeight="medium" color={primaryTextColor}>{sale.customer?.name || t('sales.creditNote.notAvailable')}</Text>
                    </HStack>
                    <HStack justify="space-between">
                      <Text fontSize="sm" color={mutedTextColor}>{t('sales.creditNote.invoiceNumber')}:</Text>
                      <Text fontWeight="medium" color={primaryTextColor}>{sale.invoice_number || t('sales.creditNote.notAvailable')}</Text>
                    </HStack>
                    <HStack justify="space-between">
                      <Text fontSize="sm" color={mutedTextColor}>{t('sales.creditNote.totalAmount')}:</Text>
                      <Text fontWeight="bold" color={primaryTextColor}>{formatCurrency(sale.total_amount)}</Text>
                    </HStack>
                    <HStack justify="space-between">
                      <Text fontSize="sm" color={mutedTextColor}>{t('sales.creditNote.outstandingReceivable')}:</Text>
                      <Text fontWeight="bold" color={outstandingTextColor}>{formatCurrency(sale.outstanding_amount)}</Text>
                    </HStack>
                  </VStack>
                </Box>
              )}

              {/* Return Information */}
              <Box>
                <Text fontSize="lg" fontWeight="medium" mb={4} color={headingColor}>
                  {t('sales.creditNote.returnInformation')}
                </Text>
                <VStack spacing={4}>
                  <HStack w="full" spacing={4} align="start">
                    <FormControl isRequired isInvalid={!!errors.return_date} maxW="260px">
                      <FormLabel color={primaryTextColor}>{t('sales.creditNote.returnDate')}</FormLabel>
                      <Input
                        type="date"
                        bg={inputBg}
                        color={primaryTextColor}
                        borderColor={inputBorderColor}
                        _hover={{ borderColor: inputHoverBorderColor }}
                        {...register('return_date', {
                          required: t('sales.creditNote.returnDateRequired')
                        })}
                      />
                      <FormErrorMessage>{errors.return_date?.message}</FormErrorMessage>
                    </FormControl>
                    <Alert status="info" borderRadius="md" flex="1" mt={7} color={alertTextColor}>
                      <AlertIcon />
                      <AlertDescription fontSize="sm">
                        {t('sales.creditNote.calculationInfo')}
                      </AlertDescription>
                    </Alert>
                  </HStack>

                  <FormControl isRequired isInvalid={!!errors.reason}>
                    <FormLabel color={primaryTextColor}>{t('sales.creditNote.returnReason')}</FormLabel>
                    <Textarea
                      bg={inputBg}
                      color={primaryTextColor}
                      borderColor={inputBorderColor}
                      _hover={{ borderColor: inputHoverBorderColor }}
                      {...register('reason', {
                        required: t('sales.creditNote.returnReasonRequired')
                      })}
                      placeholder={t('sales.creditNote.returnReasonPlaceholder')}
                      rows={3}
                    />
                    <FormErrorMessage>{errors.reason?.message}</FormErrorMessage>
                  </FormControl>

                  <FormControl>
                    <FormLabel color={primaryTextColor}>{t('sales.creditNote.additionalNotes')}</FormLabel>
                    <Textarea
                      bg={inputBg}
                      color={primaryTextColor}
                      borderColor={inputBorderColor}
                      _hover={{ borderColor: inputHoverBorderColor }}
                      {...register('notes')}
                      placeholder={t('sales.creditNote.additionalNotesPlaceholder')}
                      rows={2}
                    />
                  </FormControl>
                </VStack>
              </Box>

              <Divider borderColor={borderColor} />

              {/* Return Items */}
              <Box>
                <HStack justify="space-between" align="center" mb={4}>
                  <Text fontSize="lg" fontWeight="medium" color={headingColor}>
                    {t('sales.creditNote.items')}
                  </Text>
                  <Badge colorScheme="blue" variant="outline">
                    {t('sales.creditNote.itemsSelected', { count: getSelectedItemsCount() })}
                  </Badge>
                </HStack>

                {watchReturnItems.length === 0 ? (
                  <Alert status="info">
                    <AlertIcon />
                    <AlertDescription>
                      {t('sales.creditNote.noItemsAvailable')}
                    </AlertDescription>
                  </Alert>
                ) : (
                  <Box 
                    overflowX="auto" 
                    border="1px" 
                    borderColor={borderColor}
                    borderRadius="md"
                    bg={tableBg}
                    shadow="sm"
                  >
                    <TableContainer>
                      <Table variant="simple" size="sm" color={primaryTextColor}>
                        <Thead>
                          <Tr>
                            <Th width="50px">{t('sales.creditNote.select')}</Th>
                            <Th>{t('sales.creditNote.product')}</Th>
                            <Th isNumeric>{t('sales.creditNote.fulfilledQuantity')}</Th>
                            <Th isNumeric>{t('sales.creditNote.returnQuantity')}</Th>
                            <Th isNumeric>{t('sales.creditNote.unitPrice')}</Th>
                            <Th isNumeric>{t('sales.creditNote.estimatedValue')}</Th>
                            <Th>{t('sales.creditNote.returnReason')}</Th>
                          </Tr>
                        </Thead>
                        <Tbody>
                          {watchReturnItems.map((returnItem, index) => {
                            const saleItem = sale?.sale_items?.[index];
                            if (!saleItem) return null;

                            const returnableQuantity = getReturnableQuantity(saleItem);
                            const returnValue = returnItem.selected && returnItem.quantity
                              ? getReturnUnitValue(saleItem) * returnItem.quantity
                              : 0;

                            return (
                              <Tr key={saleItem.id}>
                                <Td>
                                  <Switch
                                    isChecked={returnItem.selected}
                                    onChange={(e) => handleItemSelection(index, e.target.checked)}
                                  />
                                </Td>
                                <Td>
                                  <Text fontWeight="medium" color={primaryTextColor}>
                                    {saleItem.product_name || saleItem.product?.name || t('sales.creditNote.unknownProduct')}
                                  </Text>
                                  <Text fontSize="xs" color={mutedTextColor}>
                                    {saleItem.description || ''}
                                  </Text>
                                </Td>
                                <Td isNumeric>{returnableQuantity}</Td>
                                <Td>
                                  <NumberInput
                                    size="sm"
                                    min={0}
                                    max={returnableQuantity}
                                    value={returnItem.quantity}
                                    onChange={(_, valueNumber) => handleQuantityChange(index, valueNumber || 0)}
                                    isDisabled={!returnItem.selected}
                                    width="80px"
                                  >
                                    <NumberInputField
                                      bg={inputBg}
                                      color={primaryTextColor}
                                      borderColor={inputBorderColor}
                                      _hover={{ borderColor: inputHoverBorderColor }}
                                    />
                                    <NumberInputStepper>
                                      <NumberIncrementStepper />
                                      <NumberDecrementStepper />
                                    </NumberInputStepper>
                                  </NumberInput>
                                </Td>
                                <Td isNumeric>{formatCurrency(getReturnUnitValue(saleItem))}</Td>
                                <Td isNumeric>
                                  <Text fontWeight={returnValue > 0 ? "bold" : "normal"}>
                                    {formatCurrency(returnValue)}
                                  </Text>
                                </Td>
                                <Td>
                                  <Input
                                    size="sm"
                                    bg={inputBg}
                                    color={primaryTextColor}
                                    borderColor={inputBorderColor}
                                    _hover={{ borderColor: inputHoverBorderColor }}
                                    placeholder={t('sales.creditNote.itemReasonPlaceholder')}
                                    value={returnItem.reason}
                                    onChange={(e) => {
                                      const currentItem = watchReturnItems[index];
                                      update(index, {
                                        ...currentItem,
                                        reason: e.target.value
                                      });
                                    }}
                                    isDisabled={!returnItem.selected}
                                    width="150px"
                                  />
                                </Td>
                              </Tr>
                            );
                          })}
                        </Tbody>
                      </Table>
                    </TableContainer>
                  </Box>
                )}

                {/* Return Summary */}
                {getSelectedItemsCount() > 0 && (
                  <Box mt={4} p={4} bg={summaryBg} borderRadius="md" border="1px" borderColor={summaryBorderColor}>
                    <HStack justify="space-between">
                      <VStack align="start" spacing={1}>
                        <Text fontSize="sm" color={summaryTextColor} fontWeight="medium">
                          {t('sales.creditNote.returnSummary')}
                        </Text>
                        <Text fontSize="xs" color={summaryTextColor}>
                          {t('sales.creditNote.itemsSelectedForReturn', { count: getSelectedItemsCount() })}
                        </Text>
                      </VStack>
                      <VStack align="end" spacing={1}>
                        <Text fontSize="lg" fontWeight="bold" color={summaryTextColor}>
                          {formatCurrency(calculateReturnTotal())}
                        </Text>
                        <Text fontSize="xs" color={summaryTextColor}>
                          {t('sales.creditNote.estimatedBeforeDiscountTax')}
                        </Text>
                      </VStack>
                    </HStack>
                  </Box>
                )}
              </Box>
            </VStack>
          </ModalBody>

          <ModalFooter 
            position="sticky"
            bottom={0}
            borderTopWidth={2} 
            borderColor={borderColor}
            bg={modalBg}
            boxShadow={footerShadow}
            px={6}
            py={4}
            mt={6}
            flexShrink={0}
            zIndex={10}
          >
            <HStack justify="space-between" spacing={4} w="full">
              {/* Left side - Return info */}
              <HStack spacing={2}>
                <Text fontSize="sm" color={mutedTextColor}>
                  {t('sales.creditNote.summary', {
                    count: getSelectedItemsCount(),
                    amount: formatCurrency(calculateReturnTotal())
                  })}
                </Text>
                <Badge colorScheme="blue" variant="subtle" fontSize="xs">
                  {t('sales.creditNote.label')}
                </Badge>
              </HStack>
              
              {/* Right side - Action buttons */}
              <HStack spacing={3}>
                <Button
                  leftIcon={<FiX />}
                  onClick={handleClose}
                  variant="outline"
                  size="lg"
                  isDisabled={loading}
                  colorScheme="gray"
                  minW="120px"
                >
                  {t('common.cancel')}
                </Button>
                <Button
                  leftIcon={loading ? undefined : <FiSave />}
                  type="submit"
                  colorScheme="red"
                  size="lg"
                  isLoading={loading}
                  loadingText={t('sales.creditNote.processing')}
                  minW="150px"
                  shadow="md"
                  isDisabled={getSelectedItemsCount() === 0}
                  _hover={{
                    shadow: "lg",
                    transform: "translateY(-1px)",
                  }}
                  _active={{
                    transform: "translateY(0)",
                  }}
                >
                  {t('sales.creditNote.create')}
                </Button>
              </HStack>
            </HStack>
          </ModalFooter>
        </form>
      </ModalContent>
    </Modal>
  );
};

export default SalesReturnForm;
