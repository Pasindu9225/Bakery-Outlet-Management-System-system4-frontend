import React, { useState, useEffect } from "react";
import { friendlyError } from "../utils/friendlyError";
import {
  Search,
  Filter,
  Plus,
  Trash2,
  Save,
  X,
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileText,
  Eye,
  ShoppingCart,
  Package,
  TrendingDown,
  Building,
  Calendar,
  DollarSign,
  User,
} from "lucide-react";

// Report printing
import PurchaseOrder from "../component/report/PurchaseOrder.js";
import { printReactReport } from "../component/report/PrintHelper";

import StorekeeperNavBar from "../component/StorekeeperNavBar.jsx";
import StorekeeperSidebar from "../component/StorekeeperSidebar.jsx";
import Loader from "../component/Loader.jsx";

const PO_DRAFT_KEY = "storekeeper.createPO.items";

const WHOLE_UNITS = ["pack", "packs", "piece", "pieces", "pcs", "box", "boxes", "can", "cans", "bottle", "bottles", "nos", "unit", "units"];

/** Starting PO quantity: the minimum stock level (at least 1). Packs/pieces round up to whole
 *  items (6.6 packs -> 7); kg/L round to 2 decimals, so no 6.6034999. Owner 30 Dec: default is the minimum, not the shortfall. */
const suggestedOrderQty = (item) => {
  const level = Math.max(item.reorderLevel || 0, 1);
  return WHOLE_UNITS.includes(String(item.unit || "").trim().toLowerCase())
    ? Math.ceil(level - 1e-9)
    : Math.round(level * 100) / 100;
};

/** "B Onion - 1 kg": material type + item name (item names are often only a size), like RawMaterial.getDisplayName. */
const materialDisplayName = (item) => {
  const type = item.genericMaterialName;
  const name = item.name || "";
  if (!type) return name || item.code;
  return name.toLowerCase().includes(type.toLowerCase()) ? name : `${type} - ${name}`;
};
import toast from "react-hot-toast";
import { companyInfo } from "../utils/companyInfo";

