import { useTranslation } from '@/hooks/useTranslation';
import React, { useState, useEffect } from 'react';
import {
    Modal,
    ModalOverlay,
    ModalContent,
    ModalHeader,
    ModalCloseButton,
    ModalBody,
    ModalFooter,
    Button,
    Table,
    Thead,
    Tbody,
    Tr,
    Th,
    Td,
    Text,
    IconButton,
    useToast,
    Box,
    Badge,
    Flex,
    Spinner,
    AlertDialog,
    AlertDialogOverlay,
    AlertDialogContent,
    AlertDialogHeader,
    AlertDialogBody,
    AlertDialogFooter,
    Accordion,
    AccordionItem,
    AccordionButton,
    AccordionPanel,
    AccordionIcon,
    HStack,
    Input,
    FormControl,
    FormLabel,
    useColorModeValue,
} from '@chakra-ui/react';
import { FiTrash2, FiPlus, FiSave, FiX, FiEdit } from 'react-icons/fi';
import { componentTemplateService } from '@/services/bomService';
import { ComponentTemplate } from '@/types/bom';
import ProductService, { Product } from '@/services/productService';
import SearchableSelect from '@/components/common/SearchableSelect';

interface ComponentTemplateManagerModalProps {
    isOpen: boolean;
    onClose: () => void;
}

interface EditableItem {
    component_product_id: number;
    category_str: string;
    requirement_quantity: number;
    base_unit: string;
    notes: string;
}

