import React, { useState, useRef, useEffect } from "react";
import { appChannel, appPrice } from "../utils/appPrice";
import { serviceChargeOf } from "../utils/serviceCharge";
import { findByBarcode, useBarcodeScanner } from "../utils/barcode";
import { withAddons, addonPayload, addonsPerItem } from "../utils/addons";
import AddonPicker from "../component/AddonPicker";
import { tileColor } from "../utils/tileColors";
import { DirectDiscountBox, LoyaltyBox, EMPTY_DIRECT, EMPTY_LOYALTY, directAmount, loyaltyRedemption, loyaltyRequest } from "../component/BillExtras";
import EBillPayButton from "../component/EBillPayButton";
import { sendEBill } from "../utils/eBill";
import MealDetails, { EMPTY_MEAL, mealReason } from "../component/MealDetails";
import EBillBox from "../component/EBillBox";
import { posBill } from "../utils/eBill";
import { DeliveryAppLogo, deliveryAppOf } from "../component/AppLogos";
import { defaultPaymentMethodName } from "../utils/paymentDefaults";
import { friendlyError } from "../utils/friendlyError";
import CashQuickButtons from "../component/CashQuickButtons.jsx";
import { confirmDialog } from "../component/ConfirmDialog";
import {
    Search,
    Filter,
    Package,
    Calendar,
    User,
    Building2,
    FileText,
    Check,
    X,
    Plus,
    Minus,
    AlertTriangle,
    Clock,
    Hash,
    Eye,
    Trash2,
    Send,
    RotateCcw,
    ChevronDown,
    ShoppingCart,
    Utensils,
    CreditCard,
    Receipt,
    Edit3,
    TableProperties,
    ChefHat,
    DollarSign,
    Users
} from "lucide-react";

import POSNavBar from "../component/POSNavBar.jsx";
import POSSidebar from "../component/POSSidebar.jsx";
import axios from "../services/api";
import posService from "../services/posService";
import toast from "react-hot-toast";
import useOutletInfo from "../utils/useOutletInfo";
import { PosPrintout } from "../component/print/ThermalPrint";
import PayLaterPopup, { PayLaterButton } from "../component/PayLaterPopup";
import SaleSectionPicker from "../component/SaleSectionPicker";
import SplitPayment, { splitMethods, startSplit, splitProblem, splitPayload, splitText } from "../component/SplitPayment";
import { FEATURES } from "../utils/features";


