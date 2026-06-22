import { supabase } from './config.js';

/**
 * Log admin activity to Supabase activity_logs table
 * @param {string|null} adminId 
 * @param {string} actionType 
 * @param {string} module 
 * @param {string|null} targetId 
 * @param {string} description 
 */
export async function logActivity(adminId, actionType, module, targetId, description) {
    try {
        const { error } = await supabase.from('activity_logs').insert([{
            admin_id: adminId || null,
            action_type: actionType,
            module: module,
            target_id: targetId ? String(targetId) : null,
            description: description,
            ip_address: '127.0.0.1', // Client IP can be filled or omitted in pure frontend
            user_agent: navigator.userAgent
        }]);
        if (error) console.error("Error logging activity:", error);
    } catch (e) {
        console.error("Failed to log activity:", e);
    }
}

/**
 * Verify a plain text password against a bcrypt hash.
 * @param {string} password 
 * @param {string} hash 
 * @returns {boolean}
 */
export function verifyPassword(password, hash) {
    if (typeof dcodeIO !== 'undefined' && dcodeIO.bcrypt) {
        return dcodeIO.bcrypt.compareSync(password, hash);
    } else if (typeof bcrypt !== 'undefined') {
        return bcrypt.compareSync(password, hash);
    } else {
        console.error("BCrypt library not loaded");
        return false;
    }
}

/**
 * Generate a bcrypt hash for a password
 * @param {string} password 
 * @returns {string}
 */
export function hashPassword(password) {
    const saltRounds = 10;
    if (typeof dcodeIO !== 'undefined' && dcodeIO.bcrypt) {
        return dcodeIO.bcrypt.hashSync(password, saltRounds);
    } else if (typeof bcrypt !== 'undefined') {
        return bcrypt.hashSync(password, saltRounds);
    } else {
        console.error("BCrypt library not loaded");
        throw new Error("BCrypt library not loaded");
    }
}

/**
 * Format date string into YYYY-MM-DD
 * @param {string|Date} dateVal 
 * @returns {string}
 */