export default function StorekeeperCreatePO() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [activeSection, setActiveSection] = useState("Create PO");
  const [activeTab, setActiveTab] = useState("lowStock"); // 'lowStock', 'createPO', 'poHistory'
  const [searchTerm, setSearchTerm] = useState("");
  // Items added to the PO are kept in this browser until the PO is submitted, so a refresh does not lose them.
  const [selectedItems, setSelectedItems] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(PO_DRAFT_KEY));
      return Array.isArray(saved) ? saved : [];
    } catch {
      return [];
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(PO_DRAFT_KEY, JSON.stringify(selectedItems));
    } catch {
      // storage blocked (private window): the PO list just lasts until the page is closed
    }
  }, [selectedItems]);
  const [showPOForm, setShowPOForm] = useState(false);
  const [showPODetails, setShowPODetails] = useState(false);
  const [selectedPO, setSelectedPO] = useState(null);
  const [checkedIds, setCheckedIds] = useState(() => new Set()); // portfolio rows ticked for "Add selected"

  // Low stock items from backend
  const [lowStockItems, setLowStockItems] = useState([]);

  // Real suppliers from backend
  const [suppliers, setSuppliers] = useState([]);

  // Loading state for materials
  const [loadingMaterials, setLoadingMaterials] = useState(true);

  // Fetch low stock items on mount
  useEffect(() => {
    const fetchInitialData = async () => {
      try {
        setLoadingMaterials(true);
        // 1. Fetch real suppliers
        const supRes = await fetch(
          `${process.env.REACT_APP_BASE_URL}/STK/v1/suppliers`
        );
        let allSuppliers = [];
        if (supRes.ok) {
          const supPayload = await supRes.json();
          allSuppliers = Array.isArray(supPayload.suppliers) ? supPayload.suppliers : [];
          setSuppliers(allSuppliers);
        }

        const fallbackSupplier = allSuppliers.length > 0 
          ? { supplierId: allSuppliers[0].supplierId, name: allSuppliers[0].name } 
          : { supplierId: 1, name: "Default Supplier" };

        // 2. Fetch low stock materials
        const res = await fetch(
          `${process.env.REACT_APP_BASE_URL}/STK/v1/materials/get-low-stock`
        );
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const payload = await res.json();
        const materials = Array.isArray(payload.lowStockMaterials)
          ? payload.lowStockMaterials
          : [];

        // Map backend to UI shape expected by the component
        const mapped = materials.map((m) => {
          const currentStock =
            typeof m.currentStock === "number"
              ? m.currentStock
              : parseFloat(m.currentStock) || 0;
          const minStockLevel =
            typeof m.minimumStockLevel === "number"
              ? m.minimumStockLevel
              : parseFloat(m.minimumStockLevel) || 0;
          const maxStockLevel =
            typeof m.maxStockLevel === "number"
              ? m.maxStockLevel
              : parseFloat(m.maxStockLevel) || 0;
          const stockDeficit =
            typeof m.stockDeficit === "number"
              ? m.stockDeficit
              : parseFloat(m.stockDeficit) || 0;
          const unitCost =
            typeof m.unitCost === "number"
              ? m.unitCost
              : parseFloat(m.unitCost) || 0;

          return {
            id: m.materialId,
            code: m.materialCode,
            name: m.materialName,
            genericMaterialName: m.genericMaterialName,
            currentStock,
            minStockLevel,
            maxStockLevel,
            reorderLevel: minStockLevel, // for backward compatibility in some logic
            unit: m.unitOfMeasure || "unit",
            // The maximum they should probably order to fill to max
            maxOrderQty: Math.max(0, maxStockLevel - currentStock),
            // Use brand and suppliers from backend response
            brands: [
              {
                brand: m.brand || "Default",
                lastPrice: unitCost,
                suppliers:
                  m.suppliers && m.suppliers.length > 0
                    ? m.suppliers.map((s) =>
                        typeof s === "object"
                          ? s
                          : (allSuppliers.find(sup => sup.supplierId === s) || fallbackSupplier)
                      )
                    : (allSuppliers.length > 0 ? allSuppliers : [fallbackSupplier]), // fallback to all suppliers if empty
              },
            ],
            alreadyPOCreated: !!m.isPoCreated,
          };
        });

        setLowStockItems(mapped);
        // Items kept from an earlier visit get today's name, stock and min/max; untouched quantities are re-suggested.
        setSelectedItems((prev) =>
          prev.map((item) => {
            const fresh = mapped.find((m) => m.id === item.id) || mapped.find((m) => m.code && m.code === item.code);
            if (!fresh) return item;
            const updated = {
              ...item,
              name: fresh.name,
              genericMaterialName: fresh.genericMaterialName,
              currentStock: fresh.currentStock,
              minStockLevel: fresh.minStockLevel,
              maxStockLevel: fresh.maxStockLevel,
              reorderLevel: fresh.reorderLevel,
              unit: fresh.unit,
            };
            if (!item.qtyTyped) updated.quantity = suggestedOrderQty(updated);
            updated.totalPrice = updated.quantity * updated.unitPrice;
            return updated;
          })
        );
      } catch (e) {
        console.error("Failed to fetch initial data:", e);
        setLowStockItems([]);
      } finally {
        setLoadingMaterials(false);
      }
    };

    fetchInitialData();
  }, []);

  // PO Form state
  const [poForm, setPOForm] = useState({
    poNumber: `PO-${Date.now()}`,
    poDate: new Date().toLocaleDateString("en-CA"),
    expectedDeliveryDate: "",
    items: [],
  });

  // PO History (from backend)
  const [poHistory, setPOHistory] = useState([]);
  const [poHistoryLoading, setPOHistoryLoading] = useState(true);
  const [poHistoryError, setPOHistoryError] = useState(null);

  useEffect(() => {
    const fetchPOHistory = async () => {
      try {
        setPOHistoryLoading(true);
        setPOHistoryError(null);
        console.log("[REQUEST] GET /STK/v1/purchase-orders");
        const res = await fetch(
          `${process.env.REACT_APP_BASE_URL}/STK/v1/purchase-orders`
        );
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const payload = await res.json();
        console.log("[RESPONSE] GET /STK/v1/purchase-orders:", payload);

        const list = Array.isArray(payload.purchaseOrders)
          ? payload.purchaseOrders
          : [];

        // Map backend response to UI shape
        const mapped = list.map((p) => {
          const expectedDelivery = p.estimatedDeliveryDate;
          const date =
            expectedDelivery || new Date().toLocaleDateString("en-CA");
          const items = (p.items || []).map((it) => ({
            // Fields used by the modal UI
            id: it.poiId,
            name: it.rawMaterialName,
            code: String(it.rawMaterialId),
            unit: it.unitOfMeasure,
            quantity: it.requiredQty || 0,
            unitPrice: it.estimatedCost || 0,
            totalPrice: (it.estimatedCost || 0) * (it.requiredQty || 0),
            selectedBrand: { brand: "N/A" },
            selectedSupplier: p.supplierName || "Supplier",
          }));

          // Map backend status to UI status label
          const backendStatus = (p.status || "").toUpperCase();
          let status = "Pending";
          switch (backendStatus) {
            case "RECEIVED":
              status = "Received";
              break;
            case "APPROVED":
              status = "Approved";
              break;
            case "COMPLETED":
              status = "Completed";
              break;
            case "PENDING":
              status = "Pending";
              break;
            default:
              status = backendStatus || "Pending";
          }

          return {
            id: p.poId,
            poNumber: `PO-${p.poId}`,
            date,
            supplier: p.supplierName || "Supplier",
            status,
            totalCost: p.totalCost || 0,
            itemCount: p.numberOfItems || items.length,
            expectedDelivery: expectedDelivery || date,
            items,
          };
        });

        setPOHistory(mapped);
      } catch (e) {
        console.error("Failed to fetch PO history:", e);
        setPOHistoryError("Failed to load purchase orders. Please try again.");
        setPOHistory([]);
      } finally {
        setPOHistoryLoading(false);
      }
    };

    fetchPOHistory();
  }, []);

  // Filter low stock items
  const filteredLowStock = lowStockItems.filter(
    (item) =>
      item.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      item.code.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (item.genericMaterialName && item.genericMaterialName.toLowerCase().includes(searchTerm.toLowerCase())) ||
      (item.brands && item.brands.some(b => b.brand && b.brand.toLowerCase().includes(searchTerm.toLowerCase())))
  );

  const toPoItem = (item) => {
    const newItem = {
      ...item,
      selectedBrand: item.brands[0],
      selectedSupplier: item.brands[0].suppliers[0],
      quantity: suggestedOrderQty(item),
      unitPrice: item.brands[0].lastPrice,
      totalPrice: 0,
    };
    newItem.totalPrice = newItem.quantity * newItem.unitPrice;
    return newItem;
  };

  // Ticked materials go into the PO together; ones already added are skipped.
  const handleAddManyToPO = (items) => {
    const fresh = items.filter((item) => !selectedItems.some((selected) => selected.id === item.id));
    if (fresh.length > 0) setSelectedItems([...selectedItems, ...fresh.map(toPoItem)]);
    setCheckedIds(new Set());
  };

  const handleAddToPO = (item) => handleAddManyToPO([item]);

  const toggleChecked = (id) =>
    setCheckedIds((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });

  const handleRemoveFromPO = (itemId) => {
    setSelectedItems(selectedItems.filter((item) => item.id !== itemId));
  };

  const handleItemChange = (itemId, field, value) => {
    setSelectedItems((prev) =>
      prev.map((item) => {
        if (item.id === itemId) {
          const updated = { ...item, [field]: value };

          // Update related fields when brand changes
          if (field === "selectedBrand") {
            const brand = item.brands.find((b) => b.brand === value);
            updated.selectedBrand = brand;
            updated.selectedSupplier = brand.suppliers[0];
            updated.unitPrice = brand.lastPrice;
          }

          // Update related fields when supplier changes
          if (field === "selectedSupplier") {
            const supplier = item.selectedBrand.suppliers.find(
              (s) => String(s.supplierId) === String(value)
            );
            updated.selectedSupplier = supplier;
          }

          // Update total price when quantity or unit price changes
          if (field === "quantity") {
            updated.qtyTyped = true; // keep what the storekeeper typed; only suggestions are refreshed
          }
          if (field === "quantity" || field === "unitPrice") {
            updated.totalPrice = updated.quantity * updated.unitPrice;
          }

          return updated;
        }
        return item;
      })
    );
  };

  const handleCreatePO = () => {
    if (selectedItems.length === 0) {
      toast.error("Please select at least one item to create PO");
      return;
    }

    setPOForm({
      ...poForm,
      items: selectedItems,
    });
    setShowPOForm(true);
  };

  const handleSubmitPO = async () => {
    // Validate form
    if (!poForm.expectedDeliveryDate) {
      toast.error("Please select expected delivery date");
      return;
    }

    // Removed local manager approval pop-up warning logic since it is strictly database-driven now.

    try {
      // Group items by supplierId to create multiple POs if needed
      const groupedItems = poForm.items.reduce((acc, item) => {
        const sId = item.selectedSupplier?.supplierId || 1;
        if (!acc[sId]) {
          acc[sId] = [];
        }
        acc[sId].push(item);
        return acc;
      }, {});

      // Prepare request body for backend with multiple purchase orders
      const requestBody = {
        purchaseOrders: Object.keys(groupedItems).map((sId) => ({
          supplierId: parseInt(sId),
          estimatedDeliveryDate: poForm.expectedDeliveryDate,
          status: "Pending",
          items: groupedItems[sId].map((item) => ({
            rawMaterialId: item.id,
            requiredQty: item.quantity,
            unitOfMeasure: item.unit,
            actualCost: item.unitPrice,
          })),
        })),
      };

      console.log("Request body:", requestBody);

      // Send POST request to backend
      const response = await fetch(
        `${process.env.REACT_APP_BASE_URL}/STK/v1/purchase-orders/create`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${localStorage.getItem("authToken")}`,
          },
          body: JSON.stringify(requestBody),
        }
      );

      console.log("Response status:", response.status);
      console.log("Response headers:", response.headers);

      if (!response.ok) {
        let errorMessage = `HTTP error! status: ${response.status}`;

        try {
          const errorData = await response.json();
          console.error("Backend error response:", errorData);

          if (errorData.message) {
            errorMessage = errorData.message;
          } else if (errorData.error) {
            errorMessage = errorData.error;
          }
        } catch (parseError) {
          const errorText = await response.text();
          console.error("Backend error response (text):", errorText);
          errorMessage = errorText || errorMessage;
        }

        throw new Error(errorMessage);
      }

      const responseData = await response.json();
      console.log("Backend response:", responseData);

      // Add to PO history - handle multiple POs if created in one request
      const newPOs = Object.keys(groupedItems).map((sId, index) => {
        const itemsForSupplier = groupedItems[sId];
        const supplierName =
          itemsForSupplier[0]?.selectedSupplier?.name || "Supplier";

        // Try to get actual response properties for the PO
        const responsePO = responseData.createdPurchaseOrders?.[index] || responseData;
        const poIdFromResponse = responsePO.poId || (index === 0 ? responseData.poId : null);
        const finalPoId = poIdFromResponse || poHistory.length + 1 + index;
        
        // Use true backend status if provided, else generic fallback
        let realStatus = responsePO.status || "Submitted";
        if (realStatus === "PENDING") realStatus = "Pending Approval";
        if (realStatus === "APPROVED") realStatus = "Approved";

        return {
          id: finalPoId,
          poNumber: `PO-${finalPoId}`,
          date: poForm.poDate,
          supplier: supplierName,
          status: realStatus,
          totalCost: itemsForSupplier.reduce(
            (sum, item) => sum + item.totalPrice,
            0
          ),
          itemCount: itemsForSupplier.length,
          expectedDelivery: poForm.expectedDeliveryDate,
          items: itemsForSupplier,
        };
      });

      setPOHistory([...newPOs, ...poHistory]);

      // Mark items as having PO created
      setLowStockItems((prev) =>
        prev.map((item) => {
          if (selectedItems.find((selected) => selected.id === item.id)) {
            return { ...item, alreadyPOCreated: true };
          }
          return item;
        })
      );

      // Reset form
      setSelectedItems([]);
      setShowPOForm(false);
      setPOForm({
        poNumber: `PO-${Date.now()}`,
        poDate: new Date().toLocaleDateString("en-CA"),
        expectedDeliveryDate: "",
        items: [],
      });

      toast.success("Purchase Order created successfully!");
      setActiveTab("poHistory");
    } catch (error) {
      console.error("Error creating purchase order:", error);
      toast.error(friendlyError(error, "Error creating purchase order"));
    }
  };

  const handleViewPODetails = (po) => {
    setSelectedPO(po);
    setShowPODetails(true);
  };

  const getTotalPOValue = () => {
    return selectedItems.reduce((sum, item) => sum + item.totalPrice, 0);
  };

  const handlePrint = () => {
    if (!selectedPO) {
      toast.error("No purchase order selected for printing.");
      return;
    }

    // Map actual PO items to the format expected by PurchaseOrder component
    const poItems = (selectedPO.items || []).map((item) => ({
      code: item.code || `RM${item.id}` || "N/A",
      description: item.name || "Unknown Material",
      brand: item.selectedBrand?.brand || "N/A",
      qty: item.quantity || 0,
      unit: item.unit || "pcs",
      unitPrice: `Rs.${(item.unitPrice || 0).toFixed(2)}`,
      totalPrice: `Rs.${(item.totalPrice || 0).toFixed(2)}`,
    }));

    const poSupplier = suppliers.find((s) => s.name === (selectedPO.supplier?.name || selectedPO.supplier));
    const report = (
      <PurchaseOrder
        companyName={companyInfo.name}
        address={companyInfo.address}
        telephone={companyInfo.phone}
        poNo={selectedPO.poNumber}
        date={new Date(selectedPO.date).toLocaleDateString()}
        supplierName={selectedPO.supplier.name || selectedPO.supplier}
        supplierAddress={poSupplier?.address || ""}
        supplierContact={poSupplier?.contactNumber || ""}
        deliveryAddress={companyInfo.address}
        expectedDate={new Date(
          selectedPO.expectedDelivery
        ).toLocaleDateString()}
        paymentTerms="Credit (30 Days)"
        totalAmount={`Rs.${(selectedPO.totalCost || 0).toFixed(2)}`}
        data={poItems}
      />
    );

    printReactReport(report, `Purchase Order - ${selectedPO.poNumber}`);
  };

  return (
    <div className="flex bg-app h-screen overflow-hidden">
      <StorekeeperSidebar sidebarOpen={sidebarOpen} />

      <div className="flex-1 flex flex-col h-screen overflow-hidden">
        <StorekeeperNavBar
          sidebarOpen={sidebarOpen}
          setSidebarOpen={setSidebarOpen}
          activeSection={activeSection}
        />

        {/* Main Content */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 overflow-y-auto">
          {/* Header */}
          <div className="mb-6">
            <h1 className="text-[20px] font-[600] text-fg mb-1">
              Purchase Order Management
            </h1>
            <p className="text-[14px] text-fg-secondary">
              Create purchase orders for inventory items and manage procurement
              process
            </p>
          </div>

          {/* Tab Navigation */}
          <div className="bg-surface rounded-lg shadow-sm border border-line mb-6">
            <div className="flex flex-wrap border-b border-line">
              <button
                onClick={() => setActiveTab("lowStock")}
                className={`flex items-center gap-2 px-4 sm:px-6 py-3 sm:py-4 text-[14px] font-[500] border-b-2 transition-colors ${activeTab === "lowStock"
                    ? "border-brand-fg text-brand-fg bg-hover"
                    : "border-transparent text-fg-secondary hover:text-fg"
                  }`}
              >
                <TrendingDown size={16} />
                Material Portfolio
              </button>
              <button
                onClick={() => setActiveTab("createPO")}
                className={`flex items-center gap-2 px-4 sm:px-6 py-3 sm:py-4 text-[14px] font-[500] border-b-2 transition-colors ${activeTab === "createPO"
                    ? "border-brand-fg text-brand-fg bg-hover"
                    : "border-transparent text-fg-secondary hover:text-fg"
                  }`}
              >
                <ShoppingCart size={16} />
                Create PO ({selectedItems.length})
              </button>
              <button
                onClick={() => setActiveTab("poHistory")}
                className={`flex items-center gap-2 px-4 sm:px-6 py-3 sm:py-4 text-[14px] font-[500] border-b-2 transition-colors ${activeTab === "poHistory"
                    ? "border-brand-fg text-brand-fg bg-hover"
                    : "border-transparent text-fg-secondary hover:text-fg"
                  }`}
              >
                <FileText size={16} />
                PO History
              </button>
            </div>
          </div>

          {/* Low Stock Items Tab */}
          {activeTab === "lowStock" && (
            <div className="space-y-6">
              {/* Search Bar */}
              <div className="bg-surface rounded-lg shadow-sm border border-line p-4">
                <div className="relative">
                  <Search
                    className="absolute left-3 top-1/2 transform -translate-y-1/2 text-fg-secondary"
                    size={16}
                  />
                  <input
                    type="text"
                    placeholder="Search by material name or code..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="w-full pl-10 pr-4 py-2 border border-line rounded-md focus:outline-none focus:ring-2 focus:ring-brand-fg focus:border-transparent text-[14px]"
                  />
                </div>
              </div>

              {/* Low Stock Dashboard */}
              <div className="bg-surface rounded-lg shadow-sm border border-line p-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-4">
                  <h3 className="text-[18px] font-[600] text-fg">
                    Full Material Portfolio
                  </h3>
                  <div className="flex items-center gap-3 mt-2 sm:mt-0">
                    <span className="text-[12px] text-fg-secondary">
                      Showing {filteredLowStock.length} of{" "}
                      {lowStockItems.length} items
                    </span>
                    <button
                      onClick={() => handleAddManyToPO(lowStockItems.filter((item) => checkedIds.has(item.id)))}
                      disabled={checkedIds.size === 0}
                      className={`inline-flex items-center gap-2 px-3 py-2 text-[12px] font-[500] rounded-lg transition-colors ${checkedIds.size === 0
                          ? "bg-subtle text-fg-secondary cursor-not-allowed"
                          : "bg-brand text-on-brand hover:bg-brand-hover"
                        }`}
                    >
                      <Plus size={14} />
                      Add selected ({checkedIds.size})
                    </button>
                  </div>
                </div>

                {loadingMaterials ? (
                  <Loader variant="section" text="Loading Material Portfolio..." />
                ) : filteredLowStock.length === 0 ? (
                  <div className="text-center py-12">
                    <CheckCircle2
                      size={48}
                      className="mx-auto text-success mb-4"
                    />
                    <p className="text-[16px] font-[500] text-fg mb-2">
                      All items are adequately stocked
                    </p>
                    <p className="text-[14px] text-fg-secondary">
                      No items are currently below their reorder levels
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full">
                      <thead>
                        <tr className="border-b border-line">
                          <th className="py-3 pr-3 w-8">
                            {(() => {
                              const addable = filteredLowStock.filter((item) => !selectedItems.some((s) => s.id === item.id));
                              const allTicked = addable.length > 0 && addable.every((item) => checkedIds.has(item.id));
                              return (
                                <input
                                  type="checkbox"
                                  aria-label="Select all shown materials"
                                  checked={allTicked}
                                  disabled={addable.length === 0}
                                  onChange={() => setCheckedIds(allTicked ? new Set() : new Set(addable.map((item) => item.id)))}
                                  className="h-4 w-4 accent-brand cursor-pointer"
                                />
                              );
                            })()}
                          </th>
                          <th className="text-left py-3 text-[12px] font-[600] text-fg uppercase">
                            Material
                          </th>
                          <th className="text-left py-3 text-[12px] font-[600] text-fg uppercase">
                            Stock Status
                          </th>
                          <th className="text-left py-3 text-[12px] font-[600] text-fg uppercase">
                            Brands Available
                          </th>
                          <th className="text-left py-3 text-[12px] font-[600] text-fg uppercase">
                            PO Status
                          </th>
                          <th className="text-center py-3 text-[12px] font-[600] text-fg uppercase">
                            Action
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredLowStock.map((item) => (
                          <tr
                            key={item.id}
                            className="border-b border-line hover:bg-subtle"
                          >
                            <td className="py-4 pr-3 w-8">
                              <input
                                type="checkbox"
                                aria-label={`Select ${materialDisplayName(item)}`}
                                checked={checkedIds.has(item.id)}
                                disabled={selectedItems.some((selected) => selected.id === item.id)}
                                onChange={() => toggleChecked(item.id)}
                                className="h-4 w-4 accent-brand cursor-pointer disabled:cursor-not-allowed"
                              />
                            </td>
                            <td className="py-4 min-w-[150px]">
                              <div>
                                <p className="text-[14px] font-[600] text-fg">
                                  {materialDisplayName(item)}
                                </p>
                                <p className="text-[12px] text-fg-secondary">
                                  Code: {item.code} · Unit: {item.unit}
                                </p>
                              </div>
                            </td>
                            <td className="py-4 min-w-[150px]">
                              <div>
                                <p className="text-[14px] font-[600] text-error">
                                  {Number(item.currentStock.toFixed(3))} {item.unit}
                                </p>
                                <p className="text-[12px] text-fg-secondary">
                                  Stock: {item.minStockLevel} (Min) - {item.maxStockLevel} (Max)
                                </p>
                                <span className="inline-flex items-center px-2 py-1 rounded-full text-[12px] font-[500] bg-hover text-error mt-1">
                                  <TrendingDown size={10} className="mr-1" />
                                  LOW STOCK
                                </span>
                              </div>
                            </td>
                            <td className="py-4 min-w-[150px]">
                              <div>
                                {item.brands.map((brand, index) => (
                                  <div key={index} className="mb-2 last:mb-0">
                                    <p className="text-[14px] font-[500] text-fg">
                                      {brand.brand}
                                    </p>
                                    <p className="text-[12px] text-fg-secondary">
                                      Rs.{brand.lastPrice.toFixed(2)} |{" "}
                                      {brand.suppliers
                                        .map((s) => s.name)
                                        .join(", ")}
                                    </p>
                                  </div>
                                ))}
                              </div>
                            </td>
                            <td className="py-4 min-w-[100px]">
                              {item.alreadyPOCreated ? (
                                <span className="inline-flex items-center px-2 py-1 rounded-full text-[12px] font-[500] bg-hover text-success">
                                  <CheckCircle2 size={10} className="mr-1" />
                                  PO CREATED
                                </span>
                              ) : (
                                <span className="inline-flex items-center px-2 py-1 rounded-full text-[12px] font-[500] bg-hover text-warning">
                                  <Clock size={10} className="mr-1" />
                                  PENDING
                                </span>
                              )}
                            </td>
                            <td className="py-4 text-center min-w-[150px]">
                              <button
                                onClick={() => handleAddToPO(item)}
                                disabled={selectedItems.find(
                                  (selected) => selected.id === item.id
                                )}
                                className={`inline-flex items-center gap-2 px-3 py-2 text-[12px] font-[500] rounded-lg transition-colors ${selectedItems.find(
                                  (selected) => selected.id === item.id
                                )
                                    ? "bg-subtle text-fg-secondary cursor-not-allowed"
                                    : "bg-brand text-on-brand hover:bg-brand-hover"
                                  }`}
                              >
                                <Plus size={14} />
                                {selectedItems.find(
                                  (selected) => selected.id === item.id
                                )
                                  ? "Added"
                                  : "Add to PO"}
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Create PO Tab */}
          {activeTab === "createPO" && (
            <div className="space-y-6">
              {selectedItems.length === 0 ? (
                <div className="bg-surface rounded-lg shadow-sm border border-line p-12">
                  <div className="text-center">
                    <ShoppingCart
                      size={48}
                      className="mx-auto text-fg-secondary mb-4"
                    />
                    <p className="text-[16px] font-[500] text-fg mb-2">
                      No items selected for PO
                    </p>
                    <p className="text-[14px] text-fg-secondary mb-4">
                      Go to Low Stock Items tab and add materials to create a
                      purchase order
                    </p>
                    <button
                      onClick={() => setActiveTab("lowStock")}
                      className="inline-flex items-center gap-2 px-4 py-2 bg-brand text-on-brand text-[14px] font-[500] rounded-lg hover:bg-brand-hover transition-colors"
                    >
                      <TrendingDown size={16} />
                      View Low Stock Items
                    </button>
                  </div>
                </div>
              ) : (
                <div className="bg-surface rounded-lg shadow-sm border border-line p-6">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-6">
                    <h3 className="text-[18px] font-[600] text-fg">
                      Purchase Order Items
                    </h3>
                    <div className="flex items-center gap-4 mt-2 sm:mt-0">
                      <div className="text-right">
                        <p className="text-[12px] text-fg-secondary">
                          Total Value
                        </p>
                        <p className="text-[18px] font-[700] text-success">
                          Rs.{getTotalPOValue().toFixed(2)}
                        </p>
                      </div>
                      <button
                        onClick={handleCreatePO}
                        className="inline-flex items-center gap-2 px-4 py-2 bg-brand text-on-brand text-[14px] font-[500] rounded-lg hover:bg-brand-hover transition-colors"
                      >
                        <FileText size={16} />
                        Create PO
                      </button>
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full">
                      <thead>
                        <tr className="border-b border-line">
                          <th className="text-left py-3 text-[12px] font-[600] text-fg uppercase">
                            Material
                          </th>
                          <th className="text-left py-3 text-[12px] font-[600] text-fg uppercase">
                            Brand
                          </th>
                          <th className="text-left py-3 text-[12px] font-[600] text-fg uppercase">
                            Supplier
                          </th>
                          <th className="text-left py-3 text-[12px] font-[600] text-fg uppercase">
                            Quantity
                          </th>
                          <th className="text-left py-3 text-[12px] font-[600] text-fg uppercase">
                            Unit Price
                          </th>
                          <th className="text-left py-3 text-[12px] font-[600] text-fg uppercase">
                            Total
                          </th>
                          <th className="text-center py-3 text-[12px] font-[600] text-fg uppercase">
                            Action
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {selectedItems.map((item) => (
                          <tr
                            key={item.id}
                            className="border-b border-line hover:bg-subtle"
                          >
                            <td className="py-4 min-w-[100px]">
                              <div>
                                <p className="text-[14px] font-[600] text-fg">
                                  {item.name}
                                </p>
                                <p className="text-[12px] text-fg-secondary">
                                  {item.code} | {item.unit}
                                </p>
                              </div>
                            </td>
                            <td className="py-4 min-w-[100px]">
                              <select
                                value={item.selectedBrand.brand}
                                onChange={(e) =>
                                  handleItemChange(
                                    item.id,
                                    "selectedBrand",
                                    e.target.value
                                  )
                                }
                                className="w-[95%] p-2 border border-line rounded-md focus:outline-none focus:ring-2 focus:ring-brand-fg text-[14px]"
                              >
                                {item.brands.map((brand, index) => (
                                  <option key={index} value={brand.brand}>
                                    {brand.brand}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="py-4 min-w-[100px]">
                              <select
                                value={item.selectedSupplier.supplierId}
                                onChange={(e) =>
                                  handleItemChange(
                                    item.id,
                                    "selectedSupplier",
                                    e.target.value
                                  )
                                }
                                className="w-[95%] p-2 border border-line rounded-md focus:outline-none focus:ring-2 focus:ring-brand-fg text-[14px]"
                              >
                                {item.selectedBrand.suppliers.map(
                                  (supplier, index) => (
                                    <option
                                      key={index}
                                      value={supplier.supplierId}
                                    >
                                      {supplier.name}
                                    </option>
                                  )
                                )}
                              </select>
                            </td>
                            <td className="py-4 min-w-[100px]">
                              <div className="flex flex-col items-start gap-1">
                                {/* Input + Warning */}
                                <div className="relative flex items-center gap-2">
                                  <input
                                    type="number"
                                    value={item.quantity}
                                    onChange={(e) =>
                                      handleItemChange(
                                        item.id,
                                        "quantity",
                                        parseFloat(e.target.value) || 0.01
                                      )
                                    }
                                    min="0.01"
                                    step="0.01"
                                    className={`w-24 p-2 border rounded-md focus:outline-none focus:ring-2 text-[14px] text-center transition ${item.quantity > item.maxOrderQty
                                        ? "border-warning focus:ring-warning"
                                        : "border-line focus:ring-brand-fg"
                                      }`}
                                  />
                                  {item.quantity > item.maxOrderQty && (
                                    <AlertTriangle
                                      size={16}
                                      className="text-warning"
                                      title="Exceeds maximum stock level - requires manager approval"
                                    />
                                  )}
                                </div>

                                {/* Helper text showing Stock Thresholds */}
                                <div className="flex flex-col text-[12px] text-fg-secondary mt-1">
                                  <span>Min Stock: {item.minStockLevel}</span>
                                  <span>Max Stock: {item.maxStockLevel}</span>
                                </div>
                              </div>
                            </td>

                            <td className="py-4 min-w-[100px]">
                              <input
                                type="number"
                                value={item.unitPrice}
                                onChange={(e) =>
                                  handleItemChange(
                                    item.id,
                                    "unitPrice",
                                    parseFloat(e.target.value) || 0
                                  )
                                }
                                min="0"
                                step="0.01"
                                className="w-24 p-2 border border-line rounded-md focus:outline-none focus:ring-2 focus:ring-brand-fg text-[14px]"
                              />
                            </td>
                            <td className="py-4 min-w-[100px]">
                              <p className="text-[14px] font-[600] text-success">
                                Rs.{item.totalPrice.toFixed(2)}
                              </p>
                            </td>
                            <td className="py-4 text-center">
                              <button
                                onClick={() => handleRemoveFromPO(item.id)}
                                className="p-2 text-error hover:bg-hover rounded-lg transition-colors"
                                title="Remove from PO"
                              >
                                <Trash2 size={16} />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* PO History Tab */}
          {activeTab === "poHistory" && (
            <div className="bg-surface rounded-lg shadow-sm border border-line p-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-4">
                <h3 className="text-[18px] font-[600] text-fg">
                  Purchase Order History
                </h3>
                <div className="flex items-center gap-2 mt-2 sm:mt-0">
                  <span className="text-[12px] text-fg-secondary">
                    Total: {poHistory.length} POs
                  </span>
                </div>
              </div>

              {poHistoryLoading ? (
                <Loader variant="section" text="Loading purchase orders..." />
              ) : poHistoryError ? (
                <div className="text-center py-12">
                  <FileText size={48} className="mx-auto text-error mb-4" />
                  <p className="text-[16px] font-[500] text-fg mb-2">
                    Error loading purchase orders
                  </p>
                  <p className="text-[14px] text-fg-secondary mb-4">
                    {poHistoryError}
                  </p>
                </div>
              ) : poHistory.length === 0 ? (
                <div className="text-center py-12">
                  <FileText size={48} className="mx-auto text-fg-secondary mb-4" />
                  <p className="text-[16px] font-[500] text-fg mb-2">
                    No purchase orders created
                  </p>
                  <p className="text-[14px] text-fg-secondary">
                    Purchase orders will appear here once created
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <thead>
                      <tr className="border-b border-line">
                        <th className="text-left py-3 text-[12px] font-[600] text-fg uppercase">
                          PO Details
                        </th>
                        <th className="text-left py-3 text-[12px] font-[600] text-fg uppercase">
                          Supplier
                        </th>
                        <th className="text-left py-3 text-[12px] font-[600] text-fg uppercase">
                          Items
                        </th>
                        <th className="text-left py-3 text-[12px] font-[600] text-fg uppercase">
                          Total Cost
                        </th>
                        <th className="text-left py-3 text-[12px] font-[600] text-fg uppercase">
                          Status
                        </th>
                        <th className="text-left py-3 text-[12px] font-[600] text-fg uppercase">
                          Delivery
                        </th>
                        <th className="text-center py-3 text-[12px] font-[600] text-fg uppercase">
                          Action
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {poHistory.map((po) => (
                        <tr
                          key={po.id}
                          className="border-b border-line hover:bg-subtle"
                        >
                          <td className="py-4">
                            <div>
                              <p className="text-[14px] font-[600] text-fg">
                                {po.poNumber}
                              </p>
                              <p className="text-[12px] text-fg-secondary">
                                {new Date(po.date).toLocaleDateString()}
                              </p>
                            </div>
                          </td>
                          <td className="py-4">
                            <div className="flex items-center gap-2">
                              <div className="w-8 h-8 bg-app rounded-full flex items-center justify-center">
                                <Building
                                  size={14}
                                  className="text-fg-secondary"
                                />
                              </div>
                              <p className="text-[14px] font-[500] text-fg">
                                {po.supplier}
                              </p>
                            </div>
                          </td>
                          <td className="py-4">
                            <p className="text-[14px] font-[600] text-fg">
                              {po.itemCount} items
                            </p>
                          </td>
                          <td className="py-4">
                            <p className="text-[14px] font-[600] text-success">
                              Rs.{po.totalCost.toFixed(2)}
                            </p>
                          </td>
                          <td className="py-4">
                            <span
                              className={`inline-flex items-center px-2 py-1 rounded-full text-[12px] font-[500] ${po.status === "Pending"
                                  ? "bg-hover text-warning"
                                  : po.status === "Approved"
                                    ? "bg-hover text-brand-fg"
                                    : po.status === "Completed"
                                      ? "bg-hover text-success"
                                      : po.status === "Pending Approval"
                                        ? "bg-hover text-error"
                                        : "bg-subtle text-fg-secondary"
                                }`}
                            >
                              {po.status === "Pending" && (
                                <Clock size={10} className="mr-1" />
                              )}
                              {po.status === "Approved" && (
                                <CheckCircle2 size={10} className="mr-1" />
                              )}
                              {po.status === "Completed" && (
                                <CheckCircle2 size={10} className="mr-1" />
                              )}
                              {po.status === "Pending Approval" && (
                                <AlertTriangle size={10} className="mr-1" />
                              )}
                              {po.status.toUpperCase()}
                            </span>
                          </td>
                          <td className="py-4">
                            <div className="flex items-center gap-2">
                              <Calendar size={14} className="text-fg-secondary" />
                              <p className="text-[14px] text-fg">
                                {new Date(
                                  po.expectedDelivery
                                ).toLocaleDateString()}
                              </p>
                            </div>
                          </td>
                          <td className="py-4 text-center">
                            <button
                              onClick={() => handleViewPODetails(po)}
                              className="inline-flex items-center gap-2 px-3 py-2 text-brand-fg bg-hover hover:bg-line text-[12px] font-[500] rounded-lg transition-colors"
                            >
                              <Eye size={14} />
                              View
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </main>
      </div>

      {/* PO Creation Form Modal */}
      {showPOForm && (
        <div className="fixed inset-0 bg-backdrop bg-opacity-50 z-[9999] flex items-center justify-center p-4">
          <div className="bg-elevated rounded-lg shadow-2xl max-w-4xl w-full max-h-[90vh] overflow-y-auto">
            {/* Modal Header */}
            <div className="flex items-center justify-between p-6 border-b border-line">
              <div>
                <h2 className="text-[20px] font-[600] text-fg">
                  Create Purchase Order
                </h2>
                <p className="text-[14px] text-fg-secondary mt-1">
                  PO Number: {poForm.poNumber}
                </p>
              </div>
              <button aria-label="Close"
                onClick={() => setShowPOForm(false)}
                className="p-2 hover:bg-subtle rounded-lg transition-colors"
              >
                <X size={20} className="text-fg-secondary" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6">
              {/* PO Header Details */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6 p-4 bg-subtle rounded-lg">
                <div>
                  <label className="block text-[12px] font-[500] text-fg-secondary mb-1">
                    PO Number
                  </label>
                  <input
                    type="text"
                    value={poForm.poNumber}
                    readOnly
                    className="w-full p-2 border border-line rounded-md bg-subtle text-[14px] font-[600] text-fg"
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-[500] text-fg-secondary mb-1">
                    PO Date
                  </label>
                  <input
                    type="date"
                    value={poForm.poDate}
                    onChange={(e) =>
                      setPOForm({ ...poForm, poDate: e.target.value })
                    }
                    className="w-full p-2 border border-line rounded-md focus:outline-none focus:ring-2 focus:ring-brand-fg text-[14px]"
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-[500] text-fg-secondary mb-1">
                    Expected Delivery *
                  </label>
                  <input
                    type="date"
                    value={poForm.expectedDeliveryDate}
                    onChange={(e) =>
                      setPOForm({
                        ...poForm,
                        expectedDeliveryDate: e.target.value,
                      })
                    }
                    min={poForm.poDate}
                    className="w-full p-2 border border-line rounded-md focus:outline-none focus:ring-2 focus:ring-brand-fg text-[14px]"
                    required
                  />
                </div>
              </div>

              {/* Items Summary */}
              <div className="mb-6">
                <h4 className="text-[16px] font-[600] text-fg mb-4">
                  Order Summary
                </h4>
                <div className="border border-line rounded-lg">
                  <div className="bg-subtle px-4 py-3 border-b border-line grid grid-cols-12 gap-2">
                    <div className="col-span-4 text-[12px] font-[600] text-fg uppercase">
                      Item
                    </div>
                    <div className="col-span-2 text-[12px] font-[600] text-fg uppercase">
                      Supplier
                    </div>
                    <div className="col-span-2 text-[12px] font-[600] text-fg uppercase text-center">
                      Quantity
                    </div>
                    <div className="col-span-2 text-[12px] font-[600] text-fg uppercase text-right">
                      Unit Price
                    </div>
                    <div className="col-span-2 text-[12px] font-[600] text-fg uppercase text-right">
                      Total
                    </div>
                  </div>
                  {poForm.items.map((item, index) => (
                    <div
                      key={item.id}
                      className="px-4 py-3 border-b border-line last:border-b-0 grid grid-cols-12 gap-2 items-center"
                    >
                      <div className="col-span-4">
                        <p className="text-[14px] font-[500] text-fg">
                          {item.name}
                        </p>
                        <p className="text-[12px] text-fg-secondary">
                          {item.selectedBrand.brand} | {item.code}
                        </p>
                      </div>
                      <div className="col-span-2">
                        <p className="text-[14px] text-fg">
                          {item.selectedSupplier.name}
                        </p>
                      </div>
                      <div className="col-span-2 text-center">
                        <p className="text-[14px] font-[600] text-fg">
                          {item.quantity} {item.unit}
                        </p>
                        {item.quantity > item.maxOrderQty && (
                          <p className="text-[12px] text-warning flex items-center justify-center gap-1 mt-1">
                            <AlertTriangle size={10} />
                            Needs Approval
                          </p>
                        )}
                      </div>
                      <div className="col-span-2 text-right">
                        <p className="text-[14px] text-fg">
                          Rs.{item.unitPrice.toFixed(2)}
                        </p>
                      </div>
                      <div className="col-span-2 text-right">
                        <p className="text-[14px] font-[600] text-success">
                          Rs.{item.totalPrice.toFixed(2)}
                        </p>
                      </div>
                    </div>
                  ))}
                  <div className="px-4 py-3 bg-subtle grid grid-cols-12 gap-2">
                    <div className="col-span-8"></div>
                    <div className="col-span-2 text-right">
                      <p className="text-[14px] font-[600] text-fg">
                        Grand Total:
                      </p>
                    </div>
                    <div className="col-span-2 text-right">
                      <p className="text-[18px] font-[700] text-success">
                        Rs.{getTotalPOValue().toFixed(2)}
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Validation Warnings */}
              {poForm.items.some(
                (item) => item.quantity > item.maxOrderQty
              ) && (
                  <div className="mb-6 p-4 bg-hover border border-warning rounded-lg">
                    <div className="flex items-start gap-3">
                      <AlertTriangle
                        size={20}
                        className="text-warning mt-0.5"
                      />
                      <div>
                        <p className="text-[14px] font-[600] text-warning mb-1">
                          Manager Approval Required
                        </p>
                        <p className="text-[14px] text-fg">
                          Some items exceed maximum stock level limits. This PO
                          will require manager approval before processing.
                        </p>
                      </div>
                    </div>
                  </div>
                )}
            </div>

            {/* Modal Footer */}
            <div className="flex justify-between items-center p-6 border-t border-line">
              <div className="text-[14px] text-fg-secondary">
                <p>
                  Total Items: {poForm.items.length} | Total Value: Rs.
                  {getTotalPOValue().toFixed(2)}
                </p>
              </div>
              <div className="flex gap-3">
                <button
                  onClick={() => setShowPOForm(false)}
                  className="px-4 py-2 text-[14px] font-[500] text-fg-secondary bg-surface border border-line hover:bg-subtle rounded-md transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={handleSubmitPO}
                  className="flex items-center gap-2 px-4 py-2 text-[14px] font-[500] text-on-brand bg-brand hover:bg-brand-hover rounded-md transition-colors"
                >
                  <Save size={16} />
                  Submit PO
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* PO Details View Modal */}
      {showPODetails && selectedPO && (
        <div className="fixed inset-0 bg-backdrop bg-opacity-50 z-[9999] flex items-center justify-center p-4">
          <div className="bg-elevated rounded-lg shadow-2xl max-w-4xl w-full max-h-[90vh] overflow-y-auto">
            {/* Modal Header */}
            <div className="flex items-center justify-between p-6 border-b border-line">
              <div>
                <h2 className="text-[20px] font-[600] text-fg">
                  Purchase Order Details
                </h2>
                <p className="text-[14px] text-fg-secondary mt-1">
                  {selectedPO.poNumber} |{" "}
                  {new Date(selectedPO.date).toLocaleDateString()}
                </p>
              </div>
              <button aria-label="Close"
                onClick={() => setShowPODetails(false)}
                className="p-2 hover:bg-subtle rounded-lg transition-colors"
              >
                <X size={20} className="text-fg-secondary" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6">
              {/* PO Header Info */}
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6 p-4 bg-subtle rounded-lg">
                <div>
                  <p className="text-[12px] font-[500] text-fg-secondary mb-1">
                    Supplier
                  </p>
                  <p className="text-[14px] font-[600] text-fg">
                    {selectedPO.supplier}
                  </p>
                </div>
                <div>
                  <p className="text-[12px] font-[500] text-fg-secondary mb-1">
                    Total Cost
                  </p>
                  <p className="text-[14px] font-[600] text-success">
                    Rs.{selectedPO.totalCost.toFixed(2)}
                  </p>
                </div>
                <div>
                  <p className="text-[12px] font-[500] text-fg-secondary mb-1">
                    Status
                  </p>
                  <span
                    className={`inline-flex items-center px-2 py-1 rounded-full text-[12px] font-[500] ${selectedPO.status === "Pending"
                        ? "bg-hover text-warning"
                        : selectedPO.status === "Approved"
                          ? "bg-hover text-brand-fg"
                          : selectedPO.status === "Completed"
                            ? "bg-hover text-success"
                            : "bg-subtle text-fg-secondary"
                      }`}
                  >
                    {selectedPO.status.toUpperCase()}
                  </span>
                </div>
                <div>
                  <p className="text-[12px] font-[500] text-fg-secondary mb-1">
                    Expected Delivery
                  </p>
                  <p className="text-[14px] font-[600] text-fg">
                    {new Date(selectedPO.expectedDelivery).toLocaleDateString()}
                  </p>
                </div>
              </div>

              {/* Items Table */}
              <div>
                <h4 className="text-[16px] font-[600] text-fg mb-4">
                  Ordered Items
                </h4>
                <div className="border border-line rounded-lg overflow-x-auto">
                  <table className="w-full">
                    <thead className="bg-subtle">
                      <tr>
                        <th className="text-left py-3 px-4 text-[12px] font-[600] text-fg uppercase">
                          Item
                        </th>
                        <th className="text-left py-3 px-4 text-[12px] font-[600] text-fg uppercase">
                          Brand
                        </th>
                        <th className="text-center py-3 px-4 text-[12px] font-[600] text-fg uppercase">
                          Quantity
                        </th>
                        <th className="text-right py-3 px-4 text-[12px] font-[600] text-fg uppercase">
                          Unit Price
                        </th>
                        <th className="text-right py-3 px-4 text-[12px] font-[600] text-fg uppercase">
                          Total
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {(selectedPO.items &&
                        selectedPO.items.map((item, index) => (
                          <tr key={index} className="hover:bg-subtle">
                            <td className="py-3 px-4">
                              <div>
                                <p className="text-[14px] font-[500] text-fg">
                                  {item.name}
                                </p>
                                <p className="text-[12px] text-fg-secondary">
                                  {item.code}
                                </p>
                              </div>
                            </td>
                            <td className="py-3 px-4">
                              <p className="text-[14px] text-fg">
                                {item.selectedBrand?.brand || "N/A"}
                              </p>
                            </td>
                            <td className="py-3 px-4 text-center">
                              <p className="text-[14px] font-[600] text-fg">
                                {item.quantity} {item.unit}
                              </p>
                            </td>
                            <td className="py-3 px-4 text-right">
                              <p className="text-[14px] text-fg">
                                Rs.{item.unitPrice.toFixed(2)}
                              </p>
                            </td>
                            <td className="py-3 px-4 text-right">
                              <p className="text-[14px] font-[600] text-success">
                                Rs.{item.totalPrice.toFixed(2)}
                              </p>
                            </td>
                          </tr>
                        ))) || (
                          <tr>
                            <td
                              colSpan="5"
                              className="py-8 text-center text-fg-secondary"
                            >
                              No item details available
                            </td>
                          </tr>
                        )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="flex justify-end p-6 border-t border-line">
              <button
                onClick={handlePrint}
                className="mr-3 flex items-center gap-2 px-3 py-2 text-[14px] font-[500] text-brand-fg bg-hover hover:bg-line rounded-lg transition-colors"
              >
                Print
              </button>

              <button
                onClick={() => setShowPODetails(false)}
                className="px-4 py-2 text-[14px] font-[500] text-fg-secondary bg-surface border border-line hover:bg-subtle rounded-md transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sidebar Overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-backdrop bg-opacity-50 z-[9998] md:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}
    </div>
  );
}