export default function POSTableBilling() {
    const outlet = useOutletInfo(); // outlet name/address printed on bills
    const [sidebarOpen, setSidebarOpen] = useState(false);
    const [activeSection] = useState('Table Management');

    // Header Information
    // the logged-in cashier's name (was a sample name "Sarah Johnson", also printed on table bills; as S1-S3)
    const [cashierInfo] = useState(() => {
        const first = localStorage.getItem("firstName");
        const last = localStorage.getItem("lastName");
        const name = (first || last)
            ? `${first || ''} ${last || ''}`.trim()
            : (localStorage.getItem("userName") || localStorage.getItem("username") || "Cashier");
        return {
            name,
            id: localStorage.getItem("userId") || "CSH-005",
            date: new Date().toLocaleDateString(),
            time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        };
    });

    // Table Management
    const [selectedTable, setSelectedTable] = useState('');
    const [tables, setTables] = useState([]);


    // New Table Modal State
    const [showNewTableModal, setShowNewTableModal] = useState(false);
    const [newTableData, setNewTableData] = useState({
        name: '',
        status: 'available',
        seats: ''
    });

    const [productionCenters, setProductionCenters] = useState([]);
    const [targetTableId, setTargetTableId] = useState('');
    const [showTableOptions, setShowTableOptions] = useState(false);   // transfer / status / remark popup
    const [remarkDraft, setRemarkDraft] = useState('');
    const [showCancelVerification, setShowCancelVerification] = useState(false);
    const [verificationCode, setVerificationCode] = useState('');
    const [itemToCancel, setItemToCancel] = useState(null);

    const handleAddTable = async (e) => {
        e.preventDefault();
        try {
            const requestBody = {
                tableName: newTableData.name,
                status: newTableData.status.charAt(0).toUpperCase() + newTableData.status.slice(1),
                seatCount: parseInt(newTableData.seats)
            };
            const response = await axios.post(`/api/pos/v1/table-billing/tables`, requestBody);

            // Map backend response to local state format
            const newTable = {
                id: response.data.id,
                name: response.data.tableName,
                status: (response.data.status || "available").toLowerCase(),
                seats: response.data.seatCount
            };

            setTables([...tables, newTable]);
            setShowNewTableModal(false);
            setNewTableData({ name: '', status: 'available', seats: '' });
        } catch (error) {
            console.error("Error adding table:", error);
            toast.error(friendlyError(error, { fallback: "Failed to add table. Please try again." }));
        }
    };

    const handleOrderItemOrder = async (item) => {
        try {
            const requestBody = {
                tableId: parseInt(selectedTable),
                productId: item.id,
                productName: item.name,
                qty: item.qty,
                unitPrice: item.unitPrice,
                instructions: item.instructions || null,
                isPaid: false
            };
            await axios.post(`/api/pos/v1/table-billing/add-item`, requestBody);
            toast.success(`Item ${item.name} added to table successfully!`);
            fetchTableDetails(); // Refresh billing details
            fetchTodayItems(); // Refresh stock in product grid
        } catch (error) {
            console.error("Error ordering item:", error);
            toast.error("Failed to place order. Please try again.");
        }
    };



    // Product Search and Selection
    const [searchTerm, setSearchTerm] = useState('');
    const [showProductGrid, setShowProductGrid] = useState(true); // products shown at once (was an extra "Show Products" tap)
    // Products Data
    const [products, setProducts] = useState([]);
    const [categories, setCategories] = useState(['All']);
    const [highlightedItemId, setHighlightedItemId] = useState(null);

    // other POS logins at this outlet sell and add items too: reload every 10 s (not while the bill is being paid)
    const liveRefresh = useRef(null);
    liveRefresh.current = () => { fetchTodayItems(); if (!showBillModal) fetchTableDetails(); };
    useEffect(() => {
        const id = setInterval(() => { if (!document.hidden) liveRefresh.current(); }, 10000);
        return () => clearInterval(id);
    }, []);

     const fetchTodayItems = async () => {
         try {
             const outletId = localStorage.getItem("outletId");
             const data = await posService.getTodayItems(outletId);
             
             const mappedData = data.map(item => ({
                 id: item.productId,
                 dayProductionItemId: item.dayProductionItemId,
                 name: item.productName,
                 code: item.productCode,
                 barcode: item.barcode || null,
                 price: item.unitPrice,
                 uberPrice: item.uberPrice,     // empty = the normal price
                 pickmePrice: item.pickmePrice,
                 category: item.categoryName,
                 available: true,
                 fastMoving: item.isFastMoving,
                 description: "",
                 currentQty: item.currentQty,
                 isKotEnabled: item.isKotEnabled,
                 addons: item.addons || []   // add-ons this product takes (client 29 Nov)
             }));
             setProducts(mappedData);
             // Dynamically build categories from backend data
             const uniqueCategoryNames = [...new Set(data.map(item => item.categoryName))].filter(Boolean);
             uniqueCategoryNames.sort((a, b) => a.localeCompare(b));
             setCategories(['All', ...uniqueCategoryNames]);
         } catch (error) {
             console.error("Error fetching items:", error);
         }
     };

     // Fetch items from backend
     useEffect(() => {
         fetchTodayItems();

         const fetchProductionCenters = async () => {
             try {
                 const data = await posService.getProductionCenters();
                 setProductionCenters(data);
             } catch (error) {
                 console.error("Error fetching production centers:", error);
             }
         };
         fetchProductionCenters();
     }, []);

    // Fetch tables from backend
    const fetchTables = async () => {
        try {
            const response = await axios.get(`/api/pos/v1/table-billing/tables`);
            const mappedData = response.data.map(item => ({
                id: item.id,
                name: item.tableName,
                seats: item.seatCount,
                status: (item.status || "available").toLowerCase(),   // an old table may have no status
                remark: item.remark || ''
            }));
            setTables(mappedData);
        } catch (error) {
            console.error("Error fetching tables:", error);
        }
    };

    useEffect(() => {
        fetchTables();
    }, []);




    // Order Management
    const [tableOrders, setTableOrders] = useState({});
    const [currentOrder, setCurrentOrder] = useState([]);

    // Cart: items picked from the product grid sit here first, client-side only - nothing is sent
    // to the backend until they're moved into the table's current order.
    const [cart, setCart] = useState([]);
    const [highlightedCartId, setHighlightedCartId] = useState(null);
    const [movingCartToOrder, setMovingCartToOrder] = useState(false);

    // Payment States
    const [showBillModal, setShowBillModal] = useState(false);
    // Service charge (client 29 Nov): the Admin's %; the cashier ticks it, or not, on each bill (0% = no tick shown)
    const [serviceChargePercent, setServiceChargePercent] = useState(0);
    const [addServiceCharge, setAddServiceCharge] = useState(false);
    useEffect(() => {
        if (!showBillModal || !FEATURES.serviceCharge) return;
        axios.get('/api/pos/v1/service-charge')
            .then((res) => setServiceChargePercent(Number(res.data?.percent) || 0))
            .catch(() => setServiceChargePercent(0));
    }, [showBillModal]);
    const [amountReceived, setAmountReceived] = useState('');
    // split payment: one bill over several methods (e.g. cash + card)
    const [splitMode, setSplitMode] = useState(false);
    const [splitParts, setSplitParts] = useState([]);
    const [splitCashGiven, setSplitCashGiven] = useState('');
    const [freeMealReason, setFreeMealReason] = useState('');
    const [staffId, setStaffId] = useState('');
    const [staffReason, setStaffReason] = useState('');
    const [meal, setMeal] = useState(EMPTY_MEAL);
    const [direct, setDirect] = useState(EMPTY_DIRECT);     // direct discount, needs a Manager's code
    const [loyalty, setLoyalty] = useState(EMPTY_LOYALTY);  // customer loyalty: earn / redeem points
    const [payRef, setPayRef] = useState('');               // card / bank transfer reference
    const [cardLast4, setCardLast4] = useState('');         // card payments: last 4 digits, printed as **** 1234 (owner 12 Nov)   // staff meal: checked Staff ID; free meal: requested by + reason
    const [paymentMethod, setPaymentMethod] = useState('');
    const [saleSection, setSaleSection] = useState('');   // Club / Outlet, required (owner 17 Nov)
    const [showKOTModal, setShowKOTModal] = useState(false);
    const [showSuccessModal, setShowSuccessModal] = useState(false);
    const [generatedBillId, setGeneratedBillId] = useState('');
    const [successPaymentDetails, setSuccessPaymentDetails] = useState({
        amountReceived: 0,
        changeAmount: 0,
        totalAmount: 0
    });
    const [printData, setPrintData] = useState(null);
    const [printPayloadToUse, setPrintPayloadToUse] = useState(null);
    const [lastSaleId, setLastSaleId] = useState(null);

    // Promotion States
    const [promoCode, setPromoCode] = useState('');
    const [appliedPromo, setAppliedPromo] = useState(null);
    const [appliedDiscounts, setAppliedDiscounts] = useState({});
    const [promoScope, setPromoScope] = useState('EVERY'); // 'EVERY', 'TOTAL', 'SELECTED'
    const [selectedPromoItems, setSelectedPromoItems] = useState([]); // Array of item IDs

    // Categories
    const [categoryFilter, setCategoryFilter] = useState('');
    const [paymentMethods, setPaymentMethods] = useState([]);
    const [creditMethod, setCreditMethod] = useState(null);   // Pay Later bills use it (not in the method list)
    const [payLaterOpen, setPayLaterOpen] = useState(false);


    // Initialize table orders
    useEffect(() => {
        setTableOrders({});
    }, []);

    // Fetch payment methods from backend
    useEffect(() => {
        const fetchPaymentMethods = async () => {
            try {
                const response = await axios.get(`/api/pos/v1/payment-methods`);
                // Credit is not a method in the list: it is the "Pay Later" button (client 3 Dec), which takes the customer
                const all = (response.data || []).map(m => ({ ...m, category: m.category || String(m.name || '').trim().toUpperCase().replace(/\s+/g, '_') }));
                setPaymentMethods(all.filter(m => m.category !== 'CREDIT'));
                setCreditMethod(all.find(m => m.category === 'CREDIT') || null);
                if (response.data.length > 0) {
                    setPaymentMethod(defaultPaymentMethodName(response.data)); // Cash first, not alphabetical
                }
            } catch (error) {
                console.error("Error fetching payment methods:", error);
            }
        };

        fetchPaymentMethods();
    }, []);

    useEffect(() => {
        if (!appliedPromo) {
            setAppliedDiscounts({});
            return;
        }

        const discounts = {};
        if (promoScope === 'TOTAL') {
            const currentSubtotal = currentOrder.reduce((sum, item) => sum + item.total, 0);
            currentOrder.forEach(item => {
                if (appliedPromo.type === 'PERCENTAGE') {
                    discounts[item.id] = parseFloat(((item.unitPrice * item.qty * appliedPromo.value) / 100).toFixed(2));
                } else if (appliedPromo.type === 'FLAT') {
                    // Option B: Proportional split across all items
                    const proportion = currentSubtotal > 0 ? (item.unitPrice * item.qty) / currentSubtotal : 0;
                    const itemShare = appliedPromo.value * proportion;
                    discounts[item.id] = parseFloat(itemShare.toFixed(2));
                }
            });
        } else {
            currentOrder.forEach(item => {
                const isSelected = promoScope === 'EVERY' || (promoScope === 'SELECTED' && selectedPromoItems.includes(item.id));
                if (isSelected) {
                    if (appliedPromo.type === 'PERCENTAGE') {
                        discounts[item.id] = parseFloat(((item.unitPrice * item.qty * appliedPromo.value) / 100).toFixed(2));
                    } else if (appliedPromo.type === 'FLAT') {
                        discounts[item.id] = appliedPromo.value;
                    }
                } else {
                    discounts[item.id] = 0;
                }
            });
        }
        setAppliedDiscounts(discounts);
    }, [currentOrder, appliedPromo, promoScope, selectedPromoItems]);


    const fetchTableDetails = async () => {
        fetchTables();   // a table's status (occupied / available) follows its items, so reload it with them
        if (!selectedTable) {
            setCurrentOrder([]);
            return;
        }
        try {
            const response = await axios.get(`/api/pos/v1/table-billing/table-details/${selectedTable}`);
            const mappedItems = (response.data.unpaidItems || []).map(item => ({
                id: item.id,
                productId: item.productId,
                dayProductionItemId: item.dayProductionItemId,
                name: item.productName,
                code: item.productCode || "",
                qty: item.qty,
                unitPrice: item.unitPrice,
                total: item.qty * item.unitPrice,
                instructions: item.instructions || "",
                kotId: item.kotId,
                isKotEnabled: item.isKotEnabled,
                addons: item.addons || [],
                selectedCenterId: item.kotId ? null : (productionCenters[0]?.id || '')
            }));

            setCurrentOrder(mappedItems);
        } catch (error) {
            console.error("Error fetching table details:", error);
            setCurrentOrder([]);
        }
    };

    // Update current order when table selection changes
    useEffect(() => {
        fetchTableDetails();
        fetchTodayItems();
        setCart([]); // the cart is per-table; switching tables shouldn't carry it over
    }, [selectedTable]);

    // Filter products
    const filteredProducts = products.filter(product => {
        // Check if numeric shortcut search
        const trimmedSearch = searchTerm.trim();
        const categoryShortcutIndex = parseInt(trimmedSearch);
        
        if (!isNaN(categoryShortcutIndex) && categoryShortcutIndex > 0 && categoryShortcutIndex < categories.length) {
            const catName = categories[categoryShortcutIndex];
            return product.category === catName && product.available;
        }

        const matchesSearch = product.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
            (product.code && product.code.toLowerCase().includes(searchTerm.toLowerCase())) ||
            (product.barcode && product.barcode.includes(trimmedSearch));
        const matchesCategory = categoryFilter === '' || categoryFilter === 'All' || product.category === categoryFilter;
        return matchesSearch && matchesCategory && product.available;
    });

    // Add item to current order
    const addToOrder = (product, quantity = 1, instructions = '') => {
        if (!selectedTable) {
            toast.error('Please select a table first');
            return;
        }

        // Immediately persist to backend for table management
        const itemToOrder = {
            ...product,
            qty: quantity,
            unitPrice: product.price, // Map price to unitPrice for handleOrderItemOrder
            instructions: instructions
        };
        
        handleOrderItemOrder(itemToOrder);

        // Visual feedback
        setHighlightedItemId(product.id);
        setTimeout(() => setHighlightedItemId(null), 1000);
    };

    // Add a product to the cart (client-side only - not sent to the backend yet).
    // Add-ons (client 29 Nov): a product that takes add-ons asks for them first; each choice is its own cart line
    const [addonFor, setAddonFor] = useState(null);   // { product, qty }
    const pickAndAdd = (product, quantity = 1) => {
        if (!selectedTable) { toast.error('Please select a table first'); return; }
        if (product.addons && product.addons.length > 0) { setAddonFor({ product, qty: quantity }); return; }
        addToCart(product, quantity);
    };
    const lastLineOf = (productId) => [...cart].reverse().find(i => i.id === productId);

    const addToCart = (product, quantity = 1, addons = []) => {
        if (!selectedTable) {
            toast.error('Please select a table first');
            return;
        }
        const line = withAddons(product, addons);

        setCart(prev => {
            const existing = prev.find(i => i.lineId === line.lineId);
            if (existing) {
                return prev.map(i => i.lineId === line.lineId ? { ...i, qty: i.qty + quantity } : i);
            }
            return [...prev, { ...line, qty: quantity, instructions: '' }];
        });

        setHighlightedCartId(line.lineId);
        setTimeout(() => setHighlightedCartId(null), 1000);
    };

    // Barcode scan (client 29 Nov): one scan = one more of that item in the cart
    const addByBarcode = (code) => {
        const product = findByBarcode(products, code);
        if (!product) return toast.error(`No item with barcode ${code} at this outlet.`);
        pickAndAdd(product);
    };
    useBarcodeScanner(addByBarcode, !showBillModal && !showNewTableModal && !addonFor);

    // a product tile's "Enter quantity..." box (product id being typed for, and the amount)
    const [qtyEntry, setQtyEntry] = useState({ id: null, value: '' });
    const addTypedQty = (product) => {
        const n = parseInt(qtyEntry.value, 10);
        if (n > 0) pickAndAdd(product, n);
        setQtyEntry({ id: null, value: '' });
    };

    const updateCartQuantity = (lineId, newQuantity) => {   // a cart line (product + add-ons)
        if (newQuantity <= 0) {
            setCart(prev => prev.filter(i => i.lineId !== lineId));
            return;
        }
        setCart(prev => prev.map(i => i.lineId === lineId ? { ...i, qty: newQuantity } : i));
    };

    const removeCartItem = (lineId) => {
        setCart(prev => prev.filter(i => i.lineId !== lineId));
    };

    // Move everything in the cart into the table's actual order - this is the point items are
    // persisted to the backend (handleOrderItemOrder, unchanged - still the same manual
    // production-center + "Send to Kitchen" flow as before for KOT-enabled items).
    const moveCartToOrder = async () => {
        if (cart.length === 0) {
            toast.error('Cart is empty');
            return;
        }
        setMovingCartToOrder(true);
        try {
            // the whole cart in one request: the server makes one KOT per production center
            const added = await axios.post(`/api/pos/v1/table-billing/add-items`, cart.map(item => ({
                tableId: parseInt(selectedTable),
                productId: item.id,
                productName: item.name,
                qty: item.qty,
                unitPrice: item.price,
                instructions: item.instructions || null,
                addons: addonPayload(item.addons),   // the server checks and prices them
                isPaid: false
            })));
            toast.success(`${cart.length} item(s) added to the table`);
            setCart([]);
            fetchTableDetails();
            fetchTodayItems();
            printProformaAndKots(Array.isArray(added.data) ? added.data : []);
        } catch (error) {
            console.error("Error adding the cart to the table:", error);
            toast.error(error.response?.data?.message || "Failed to add the items to the table");
        } finally {
            setMovingCartToOrder(false);
        }
    };

    // After Add to Order (owner 17 Nov): the proforma of everything on the table so far, then a KOT for the kitchen
    // items just added (only this round, so nothing goes to the kitchen twice). A print failure never undoes the order.
    const printProformaAndKots = async (addedItems) => {
        try {
            const details = await axios.get(`/api/pos/v1/table-billing/table-details/${selectedTable}`);
            const onTable = details.data?.unpaidItems || [];
            const items = onTable.map(item => ({ productName: item.productName, qty: item.qty, unitPrice: item.unitPrice }));
            const sub = onTable.reduce((s, item) => s + Number(item.unitPrice || 0) * item.qty, 0);
            setPrintData({
                type: 'PROFORMA',
                tableName: tables.find(tb => String(tb.id) === String(selectedTable))?.name || details.data?.tableInfo?.tableName,
                cashierName: cashierInfo.name,
                deliveryOption: 'Dine-In',
                items,
                subTotal: sub,
                discount: 0,
                finalTotal: sub,
                kotItems: addedItems.filter(item => item.kotId || item.isKotEnabled).map(item => ({
                    productName: item.productName,
                    qty: item.qty,
                    kotNumber: item.kotNumber,
                    specialInstructions: item.instructions || ""
                })),
            });
            setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => {
                window.print();
                setPrintData(null);
            })), 150);
        } catch (error) {
            console.error("Could not print the proforma / KOT:", error);
            toast.error('Items were added, but the proforma / KOT could not be printed.');
        }
    };

    // Update order item quantity
    const updateOrderQuantity = async (itemId, newQuantity) => {
        if (newQuantity <= 0) {
            removeOrderItem(itemId);
            return;
        }

        try {
            await posService.updateTableItem(itemId, newQuantity, 
                currentOrder.find(item => item.id === itemId)?.instructions);
            fetchTableDetails();
            fetchTodayItems();
        } catch (error) {
            console.error("Error updating quantity:", error);
        }
    };

    // Update order item instructions
    const updateOrderInstructions = async (itemId, instructions) => {
        try {
            const item = currentOrder.find(o => o.id === itemId);
            await posService.updateTableItem(itemId, item.qty, instructions);
            fetchTableDetails();
        } catch (error) {
            console.error("Error updating instructions:", error);
        }
    };

    // Remove item from order
    const removeOrderItem = async (itemId) => {
        try {
            await posService.removeTableItem(itemId);
            fetchTableDetails();
            fetchTodayItems();
        } catch (error) {
            console.error("Error removing item:", error);
            toast.error("Failed to remove item. It might be already sent to KOT.");
        }
    };

    // Calculate totals
    // Uber / PickMe bill: each item at the product's Uber / PickMe price (owner 12 Nov), as the server bills it
    const billChannel = appChannel(paymentMethod);
    const pricedOrder = currentOrder.map(item => {
        const p = billChannel ? appPrice(products.find(x => x.id === item.productId), billChannel, null) : null;
        if (p == null) return item;
        const each = p + addonsPerItem(item.addons);   // add-ons cost the same on an app order
        return { ...item, unitPrice: each, total: each * item.qty };
    });
    const subtotal = pricedOrder.reduce((sum, item) => sum + item.total, 0);
    const promoDiscount = Object.values(appliedDiscounts).reduce((sum, val) => sum + val, 0);
    const directDiscount = directAmount(subtotal - promoDiscount, direct);
    const redemption = loyaltyRedemption(subtotal - promoDiscount - directDiscount, loyalty);
    const totalDiscount = promoDiscount + directDiscount + redemption;
    // no tax on table bills; the service charge is on the bill after discounts, as the server works it out
    const serviceCharge = addServiceCharge && serviceChargePercent > 0 ? serviceChargeOf(subtotal - totalDiscount, serviceChargePercent) : 0;
    const totalPayable = subtotal - totalDiscount + serviceCharge;

    // Promo verification
    const verifyPromo = async () => {
        const code = (promoCode || '').trim().toUpperCase();
        if (!code) return toast.error('Enter a promo code');

        try {
            const response = await axios.get(`/api/pos/v1/promotions/validate?code=${code}`);
            
            const promo = response.data;
            setAppliedPromo({
                id: promo.id,
                code: code,
                type: promo.discountType,
                value: promo.discountValue
            });
            toast.success(`Promo applied: ${promo.discountValue}${promo.discountType === 'PERCENTAGE' ? '%' : ' Rs.'} discount`);
        } catch (error) {
            console.error("Error validating promo:", error);
            toast.error(friendlyError(error, { fallback: "Promotion Expired or Invalid" }));
            removePromo();
        }
    };

    const removePromo = () => {
        setAppliedPromo(null);
        setPromoCode('');
        setAppliedDiscounts({});
    };
    // Generate KOT
    const generateKOT = () => {
        if (currentOrder.length === 0) {
            toast.error('No items in the order');
            return;
        }
        setShowKOTModal(true);
    };

    // Show bill
    const requestBill = () => {
        if (currentOrder.length === 0) {
            toast.error('No items in the order');
            return;
        }
        setShowBillModal(true);
    };

    // Process payment
    const eBillPhoneRef = useRef(null);   // set by Pay & Send E-Bill: the bill goes to this phone once paid
    // one payment at a time: a double click or a second Enter must not make a second bill
    const payingRef = useRef(false);
    const processPayment = async (pl = null) => {
        if (payingRef.current) return;
        payingRef.current = true;
        try {
            return await processPaymentNow(pl);
        } finally {
            payingRef.current = false;
        }
    };
    // pl = Pay Later (client 3 Dec): { method, name, phone, managerCode } - the bill is saved unpaid for that customer
    const processPaymentNow = async (pl = null) => {
        const sm = pl ? false : splitMode;   // a Pay Later bill is never split
        if (!saleSection) {
            toast.error('Tick Club or Outlet for this bill.');
            return;
        }
        if (sm) {
            const problem = splitProblem(splitParts, paymentMethods, totalPayable, splitCashGiven);
            if (problem) {
                toast.error(problem);
                return;
            }
        }
        let receivedAmount = sm ? totalPayable : (parseFloat(amountReceived) || 0);

        const selectedMethod = pl ? pl.method : (paymentMethods.find(m => m.name.toUpperCase() === paymentMethod.toUpperCase()) || null);
        if (!selectedMethod) {
            toast.error('Please select a valid payment method');
            return;
        }
        const isStaffMeal = selectedMethod.category === 'STAFF_MEAL';
        const isFreeMeal = selectedMethod.category === 'FREE_MEAL' || isStaffMeal;   // both no charge
        // only cash is counted: card, transfer, PickMe, Uber pay the bill's total
        if (!sm && selectedMethod.category !== 'CASH') receivedAmount = totalPayable;
        if (!sm && selectedMethod.category === 'CARD' && !payRef.trim()) {
            toast.error('Enter the card transaction reference');
            return;
        }
        if (!sm && selectedMethod.category === 'CARD' && !/^\d{4}$/.test(cardLast4)) {
            toast.error('Enter the last 4 digits of the card');
            return;
        }

        if (!isFreeMeal && receivedAmount < totalPayable) {
            toast.error('Insufficient payment amount');
            return;
        }

        const effectiveReason = mealReason(isStaffMeal ? 'staff' : isFreeMeal ? 'free' : null, meal);

        if (isStaffMeal && !effectiveReason) {
            toast.error('Enter a valid Staff ID and press Check');
            return;
        }
        if (isFreeMeal && !effectiveReason) {
            toast.error('Enter who requested the free meal, the reason and the approval code');
            return;
        }
        if (directDiscount > 0 && !direct.managerCode.trim()) {
            toast.error("A direct discount needs a Manager's code");
            return;
        }
        // the direct discount, spread over the lines by their value (in cents, so it adds up exactly)
        let directLeft = Math.round(directDiscount * 100);
        const directShares = pricedOrder.map((item, i) => {
            const share = i === currentOrder.length - 1 ? directLeft : Math.round(directDiscount * 100 * item.total / (subtotal || 1));
            directLeft -= share;
            return share / 100;
        });
        try {
            const cashierId = localStorage.getItem("userId") || "";

            const requestBody = {
                tableId: parseInt(selectedTable),
                cashierId: cashierId,
                saleSection: saleSection,
                amountReceived: receivedAmount,
                totalAmount: totalPayable,
                managerCode: pl ? pl.managerCode : (isFreeMeal ? (meal.approvalCode || '').trim() : (directDiscount > 0 ? direct.managerCode.trim() : null)),
                addServiceCharge: serviceCharge > 0,   // the server adds the Admin's %
                ...loyaltyRequest(loyalty),
                ...(pl ? { customerPhoneNumber: pl.phone, redeemPoints: false, otp: null } : {}),
                payments: sm ? splitPayload(splitParts) : null,
                paymentMethodId: sm ? Number(splitParts[0].methodId) : selectedMethod.paymentMethodId,
                globalPromotionId: promoScope === 'TOTAL' ? appliedPromo?.id : null,
                items: pricedOrder.map((item, i) => ({
                    dayProductionItemId: item.dayProductionItemId,
                    qty: item.qty,
                    unitPrice: item.unitPrice,
                    freeMealReason: isFreeMeal ? effectiveReason : null,
                    bankTransferCode: !sm && selectedMethod.category === 'CARD' ? `${payRef.trim()} (card **** ${cardLast4})`
                        : !sm && selectedMethod.category === 'BANK_TRANSFER' ? (payRef.trim() || null) : null,
                    discountId: null,
                    manualDiscount: directShares[i],   // this line's share, like POS Sales
                    promotionId: (promoScope === 'EVERY' || (promoScope === 'SELECTED' && selectedPromoItems.includes(item.id))) ? appliedPromo?.id : null,
                    paymentMethodId: sm ? Number(splitParts[0].methodId) : selectedMethod.paymentMethodId,
                    addons: addonPayload(item.addons)   // priced by the server from the product
                }))
            };

            const response = await axios.post(`/api/pos/v1/table-billing/finish-billing`, requestBody);
            const saleData = response.data?.data || response.data;
            setGeneratedBillId(saleData.billNumber || saleData.billId || `BILL-${Date.now()}`);
            setSuccessPaymentDetails({
                amountReceived: saleData.receivedAmount || receivedAmount,
                changeAmount: saleData.changeAmount || Math.max(0, receivedAmount - totalPayable),
                totalAmount: saleData.totalAmount || totalPayable
            });

            const optionStr = pl ? '' : `${paymentMethod || ''}`.toLowerCase();
            const isUberOrPickMe = optionStr.includes('uber') || optionStr.includes('pickme') || optionStr.includes('picme');

            const printPayload = {
                type: 'TAX',
                transactionId: saleData.billNumber || saleData.billId || `BILL-${Date.now()}`,
                waiterName: null,
                cashierName: cashierInfo.name,
                paymentMethod: pl ? 'Pay Later' : sm ? splitText(splitParts, paymentMethods) : paymentMethod,
                payLater: pl ? { name: pl.name, phone: pl.phone } : null,
                deliveryOption: 'Dine-In',
                saleSection: saleSection,
                items: pricedOrder.map(item => ({
                    productName: item.name,
                    qty: item.qty,
                    unitPrice: item.unitPrice
                })),
                subTotal: subtotal,
                discount: totalDiscount,
                serviceCharge: Number(saleData.serviceChargeAmount ?? serviceCharge) || 0,
                serviceChargePercent: serviceChargePercent,
                finalTotal: saleData.totalAmount || totalPayable,
                // cash bills: what the customer gave and the balance handed back
                cardLast4: !sm && selectedMethod.category === 'CARD' ? cardLast4 : null,
                cashGiven: !sm && selectedMethod.category === 'CASH' ? receivedAmount : 0,
                change: !sm && selectedMethod.category === 'CASH' ? Math.max(0, receivedAmount - totalPayable) : 0,
                kotItems: [],   // printed at Add to Order (owner 17 Nov)
                isUberOrPickMe: isUberOrPickMe
            };
            setPrintPayloadToUse(printPayload);
            setDirect(EMPTY_DIRECT);
            setAddServiceCharge(false);
            setLoyalty(EMPTY_LOYALTY);
            setPayRef('');
            setCardLast4('');
            if (eBillPhoneRef.current) {
                const phone = eBillPhoneRef.current;
                eBillPhoneRef.current = null;
                sendEBill(phone, posBill(printPayload, outlet)).then((m) => toast.success(m)).catch((e) => toast.error(e.message));
            }
            setLastSaleId(saleData.saleId);

            // Clear dummy table orders
            setTableOrders(prev => {
                const updated = { ...prev };
                delete updated[selectedTable];
                return updated;
            });

            fetchTables(); // Refresh tables status
            setCurrentOrder([]);
            setSaleSection('');
            fetchTodayItems(); // Refresh stock in product grid
            setSelectedTable('');
            setAmountReceived('');
            setSplitMode(false);
            setSplitParts([]);
            setSplitCashGiven('');
            setFreeMealReason('');
            setStaffId('');
            setStaffReason(''); setMeal(EMPTY_MEAL);
            setPaymentMethod(defaultPaymentMethodName(paymentMethods));
            setShowBillModal(false);
            setShowSuccessModal(true);
            if (pl) toast.success(`Saved as Pay Later for ${pl.name}. Settle it in POS Settlement.`);
            return true;
        } catch (error) {
            console.error("Error processing payment:", error);
            toast.error(friendlyError(error, "Failed to process payment. Please try again."));
        }
    };
    const handlePrintReceipt = async () => {
        try {
            if (lastSaleId) {
                await axios.put(`/api/pos/v1/sales/${lastSaleId}/print-status?printed=true`);
            }
        } catch (error) {
            console.error("Error updating print status:", error);
        }

        setPrintData(printPayloadToUse);
        setTimeout(() => {
            window.print();
            setPrintData(null);
            setShowSuccessModal(false);
        }, 150);
    };


    // the table's remark: kept with the bill when the table is settled (Finance > Table Bills)
    const saveTableRemark = async () => {
        try {
            await axios.put(`/api/pos/v1/table-billing/tables/${selectedTable}/remark`, { remark: remarkDraft });
            toast.success(remarkDraft.trim() ? "Remark saved" : "Remark cleared");
            fetchTables();
            setShowTableOptions(false);
        } catch (error) {
            toast.error(error.response?.data?.message || "Failed to save the remark");
        }
    };

    // delete the selected table (hidden; its sales stay). Not while it has an unpaid order (the server refuses).
    const deleteSelectedTable = async () => {
        const name = tables.find(t => t.id === selectedTable)?.name || '';
        if (!(await confirmDialog(`Delete table ${name}? It will no longer be shown at this outlet.`, { confirmText: "Delete", danger: true }))) return;
        try {
            await axios.delete(`/api/pos/v1/table-billing/tables/${selectedTable}`);
            toast.success(`Table ${name} deleted`);
            setShowTableOptions(false);
            setSelectedTable('');
            fetchTables();
        } catch (error) {
            toast.error(error.response?.data?.message || "Failed to delete the table");
        }
    };

    const handleTransferTable = async () => {
        if (!selectedTable || !targetTableId) return;
        try {
            await posService.transferTable(selectedTable, targetTableId);
            toast.success("Table items transferred successfully!");
            setSelectedTable(targetTableId);
            setTargetTableId('');
            fetchTables();
        } catch (error) {
            console.error("Error transferring table:", error);
            toast.error("Failed to transfer table");
        }
    };

    const handleGenerateKOTForItem = async (item) => {
        if (!item.selectedCenterId) {
            toast.error("Please select a production center");
            return;
        }
        try {
            await posService.generateKOT(item.id, item.selectedCenterId);
            toast.success("KOT generated successfully!");
            fetchTableDetails();
        } catch (error) {
            console.error("Error generating KOT:", error);
            toast.error("Failed to generate KOT");
        }
    };

    const handleCancelKOTRequest = (item) => {
        setItemToCancel(item);
        setShowCancelVerification(true);
    };

    const handleVerifyAndCancelKOT = async () => {
        if (!verificationCode) {
            toast.error("Please enter verification code");
            return;
        }
        try {
            await posService.cancelKOT(itemToCancel.id, verificationCode);
            toast.success("KOT cancelled successfully!");
            setShowCancelVerification(false);
            setVerificationCode('');
            setItemToCancel(null);
            fetchTableDetails();
            fetchTodayItems();
        } catch (error) {
            console.error("Error cancelling KOT:", error);
            toast.error(friendlyError(error, { fallback: "Invalid verification code or failed to cancel KOT" }));
        }
    };

    const handleUpdateTableStatus = async (newStatus) => {
        if (!selectedTable || !newStatus) return;
        try {
            await posService.updateTableStatus(selectedTable, newStatus);
            toast.success(`Table status updated to ${newStatus}`);
            fetchTables();
        } catch (error) {
            console.error("Error updating table status:", error);
            toast.error("Failed to update table status");
        }
    };

    // Get table status color
    const getTableStatusColor = (status) => {
        switch (status) {
            case 'available': return 'bg-success/10 text-success';
            case 'occupied': return 'bg-error/10 text-error';
            case 'reserved': return 'bg-warning/10 text-warning';
            default: return 'bg-line text-fg-secondary';
        }
    };

    return (
        <div className="flex bg-app h-screen overflow-hidden">
            <POSSidebar sidebarOpen={sidebarOpen} />

            <div className="flex-1 flex flex-col h-screen overflow-hidden">
                <POSNavBar
                    sidebarOpen={sidebarOpen}
                    setSidebarOpen={setSidebarOpen}
                    activeSection={activeSection}
                />

                <main className="flex-1 flex flex-col overflow-hidden">
                    <div className="flex-1 p-4 sm:p-6 lg:p-8 overflow-y-auto">
                        <div className="max-w-7xl mx-auto">
                            {/* Header */}
                            <div className="xl:mb-6 mb-4">
                                <div className="flex items-center justify-between mb-6">
                                    <div className="flex items-center gap-2 sm:gap-4 min-w-0 flex-1">
                                        <div className="min-w-0 flex-1">
                                            <h1 className="text-base sm:text-lg md:text-xl font-semibold text-fg truncate">
                                                Table Management
                                            </h1>
                                            <p className="text-xs sm:text-sm text-fg-secondary truncate">
                                                Manage table orders and process payments
                                            </p>
                                        </div>
                                    </div>
                                </div>

                                {/* Cashier Information */}
                                <div className="bg-surface rounded-lg shadow-sm border border-line p-4 xl:mb-6 mb-0">
                                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                                        <div>
                                            <p className="text-[12px] text-fg-secondary mb-1">Cashier Name</p>
                                            <p className="text-[14px] font-[500] text-fg">{cashierInfo.name}</p>
                                        </div>
                                        <div>
                                            <p className="text-[12px] text-fg-secondary mb-1">Date</p>
                                            <p className="text-[14px] font-[500] text-fg">{cashierInfo.date}</p>
                                        </div>
                                        <div>
                                            <p className="text-[12px] text-fg-secondary mb-1">Time</p>
                                            <p className="text-[14px] font-[500] text-fg">{cashierInfo.time}</p>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 xl:gap-6">
                                {/* Order Entry Section */}
                                <div className="xl:col-span-2 space-y-4 xl:space-y-6">
                                    {/* Table Selection */}
                                    <div className="bg-surface rounded-lg shadow-sm border border-line p-4">
                                        <div className="flex items-center justify-between mb-4">
                                            <h3 className="text-[16px] font-[600] text-fg flex items-center gap-2">
                                                <TableProperties size={18} />
                                                Table Selection
                                            </h3>
                                            <div className="flex items-center gap-2">
                                            {selectedTable && (
                                                <button
                                                    onClick={() => { setRemarkDraft(tables.find(t => t.id === selectedTable)?.remark || ''); setShowTableOptions(true); }}
                                                    className="px-3 py-1.5 border border-brand-fg text-brand-fg rounded-lg hover:bg-brand/5 transition-colors text-[13px] font-[500] flex items-center gap-2"
                                                >
                                                    <TableProperties size={16} />
                                                    Table Options
                                                </button>
                                            )}
                                            <button
                                                onClick={() => setShowNewTableModal(true)}
                                                className="px-3 py-1.5 bg-brand text-on-brand rounded-lg hover:bg-brand-hover transition-colors text-[13px] font-[500] flex items-center gap-2"
                                            >
                                                <Plus size={16} />
                                                Add Table
                                            </button>
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                                            {tables.map(table => (
                                                <button
                                                    key={table.id}
                                                    onClick={() => setSelectedTable(table.id)}
                                                    className={`p-3 rounded-lg border-2 transition-all ${selectedTable === table.id
                                                        ? 'border-brand-fg bg-brand/5'
                                                        : 'border-line hover:border-brand-fg/30'
                                                        }`}
                                                >
                                                    <div className="text-center">
                                                        <p className="text-[14px] font-[500] text-fg">{table.name}</p>
                                                        <p className="text-[12px] text-fg-secondary">{table.seats} seats</p>
                                                        <span className={`inline-flex px-2 py-1 text-[12px] font-[500] rounded-full mt-1 ${getTableStatusColor(table.status)}`}>
                                                            {table.status}
                                                        </span>
                                                        {tableOrders[table.id] && (
                                                            <div className="mt-1">
                                                                <span className="text-[12px] bg-brand text-on-brand px-1 rounded">
                                                                    {tableOrders[table.id].length} items
                                                                </span>
                                                            </div>
                                                        )}
                                                    </div>
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    {/* Table Options popup: transfer, status and the table's remark */}
                                    {selectedTable && showTableOptions && (
                                        <div className="fixed inset-0 bg-backdrop bg-opacity-50 z-[9999] flex items-center justify-center p-4">
                                        <div className="bg-elevated rounded-lg shadow-xl w-full max-w-lg p-5">
                                            <div className="flex items-center justify-between mb-4">
                                                <h3 className="text-[16px] font-[600] text-fg">Table Options - {tables.find(t => t.id === selectedTable)?.name}</h3>
                                                <button aria-label="Close" onClick={() => setShowTableOptions(false)} className="p-1 text-fg-secondary hover:bg-subtle rounded">
                                                    <X size={18} />
                                                </button>
                                            </div>
                                            <div className="flex flex-col gap-4">
                                                <div className="flex-1 w-full">
                                                    <label className="block text-[12px] text-fg-secondary mb-1">Transfer to Table</label>
                                                    <div className="flex gap-2">
                                                        <select
                                                            value={targetTableId}
                                                            onChange={(e) => setTargetTableId(e.target.value)}
                                                            className="flex-1 px-3 py-2 border border-line rounded-lg text-[14px] focus:border-brand-fg focus:outline-none bg-surface"
                                                        >
                                                            <option value="">Select available table</option>
                                                            {tables
                                                                .filter(t => t.status === 'available' && String(t.id) !== String(selectedTable))
                                                                .map(t => (
                                                                    <option key={t.id} value={t.id}>{t.name}</option>
                                                                ))}
                                                        </select>
                                                        <button
                                                            onClick={handleTransferTable}
                                                            disabled={!targetTableId}
                                                            className="px-4 py-2 bg-brand text-on-brand rounded-lg hover:bg-brand-hover transition-colors text-[14px] font-[500] disabled:opacity-50"
                                                        >
                                                            Transfer
                                                        </button>
                                                    </div>
                                                </div>

                                                <div className="w-full sm:w-48">
                                                    <label className="block text-[12px] text-fg-secondary mb-1">Update Table Status</label>
                                                    <select
                                                        value={tables.find(t => t.id === selectedTable)?.status || ''}
                                                        onChange={(e) => handleUpdateTableStatus(e.target.value)}
                                                        className="w-full px-3 py-2 border border-line rounded-lg text-[14px] focus:border-brand-fg focus:outline-none bg-surface font-[500]"
                                                    >
                                                        <option value="available">Available</option>
                                                        <option value="occupied">Occupied</option>
                                                        <option value="reserved">Reserved</option>
                                                    </select>
                                                </div>
                                                <div className="w-full">
                                                    <label className="block text-[12px] text-fg-secondary mb-1">Remark</label>
                                                    <textarea
                                                        value={remarkDraft}
                                                        onChange={(e) => setRemarkDraft(e.target.value)}
                                                        maxLength={500}
                                                        rows={3}
                                                        placeholder="e.g. birthday party, VIP guest, bill to company..."
                                                        className="w-full px-3 py-2 border border-line rounded-lg text-[14px] focus:border-brand-fg focus:outline-none resize-none"
                                                    />
                                                    <p className="mt-1 text-[12px] text-fg-secondary">Kept with the bill when the table is settled (Finance &gt; Table Bills).</p>
                                                    <button
                                                        onClick={saveTableRemark}
                                                        className="mt-2 w-full px-4 py-2 bg-brand text-on-brand rounded-lg hover:bg-brand-hover transition-colors text-[14px] font-[500]"
                                                    >
                                                        Save Remark
                                                    </button>
                                                </div>
                                                <button
                                                    onClick={deleteSelectedTable}
                                                    className="w-full px-4 py-2 border border-error text-error rounded-lg hover:bg-error/10 transition-colors text-[14px] font-[500]"
                                                >
                                                    Delete Table
                                                </button>
                                            </div>
                                        </div>
                                        </div>
                                    )}

                                    {/* Product Search & Selection */}
                                    {selectedTable && (
                                        <div className="bg-surface rounded-lg shadow-sm border border-line p-4">
                                            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between mb-4 gap-3">
                                                <h3 className="text-[16px] font-[600] text-fg flex items-center gap-2">
                                                    <Package size={18} />
                                                    Product Selection
                                                </h3>

                                                <button
                                                    onClick={() => setShowProductGrid(!showProductGrid)}
                                                    className="px-3 py-2 border border-line rounded-lg text-fg-secondary hover:bg-subtle transition-colors flex items-center gap-2 w-full sm:w-auto justify-center sm:justify-start"
                                                >
                                                    <Eye size={14} />
                                                    {showProductGrid ? 'Hide' : 'Show'} Products
                                                </button>
                                            </div>


                                            <div className="flex flex-col sm:flex-row gap-3 mb-4">
                                                <div className="flex-1 relative">
                                                    <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-fg-secondary" size={18} />
                                                    <input
                                                        type="text"
                                                    placeholder={FEATURES.barcode ? "Search or scan: name, code, barcode..." : "Search products by name or code..."}
                                                        value={searchTerm}
                                                        onChange={(e) => setSearchTerm(e.target.value)}
                                                    onKeyDown={(e) => {
                                                        const scanned = e.key === 'Enter' && findByBarcode(products, searchTerm);
                                                        if (scanned) { e.preventDefault(); pickAndAdd(scanned); setSearchTerm(''); }
                                                    }}
                                                        className="w-full pl-10 pr-4 py-2 border border-line rounded-lg text-[14px] focus:border-brand-fg focus:outline-none focus:ring-2 focus:ring-brand-fg/10"
                                                    />
                                                </div>
                                                <select
                                                    value={categoryFilter}
                                                    onChange={(e) => setCategoryFilter(e.target.value)}
                                                    className="px-4 py-2 border border-line rounded-lg text-[14px] focus:border-brand-fg focus:outline-none bg-surface"
                                                >
                                                    {categories.map((category, index) => (
                                                        <option key={category} value={category === 'All' ? '' : category}>
                                                            {category} {index > 0 ? `(${index})` : ''}
                                                        </option>
                                                    ))}
                                                </select>
                                            </div>

                                            {(showProductGrid || searchTerm) && (
                                                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 max-h-[30rem] overflow-y-auto pb-1">
                                                    {filteredProducts.map((product, index) => {
                                                        const badge = product.currentQty <= 0 ? { label: 'Out of stock', className: 'bg-error/10 text-error' } : { label: `${product.currentQty} in stock`, className: 'bg-success/10 text-success' };
                                                        const outOfStock = product.currentQty <= 0;
                                                        const colour = tileColor(index);
                                                        const inCart = cart.filter(i => i.id === product.id).reduce((s, i) => s + i.qty, 0);
                                                        return (
                                                            <div
                                                                key={product.id}
                                                                role="button" tabIndex={0}
                                                                onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget && !outOfStock) pickAndAdd(product); }}
                                                                onClick={() => !outOfStock && pickAndAdd(product)}
                                                                className={`relative text-left p-3 rounded-xl border-2 transition-all select-none ${outOfStock
                                                                    ? 'border-transparent bg-subtle opacity-50 cursor-not-allowed'
                                                                    : `cursor-pointer active:scale-[0.97] ${inCart > 0 ? 'border-brand-fg bg-brand/5' : `border-transparent ${colour.tint} hover:border-brand-fg/30 hover:shadow-sm`}`
                                                                    }`}
                                                            >
                                                                {!outOfStock && <span aria-hidden="true" className={`absolute left-0 top-3 bottom-3 w-1.5 rounded-r ${colour.stripe}`} />}
                                                                <div className="flex items-start justify-between gap-2 mb-1.5">
                                                                    <p className="text-[14px] font-[600] text-fg leading-tight line-clamp-2">{product.name}</p>
                                                                    
                                                                </div>
                                                                <p className="text-[16px] font-[700] text-brand-fg mb-1.5">{product.price > 0 ? `Rs. ${product.price}` : `U/P Rs. ${product.uberPrice || product.pickmePrice || 0}`}</p>
                                                                <div className="flex items-center justify-between gap-2">
                                                                    <span className="text-[12px] text-fg-muted truncate">{product.code}</span>
                                                                    <span className={`text-[12px] font-[600] px-1.5 py-0.5 rounded-full whitespace-nowrap ${badge.className}`}>
                                                                        {badge.label}
                                                                    </span>
                                                                </div>
                                                                {/* one row: -/qty/+ once in the cart, otherwise an exact quantity */}
                                                                {!outOfStock && (inCart > 0 ? (
                                                                    <div className="mt-2 flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                                                                        <button type="button" onClick={() => { const l = lastLineOf(product.id); if (l) updateCartQuantity(l.lineId, l.qty - 1); }} aria-label={`One less ${product.name}`}
                                                                            className="w-9 h-9 flex-shrink-0 flex items-center justify-center rounded-lg bg-brand text-on-brand hover:bg-brand-hover">
                                                                            <Minus size={15} />
                                                                        </button>
                                                                        <input type="number" min="0" value={inCart} aria-label={`${product.name} quantity`}
                                                                            onChange={(e) => { const l = lastLineOf(product.id); if (l) updateCartQuantity(l.lineId, (parseInt(e.target.value, 10) || 0) - (inCart - l.qty)); }}
                                                                            className="flex-1 min-w-0 h-9 rounded-lg border border-brand-fg/40 text-center text-[15px] font-[700] text-brand-fg bg-surface focus:outline-none focus:border-brand-fg" />
                                                                        <button type="button" onClick={() => pickAndAdd(product)} aria-label={`One more ${product.name}`}
                                                                            className="w-9 h-9 flex-shrink-0 flex items-center justify-center rounded-lg bg-brand text-on-brand hover:bg-brand-hover">
                                                                            <Plus size={15} />
                                                                        </button>
                                                                    </div>
                                                                ) : qtyEntry.id === product.id ? (
                                                                    <div className="mt-2 flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                                                                        <input type="number" min="1" autoFocus value={qtyEntry.value} placeholder="Qty"
                                                                            onChange={(e) => setQtyEntry({ id: product.id, value: e.target.value })}
                                                                            onKeyDown={(e) => { if (e.key === 'Enter') addTypedQty(product); if (e.key === 'Escape') setQtyEntry({ id: null, value: '' }); }}
                                                                            className="flex-1 min-w-0 h-9 px-2 rounded-lg border border-line text-[14px] bg-surface focus:outline-none focus:border-brand-fg" />
                                                                        <button type="button" onClick={() => addTypedQty(product)}
                                                                            className="h-9 px-3 rounded-lg bg-brand text-on-brand text-[13px] font-[500]">Add</button>
                                                                    </div>
                                                                ) : (
                                                                    <button type="button" onClick={(e) => { e.stopPropagation(); setQtyEntry({ id: product.id, value: '' }); }}
                                                                        className="mt-2 w-full h-9 text-[12px] text-fg-secondary hover:text-brand-fg hover:bg-surface border border-dashed border-line rounded-lg transition-colors">
                                                                        Enter quantity...
                                                                    </button>
                                                                ))}
                                                            </div>
                                                        );
                                                    })}
                                                    {filteredProducts.length === 0 && (
                                                        <div className="col-span-full text-center py-8">
                                                            <Package size={32} className="text-fg-muted mx-auto mb-2" />
                                                            <p className="text-[14px] text-fg-secondary">No products found</p>
                                                        </div>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    {/* Cart: picked items land here first; nothing is sent to the
                                        backend until "Add to Order" is pressed. */}
                                    {selectedTable && (
                                        <div className="bg-surface rounded-lg shadow-sm border border-line">
                                            <div className="p-4 border-b border-line flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3">
                                                <h3 className="text-[16px] font-[600] text-fg flex items-center gap-2">
                                                    <ShoppingCart size={18} />
                                                    Cart
                                                </h3>
                                                <button
                                                    onClick={moveCartToOrder}
                                                    disabled={cart.length === 0 || movingCartToOrder}
                                                    className="px-4 py-2 bg-brand text-on-brand rounded-lg hover:bg-brand-hover transition-colors text-[13px] font-[500] disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                                                >
                                                    <Utensils size={14} />
                                                    {movingCartToOrder ? 'Adding to Order...' : 'Add to Order'}
                                                </button>
                                            </div>

                                            <div className="px-2">
                                                {cart.length > 0 ? (
                                                    <div className="overflow-x-auto">
                                                        <table className="w-full">
                                                            <thead className="bg-subtle">
                                                                <tr>
                                                                    <th className="text-left px-4 py-3 text-[12px] font-[600] text-fg">Item</th>
                                                                    <th className="text-center px-4 py-3 text-[12px] font-[600] text-fg">Qty</th>
                                                                    <th className="text-right px-4 py-3 text-[12px] font-[600] text-fg">Unit Price</th>
                                                                    <th className="text-right px-4 py-3 text-[12px] font-[600] text-fg">Total</th>
                                                                    <th className="text-center px-4 py-3 text-[12px] font-[600] text-fg">Actions</th>
                                                                </tr>
                                                            </thead>
                                                            <tbody>
                                                                {cart.map((item) => (
                                                                    <tr key={item.lineId} className={`border-b border-line transition-all ${highlightedCartId === item.lineId ? 'pulse-item bg-brand/5' : 'hover:bg-subtle'}`}>
                                                                        <td className="px-4 py-3">
                                                                            <div>
                                                                                <p className="text-[14px] font-[500] text-fg">{item.name}</p>
                                                                                <p className="text-[12px] text-fg-secondary">{item.code}</p>
                                                                            </div>
                                                                        </td>
                                                                        <td className="px-4 py-3">
                                                                            <div className="flex items-center justify-center gap-1">
                                                                                <button aria-label="Decrease quantity"
                                                                                    onClick={() => updateCartQuantity(item.lineId, item.qty - 1)}
                                                                                    className="w-10 h-10 flex items-center justify-center border border-line rounded text-fg-secondary hover:bg-subtle"
                                                                                >
                                                                                    <Minus size={16} />
                                                                                </button>
                                                                                <span className="w-8 text-center text-[14px] font-[500] text-fg">
                                                                                    {item.qty}
                                                                                </span>
                                                                                <button aria-label="Increase quantity"
                                                                                    onClick={() => updateCartQuantity(item.lineId, item.qty + 1)}
                                                                                    className="w-10 h-10 flex items-center justify-center border border-line rounded text-fg-secondary hover:bg-subtle"
                                                                                >
                                                                                    <Plus size={16} />
                                                                                </button>
                                                                            </div>
                                                                        </td>
                                                                        <td className="px-4 py-3 text-right">
                                                                            <span className="text-[14px] font-[500] text-fg">Rs. {item.price}</span>
                                                                        </td>
                                                                        <td className="px-4 py-3 text-right">
                                                                            <span className="text-[14px] font-[600] text-brand-fg">Rs. {(item.price * item.qty).toFixed(2)}</span>
                                                                        </td>
                                                                        <td className="px-4 py-3">
                                                                            <div className="flex items-center justify-center">
                                                                                <button aria-label="Delete"
                                                                                    onClick={() => removeCartItem(item.lineId)}
                                                                                    className="p-1 text-error hover:bg-error/10 rounded transition-colors"
                                                                                >
                                                                                    <Trash2 size={16} />
                                                                                </button>
                                                                            </div>
                                                                        </td>
                                                                    </tr>
                                                                ))}
                                                            </tbody>
                                                        </table>
                                                    </div>
                                                ) : (
                                                    <div className="text-center py-8">
                                                        <ShoppingCart size={40} className="text-fg-muted mx-auto mb-2" />
                                                        <p className="text-[13px] text-fg-secondary">Cart is empty</p>
                                                        <p className="text-[12px] text-fg-secondary mt-1">Click a product above to add it here</p>
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    )}

                                </div>

                                {/* Order Summary & Payment */}
                                <div className="xl:col-span-1">
                                    <div className="sticky top-0 space-y-4 xl:space-y-6">
                                        {/* Current Table Order */}
                                        {selectedTable && (
                                            <div className="bg-surface rounded-lg shadow-sm border border-line">
                                                <div className="p-4 border-b border-line flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3">
                                                    <h3 className="text-[16px] font-[600] text-fg flex items-center gap-2">
                                                        <Utensils size={18} />
                                                        Current Order - {tables.find(t => t.id === selectedTable)?.name}
                                                    </h3>
                                                    {tables.find(t => t.id === selectedTable)?.remark && (
                                                        <p className="text-[13px] text-fg-secondary italic break-words">Remark: {tables.find(t => t.id === selectedTable).remark}</p>
                                                    )}

                                                    {currentOrder.length > 0 && (
                                                        <button
                                                            onClick={generateKOT}
                                                            className="px-4 py-2 bg-plum-solid text-on-brand rounded-lg hover:bg-plum-solid transition-colors text-[14px] font-[500] flex items-center gap-2 w-full sm:w-auto justify-center sm:justify-start"
                                                        >
                                                            <ChefHat size={16} />
                                                            Generate KOT
                                                        </button>
                                                    )}
                                                </div>


                                                <div className="px-2">
                                                    {currentOrder.length > 0 ? (
                                                        <ul className="space-y-2 p-2">
                                                            {currentOrder.map((item, gi) => (
                                                                <li key={item.id} className={`px-3 py-3 rounded-lg border-l-4 transition-all ${tileColor(gi).edge} ${highlightedItemId === item.id ? 'pulse-item bg-brand/5' : tileColor(gi).tint}`}>
                                                                    <div className="flex items-start justify-between gap-3">
                                                                        <div className="min-w-0">
                                                                            <p className="text-[14px] font-[500] text-fg break-words">{item.name}</p>
                                                                            <p className="text-[13px] text-fg-secondary">{item.qty} × Rs. {item.unitPrice}</p>
                                                                        </div>
                                                                        <span className="text-[14px] font-[600] text-brand-fg whitespace-nowrap">Rs. {item.total}</span>
                                                                    </div>
                                                                    <div className="mt-2 flex items-center justify-between gap-2">
                                                                        <div className="flex items-center gap-1">
                                                                            <button aria-label={`One less ${item.name}`}
                                                                                onClick={() => updateOrderQuantity(item.id, item.qty - 1)}
                                                                                className="w-9 h-9 flex items-center justify-center border border-line rounded-lg text-fg-secondary hover:bg-hover"
                                                                            >
                                                                                <Minus size={16} />
                                                                            </button>
                                                                            <span className="w-8 text-center text-[14px] font-[600] text-fg">{item.qty}</span>
                                                                            <button aria-label={`One more ${item.name}`}
                                                                                onClick={() => updateOrderQuantity(item.id, item.qty + 1)}
                                                                                className="w-9 h-9 flex items-center justify-center border border-line rounded-lg text-fg-secondary hover:bg-hover"
                                                                            >
                                                                                <Plus size={16} />
                                                                            </button>
                                                                        </div>
                                                                        <div className="flex items-center gap-2">
                                                                            {item.isKotEnabled && (!item.kotId ? (
                                                                                <button
                                                                                    className="h-9 px-3 bg-plum-solid text-on-brand rounded-lg hover:bg-plum-solid transition-colors text-[13px] font-[500] flex items-center gap-1"
                                                                                    onClick={() => handleGenerateKOTForItem(item)}
                                                                                >
                                                                                    <ChefHat size={14} />
                                                                                    KOT
                                                                                </button>
                                                                            ) : (
                                                                                <button
                                                                                    className="h-9 px-3 bg-error-solid text-on-brand rounded-lg hover:bg-error-solid transition-colors text-[13px] font-[500]"
                                                                                    onClick={() => handleCancelKOTRequest(item)}
                                                                                >
                                                                                    Cancel KOT
                                                                                </button>
                                                                            ))}
                                                                            <button aria-label={`Remove ${item.name}`}
                                                                                onClick={() => removeOrderItem(item.id)}
                                                                                disabled={!!item.kotId}
                                                                                title={item.kotId ? "Already sent to the kitchen - use Cancel KOT" : "Remove from order"}
                                                                                className="w-9 h-9 flex items-center justify-center text-error hover:bg-error/10 rounded-lg transition-colors disabled:opacity-30"
                                                                            >
                                                                                <Trash2 size={16} />
                                                                            </button>
                                                                        </div>
                                                                    </div>
                                                                    {item.isKotEnabled && (
                                                                        <select
                                                                            aria-label={`Kitchen for ${item.name}`}
                                                                            value={item.selectedCenterId || ''}
                                                                            onChange={(e) => {
                                                                                const val = e.target.value;
                                                                                setCurrentOrder(prev => prev.map(o => o.id === item.id ? { ...o, selectedCenterId: val } : o));
                                                                            }}
                                                                            disabled={!!item.kotId}
                                                                            className="mt-2 w-full px-2 py-2 border border-line rounded-lg text-[13px] focus:border-brand-fg focus:outline-none disabled:bg-subtle"
                                                                        >
                                                                            <option value="">Select kitchen / production center</option>
                                                                            {productionCenters.map(pc => (
                                                                                <option key={pc.id} value={pc.id}>{pc.centerName}</option>
                                                                            ))}
                                                                        </select>
                                                                    )}
                                                                </li>
                                                            ))}
                                                        </ul>
                                                    ) : (
                                                        <div className="text-center py-12">
                                                            <Utensils size={48} className="text-fg-muted mx-auto mb-3" />
                                                            <p className="text-[14px] text-fg-secondary">No items in the order</p>
                                                            <p className="text-[12px] text-fg-secondary mt-1">Add items to start building the order</p>
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        )}
                                        {/* Order Summary */}
                                        {selectedTable && currentOrder.length > 0 && (
                                            <div className="bg-surface rounded-lg shadow-sm border border-line p-4">
                                                <h3 className="text-[16px] font-[600] text-fg mb-4 flex items-center gap-2">
                                                    <Receipt size={18} />
                                                    Order Summary
                                                </h3>

                                                <div className="space-y-3 mb-4">
                                                    <div className="flex justify-between text-[14px]">
                                                        <span className="text-fg-secondary">Items:</span>
                                                        <span className="font-[500] text-fg">{currentOrder.length}</span>
                                                    </div>
                                                    <div className="flex justify-between text-[14px]">
                                                        <span className="text-fg-secondary">Subtotal:</span>
                                                        <span className="font-[500] text-fg">Rs. {subtotal}</span>
                                                    </div>
                                                    <div className="border-t border-line pt-3">
                                                        <div className="flex justify-between text-[16px]">
                                                            <span className="text-fg font-[600]">Total Payable:</span>
                                                            <span className="font-[600] text-brand-fg">Rs. {totalPayable.toFixed(2)}</span>
                                                        </div>
                                                    </div>
                                                </div>


                                                <div className="space-y-3">
                                                    <button
                                                        onClick={requestBill}
                                                        className="w-full px-4 py-3 bg-brand text-on-brand rounded-lg hover:bg-brand-hover transition-colors text-[14px] font-[500] flex items-center justify-center gap-2"
                                                    >
                                                        <Receipt size={16} />
                                                        Request Bill
                                                    </button>

                                                    <button
                                                        onClick={async () => {
                                                            if (currentOrder.length === 0) return;
                                                            const ok = await confirmDialog(
                                                                `Remove all ${currentOrder.length} item${currentOrder.length === 1 ? "" : "s"} from this table's order?`,
                                                                { title: "Clear this order?", confirmText: "Clear order", danger: true });
                                                            if (ok) setCurrentOrder([]);
                                                        }}
                                                        className="w-full px-4 py-3 border border-line text-fg-secondary rounded-lg hover:bg-subtle transition-colors text-[14px] font-[500] flex items-center justify-center gap-2"
                                                    >
                                                        <RotateCcw size={16} />
                                                        Clear Order
                                                    </button>
                                                </div>
                                            </div>
                                        )}

                                        {/* Table Status Overview */}
                                        <div className="bg-surface rounded-lg shadow-sm border border-line p-4">
                                            <h3 className="text-[16px] font-[600] text-fg mb-4 flex items-center gap-2">
                                                <Users size={18} />
                                                Table Overview
                                            </h3>

                                            <div className="space-y-3">
                                                <div className="flex justify-between text-[14px]">
                                                    <span className="text-fg-secondary">Total Tables:</span>
                                                    <span className="font-[500] text-fg">{tables.length}</span>
                                                </div>
                                                <div className="flex justify-between text-[14px]">
                                                    <span className="text-fg-secondary">Available:</span>
                                                    <span className="font-[500] text-success">
                                                        {tables.filter(t => t.status === 'available').length}
                                                    </span>
                                                </div>
                                                <div className="flex justify-between text-[14px]">
                                                    <span className="text-fg-secondary">Occupied:</span>
                                                    <span className="font-[500] text-error">
                                                        {tables.filter(t => t.status === 'occupied').length}
                                                    </span>
                                                </div>
                                                <div className="flex justify-between text-[14px]">
                                                    <span className="text-fg-secondary">Reserved:</span>
                                                    <span className="font-[500] text-warning">
                                                        {tables.filter(t => t.status === 'reserved').length}
                                                    </span>
                                                </div>
                                            </div>
                                        </div>

                                        {/* Quick Actions */}
                                        {!selectedTable && (
                                            <div className="bg-surface rounded-lg shadow-sm border border-line p-4">
                                                <h3 className="text-[16px] font-[600] text-fg mb-4">Quick Start</h3>
                                                <div className="text-center py-6">
                                                    <TableProperties size={48} className="text-fg-muted mx-auto mb-3" />
                                                    <p className="text-[14px] text-fg-secondary mb-2">Select a table to start taking orders</p>
                                                    <p className="text-[12px] text-fg-secondary">Choose from available tables above</p>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </main>
            </div>

            {/* KOT Modal */}
            {showKOTModal && (
                <div className="fixed inset-0 bg-backdrop bg-opacity-50 z-[9999] flex items-center justify-center p-4">
                    <div className="bg-elevated rounded-lg shadow-xl w-full max-w-md max-h-[90vh] overflow-y-auto">
                        <div className="p-6">
                            <div className="text-center mb-6">
                                <div className="w-16 h-16 bg-plum/10 rounded-full flex items-center justify-center mx-auto mb-4">
                                    <ChefHat size={32} className="text-plum" />
                                </div>
                                <h3 className="text-[18px] font-[600] text-fg mb-2">Generate KOT</h3>
                                <p className="text-[14px] text-fg-secondary">
                                    Kitchen Order Ticket for {tables.find(t => t.id === selectedTable)?.name}
                                </p>
                            </div>

                            <div className="bg-subtle rounded-lg p-4 mb-6">
                                <div className="text-center mb-4">
                                    <p className="text-[12px] text-fg-secondary">KOT #{Date.now()}</p>
                                    <p className="text-[14px] font-[500] text-fg">
                                        {tables.find(t => t.id === selectedTable)?.name}
                                    </p>
                                    <p className="text-[12px] text-fg-secondary">{new Date().toLocaleString()}</p>
                                </div>

                                <div className="space-y-2">
                                    {currentOrder.map(item => (
                                        <div key={item.id} className="flex justify-between text-[12px]">
                                            <span className="flex-1">{item.name}</span>
                                            <span className="w-8 text-center">x{item.qty}</span>
                                            {item.instructions && (
                                                <span className="text-fg-secondary text-[12px]">({item.instructions})</span>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            </div>

                            <div className="flex flex-col sm:flex-row gap-3">
                                <button
                                    onClick={() => setShowKOTModal(false)}
                                    className="flex-1 px-4 py-3 border border-line text-fg-secondary rounded-lg hover:bg-subtle transition-colors w-full"
                                >
                                    Cancel
                                </button>

                                <button
                                    onClick={() => {
                                        setShowKOTModal(false);
                                        toast.success('KOT sent to kitchen!');
                                    }}
                                    className="flex-1 px-4 py-3 bg-plum-solid text-on-brand rounded-lg hover:bg-plum-solid transition-colors flex items-center justify-center gap-2 w-full"
                                >
                                    <Send size={16} />
                                    Send to Kitchen
                                </button>
                            </div>

                        </div>
                    </div>
                </div>
            )}

            {/* Bill Modal */}
            {addonFor && (
                <AddonPicker
                    product={addonFor.product}
                    qty={addonFor.qty}
                    onCancel={() => setAddonFor(null)}
                    onConfirm={(addons) => { const { product, qty } = addonFor; setAddonFor(null); addToCart(product, qty, addons); }}
                />
            )}
            {showBillModal && (
                <div className="fixed inset-0 bg-backdrop bg-opacity-50 z-[9999] flex items-center justify-center p-4">
                    <div className="bg-elevated rounded-lg shadow-xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
                        <div className="p-6">
                            <div className="text-center mb-6">
                                <div className="w-16 h-16 bg-brand/10 rounded-full flex items-center justify-center mx-auto mb-4">
                                    <Receipt size={32} className="text-brand-fg" />
                                </div>
                                <h3 className="text-[18px] font-[600] text-fg mb-2">Process Payment</h3>
                                <p className="text-[14px] text-fg-secondary">
                                    Complete the payment for {tables.find(t => t.id === selectedTable)?.name}
                                </p>
                            </div>

                            {/* Bill Summary */}
                            <div className="bg-subtle rounded-lg p-4 mb-6">
                                <h4 className="text-[14px] font-[500] text-fg mb-3">Bill Summary</h4>

                                <div className="space-y-2 mb-4">
                                    {currentOrder.map(item => (
                                        <div key={item.id} className="flex items-center gap-2 text-[12px]">
                                            {promoScope === 'SELECTED' && (
                                                <input
                                                    type="checkbox"
                                                    checked={selectedPromoItems.includes(item.id)}
                                                    onChange={() => {
                                                        setSelectedPromoItems(prev => 
                                                            prev.includes(item.id) 
                                                                ? prev.filter(id => id !== item.id) 
                                                                : [...prev, item.id]
                                                        );
                                                    }}
                                                    className="w-3 h-3 accent-brand"
                                                />
                                            )}
                                            <span className="flex-1">{item.name} x{item.qty}</span>
                                            <span className="font-[500]">Rs. {item.total}</span>
                                        </div>
                                    ))}
                                </div>

                                <div className="border-t border-line pt-3 space-y-2">
                                    <div className="flex justify-between text-[14px]">
                                        <span className="text-fg-secondary">Subtotal:</span>
                                        <span className="font-[500]">Rs. {subtotal}</span>
                                    </div>
                                    {totalDiscount > 0 && (
                                        <div className="flex justify-between text-[14px] text-error">
                                            <span>Discount:</span>
                                            <span className="font-[500]">-Rs. {totalDiscount.toFixed(2)}</span>
                                        </div>
                                    )}
                                    {FEATURES.serviceCharge && serviceChargePercent > 0 && (
                                        <label className="flex justify-between items-center gap-3 text-[14px] cursor-pointer">
                                            <span className="flex items-center gap-2">
                                                <input
                                                    type="checkbox"
                                                    checked={addServiceCharge}
                                                    onChange={(e) => setAddServiceCharge(e.target.checked)}
                                                    className="w-4 h-4 accent-brand"
                                                />
                                                <span className="text-fg">Add service charge ({serviceChargePercent}%)</span>
                                            </span>
                                            <span className="font-[500]">{serviceCharge > 0 ? `Rs. ${serviceCharge.toFixed(2)}` : ''}</span>
                                        </label>
                                    )}
                                    <div className="flex justify-between text-[16px] font-[600] border-t border-line pt-2">
                                        <span className="text-fg">Total:</span>
                                        <span className="text-brand-fg">Rs. {totalPayable.toFixed(2)}</span>
                                    </div>
                                </div>
                            </div>

                            {/* Direct discount and customer loyalty, as at POS Sales (the promo code is hidden) */}
                            <div className="mb-6 space-y-4">
                                <DirectDiscountBox base={subtotal - promoDiscount} value={direct} onChange={setDirect} />
                                <LoyaltyBox payable={subtotal - promoDiscount - directDiscount} value={loyalty} onChange={setLoyalty} />
                            </div>
                            {/* Promo Section (hidden) */}
                            <div className="mb-6" hidden>
                                <label className="block text-[14px] font-[500] text-fg mb-2">Discount / Promo</label>
                                <div className="flex gap-2">
                                    <div className="relative flex-1">
                                        <input
                                            type="text"
                                            placeholder="Enter promo code"
                                            value={promoCode}
                                            onChange={(e) => setPromoCode(e.target.value)}
                                            disabled={!!appliedPromo}
                                            className="w-full px-3 py-2 border border-line rounded-lg text-[14px] focus:border-brand-fg focus:outline-none disabled:bg-subtle disabled:text-fg-muted"
                                        />
                                        {appliedPromo && (
                                            <div className="absolute right-3 top-1/2 transform -translate-y-1/2 flex items-center gap-1 text-success text-[12px] font-[500]">
                                                <Check size={14} />
                                                Applied
                                            </div>
                                        )}
                                    </div>
                                    {appliedPromo ? (
                                        <button
                                            onClick={removePromo}
                                            className="px-4 py-2 bg-hover text-error rounded-lg hover:bg-error/20 transition-colors text-[14px] font-[500]"
                                        >
                                            Remove
                                        </button>
                                    ) : (
                                        <button
                                            onClick={verifyPromo}
                                            className="px-4 py-2 bg-brand text-on-brand rounded-lg hover:bg-brand-hover transition-colors text-[14px] font-[500]"
                                        >
                                            Apply
                                        </button>
                                    )}
                                </div>
                                {appliedPromo && (
                                    <div className="mt-4">
                                        <h4 className="text-[13px] font-[500] text-fg mb-2">Discount Scope</h4>
                                        <div className="flex gap-2 p-1 bg-subtle rounded-md border border-line">
                                            {[
                                                { id: 'EVERY', label: 'Every Item' },
                                                { id: 'TOTAL', label: 'Full Total' },
                                                { id: 'SELECTED', label: 'Selected' }
                                            ].map(scope => (
                                                <button
                                                    key={scope.id}
                                                    onClick={() => setPromoScope(scope.id)}
                                                    className={`flex-1 py-1 px-2 rounded-md text-[12px] font-[500] transition-all ${
                                                        promoScope === scope.id 
                                                            ? 'bg-surface text-brand-fg shadow-sm' 
                                                            : 'text-fg-secondary hover:text-fg'
                                                    }`}
                                                >
                                                    {scope.label}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                            {/* Payment Section */}
                            <div className="space-y-4 mb-6">
                                <SaleSectionPicker value={saleSection} onChange={setSaleSection} className="p-3 rounded-lg border border-line" />

                                {splitMethods(paymentMethods).length > 1 && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const on = !splitMode;
                                            setSplitMode(on);
                                            setSplitParts(on ? startSplit(paymentMethods, totalPayable) : []);
                                            setSplitCashGiven('');
                                        }}
                                        className={`w-full p-3 border rounded-lg text-left text-[14px] transition-colors ${splitMode ? 'border-brand-fg bg-brand/5 text-brand-fg font-[500]' : 'border-line hover:border-brand-fg/30 text-fg'}`}
                                    >
                                        {splitMode ? 'Split payment is on (tap to pay with one method)' : 'Split payment (e.g. cash + card)'}
                                    </button>
                                )}
                                {splitMode && (
                                    <SplitPayment
                                        methods={paymentMethods}
                                        total={totalPayable}
                                        parts={splitParts}
                                        onChange={setSplitParts}
                                        cashGiven={splitCashGiven}
                                        onCashGiven={setSplitCashGiven}
                                    />
                                )}

                                {!splitMode && (<>
                                <div>
                                    <label className="block text-[14px] font-[500] text-fg mb-2">Payment Method</label>
                                    <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Payment Method">
                                        {paymentMethods.map(method => {
                                            const selected = (paymentMethod || '').toUpperCase() === method.name.toUpperCase();
                                            return (
                                                <button
                                                    type="button"
                                                    role="radio"
                                                    aria-checked={selected}
                                                    key={method.paymentMethodId}
                                                    onClick={() => setPaymentMethod(method.name)}
                                                    className={`px-3 py-2 border rounded-lg text-[14px] text-left flex items-center gap-2 transition-colors ${selected ? 'border-brand-fg bg-brand/5 font-[500]' : 'border-line hover:border-brand-fg/30'}`}
                                                >
                                                    {deliveryAppOf(method.name) && <DeliveryAppLogo app={deliveryAppOf(method.name)} />}
                                                    <span className="truncate">{method.name}</span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>

                                {(() => {
                                    const selectedMethodObj = paymentMethods.find(m => m.name.toUpperCase() === (paymentMethod || '').toUpperCase()) || {};
                                    const isStaffMeal = selectedMethodObj.category === 'STAFF_MEAL';
                                    const isFreeMeal = selectedMethodObj.category === 'FREE_MEAL' || isStaffMeal;

                                    return (
                                        <>
                                            {isFreeMeal ? (
                                                <MealDetails kind={isStaffMeal ? 'staff' : 'free'} value={meal} onChange={setMeal} />
                                            ) : selectedMethodObj.category !== 'CASH' ? (
                                                ['CARD', 'BANK_TRANSFER'].includes(selectedMethodObj.category) && (
                                                    <div>
                                                        <label className="block text-[14px] font-[500] text-fg mb-2">{selectedMethodObj.category === 'CARD' ? 'Transaction Reference *' : 'Transfer Reference'}</label>
                                                        <input
                                                            type="text"
                                                            value={payRef}
                                                            onChange={(e) => setPayRef(e.target.value)}
                                                            placeholder={selectedMethodObj.category === 'CARD' ? 'Enter card transaction reference' : 'Reference (optional)'}
                                                            className="w-full px-3 py-2 border border-line rounded-lg text-[14px] focus:border-brand-fg focus:outline-none"
                                                        />
                                                        {selectedMethodObj.category === 'CARD' && (
                                                            <>
                                                                <label className="block text-[14px] font-[500] text-fg mt-3 mb-2">Card last 4 digits *</label>
                                                                <input
                                                                    type="text"
                                                                    inputMode="numeric"
                                                                    maxLength={4}
                                                                    placeholder="e.g. 1234"
                                                                    value={cardLast4}
                                                                    onChange={(e) => setCardLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                                                                    className="w-full px-3 py-2 border border-line rounded-lg text-[14px] focus:border-brand-fg focus:outline-none"
                                                                />
                                                            </>
                                                        )}
                                                    </div>
                                                )
                                            ) : (
                                                <>
                                                    <div>
                                                        <label className="block text-[14px] font-[500] text-fg mb-2">Amount Received</label>
                                                        <CashQuickButtons total={Number(totalPayable.toFixed(2))} selected={amountReceived} onPick={setAmountReceived} />
                                                        <div className="relative">
                                                            <span className="absolute left-3 top-1/2 transform -translate-y-1/2 text-fg-secondary">Rs.</span>
                                                            <input
                                                                type="number"
                                                                min="0"
                                                                step="0.01"
                                                                value={amountReceived}
                                                                onChange={(e) => setAmountReceived(e.target.value)}
                                                                className="w-full pl-12 pr-4 py-2 border border-line rounded-lg text-[14px] focus:border-brand-fg focus:outline-none"
                                                                placeholder="0.00"
                                                            />
                                                        </div>
                                                    </div>

                                                    {amountReceived && (
                                                        <div className="p-3 bg-subtle border border-brand-fg rounded-lg">
                                                            <div className="flex justify-between text-[14px]">
                                                                <span className="text-fg">Change Due:</span>
                                                                <span className="font-[700] text-error">
                                                                    Rs. {Math.max(0, parseFloat(amountReceived || 0) - totalPayable).toFixed(2)}
                                                                </span>
                                                            </div>
                                                        </div>
                                                    )}
                                                </>
                                            )}
                                        </>
                                    );
                                })()}
                                </>)}
                            </div>

                            <div className="flex flex-col sm:flex-row gap-3">
                                <button
                                    onClick={() => setShowBillModal(false)}
                                    className="flex-1 px-4 py-3 border border-line text-fg-secondary rounded-lg hover:bg-subtle transition-colors w-full"
                                >
                                    Cancel
                                </button>

                                <button
                                    onClick={() => { eBillPhoneRef.current = null; processPayment(); }}
                                    disabled={(() => {
                                        if (splitMode) return false;   // checked when pressed
                                        const selectedMethodObj = paymentMethods.find(m => m.name === paymentMethod) || {};
                                        if (selectedMethodObj.category === 'STAFF_MEAL') return !mealReason('staff', meal);
                                        const isFreeMeal = selectedMethodObj.category === 'FREE_MEAL';
                                        if (isFreeMeal) return !mealReason('free', meal);
                                        if (selectedMethodObj.category === 'CARD') return !payRef.trim() || !/^\d{4}$/.test(cardLast4);
                                        if (selectedMethodObj.category !== 'CASH') return false;   // transfer, PickMe, Uber
                                        return !amountReceived || parseFloat(amountReceived) < totalPayable;
                                    })()}
                                    className="flex-1 px-4 py-3 bg-brand text-on-brand rounded-lg hover:bg-brand-hover transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 w-full"
                                >
                                    <CreditCard size={16} />
                                    Process Payment
                                </button>
                            </div>
                            <div className="mt-3">
                                <EBillPayButton onPay={(phone) => { eBillPhoneRef.current = phone; processPayment(); }} />
                                {creditMethod && <div className="mt-3"><PayLaterButton onClick={() => setPayLaterOpen(true)} /></div>}
                                {payLaterOpen && (
                                    <PayLaterPopup
                                        total={totalPayable}
                                        onClose={() => setPayLaterOpen(false)}
                                        onProceed={async (c) => {
                                            eBillPhoneRef.current = null;
                                            if (await processPayment({ ...c, method: creditMethod })) setPayLaterOpen(false);
                                        }}
                                    />
                                )}
                            </div>

                        </div>
                    </div>
                </div>
            )}

            {/* Success Modal */}
            {showSuccessModal && (
                <div className="fixed inset-0 bg-backdrop bg-opacity-50 z-[9999] flex items-center justify-center p-4">
                    <div className="bg-elevated rounded-lg shadow-xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
                        <div className="p-6">
                            <div className="text-center mb-6">
                                <div className="w-20 h-20 bg-success/10 rounded-full flex items-center justify-center mx-auto mb-4">
                                    <Check size={40} className="text-success" />
                                </div>
                                <h3 className="text-[20px] font-[600] text-fg mb-2">Payment Successful!</h3>
                                <p className="text-[14px] text-fg-secondary mb-4">
                                    The order has been completed and the table is now available
                                </p>
                                <div className="bg-subtle border border-brand-fg rounded-lg p-4">
                                    <p className="text-[12px] text-fg-secondary mb-1">Bill ID</p>
                                    <p className="text-[18px] font-[600] text-brand-fg">{generatedBillId}</p>
                                </div>
                            </div>

                            <div className="space-y-4 mb-6">
                                <div className="p-4 bg-subtle rounded-lg">
                                    <h4 className="text-[14px] font-[500] text-fg mb-3">Payment Summary</h4>
                                    <div className="space-y-2 text-[14px]">
                                        <div className="flex justify-between">
                                            <span className="text-fg-secondary">Total Amount:</span>
                                            <span className="font-[500] text-fg">Rs. {successPaymentDetails?.totalAmount?.toFixed(2) || "0.00"}</span>
                                        </div>
                                        <div className="flex justify-between">
                                            <span className="text-fg-secondary">Received Amount:</span>
                                            <span className="font-[500] text-fg">Rs. {successPaymentDetails?.amountReceived?.toFixed(2) || "0.00"}</span>
                                        </div>
                                        <div className="flex justify-between">
                                            <span className="text-fg-secondary">Change Due:</span>
                                            <span className="font-[500] text-brand-fg">Rs. {successPaymentDetails?.changeAmount?.toFixed(2) || "0.00"}</span>
                                        </div>
                                        <div className="flex justify-between">
                                            <span className="text-fg-secondary">Payment Method:</span>
                                            <span className="font-[500] text-fg">{paymentMethod}</span>
                                        </div>
                                        <div className="flex justify-between">
                                            <span className="text-fg-secondary">Completed At:</span>
                                            <span className="font-[500] text-fg">{new Date().toLocaleString()}</span>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {printPayloadToUse && <EBillBox bill={posBill(printPayloadToUse, outlet)} />}

                            <div className="flex flex-col sm:flex-row gap-3">
                                <button
                                    onClick={() => setShowSuccessModal(false)}
                                    className="flex-1 px-4 py-3 border border-line text-fg-secondary rounded-lg hover:bg-subtle transition-colors"
                                >
                                    Close
                                </button>
                                <button
                                     onClick={handlePrintReceipt}
                                     className="flex-1 px-4 py-3 bg-brand text-on-brand rounded-lg hover:bg-brand-hover transition-colors flex items-center justify-center gap-2"
                                 >
                                     <Receipt size={16} />
                                     Print Receipt
                                 </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* New Table Modal */}
            {showNewTableModal && (
                <div className="fixed inset-0 bg-backdrop bg-opacity-50 z-[9999] flex items-center justify-center p-4">
                    <div className="bg-elevated rounded-lg shadow-xl w-full max-w-md">
                        <div className="p-6">
                            <div className="flex items-center justify-between mb-6">
                                <h3 className="text-[18px] font-[600] text-fg">Add New Table</h3>
                                <button aria-label="Close"
                                    onClick={() => setShowNewTableModal(false)}
                                    className="p-1 text-fg-secondary hover:bg-subtle rounded"
                                >
                                    <X size={20} />
                                </button>
                            </div>

                            <form onSubmit={handleAddTable} className="space-y-4">
                                <div>
                                    <label className="block text-[14px] font-[500] text-fg mb-1">
                                        Table Name
                                    </label>
                                    <input
                                        type="text"
                                        required
                                        value={newTableData.name}
                                        onChange={(e) => setNewTableData({ ...newTableData, name: e.target.value })}
                                        placeholder="e.g. Table 7"
                                        className="w-full px-4 py-2 border border-line rounded-lg text-[14px] focus:border-brand-fg focus:outline-none"
                                    />
                                </div>

                                <div>
                                    <label className="block text-[14px] font-[500] text-fg mb-1">
                                        Status
                                    </label>
                                    <select
                                        value={newTableData.status}
                                        onChange={(e) => setNewTableData({ ...newTableData, status: e.target.value })}
                                        className="w-full px-4 py-2 border border-line rounded-lg text-[14px] focus:border-brand-fg focus:outline-none bg-surface"
                                    >
                                        <option value="available">Available</option>
                                        <option value="occupied">Occupied</option>
                                        <option value="reserved">Reserved</option>
                                    </select>
                                </div>

                                <div>
                                    <label className="block text-[14px] font-[500] text-fg mb-1">
                                        Seat Count
                                    </label>
                                    <input
                                        type="number"
                                        required
                                        min="1"
                                        value={newTableData.seats}
                                        onChange={(e) => setNewTableData({ ...newTableData, seats: e.target.value })}
                                        placeholder="e.g. 4"
                                        className="w-full px-4 py-2 border border-line rounded-lg text-[14px] focus:border-brand-fg focus:outline-none"
                                    />
                                </div>

                                <div className="flex gap-3 pt-4">
                                    <button
                                        type="button"
                                        onClick={() => setShowNewTableModal(false)}
                                        className="flex-1 px-4 py-2 border border-line text-fg-secondary rounded-lg hover:bg-subtle transition-colors"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="submit"
                                        className="flex-1 px-4 py-2 bg-brand text-on-brand rounded-lg hover:bg-brand-hover transition-colors"
                                    >
                                        Save Table
                                    </button>
                                </div>
                            </form>
                        </div>
                    </div>
                </div>
            )}

            {/* KOT Cancellation Verification Modal */}
            {showCancelVerification && (
                <div className="fixed inset-0 bg-backdrop bg-opacity-50 z-[9999] flex items-center justify-center p-4">
                    <div className="bg-elevated rounded-lg shadow-xl w-full max-w-md">
                        <div className="p-6">
                            <div className="text-center mb-6">
                                <div className="w-16 h-16 bg-error/10 rounded-full flex items-center justify-center mx-auto mb-4">
                                    <AlertTriangle size={32} className="text-error" />
                                </div>
                                <h3 className="text-[18px] font-[600] text-fg mb-2">Manager Verification Required</h3>
                                <p className="text-[14px] text-fg-secondary">
                                    Please enter your manager verification code to cancel KOT for {itemToCancel?.name}
                                </p>
                            </div>

                            <div className="space-y-4">
                                <div>
                                    <label className="block text-[14px] font-[500] text-fg mb-1">
                                        Verification Code
                                    </label>
                                    <input
                                        type="text" autoComplete="off" data-lpignore="true" style={{ WebkitTextSecurity: "disc" }}
                                        value={verificationCode}
                                        onChange={(e) => setVerificationCode(e.target.value)}
                                        placeholder="Enter code"
                                        className="w-full px-4 py-2 border border-line rounded-lg text-[14px] focus:border-brand-fg focus:outline-none"
                                    />
                                </div>

                                <div className="flex gap-3 pt-4">
                                    <button
                                        onClick={() => {
                                            setShowCancelVerification(false);
                                            setVerificationCode('');
                                            setItemToCancel(null);
                                        }}
                                        className="flex-1 px-4 py-2 border border-line text-fg-secondary rounded-lg hover:bg-subtle transition-colors"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        onClick={handleVerifyAndCancelKOT}
                                        className="flex-1 px-4 py-2 bg-error-solid text-on-brand rounded-lg hover:bg-error-solid transition-colors"
                                    >
                                        Verify & Cancel
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {sidebarOpen && (
                <div
                    className="fixed inset-0 bg-backdrop bg-opacity-50 z-[9998] md:hidden"
                    onClick={() => setSidebarOpen(false)}
                />
            )}

            {/* Hidden Print Receipt Template */}
            {printData && <PosPrintout printData={printData} outlet={outlet} />}
        </div>
    );
}