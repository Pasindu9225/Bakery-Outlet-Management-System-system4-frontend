import React, { useState, useRef, useEffect } from "react";
import { FileText, Calendar, Download, Filter, FileSpreadsheet, TrendingUp, Package, ShoppingCart, AlertTriangle, Store, ChevronDown } from "lucide-react";
import axiosInstance from "../services/api";
import jsPDF from 'jspdf';
import { logExport } from "../services/auditLog";
import { exportReportToExcel } from "../utils/exportToExcel";
import { companyInfo } from "../utils/companyInfo";
import { usePackSizes, packContents } from "../utils/packSize";
import autoTable from 'jspdf-autotable';

import AdminNavBar from "../component/AdminNavBar.jsx";
import AdminSidebar from "../component/AdminSidebar.jsx";

// "unitPrice" -> "Unit Price": the same column headings as on screen
const LABELS = { quantity: "Sales Qty", total: "Total Sales", id: "ID" };
const columnLabel = (key) => LABELS[key] || key.replace(/([A-Z])/g, ' $1').trim().replace(/^./, (c) => c.toUpperCase());
// Sales report column order (client 19 Nov); any other field the server sends goes after these
const SALES_ORDER = ["date", "product", "unitPrice", "quantity", "total", "id", "category", "outlet"];
const inSalesOrder = (row) => Object.fromEntries([
    ...SALES_ORDER.filter((k) => k in row).map((k) => [k, row[k]]),
    ...Object.entries(row).filter(([k]) => !SALES_ORDER.includes(k)),
]);