const ComponentTemplateManagerModal: React.FC<ComponentTemplateManagerModalProps> = ({ isOpen, onClose }) => {
    const { t } = useTranslation();
    const [templates, setTemplates] = useState<ComponentTemplate[]>([]);
    const [loading, setLoading] = useState(false);
    const [deleteId, setDeleteId] = useState<number | null>(null);
    const cancelRef = React.useRef<HTMLButtonElement>(null);
    const toast = useToast();

    // Form state (shared for create and edit)
    const [formMode, setFormMode] = useState<'none' | 'create' | 'edit'>('none');
    const [editingId, setEditingId] = useState<number | null>(null);
    const [formName, setFormName] = useState('');
    const [formDescription, setFormDescription] = useState('');
    const [formItems, setFormItems] = useState<EditableItem[]>([]);
    const [products, setProducts] = useState<Product[]>([]);
    const [productOptions, setProductOptions] = useState<{ id: string | number; name: string }[]>([]);
    const [saving, setSaving] = useState(false);
    const modalBg = useColorModeValue('white', 'var(--bg-secondary)');
    const panelBg = useColorModeValue('white', 'var(--bg-secondary)');
    const sectionBg = useColorModeValue('blue.50', 'whiteAlpha.100');
    const editSectionBg = useColorModeValue('orange.50', 'rgba(237, 137, 54, 0.12)');
    const borderColor = useColorModeValue('gray.200', 'var(--border-color)');
    const textColor = useColorModeValue('gray.700', 'var(--text-primary)');
    const mutedTextColor = useColorModeValue('gray.500', 'var(--text-secondary)');
    const inputBg = useColorModeValue('white', 'var(--bg-secondary)');
    const inputBorderColor = useColorModeValue('gray.300', 'var(--border-color)');
    const hoverBorderColor = useColorModeValue('gray.400', 'gray.500');
    const tableHeadBg = useColorModeValue('gray.50', 'var(--bg-tertiary)');
    const footerBg = useColorModeValue('gray.50', 'whiteAlpha.100');

    const fetchTemplates = async () => {
        setLoading(true);
        try {
            const response = await componentTemplateService.getTemplates();
            if (response.data) {
                setTemplates(response.data);
            }
        } catch (error) {
            console.error('Failed to fetch templates', error);
        } finally {
            setLoading(false);
        }
    };

    const fetchProducts = async () => {
        try {
            const response = await ProductService.getProducts({ limit: 1000 });
            if (response.data) {
                setProducts(response.data);
                setProductOptions(
                    response.data.map((p: Product) => ({ id: p.id, name: `${p.code} - ${p.name}` }))
                );
            }
        } catch (error) {
            console.error('Failed to fetch products', error);
        }
    };

    useEffect(() => {
        if (isOpen) {
            fetchTemplates();
            fetchProducts();
            resetForm();
        }
    }, [isOpen]);

    const handleDelete = async () => {
        if (deleteId === null) return;
        try {
            await componentTemplateService.deleteTemplate(deleteId);
            toast({ title: t('bom.templateDeleted'), status: 'success', isClosable: true });
            if (editingId === deleteId) resetForm();
            fetchTemplates();
        } catch (error: any) {
            toast({ title: t('bom.deleteTemplateFailed'), description: error.message, status: 'error', isClosable: true });
        } finally {
            setDeleteId(null);
        }
    };

    // --- Form handlers ---
    const resetForm = () => {
        setFormMode('none');
        setEditingId(null);
        setFormName('');
        setFormDescription('');
        setFormItems([]);
    };

    const handleStartCreate = () => {
        resetForm();
        setFormMode('create');
    };

    const handleStartEdit = (tpl: ComponentTemplate) => {
        setFormMode('edit');
        setEditingId(tpl.id);
        setFormName(tpl.name);
        setFormDescription(tpl.description || '');
        setFormItems(
            (tpl.items || []).map((item) => ({
                component_product_id: item.component_product_id,
                category_str: item.category_str,
                requirement_quantity: item.requirement_quantity,
                base_unit: item.base_unit,
                notes: item.notes || '',
            }))
        );
    };

    const handleAddItem = () => {
        setFormItems([...formItems, { component_product_id: 0, category_str: '', requirement_quantity: 1, base_unit: '', notes: '' }]);
    };

    const handleRemoveItem = (index: number) => {
        setFormItems(formItems.filter((_, i) => i !== index));
    };

    const handleItemChange = (index: number, field: keyof EditableItem, value: any) => {
        const updated = [...formItems];
        (updated[index] as any)[field] = value;

        if (field === 'component_product_id') {
            const product = products.find((p) => p.id === value);
            if (product) {
                updated[index].base_unit = product.unit || '';
                updated[index].category_str = product.category?.name || '';
            }
        }

        setFormItems(updated);
    };

    const handleSave = async () => {
        if (!formName.trim()) {
            toast({ title: t('bom.templateNameRequired'), status: 'warning', isClosable: true });
            return;
        }
        const validItems = formItems.filter((item) => item.component_product_id > 0 && item.requirement_quantity > 0);
        if (validItems.length === 0) {
            toast({ title: t('bom.itemRequired'), status: 'warning', isClosable: true });
            return;
        }

        setSaving(true);
        try {
            const payload = {
                name: formName.trim(),
                description: formDescription.trim(),
                items: validItems,
            };

            if (formMode === 'edit' && editingId) {
                await componentTemplateService.updateTemplate(editingId, payload);
                toast({ title: t('bom.templateUpdated'), status: 'success', isClosable: true });
            } else {
                await componentTemplateService.createTemplate(payload);
                toast({ title: t('bom.templateSaved'), status: 'success', isClosable: true });
            }

            resetForm();
            fetchTemplates();
        } catch (error: any) {
            toast({ title: t('bom.templateError'), description: error.response?.data?.error || error.message, status: 'error', isClosable: true });
        } finally {
            setSaving(false);
        }
    };

    const formatDate = (dateStr: string) => {
        try {
            return new Date(dateStr).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
        } catch {
            return dateStr;
        }
    };

    // === Shared form component ===
    const renderForm = () => (
        <Box mb={5} p={4} borderWidth="2px" borderRadius="md" borderColor={formMode === 'edit' ? 'orange.300' : 'blue.300'} bg={formMode === 'edit' ? editSectionBg : sectionBg}>
            <Text fontWeight="bold" fontSize="md" mb={3} color={formMode === 'edit' ? 'orange.700' : 'blue.700'}>
                {formMode === 'edit' ? `${t('bom.editTemplate')} · ${formName}` : t('bom.newTemplate')}
            </Text>

            <HStack spacing={4} mb={3}>
                <FormControl isRequired flex={2}>
                    <FormLabel fontSize="sm">{t('bom.templateName')}</FormLabel>
                    <Input size="sm" bg={inputBg} color={textColor} borderColor={inputBorderColor} _hover={{ borderColor: hoverBorderColor }} _focusVisible={{ borderColor: 'blue.400', boxShadow: '0 0 0 1px var(--chakra-colors-blue-400)' }} placeholder={t('bom.nameHint')} value={formName} onChange={(e) => setFormName(e.target.value)} />
                </FormControl>
                <FormControl flex={3}>
                    <FormLabel fontSize="sm">{t('bom.desc')}</FormLabel>
                    <Input size="sm" bg={inputBg} color={textColor} borderColor={inputBorderColor} _hover={{ borderColor: hoverBorderColor }} _focusVisible={{ borderColor: 'blue.400', boxShadow: '0 0 0 1px var(--chakra-colors-blue-400)' }} placeholder={t('bom.optional')} value={formDescription} onChange={(e) => setFormDescription(e.target.value)} />
                </FormControl>
            </HStack>

            <Flex justify="space-between" align="center" mb={2}>
                <Text fontSize="sm" fontWeight="semibold" color={textColor}>{t('bom.parts')}</Text>
                <Button leftIcon={<FiPlus />} size="xs" colorScheme="blue" variant="outline" onClick={handleAddItem}>{t('bom.addComponent')}</Button>
            </Flex>

            {formItems.length === 0 ? (
                <Box textAlign="center" py={3} bg={panelBg} borderRadius="md" borderWidth="1px" borderColor={borderColor}>
                    <Text fontSize="sm" color={mutedTextColor}>{t('bom.noComponents')}</Text>
                </Box>
            ) : (
                <Box overflowX="auto" borderWidth="1px" borderRadius="md" bg={panelBg} borderColor={borderColor}>
                    <Table size="sm" variant="simple">
                        <Thead bg={tableHeadBg}>
                            <Tr>
                                <Th w="35%">{t('bom.material')}</Th>
                                <Th w="15%">{t('bom.category')}</Th>
                                <Th w="12%" isNumeric>{t('bom.required')}</Th>
                                <Th w="12%">{t('bom.unit')}</Th>
                                <Th w="20%">{t('bom.notes')}</Th>
                                <Th w="6%"></Th>
                            </Tr>
                        </Thead>
                        <Tbody>
                            {formItems.map((item, idx) => (
                                <Tr key={idx}>
                                    <Td>
                                        <SearchableSelect
                                            options={productOptions}
                                            value={item.component_product_id ? item.component_product_id.toString() : ''}
                                            onChange={(val) => handleItemChange(idx, 'component_product_id', typeof val === 'string' ? parseInt(val) : val)}
                                            placeholder={t('bom.select')}
                                        />
                                    </Td>
                                    <Td>
                                        <Input size="sm" value={item.category_str} onChange={(e) => handleItemChange(idx, 'category_str', e.target.value)} placeholder={t('bom.category')} bg={inputBg} color={textColor} borderColor={inputBorderColor} _hover={{ borderColor: hoverBorderColor }} _focusVisible={{ borderColor: 'blue.400', boxShadow: '0 0 0 1px var(--chakra-colors-blue-400)' }} />
                                    </Td>
                                    <Td>
                                        <Input size="sm" type="number" min={1} value={item.requirement_quantity} onChange={(e) => handleItemChange(idx, 'requirement_quantity', parseFloat(e.target.value) || 0)} textAlign="right" bg={inputBg} color={textColor} borderColor={inputBorderColor} _hover={{ borderColor: hoverBorderColor }} _focusVisible={{ borderColor: 'blue.400', boxShadow: '0 0 0 1px var(--chakra-colors-blue-400)' }} />
                                    </Td>
                                    <Td>
                                        <Input size="sm" value={item.base_unit} onChange={(e) => handleItemChange(idx, 'base_unit', e.target.value)} placeholder="pcs" bg={inputBg} color={textColor} borderColor={inputBorderColor} _hover={{ borderColor: hoverBorderColor }} _focusVisible={{ borderColor: 'blue.400', boxShadow: '0 0 0 1px var(--chakra-colors-blue-400)' }} />
                                    </Td>
                                    <Td>
                                        <Input size="sm" value={item.notes} onChange={(e) => handleItemChange(idx, 'notes', e.target.value)} placeholder={t('bom.notes')} bg={inputBg} color={textColor} borderColor={inputBorderColor} _hover={{ borderColor: hoverBorderColor }} _focusVisible={{ borderColor: 'blue.400', boxShadow: '0 0 0 1px var(--chakra-colors-blue-400)' }} />
                                    </Td>
                                    <Td>
                                        <IconButton aria-label={t('bom.remove')} icon={<FiTrash2 />} size="xs" colorScheme="red" variant="ghost" onClick={() => handleRemoveItem(idx)} />
                                    </Td>
                                </Tr>
                            ))}
                        </Tbody>
                    </Table>
                </Box>
            )}

            <HStack mt={3} justify="flex-end" spacing={2}>
                <Button size="sm" leftIcon={<FiX />} variant="ghost" onClick={resetForm}>{t('bom.cancel')}</Button>
                <Button
                    size="sm"
                    leftIcon={<FiSave />}
                    colorScheme={formMode === 'edit' ? 'orange' : 'blue'}
                    onClick={handleSave}
                    isLoading={saving}
                    isDisabled={!formName.trim() || formItems.length === 0}
                >
                    {formMode === 'edit' ? t('bom.updateTemplate') : t('bom.storeTemplate')}
                </Button>
            </HStack>
        </Box>
    );

    return (
        <>
            <Modal isOpen={isOpen} onClose={onClose} size="5xl" scrollBehavior="inside">
                <ModalOverlay />
                <ModalContent maxH="90vh" bg={modalBg} border="1px solid" borderColor={borderColor}>
                    <ModalHeader borderBottomWidth="1px" borderColor={borderColor} color={textColor}>
                        <Flex justify="space-between" align="center" pr={8}>
                            <Text>{t('bom.manageParts')}</Text>
                            {formMode === 'none' && (
                                <Button leftIcon={<FiPlus />} size="sm" colorScheme="blue" onClick={handleStartCreate}>
                                    {t('bom.newTemplate')}
                                </Button>
                            )}
                        </Flex>
                    </ModalHeader>
                    <ModalCloseButton />
                    <ModalBody pb={4}>
                        {/* === CREATE / EDIT FORM === */}
                        {formMode !== 'none' && renderForm()}

                        {/* === EXISTING TEMPLATES LIST === */}
                        {loading ? (
                            <Flex justify="center" py={10}><Spinner size="lg" color="blue.500" /></Flex>
                        ) : templates.length === 0 && formMode === 'none' ? (
                            <Box textAlign="center" py={10}>
                                <Text color={mutedTextColor} fontSize="md" mb={3}>{t('bom.emptyTemplates')}</Text>
                                <Button leftIcon={<FiPlus />} colorScheme="blue" size="sm" onClick={handleStartCreate}>{t('bom.firstTemplate')}</Button>
                            </Box>
                        ) : (
                            <Accordion allowMultiple>
                                {templates.map((tpl) => (
                                    <AccordionItem key={tpl.id} border="1px solid" borderColor={editingId === tpl.id ? 'orange.300' : borderColor} borderRadius="md" mb={2}>
                                        <h2>
                                            <Flex align="center">
                                                <AccordionButton flex="1" _expanded={{ bg: sectionBg }}>
                                                    <Flex flex="1" align="center" gap={3}>
                                                        <Text fontWeight="semibold" color={textColor}>{tpl.name}</Text>
                                                        <Badge colorScheme="purple" fontSize="xs">{tpl.items?.length || 0} {t('bom.components')}</Badge>
                                                        <Text fontSize="xs" color={mutedTextColor}>{formatDate(tpl.created_at)}</Text>
                                                    </Flex>
                                                    <AccordionIcon />
                                                </AccordionButton>
                                                <IconButton
                                                    aria-label={t('bom.editTemplate')}
                                                    icon={<FiEdit />}
                                                    size="sm"
                                                    colorScheme="blue"
                                                    variant="ghost"
                                                    onClick={() => handleStartEdit(tpl)}
                                                    ml={1}
                                                />
                                                <IconButton
                                                    aria-label={t('bom.deleteTemplate')}
                                                    icon={<FiTrash2 />}
                                                    size="sm"
                                                    colorScheme="red"
                                                    variant="ghost"
                                                    onClick={() => setDeleteId(tpl.id)}
                                                    mr={2}
                                                />
                                            </Flex>
                                        </h2>
                                        <AccordionPanel pb={4}>
                                            {tpl.description && (
                                                <Text fontSize="sm" color={mutedTextColor} mb={3}>{tpl.description}</Text>
                                            )}
                                            <Box overflowX="auto" borderWidth="1px" borderRadius="md" borderColor={borderColor}>
                                                <Table size="sm" variant="simple">
                                                    <Thead bg={tableHeadBg}>
                                                        <Tr>
                                                            <Th>{t('bom.material')}</Th>
                                                            <Th>{t('bom.category')}</Th>
                                                            <Th isNumeric>{t('bom.required')}</Th>
                                                            <Th>{t('bom.unit')}</Th>
                                                            <Th>{t('bom.notes')}</Th>
                                                        </Tr>
                                                    </Thead>
                                                    <Tbody>
                                                        {tpl.items?.map((item, idx) => (
                                                            <Tr key={item.id ?? idx}>
                                                                <Td>
                                                                    <Text fontSize="sm" fontWeight="medium" color={textColor}>
                                                                        {item.component_product
                                                                            ? `${item.component_product.code ? item.component_product.code + ' - ' : ''}${item.component_product.name}`
                                                                            : `${t('bom.productId')} ${item.component_product_id}`}
                                                                    </Text>
                                                                </Td>
                                                                <Td>
                                                                    <Badge colorScheme="blue" variant="subtle" fontSize="xs">{item.category_str || '—'}</Badge>
                                                                </Td>
                                                                <Td isNumeric>{item.requirement_quantity}</Td>
                                                                <Td>{item.base_unit || '—'}</Td>
                                                                <Td><Text fontSize="xs" color="gray.600">{item.notes || '—'}</Text></Td>
                                                            </Tr>
                                                        ))}
                                                    </Tbody>
                                                </Table>
                                            </Box>
                                        </AccordionPanel>
                                    </AccordionItem>
                                ))}
                            </Accordion>
                        )}
                    </ModalBody>
                    <ModalFooter borderTopWidth="1px" borderColor={borderColor} bg={footerBg}>
                        <Button onClick={onClose}>{t('bom.close')}</Button>
                    </ModalFooter>
                </ModalContent>
            </Modal>

            {/* Delete Confirmation */}
            <AlertDialog isOpen={deleteId !== null} leastDestructiveRef={cancelRef as any} onClose={() => setDeleteId(null)}>
                <AlertDialogOverlay>
                    <AlertDialogContent>
                        <AlertDialogHeader>{t('bom.deleteTemplate')}</AlertDialogHeader>
                        <AlertDialogBody>{t('bom.confirmTemplate')}</AlertDialogBody>
                        <AlertDialogFooter>
                            <Button ref={cancelRef as any} onClick={() => setDeleteId(null)}>{t('bom.cancel')}</Button>
                            <Button colorScheme="red" onClick={handleDelete} ml={3}>{t('bom.delete')}</Button>
                        </AlertDialogFooter>
                    </AlertDialogContent>
                </AlertDialogOverlay>
            </AlertDialog>
        </>
    );
};

export default ComponentTemplateManagerModal;