export function formatDate(dateVal) {
    if (!dateVal) return '';
    const d = new Date(dateVal);
    if (isNaN(d.getTime())) return '';
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

/**
 * Format time string into HH:MM AM/PM or HH:MM:SS
 * @param {string} timeStr 
 * @param {boolean} includeSeconds 
 * @returns {string}
 */
export function formatTime12Hour(timeStr) {
    if (!timeStr) return '';
    // timeStr could be "08:35:00" or similar
    const parts = timeStr.split(':');
    if (parts.length < 2) return timeStr;
    let hours = parseInt(parts[0], 10);
    const minutes = parts[1];
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12;
    hours = hours ? hours : 12; // the hour '0' should be '12'
    return `${String(hours).padStart(2, '0')}:${minutes} ${ampm}`;
}

/**
 * Format a full timestamp to Localized String
 * @param {string} timestamp 
 * @returns {string}
 */
export function formatDateTime(timestamp) {
    if (!timestamp) return '';
    const d = new Date(timestamp);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleDateString() + ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/**
 * Get Month Name from Month Number (1-12)
 * @param {number} num 
 * @returns {string}
 */
export function getMonthName(num) {
    const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    return months[num - 1] || '';
}

/**
 * Export data to CSV
 * @param {Array<string>} headers 
 * @param {Array<Array<any>>} rows 
 * @param {string} filename 
 */
export function exportToCSV(headers, rows, filename) {
    const csvContent = [
        headers.map(h => `"${h.replace(/"/g, '""')}"`).join(","),
        ...rows.map(row => row.map(val => {
            const str = val === null || val === undefined ? '' : String(val);
            return `"${str.replace(/"/g, '""')}"`;
        }).join(","))
    ].join("\n");

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", filename);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
}

/**
 * Export data to Excel
 * @param {string} sheetName 
 * @param {Array<string>} headers 
 * @param {Array<Array<any>>} rows 
 * @param {string} filename 
 * @param {object} meta - summary or filters
 */
export function exportToExcel(sheetName, headers, rows, filename, meta = null) {
    if (typeof XLSX === 'undefined') {
        alert("Excel export library (SheetJS) is not loaded!");
        return;
    }

    const wsData = [];
    
    // Add meta headers if any
    if (meta) {
        Object.entries(meta).forEach(([key, val]) => {
            wsData.push([key, val]);
        });
        wsData.push([]); // blank row separator
    }

    // Add table headers
    wsData.push(headers);

    // Add rows
    rows.forEach(r => wsData.push(r));

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(wsData);
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
    XLSX.writeFile(wb, filename);
}

/**
 * Export to PDF
 * @param {string} title 
 * @param {Array<string>} headers 
 * @param {Array<Array<any>>} rows 
 * @param {string} filename 
 * @param {object} meta 
 * @param {boolean} landscape 
 * @param {boolean} compact 
 */
export function exportToPDF(title, headers, rows, filename, meta = null, landscape = false, compact = false) {
    if (typeof jspdf === 'undefined') {
        alert("PDF export library (jsPDF) is not loaded!");
        return;
    }

    const { jsPDF } = jspdf;
    const doc = new jsPDF({
        orientation: landscape ? 'landscape' : 'portrait',
        unit: 'mm',
        format: 'a4'
    });

    // Title
    doc.setFontSize(16);
    doc.setTextColor(16, 185, 129); // Green primary
    doc.text(title, 14, 15);

    // Meta details
    doc.setFontSize(10);
    doc.setTextColor(100);
    let y = 22;
    if (meta) {
        const metaTexts = Object.entries(meta).map(([k, v]) => `${k}: ${v}`).join(" | ");
        doc.text(metaTexts, 14, y);
        y += 8;
    }

    // Table
    const tableOptions = {
        startY: y,
        head: [headers],
        body: rows,
        theme: 'striped',
        styles: {
            fontSize: compact ? 8 : 9,
            cellPadding: compact ? 1.5 : 3,
        },
        headStyles: {
            fillColor: [16, 185, 129],
            textColor: [255, 255, 255]
        },
        alternateRowStyles: {
            fillColor: [245, 247, 250]
        }
    };

    doc.autoTable(tableOptions);
    doc.save(filename);
}

/**
 * Print simple table format
 * @param {string} title 
 * @param {Array<string>} headers 
 * @param {Array<Array<any>>} rows 
 * @param {object} meta 
 */
export function printData(title, headers, rows, meta = null) {
    const printWindow = window.open('', '_blank');
    let metaHTML = '';
    if (meta) {
        metaHTML = `<div style="margin-bottom: 20px; font-family: sans-serif; color: #555;">` +
            Object.entries(meta).map(([k, v]) => `<strong>${k}:</strong> ${v}`).join(" &nbsp;|&nbsp; ") +
            `</div>`;
    }

    const tableHeaders = headers.map(h => `<th style="border: 1px solid #ddd; padding: 8px; background-color: #10b981; color: white; text-align: left;">${h}</th>`).join("");
    const tableRows = rows.map(r => `<tr>${r.map(val => `<td style="border: 1px solid #ddd; padding: 8px;">${val === null || val === undefined ? '' : String(val)}</td>`).join("")}</tr>`).join("");

    printWindow.document.write(`
        <html>
        <head>
            <title>${title}</title>
            <style>
                body { font-family: Arial, sans-serif; margin: 30px; background-color: #fff; color: #333; }
                h1 { color: #10b981; margin-bottom: 5px; }
                table { width: 100%; border-collapse: collapse; margin-top: 15px; }
                @media print {
                    button { display: none; }
                }
            </style>
        </head>
        <body>
            <h1>${title}</h1>
            ${metaHTML}
            <table>
                <thead><tr>${tableHeaders}</tr></thead>
                <tbody>${tableRows}</tbody>
            </table>
            <script>
                window.onload = function() {
                    window.print();
                };
            </script>
        </body>
        </html>
    `);
    printWindow.document.close();
}