export default function AdminGenerateReports() {
    const [sidebarOpen, setSidebarOpen] = useState(false);
    const [activeSection, setActiveSection] = useState('Generate Reports');
    const tableRef = useRef(null);
    
    // Filter states
    const [reportType, setReportType] = useState('Sales');
    const packIndex = usePackSizes();
    // Stock Report: a pack item also says what it holds, e.g. "pack (425 g)" - on screen and in every export.
    const cellText = (item, h) => h === "unit" && item.code
        ? `${item[h]}${packContents(packIndex, item.quantity, item[h], { code: item.code, name: item.material })}` : item[h];
    const [dateFrom, setDateFrom] = useState('');
    const [dateTo, setDateTo] = useState('');
    const [outlet, setOutlet] = useState('All Outlets');
    const [category, setCategory] = useState('All Categories');
    const [employee, setEmployee] = useState('All Employees');
    const [reportGenerated, setReportGenerated] = useState(false);

    const [fetchedReportData, setFetchedReportData] = useState([]);
    const latestRequest = useRef(0);   // only the newest report request may fill the table
    const [actualGp, setActualGp] = useState(null);
    const [outlets, setOutlets] = useState(['All Outlets']);
    const [categories, setCategories] = useState(['All Categories']);
    const [employees, setEmployees] = useState(['All Employees']);

    // Fetch filters data from backend on mount
    useEffect(() => {
        const fetchFilterData = async () => {
            try {
                const categoriesRes = await axiosInstance.get(`/api/v1/admin/product/categories`);
                if (categoriesRes.data && Array.isArray(categoriesRes.data)) {
                    const fetchedCategories = categoriesRes.data.map(cat => cat.name || cat.categoryName).filter(Boolean);
                    const uniqueCats = [...new Set(fetchedCategories)];
                    setCategories(['All Categories', ...uniqueCats]);
                }
            } catch (err) {
                console.error("Error fetching categories:", err);
            }

            try {
                const employeesRes = await axiosInstance.get(`/ADMIN/v1/users`);
                if (employeesRes.data && Array.isArray(employeesRes.data)) {
                    const fetchedEmployees = employeesRes.data.map(u => `${u.firstName || ''} ${u.lastName || ''}`.trim()).filter(Boolean);
                    const uniqueEmps = [...new Set(fetchedEmployees)];
                    setEmployees(['All Employees', ...uniqueEmps]);
                }
            } catch (err) {
                console.error("Error fetching employees:", err);
            }

            try {
                const outletsRes = await axiosInstance.get(`/api/v1/admin/outlet/all`);
                if (outletsRes.data && Array.isArray(outletsRes.data)) {
                    const fetchedOutlets = outletsRes.data.map(o => o.name).filter(Boolean);
                    const uniqueOutlets = [...new Set(fetchedOutlets)];
                    setOutlets(['All Outlets', ...uniqueOutlets]);
                }
            } catch (err) {
                console.error("Error fetching outlets:", err);
            }
        };

        fetchFilterData();
    }, []);

    // Initial data fetch on mount
    useEffect(() => {
        handleApplyFilters();
    }, []);

    const handleApplyFilters = async () => {
        setReportGenerated(true);
        const request = ++latestRequest.current;
        console.log('Generating report:', { reportType, dateFrom, dateTo, outlet, category, employee });
        try {
            const response = await axiosInstance.get(`/api/admin/dashboard/reports`, {
                params: {
                    reportType: reportType,
                    dateFrom: dateFrom || undefined,
                    dateTo: dateTo || undefined,
                    outlet: outlet !== 'All Outlets' ? outlet : undefined,
                    category: category !== 'All Categories' ? category : undefined,
                    employee: employee !== 'All Employees' ? employee : undefined
                }
            });
            if (request === latestRequest.current) setFetchedReportData(response.data);
            // Stock Report: also the actual GP for the chosen dates
            const gp = reportType === 'Stock'
                ? (await axiosInstance.get(`/api/admin/dashboard/reports/actual-gp`, {
                    params: { dateFrom: dateFrom || undefined, dateTo: dateTo || undefined }
                }).catch(() => ({ data: null }))).data
                : null;
            if (request === latestRequest.current) setActualGp(gp);
        } catch (error) {
            console.error("Error generating report:", error);
            if (request === latestRequest.current) { setFetchedReportData([]); setActualGp(null); }
        }
    };

    const handleResetFilters = () => {
        setReportType('Sales');
        setDateFrom('');
        setDateTo('');
        setOutlet('All Outlets');
        setCategory('All Categories');
        setEmployee('All Employees');
        setReportGenerated(false);
    };

    const getCurrentData = () => {
        const data = fetchedReportData || [];
        return reportType === 'Sales' ? data.map(inSalesOrder) : data;
    };

    const getReportIcon = () => {
        switch(reportType) {
            case 'Sales': return <TrendingUp className="w-5 h-5" />;
            case 'Stock': return <Package className="w-5 h-5" />;
            case 'Production': return <ShoppingCart className="w-5 h-5" />;
            case 'Wastage':
            case 'POS Wastage':
            case 'Store Wastage': return <AlertTriangle className="w-5 h-5" />;
            default: return <FileText className="w-5 h-5" />;
        }
    };

    const calculateSummary = () => {
        const data = getCurrentData();
        
        switch(reportType) {
            case 'Sales':
                const totalSales = data.reduce((sum, item) => sum + item.total, 0);
                const totalQuantity = data.reduce((sum, item) => sum + item.quantity, 0);
                return {
                    'Total Sales': `Rs. ${totalSales.toLocaleString()}`,
                    'Total Items Sold': totalQuantity.toLocaleString(),
                    'Average Transaction': `Rs. ${(totalSales / data.length).toFixed(2)}`,
                    'Number of Transactions': data.length
                };
            case 'Stock':
                const totalStockValue = data.reduce((sum, item) => sum + item.totalValue, 0);
                const lowStockItems = data.filter(item => item.status === 'Low Stock' || item.status === 'Critical').length;
                return {
                    'Total Stock Value': `Rs. ${totalStockValue.toLocaleString()}`,
                    'Total Items': data.length,
                    'Low Stock Items': lowStockItems,
                    'In Stock Items': data.filter(item => item.status === 'In Stock').length
                };
            case 'Production':
                const totalProduction = data.reduce((sum, item) => sum + item.quantity, 0);
                const totalCost = data.reduce((sum, item) => sum + item.cost, 0);
                return {
                    'Total Production': `${totalProduction.toLocaleString()} units`,
                    'Total Cost': `Rs. ${totalCost.toLocaleString()}`,
                    'Batches Completed': data.filter(item => item.status === 'Completed').length,
                    'Total Batches': data.length
                };
            case 'Wastage':
            case 'POS Wastage':
            case 'Store Wastage':
                const totalWastage = data.reduce((sum, item) => sum + item.quantity, 0);
                const totalWastageCost = data.reduce((sum, item) => sum + item.cost, 0);
                return {
                    'Total Wastage': `${totalWastage} units`,
                    'Total Cost': `Rs. ${totalWastageCost.toLocaleString()}`,
                    'Average Loss per Item': `Rs. ${(totalWastageCost / data.length).toFixed(2)}`,
                    'Number of Incidents': data.length
                };
            default:
                return {};
        }
    };

    // Export to CSV
    const handleExportCSV = () => {
        const data = getCurrentData();
        if (data.length === 0) return;

        let csvContent = "data:text/csv;charset=utf-8,";
        
        // Get headers from first data item
        const headers = Object.keys(data[0]);
        csvContent += headers.map(columnLabel).join(',') + '\n';
        
        // Add data rows
        data.forEach((item) => {
            const row = headers.map(header => {
                const value = cellText(item, header);
                return typeof value === 'string' && value.includes(',') ? `"${value}"` : value;
            });
            csvContent += row.join(',') + '\n';
        });
        
        const encodedUri = encodeURI(csvContent);
        const link = document.createElement('a');
        link.setAttribute('href', encodedUri);
        link.setAttribute('download', `${reportType}_Report_${new Date().toLocaleDateString("en-CA")}.csv`);
        logExport("ADMIN", `Exported ${reportType} report as CSV`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    };

    // Export to Excel
    const handleExportExcel = () => {
        const data = getCurrentData();
        if (data.length === 0) return;

        const headers = Object.keys(data[0]);
        exportReportToExcel({
            title: `${reportType} Report`,
            notes: [`Generated: ${new Date().toLocaleString()}`, dateFrom && dateTo ? `Period: ${dateFrom} to ${dateTo}` : ""],
            headers: headers.map(columnLabel),
            rows: data.map((item) => headers.map((h) => cellText(item, h))),
            filename: `${reportType}_Report_${new Date().toLocaleDateString("en-CA")}`,
            sheetName: `${reportType} Report`,
        });
    };

    // Export to PDF
    const handleExportPDF = () => {
        const data = getCurrentData();
        if (data.length === 0) return;

        const doc = new jsPDF("p", "mm", "a4");
        const marginX = 14;
        let y = 15;

        // === HEADER SECTION ===
        doc.setFont("helvetica", "bold");
        doc.setFontSize(16);
        doc.text(`${reportType} Report`, marginX, y);
        y += 15;

        doc.setFont("helvetica", "normal");
        doc.setFontSize(10);
        doc.setTextColor(50);

        const infoItems = [
            { label: "Report Type", value: reportType },
            { label: "Generated", value: new Date().toLocaleString() },
        ];

        if (dateFrom && dateTo) {
            infoItems.push({ label: "Period", value: `${dateFrom} to ${dateTo}` });
        }
        if (outlet !== 'All Outlets') {
            infoItems.push({ label: "Outlet", value: outlet });
        }
        if (category !== 'All Categories') {
            infoItems.push({ label: "Category", value: category });
        }

        const colWidth = 90;
        const rowHeight = 8;
        let col = 0;
        infoItems.forEach((item) => {
            const x = marginX + col * colWidth;
            doc.text(`${item.label}: ${item.value}`, x, y);
            col++;
            if (col >= 2) {
                col = 0;
                y += rowHeight;
            }
        });

        if (col !== 0) y += rowHeight;

        // === SUMMARY SECTION ===
        const summary = calculateSummary();

        doc.setFont("helvetica", "normal");
        doc.setFontSize(10);
        col = 0;
        Object.entries(summary).forEach(([key, value]) => {
            const x = marginX + col * colWidth;
            doc.text(`${key}: ${value}`, x, y);
            col++;
            if (col >= 2) {
                col = 0;
                y += rowHeight;
            }
        });

        if (col !== 0) y += rowHeight;
        y += 5;

        // === TABLE SECTION ===
        const headers = Object.keys(data[0]);
        const tableRows = data.map(item => headers.map(h => String(cellText(item, h))));

        autoTable(doc, {
            startY: y,
            head: [headers.map(columnLabel)],
            body: tableRows,
            theme: "grid",
            styles: {
                lineColor: [0, 0, 0],
                lineWidth: 0.2,
                textColor: [0, 0, 0],
                fontSize: 8,
            },
            headStyles: {
                fillColor: [255, 255, 255],
                textColor: [0, 0, 0],
                fontStyle: "bold",
                lineWidth: 0.3,
            },
            alternateRowStyles: { fillColor: [245, 245, 245] },
            margin: { left: marginX, right: marginX },
        });

        // === FOOTER SECTION ===
        const pageCount = doc.internal.getNumberOfPages();
        for (let i = 1; i <= pageCount; i++) {
            doc.setPage(i);
            const pageWidth = doc.internal.pageSize.width;
            const pageHeight = doc.internal.pageSize.height;
            doc.setFontSize(8);
            doc.setTextColor(80);
            doc.text(
                `Page ${i} of ${pageCount} | © ${new Date().getFullYear()} ${companyInfo.name}`,
                pageWidth / 2,
                pageHeight - 10,
                { align: "center" }
            );
        }

        // === SAVE FILE ===
        doc.save(`${reportType}_Report_${new Date().toLocaleDateString("en-CA")}.pdf`);
        logExport("ADMIN", `Exported ${reportType} report as PDF`);
    };

    const renderTableContent = () => {
        const data = getCurrentData();
        
        if (!reportGenerated) {
            return (
                <div className="text-center py-20">
                    <FileText size={64} className="mx-auto text-fg-secondary mb-4" />
                    <h3 className="text-[18px] font-[600] text-fg mb-2">No Report Generated</h3>
                    <p className="text-[14px] text-fg-secondary">
                        Select filters and click "Generate Report" to view data
                    </p>
                </div>
            );
        }

        if (data.length === 0) {
            return (
                <div className="text-center py-20">
                    <AlertTriangle size={64} className="mx-auto text-warning mb-4" />
                    <h3 className="text-[18px] font-[600] text-fg mb-2">No Data Available</h3>
                    <p className="text-[14px] text-fg-secondary">
                        No records found for the selected filters
                    </p>
                </div>
            );
        }

        return (
            <div className="overflow-x-auto" ref={tableRef}>
                <table className="w-full">
                    <thead>
                        <tr className="border-b-2 border-line">
                            {Object.keys(data[0]).map((header) => (
                                <th key={header} className="text-left py-4 text-[14px] font-[600] text-fg ">
                                    {columnLabel(header)}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                        {data.map((row, index) => (
                            <tr key={index} className="hover:bg-subtle transition-colors">
                                {Object.entries(row).map(([key, value], i) => (
                                    <td key={i} className="py-4 text-[14px] text-fg">
                                        {key === 'status' ? (
                                            <span className={`inline-flex items-center px-3 py-1 rounded-full text-[12px] font-[500] ${
                                                value === 'Active' || value === 'Completed' || value === 'In Stock' 
                                                    ? 'bg-hover text-success'
                                                    : value === 'Low Stock' || value === 'In Progress'
                                                    ? 'bg-hover text-warning'
                                                    : 'bg-hover text-error'
                                            }`}>
                                                {value}
                                            </span>
                                        ) : typeof value === 'number' && (key.includes('total') || key.includes('price') || key.includes('cost') || key.includes('Value')) ? (
                                            `Rs. ${value.toLocaleString()}`
                                        ) : (
                                            cellText(row, key)
                                        )}
                                    </td>
                                ))}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        );
    };

    return (
        <div className="flex bg-app h-screen overflow-hidden">
            {/* Sidebar */}
            <AdminSidebar sidebarOpen={sidebarOpen} />

            <div className="flex-1 flex flex-col h-screen overflow-hidden">
                {/* Navbar */}
                <AdminNavBar
                    sidebarOpen={sidebarOpen}
                    setSidebarOpen={setSidebarOpen}
                    activeSection={activeSection}
                />

                <main className="flex-1 p-4 sm:p-6 lg:p-8 overflow-y-auto overflow-x-hidden">
                    {/* Page Header */}
                    <div className="mb-6">
                        <h1 className="text-[20px] font-[600] text-fg mb-1">
                            Generate Reports
                        </h1>
                        <p className="text-[14px] leading-[20px] font-[400] text-fg-secondary">
                            Filter, view, and export detailed operational reports
                        </p>
                    </div>

                    {/* Filters & Controls Card */}
                    <div className="bg-surface rounded-lg shadow-sm border border-line p-6 mb-6">
                     

                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mb-4">
                            {/* Report Type Selector */}
                            <div>
                                <label className="block text-[14px] font-[500] text-fg mb-2">
                                    Report Type
                                </label>
                                <div className="relative">
                                    <select
                                        value={reportType}
                                        onChange={(e) => setReportType(e.target.value)}
                                        className="w-full px-4 py-2.5 border border-line rounded-md text-[14px] focus:outline-none focus:ring-2 focus:ring-brand-fg bg-surface appearance-none"
                                    >
                                        <option value="Sales">Sales Report</option>
                                        <option value="Stock">Stock Report</option>
                                        {/* individual POS (System 4): Production, Purchases and Outlet Distribution are hidden (no production / purchasing) */}
                                        {/* <option value="Production">Production Report</option> */}
                                        <option value="POS Wastage">POS Wastage Report</option>
                                        <option value="Store Wastage">Store &amp; MPC Wastage Report</option>
                                        {/* <option value="Purchases">Purchases Report</option> */}
                                        {/* <option value="Outlet Distribution">Outlet Distribution</option> */}
                                        <option value="MPC Requests">MPC Material Requests</option>
                                    </select>
                                    <ChevronDown className="absolute right-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-fg-secondary pointer-events-none" />
                                </div>
                            </div>

                            {/* Date From */}
                            <div>
                                <label className="block text-[14px] font-[500] text-fg mb-2">
                                    From Date
                                </label>
                                <div className="relative">
                                    <Calendar className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-fg-secondary" />
                                    <input
                                        type="date"
                                        value={dateFrom}
                                        onChange={(e) => setDateFrom(e.target.value)}
                                        className="w-full pl-10 pr-4 py-2.5 border border-line rounded-md text-[14px] focus:outline-none focus:ring-2 focus:ring-brand-fg bg-surface"
                                    />
                                </div>
                            </div>

                            {/* Date To */}
                            <div>
                                <label className="block text-[14px] font-[500] text-fg mb-2">
                                    To Date
                                </label>
                                <div className="relative">
                                    <Calendar className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-fg-secondary" />
                                    <input
                                        type="date"
                                        value={dateTo}
                                        onChange={(e) => setDateTo(e.target.value)}
                                        className="w-full pl-10 pr-4 py-2.5 border border-line rounded-md text-[14px] focus:outline-none focus:ring-2 focus:ring-brand-fg bg-surface"
                                    />
                                </div>
                            </div>

                            {/* Outlet Selection */}
                            <div>
                                <label className="block text-[14px] font-[500] text-fg mb-2">
                                    Outlet
                                </label>
                                <div className="relative">
                                    <Store className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-fg-secondary" />
                                    <select
                                        value={outlet}
                                        onChange={(e) => setOutlet(e.target.value)}
                                        className="w-full pl-10 pr-4 py-2.5 border border-line rounded-md text-[14px] focus:outline-none focus:ring-2 focus:ring-brand-fg bg-surface appearance-none"
                                    >
                                        {outlets.map((opt) => (
                                            <option key={opt} value={opt}>{opt}</option>
                                        ))}
                                    </select>
                                    <ChevronDown className="absolute right-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-fg-secondary pointer-events-none" />
                                </div>
                            </div>

                            {/* Category Selection */}
                            <div>
                                <label className="block text-[14px] font-[500] text-fg mb-2">
                                    Product Category
                                </label>
                                <div className="relative">
                                    <Package className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-fg-secondary" />
                                    <select
                                        value={category}
                                        onChange={(e) => setCategory(e.target.value)}
                                        className="w-full pl-10 pr-4 py-2.5 border border-line rounded-md text-[14px] focus:outline-none focus:ring-2 focus:ring-brand-fg bg-surface appearance-none"
                                    >
                                        {categories.map((cat) => (
                                            <option key={cat} value={cat}>{cat}</option>
                                        ))}
                                    </select>
                                    <ChevronDown className="absolute right-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-fg-secondary pointer-events-none" />
                                </div>
                            </div>

                            {/* Employee Selection */}
                            <div>
                                <label className="block text-[14px] font-[500] text-fg mb-2">
                                    Employee/User
                                </label>
                                <select
                                    value={employee}
                                    onChange={(e) => setEmployee(e.target.value)}
                                    className="w-full px-4 py-2.5 border border-line rounded-md text-[14px] focus:outline-none focus:ring-2 focus:ring-brand-fg bg-surface"
                                >
                                    {employees.map((emp) => (
                                        <option key={emp} value={emp}>{emp}</option>
                                    ))}
                                </select>
                            </div>
                        </div>

                        {/* Action Buttons */}
                        <div className="flex gap-3">
                            <button
                                onClick={handleApplyFilters}
                                className="px-6 py-2.5 bg-brand hover:bg-brand-hover text-on-brand rounded-md text-[14px] font-[500] transition-colors"
                            >
                                Generate Report
                            </button>
                            <button
                                onClick={handleResetFilters}
                                className="px-6 py-2.5 border border-line text-fg rounded-md text-[14px] font-[500] hover:bg-subtle transition-colors"
                            >
                                Reset
                            </button>
                        </div>
                    </div>

                    {/* Summary Statistics Panel */}
                    {reportGenerated && getCurrentData().length > 0 && (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
                            {Object.entries(calculateSummary()).map(([key, value]) => (
                                <div key={key} className="bg-surface rounded-lg shadow-sm border border-line p-6">
                                    <div className="flex items-center justify-between mb-2">
                                        <p className="text-[14px] font-[500] text-fg-secondary">{key}</p>
                                        <div className="p-2 bg-hover rounded-lg">
                                            {getReportIcon()}
                                        </div>
                                    </div>
                                    <h3 className="text-[20px] font-[600] text-fg">
                                        {value}
                                    </h3>
                                </div>
                            ))}
                        </div>
                    )}

                    {/* Actual GP (Stock Report): sales - (opening stock + purchases - closing stock) */}
                    {reportGenerated && actualGp && (
                        <div className="bg-surface rounded-lg shadow-sm border border-line p-6 mb-6">
                            <h3 className="text-[16px] font-[600] text-fg">Actual GP</h3>
                            <p className="text-[13px] text-fg-secondary mb-4">
                                {actualGp.from} to {actualGp.to} · all outlets · materials used = opening main store stock + purchases − closing stock
                            </p>
                            <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-4">
                                {[
                                    ['Opening Stock', actualGp.openingStock],
                                    ['+ Purchases', actualGp.purchases],
                                    ['− Closing Stock', actualGp.closingStock],
                                    ['= Materials Used', actualGp.materialsUsed],
                                    ['Sales', actualGp.sales],
                                    ['Actual GP', actualGp.actualGp],
                                ].map(([label, v]) => (
                                    <div key={label}>
                                        <p className="text-[13px] text-fg-secondary">{label}</p>
                                        <p className="text-[16px] font-[600] text-fg">{v == null ? '—' : `Rs. ${Number(v).toLocaleString()}`}</p>
                                    </div>
                                ))}
                                <div>
                                    <p className="text-[13px] text-fg-secondary">GP %</p>
                                    <p className="text-[16px] font-[600] text-fg">{actualGp.gpPercent == null ? '—' : `${actualGp.gpPercent}%`}</p>
                                </div>
                            </div>
                            {actualGp.missing && <p className="text-[13px] text-fg-secondary mt-4">{actualGp.missing}</p>}
                        </div>
                    )}

                    {/* Report Preview Panel */}
                    <div className="bg-surface rounded-lg shadow-sm border border-line p-6">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-6">
                            <div className="flex items-center gap-3">
                                <div className="p-2 bg-hover rounded-lg">
                                    {getReportIcon()}
                                </div>
                                <div>
                                    <h3 className="text-[18px] font-[600] text-fg">
                                        {reportType} Report
                                    </h3>
                                    <p className="text-[14px] text-fg-secondary">
                                        {reportGenerated 
                                            ? `Showing ${getCurrentData().length} records`
                                            : 'Configure filters to generate report'
                                        }
                                    </p>
                                </div>
                            </div>

                            {/* Export Options */}
                            {reportGenerated && getCurrentData().length > 0 && (
                                <div className="flex gap-2 mt-4 sm:mt-0">
                                    <button
                                        onClick={handleExportCSV}
                                        className="flex items-center gap-2 px-4 py-2 border border-line text-fg rounded-md text-[14px] font-[500] hover:bg-subtle transition-colors"
                                        title="Export as CSV"
                                    >
                                        <FileText size={16} />
                                        <span className="hidden sm:inline">CSV</span>
                                    </button>
                                    <button
                                        onClick={handleExportExcel}
                                        className="flex items-center gap-2 px-4 py-2 border border-line text-fg rounded-md text-[14px] font-[500] hover:bg-subtle transition-colors"
                                        title="Export as Excel"
                                    >
                                        <FileSpreadsheet size={16} />
                                        <span className="hidden sm:inline">Excel</span>
                                    </button>
                                    <button
                                        onClick={handleExportPDF}
                                        className="flex items-center gap-2 px-4 py-2 border border-line text-fg rounded-md text-[14px] font-[500] hover:bg-subtle transition-colors"
                                        title="Export as PDF"
                                    >
                                        <Download size={16} />
                                        <span className="hidden sm:inline">PDF</span>
                                    </button>
                                </div>
                            )}
                        </div>

                        {/* Table Content */}
                        {renderTableContent()}

                        {/* Table Info Footer */}
                        {reportGenerated && getCurrentData().length > 0 && (
                            <div className="mt-6 pt-6 border-t border-line">
                                <p className="text-[12px] text-fg-secondary">
                                    <strong>Note:</strong> This report displays data based on the selected filters. 
                                    Export options are available for further analysis and record-keeping.
                                </p>
                            </div>
                        )}
                    </div>
                </main>
            </div>

            {/* Mobile Sidebar Overlay */}
            {sidebarOpen && (
                <div
                    className="fixed inset-0 bg-backdrop bg-opacity-50 z-[9998] md:hidden"
                    onClick={() => setSidebarOpen(false)}
                />
            )}
        </div>
    );
}