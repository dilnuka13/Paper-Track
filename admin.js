import { supabase } from './config.js';
import { 
    verifyPassword, 
    hashPassword, 
    formatDate, 
    formatTime12Hour, 
    formatDateTime, 
    getMonthName,
    exportToCSV, 
    exportToExcel, 
    exportToPDF, 
    printData,
    logActivity 
} from './utils.js';

// Global Session State
let currentAdmin = null;
let currentActiveView = 'dashboard';
let qrScanner = null;
let lastMarkedRecord = null; // Stored for Undo Last Mark

// Web Audio API Sound Generation
const audioCtx = new (window.AudioContext || window.webkitAudioContext)();

function playSound(type) {
    if (audioCtx.state === 'suspended') {
        audioCtx.resume();
    }
    
    const osc = audioCtx.createOscillator();
    const gainNode = audioCtx.createGain();
    osc.connect(gainNode);
    gainNode.connect(audioCtx.destination);
    
    if (type === 'success') {
        // Double high-pitch beep
        osc.frequency.setValueAtTime(660, audioCtx.currentTime);
        gainNode.gain.setValueAtTime(0.05, audioCtx.currentTime);
        gainNode.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.1);
        osc.start();
        osc.stop(audioCtx.currentTime + 0.1);
        
        setTimeout(() => {
            const osc2 = audioCtx.createOscillator();
            const gain2 = audioCtx.createGain();
            osc2.connect(gain2);
            gain2.connect(audioCtx.destination);
            osc2.frequency.setValueAtTime(880, audioCtx.currentTime);
            gain2.gain.setValueAtTime(0.05, audioCtx.currentTime);
            gain2.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.12);
            osc2.start();
            osc2.stop(audioCtx.currentTime + 0.12);
        }, 80);
    } else if (type === 'error' || type === 'duplicate') {
        // Low buzz warning sound
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(120, audioCtx.currentTime);
        gainNode.gain.setValueAtTime(0.1, audioCtx.currentTime);
        gainNode.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.3);
        osc.start();
        osc.stop(audioCtx.currentTime + 0.3);
    }
}

// Initialize Application
document.addEventListener('DOMContentLoaded', async () => {
    lucide.createIcons();
    setupRouting();
    setupEventListeners();
    await checkAdminSession();
});

// Router & Session Guard
function setupRouting() {
    window.addEventListener('hashchange', handleRoute);
    handleRoute();
}

async function checkAdminSession() {
    const adminSession = localStorage.getItem('admin_session') || sessionStorage.getItem('admin_session');
    if (adminSession) {
        try {
            const sessionData = JSON.parse(adminSession);
            // Verify from db if account still active
            const { data: admin, error } = await supabase
                .from('admins')
                .select('*')
                .eq('id', sessionData.id)
                .eq('status', 'active')
                .maybeSingle();
                
            if (error || !admin) {
                logout();
                return;
            }
            
            currentAdmin = admin;
            showAdminPortal();
            handleRoute();
        } catch (e) {
            logout();
        }
    } else {
        showLoginView();
    }
}

function handleRoute() {
    const hash = window.location.hash || '#/dashboard';
    
    // Redirect to login if not logged in
    if (!currentAdmin) {
        window.location.hash = '#/login';
        showLoginView();
        return;
    }
    
    if (hash === '#/login') {
        window.location.hash = '#/dashboard';
        return;
    }
    
    // Role protection for super admin pages
    const superAdminPages = ['#/admin-users', '#/backup', '#/settings', '#/activity-logs'];
    if (superAdminPages.includes(hash) && currentAdmin.role !== 'super_admin') {
        alert("Access Denied: Super Admin role required!");
        window.location.hash = '#/dashboard';
        return;
    }
    
    // Toggle view panels
    const page = hash.substring(2).split('?')[0]; // simple split
    const routeParts = page.split('/');
    const mainPage = routeParts[0];
    
    const panels = document.querySelectorAll('.view-panel');
    panels.forEach(p => p.classList.add('hidden'));
    
    const activePanel = document.getElementById(`view-${mainPage}`);
    if (activePanel) {
        activePanel.classList.remove('hidden');
        currentActiveView = mainPage;
        
        // Update title and navigation sidebar active item
        document.getElementById('currentViewTitle').textContent = mainPage.replace('-', ' ').toUpperCase();
        
        const navItems = document.querySelectorAll('.nav-item');
        navItems.forEach(item => {
            if (item.getAttribute('data-page') === mainPage) {
                item.className = "nav-item flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-semibold bg-neutral-900 text-brand-500 border-l-2 border-brand-500";
            } else {
                item.className = "nav-item flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition text-neutral-400 hover:text-white hover:bg-neutral-900/60";
            }
        });
        
        // Trigger page-specific initializers
        runPageInitializer(mainPage, routeParts);
    } else {
        // View not found, fallback
        window.location.hash = '#/dashboard';
    }
    
    // Close QR scanner if navigating away from attendance marking
    if (mainPage !== 'attendance-marking' && qrScanner) {
        stopQRScanner();
    }
}

function runPageInitializer(pageName, routeParts) {
    switch (pageName) {
        case 'dashboard':
            initDashboard();
            break;
        case 'al-years':
            initAlYears();
            break;
        case 'paper-categories':
            initPaperCategories();
            break;
        case 'paper-items':
            initPaperItems();
            break;
        case 'paper-sessions':
            initPaperSessions();
            break;
        case 'attendance-marking':
            initAttendanceMarking();
            break;
        case 'students':
            initStudents();
            break;
        case 'profile-requests':
            initProfileRequests();
            break;
        case 'deleted-students':
            initDeletedStudents();
            break;
        case 'reports':
            initReports();
            break;
        case 'activity-logs':
            initActivityLogs();
            break;
        case 'admin-users':
            initAdminUsers();
            break;
        case 'settings':
            initSettings();
            break;
        case 'backup':
            initBackup();
            break;
    }
}

function showLoginView() {
    document.getElementById('loginView').classList.remove('hidden');
    document.getElementById('adminLayout').classList.add('hidden');
}

function showAdminPortal() {
    document.getElementById('loginView').classList.add('hidden');
    document.getElementById('adminLayout').classList.remove('hidden');
    
    // Set Sidebar Details
    document.getElementById('sidebarAdminName').textContent = currentAdmin.name;
    document.getElementById('sidebarAdminRole').textContent = currentAdmin.role.replace('_', ' ');
    document.getElementById('sidebarAdminInitials').textContent = currentAdmin.name.charAt(0).toUpperCase();
    
    // Hide super admin options if role is regular admin
    const superAdminItems = document.querySelectorAll('.super-admin-only');
    superAdminItems.forEach(item => {
        if (currentAdmin.role === 'super_admin') {
            item.classList.remove('hidden');
        } else {
            item.classList.add('hidden');
        }
    });
    
    // Load top active session counter & pending updates counter
    updateGlobalCounters();
}

async function updateGlobalCounters() {
    // 1. Top bar active sessions
    const todayStr = formatDate(new Date());
    const { count: sessionCount } = await supabase
        .from('paper_sessions')
        .select('*', { count: 'exact', head: true })
        .eq('session_date', todayStr)
        .eq('status', 'active');
    document.getElementById('topBarActiveSessionCount').textContent = `Active Sessions: ${sessionCount || 0}`;
    
    // 2. Profile Requests pending badge
    const { count: pendingCount } = await supabase
        .from('profile_update_requests')
        .select('*', { count: 'exact', head: true })
        .eq('status', 'pending');
        
    const reqBadge = document.getElementById('badgePendingRequests');
    if (pendingCount && pendingCount > 0) {
        reqBadge.textContent = pendingCount;
        reqBadge.classList.remove('hidden');
    } else {
        reqBadge.classList.add('hidden');
    }
}

// Logout Handler
function logout() {
    localStorage.removeItem('admin_session');
    sessionStorage.removeItem('admin_session');
    
    if (currentAdmin) {
        logActivity(currentAdmin.id, 'admin_logout', 'auth', currentAdmin.id, `Admin ${currentAdmin.name} logged out.`);
    }
    
    currentAdmin = null;
    showLoginView();
    window.location.hash = '#/login';
}


// ==========================================
// FORM SUBMISSIONS & EVENT LISTENERS
// ==========================================
function setupEventListeners() {
    
    // Login Submit
    document.getElementById('loginForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const errAlert = document.getElementById('loginError');
        errAlert.classList.add('hidden');
        
        const email = document.getElementById('loginEmail').value.trim();
        const pass = document.getElementById('loginPassword').value;
        
        try {
            const { data: admin, error } = await supabase
                .from('admins')
                .select('*')
                .eq('email', email)
                .maybeSingle();
                
            if (error) throw error;
            
            if (!admin) {
                showLoginError("Account not found.");
                return;
            }
            
            if (admin.status === 'disabled') {
                showLoginError("This admin account is disabled. Contact super admin.");
                return;
            }
            
            // Compare Hash
            const isMatch = verifyPassword(pass, admin.password_hash);
            if (!isMatch) {
                showLoginError("Incorrect password.");
                return;
            }
            
            // Successful Login
            localStorage.setItem('admin_session', JSON.stringify({ id: admin.id, name: admin.name, role: admin.role }));
            currentAdmin = admin;
            
            showAdminPortal();
            window.location.hash = '#/dashboard';

            // Check for forced password change
            if (currentAdmin.force_password_change) {
                document.getElementById('forcePasswordChangeModal').classList.remove('hidden');
                document.getElementById('adminLayout').classList.add('hidden'); // Hide main layout
            } else {
                handleRoute();
            }
            
            logActivity(admin.id, 'admin_login', 'auth', admin.id, `Admin ${admin.name} logged in successfully.`);
        } catch (err) {
            console.error("Login Error: - admin.js:341", err);
            showLoginError("An error occurred. Check internet or credentials.");
        }
    });
    
    function showLoginError(msg) {
        document.getElementById('loginErrorText').textContent = msg;
        document.getElementById('loginError').classList.remove('hidden');
    }
    
    // Sidebar Logout Button
    document.getElementById('adminLogoutBtn').addEventListener('click', logout);
    
    // Mobile Navigation Drawer Toggle
    document.getElementById('mobileNavToggle').addEventListener('click', () => {
        const sidebar = document.getElementById('sidebar');
        sidebar.classList.toggle('hidden');
    });
    
    // Modal Close Button Listeners
    document.querySelectorAll('.modal-close-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const modalId = btn.getAttribute('data-modal');
            document.getElementById(modalId).classList.add('hidden');
        });
    });
    
    // Modal Tab Selectors
    document.querySelectorAll('.modal-tab').forEach(tab => {
        tab.addEventListener('click', (e) => {
            const parent = tab.closest('.fixed');
            const panelName = tab.getAttribute('data-tab');
            
            // Toggle active buttons
            parent.querySelectorAll('.modal-tab').forEach(t => {
                t.className = "modal-tab px-4 py-2.5 text-xs font-semibold border-b-2 border-transparent text-neutral-400 hover:text-white";
            });
            tab.className = "modal-tab px-4 py-2.5 text-xs font-semibold border-b-2 border-brand-500 text-white";
            
            // Toggle panels
            parent.querySelectorAll('.modal-tab-panel').forEach(p => p.classList.add('hidden'));
            parent.querySelector(`#student-tab-${panelName}`).classList.remove('hidden');
        });
    });
    
    // Report Page Sub-Tab Selectors
    document.querySelectorAll('.report-tab').forEach(tab => {
        tab.addEventListener('click', () => {
            document.querySelectorAll('.report-tab').forEach(t => {
                t.className = "report-tab px-4 py-2 text-xs font-semibold border-b-2 border-transparent text-neutral-400 hover:text-white";
            });
            tab.className = "report-tab px-4 py-2 text-xs font-semibold border-b-2 border-brand-500 text-white";
            
            document.querySelectorAll('.report-tab-panel').forEach(p => p.classList.add('hidden'));
            document.getElementById(`tab-report-${tab.getAttribute('data-tab')}`).classList.remove('hidden');
            
            // Clear generated report card
            document.getElementById('reportOutputCard').classList.add('hidden');
        });
    });

    // Force Password Change Form Submit
    document.getElementById('forcePasswordChangeForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const errDiv = document.getElementById('forcePasswordError');
        errDiv.classList.add('hidden');

        const newPass = document.getElementById('newPassword').value;
        const confirmPass = document.getElementById('confirmNewPassword').value;

        if (newPass !== confirmPass) {
            errDiv.textContent = "Passwords do not match.";
            errDiv.classList.remove('hidden');
            return;
        }

        if (newPass.length < 8) {
            errDiv.textContent = "Password must be at least 8 characters long.";
            errDiv.classList.remove('hidden');
            return;
        }

        try {
            const { error } = await supabase.from('admins').update({
                password_hash: hashPassword(newPass),
                force_password_change: false,
                updated_at: new Date()
            }).eq('id', currentAdmin.id);

            if (error) throw error;

            alert("Password updated successfully. You can now access the dashboard.");
            window.location.reload(); // Reload to re-initialize the session
        } catch (err) {
            errDiv.textContent = "Failed to update password. Please try again.";
            errDiv.classList.remove('hidden');
            console.error("Password change error: - admin.js:437", err);
        }
    });

    // Passkey Registration Button
    document.getElementById('btnAddPasskey').addEventListener('click', handlePasskeyRegistration);

    // Passkey Login Button
    document.getElementById('btnPasskeyLogin').addEventListener('click', handlePasskeyAuthentication);

    // Student Portal Link Copy Button
    document.getElementById('btnCopyPortalLink').addEventListener('click', copyStudentPortalLink);

    // Student Portal QR Download Button
    document.getElementById('btnDownloadQR').addEventListener('click', downloadStudentPortalQR);
}


// ==========================================
// VIEW CONTROLLER 1: DASHBOARD
// ==========================================
async function initDashboard() {
    try {
        const todayStr = formatDate(new Date());
        
        // 1. Fetch Students Counts
        const { data: students, error: studentErr } = await supabase
            .from('students')
            .select('profile_status, account_status')
            .neq('account_status', 'deleted');
            
        if (studentErr) throw studentErr;
        
        const totalCount = students.length;
        const activeCount = students.filter(s => s.account_status === 'active').length;
        const incompleteCount = students.filter(s => s.profile_status === 'incomplete').length;
        
        // 2. Fetch pending profile update requests count
        const { count: pendingCount, error: reqErr } = await supabase
            .from('profile_update_requests')
            .select('*', { count: 'exact', head: true })
            .eq('status', 'pending');
            
        if (reqErr) throw reqErr;

        // 3. Fetch today's attendance metrics
        const { data: todayAttendance, error: attErr } = await supabase
            .from('paper_attendance_records')
            .select('status, record_status')
            .eq('marked_date', todayStr)
            .eq('record_status', 'active');
            
        if (attErr) throw attErr;
        
        const todayMarked = todayAttendance.length;
        const todayWrote = todayAttendance.filter(a => a.status === 'wrote_in_class').length;
        const todayHome = todayAttendance.filter(a => a.status === 'took_home').length;
        
        // 4. Fetch Active sessions today
        const { data: activeSessions, error: sesErr } = await supabase
            .from('paper_sessions')
            .select('id, al_years(name)')
            .eq('session_date', todayStr)
            .eq('status', 'active');
            
        if (sesErr) throw sesErr;
        const activeSessionsCount = activeSessions.length;
        
        // 5. Fetch duplicate blocked logs from activity logs
        const { count: duplicatesCount, error: logErr } = await supabase
            .from('activity_logs')
            .select('*', { count: 'exact', head: true })
            .eq('action_type', 'attendance_duplicate_attempt')
            .gte('created_at', todayStr + 'T00:00:00Z');
            
        if (logErr) throw logErr;

        // 6. Fetch total A/L Years count
        const { count: alYearsCount, error: alYearsErr } = await supabase
            .from('al_years')
            .select('*', { count: 'exact', head: true });

        if (alYearsErr) throw alYearsErr;

        // 7. Fetch new students created today
        const { count: newStudentsToday, error: newStuErr } = await supabase
            .from('students')
            .select('*', { count: 'exact', head: true })
            .gte('created_at', todayStr + 'T00:00:00Z');

        if (newStuErr) throw newStuErr;

        // Render Stats Grid
        const stats = [
            { title: "Total Students", value: totalCount, subtitle: "Registered in system", icon: "users", color: "text-neutral-300", link: "#/students" },
            { title: "Active Students", value: activeCount, subtitle: "Enabled accounts", icon: "user-check", color: "text-emerald-500", link: "#/students" },
            { title: "Incomplete Profiles", value: incompleteCount, subtitle: "Requires student input", icon: "user-x", color: "text-amber-500", link: "#/students" },
            { title: "Pending Requests", value: pendingCount || 0, subtitle: "Needs admin review", icon: "user-plus", color: pendingCount > 0 ? "text-red-400" : "text-neutral-400", link: "#/profile-requests" },
            { title: "Today's Papers Marked", value: todayMarked, subtitle: `Wrote: ${todayWrote} | Home: ${todayHome}`, icon: "file-check", color: "text-brand-500", link: "#/attendance-marking" },
            { title: "Active Sessions", value: activeSessionsCount, subtitle: "Open for marking today", icon: "activity", color: "text-emerald-400", link: "#/paper-sessions" },
            { title: "Duplicate Attempts Blocked", value: duplicatesCount || 0, subtitle: "Blocked today", icon: "shield-alert", color: duplicatesCount > 0 ? "text-amber-500" : "text-neutral-500", link: "#/activity-logs" },
            { title: "A/L Years / Batches", value: alYearsCount || 0, subtitle: "Configured in system", icon: "calendar", color: "text-blue-400", link: "#/al-years" }
        ];
        
        const container = document.getElementById('dashboardStatsContainer');
        container.innerHTML = stats.slice(0, 4).map(s => renderStatCard(s)).join(""); // First row
        container.innerHTML += stats.slice(4, 8).map(s => renderStatCard(s)).join(""); // Second row
        
        // Render Alerts
        const alertsContainer = document.getElementById('dashboardAlertsContainer');
        alertsContainer.innerHTML = '';
        
        if (pendingCount > 0) {
            alertsContainer.appendChild(createAlertElement(`${pendingCount} profile update requests pending approval`, "profile-requests", "warning"));
        }
        if (incompleteCount > 0) {
            alertsContainer.appendChild(createAlertElement(`${incompleteCount} students have incomplete profiles`, "students", "info"));
        }
        if (newStudentsToday > 0) {
            alertsContainer.appendChild(createAlertElement(`${newStudentsToday} new student accounts were created today`, "students", "success"));
        }
        if (todayMarked > 0) {
            alertsContainer.appendChild(createAlertElement(`Today ${todayMarked} papers marked (Wrote: ${todayWrote}, Took Home: ${todayHome})`, "attendance-marking", "success"));
        }
        if (duplicatesCount > 0) {
            alertsContainer.appendChild(createAlertElement(`${duplicatesCount} duplicate attempts blocked today`, "activity-logs", "danger"));
        }
        
        // Check for old active sessions (still active from last month or older)
        const lastMonth = new Date();
        lastMonth.setMonth(lastMonth.getMonth() - 1);
        const lastMonthStr = formatDate(lastMonth);
        const { data: oldSessions } = await supabase
            .from('paper_sessions')
            .select('id, session_date, paper_items(display_name)')
            .eq('status', 'active')
            .lt('session_date', lastMonthStr);
            
        if (oldSessions && oldSessions.length > 0) {
            alertsContainer.appendChild(createAlertElement(`${oldSessions.length} paper sessions still active from previous months`, "paper-sessions", "warning"));
        }

        if (alertsContainer.innerHTML === '') {
            alertsContainer.innerHTML = `<div class="text-xs text-neutral-500 italic">No system alerts today. All systems operational.</div>`;
        }

        // 6. Renders Today's Sessions Progress
        initDashboardTodaySessions(todayStr);

        // 7. Render Recent Marks
        initDashboardRecentMarks(todayStr);

        lucide.createIcons();
    } catch (e) {
        console.error("Dashboard error: - admin.js:591", e);
    }
}

function renderStatCard({ title, value, subtitle, icon, color, link }) {
    return `
        <a href="${link}" class="block bg-neutral-900 border border-neutral-800 p-5 rounded-xl hover:bg-neutral-800/50 hover:border-neutral-700 transition duration-200">
            <div class="flex items-center justify-between">
                <div class="space-y-1">
                <span class="text-xs text-neutral-400 font-medium">${title}</span>
                <div class="text-2xl font-bold font-outfit text-white">${value}</div>
                <div class="text-[10px] text-neutral-500">${subtitle}</div>
            </div>
            <div class="p-3 bg-neutral-950 border border-neutral-800 rounded-lg ${color}">
                <i data-lucide="${icon}" class="w-5 h-5"></i>
            </div>
            </div>
        </a>
    `;
}

function createAlertElement(text, targetHash, type) {
    const el = document.createElement('div');
    let colorClasses = "";
    let icon = "info";
    
    if (type === 'warning') {
        colorClasses = "bg-amber-950/40 border-amber-900/50 text-amber-400";
        icon = "alert-triangle";
    } else if (type === 'danger') {
        colorClasses = "bg-red-950/40 border-red-900/50 text-red-400";
        icon = "alert-circle";
    } else if (type === 'success') {
        colorClasses = "bg-emerald-950/40 border-emerald-900/50 text-emerald-400";
        icon = "check-circle";
    } else {
        colorClasses = "bg-blue-950/40 border-blue-900/50 text-blue-400";
    }
    
    el.className = `p-3 rounded-lg border text-xs flex items-center justify-between ${colorClasses}`;
    el.innerHTML = `
        <div class="flex items-center gap-2">
            <i data-lucide="${icon}" class="w-4 h-4"></i>
            <span>${text}</span>
        </div>
        <a href="#/${targetHash}" class="text-[11px] underline font-semibold hover:opacity-85">View details &rarr;</a>
    `;
    return el;
}

async function initDashboardTodaySessions(todayStr) {
    const container = document.getElementById('dashboardTodaySessionsProgress');
    container.innerHTML = '<p class="text-xs text-neutral-500 italic">Loading session metrics...</p>';
    
    try {
        const { data: sessions, error } = await supabase
            .from('paper_sessions')
            .select('id, al_year_id, al_years(name), paper_items(display_name)')
            .eq('session_date', todayStr)
            .eq('status', 'active');
            
        if (error) throw error;
        
        if (!sessions || sessions.length === 0) {
            container.innerHTML = '<p class="text-xs text-neutral-500 italic">No paper sessions scheduled for today.</p>';
            return;
        }
        
        container.innerHTML = '';
        
        for (const ses of sessions) {
            // Count total active students in this A/L year
            const { count: studentCount } = await supabase
                .from('students')
                .select('*', { count: 'exact', head: true })
                .eq('al_year_id', ses.al_year_id)
                .eq('account_status', 'active');
                
            // Count marked attendance for this session
            const { count: markedCount } = await supabase
                .from('paper_attendance_records')
                .select('*', { count: 'exact', head: true })
                .eq('paper_session_id', ses.id)
                .eq('record_status', 'active');
                
            const pct = studentCount > 0 ? Math.round((markedCount / studentCount) * 100) : 0;
            
            const item = document.createElement('div');
            item.className = 'space-y-1.5';
            item.innerHTML = `
                <div class="flex items-center justify-between text-xs">
                    <span class="font-semibold text-white">${ses.paper_items.display_name} (${ses.al_years.name})</span>
                    <span class="text-neutral-400">${markedCount} / ${studentCount} (${pct}%)</span>
                </div>
                <div class="w-full bg-neutral-950 rounded-full h-2 overflow-hidden border border-neutral-800">
                    <div class="bg-brand-500 h-2 rounded-full" style="width: ${pct}%"></div>
                </div>
            `;
            container.appendChild(item);
        }
        lucide.createIcons();
    } catch (e) {
        console.error(e);
    }
}

async function initDashboardRecentMarks(todayStr) {
    const body = document.getElementById('dashboardRecentMarksBody');
    body.innerHTML = '<tr><td colspan="5" class="px-4 py-4 text-center text-neutral-500">Loading recent marks...</td></tr>';
    
    try {
        const { data, error } = await supabase
            .from('paper_attendance_records')
            .select('*, students(name), paper_items(display_name)')
            .eq('marked_date', todayStr)
            .eq('record_status', 'active')
            .order('marked_time', { ascending: false })
            .limit(5);
            
        if (error) throw error;
        
        body.innerHTML = '';
        if (!data || data.length === 0) {
            body.innerHTML = '<tr><td colspan="5" class="px-4 py-8 text-center text-neutral-500">No papers marked yet today.</td></tr>';
            return;
        }
        
        data.forEach(rec => {
            const tr = document.createElement('tr');
            tr.className = 'hover:bg-neutral-950 transition';
            
            const badge = rec.status === 'wrote_in_class' 
                ? '<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-950 text-emerald-400 border border-emerald-900/50">Wrote</span>'
                : '<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-950 text-amber-400 border border-amber-900/50">Took Home</span>';
                
            tr.innerHTML = `
                <td class="px-4 py-2.5 font-mono text-neutral-400">${formatTime12Hour(rec.marked_time)}</td>
                <td class="px-4 py-2.5 font-mono text-neutral-300 font-semibold">${rec.class_id}</td>
                <td class="px-4 py-2.5 text-neutral-300">${rec.students ? rec.students.name || 'Anonymous' : 'Unknown'}</td>
                <td class="px-4 py-2.5 text-neutral-400">${rec.paper_items ? rec.paper_items.display_name : 'Paper'}</td>
                <td class="px-4 py-2.5 text-right">${badge}</td>
            `;
            body.appendChild(tr);
        });
    } catch (e) {
        console.error(e);
    }
}


// ==========================================
// VIEW CONTROLLER 2: A/L YEARS
// ==========================================
async function initAlYears() {
    const tableBody = document.getElementById('alYearsTableBody');
    tableBody.innerHTML = '<tr><td colspan="4" class="px-6 py-4 text-center text-neutral-500">Loading study batches...</td></tr>';
    
    try {
        const { data, error } = await supabase
            .from('al_years')
            .select('*')
            .order('exam_year', { ascending: true });
            
        if (error) throw error;
        
        tableBody.innerHTML = '';
        if (data.length === 0) {
            tableBody.innerHTML = '<tr><td colspan="4" class="px-6 py-8 text-center text-neutral-500">No A/L Years configured yet. Click "Add A/L Year" above to start.</td></tr>';
            return;
        }
        
        data.forEach(year => {
            const tr = document.createElement('tr');
            tr.className = 'hover:bg-neutral-950 transition border-b border-neutral-950';
            
            const badge = year.status === 'active'
                ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-950 text-emerald-400 border border-emerald-800">Active</span>'
                : '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-neutral-800 text-neutral-500 border border-neutral-700">Inactive</span>';
                
            tr.innerHTML = `
                <td class="px-6 py-3 font-semibold text-white">${year.name}</td>
                <td class="px-6 py-3 text-neutral-300 font-mono">${year.exam_year}</td>
                <td class="px-6 py-3">${badge}</td>
                <td class="px-6 py-3 text-right">
                    <button class="btn-edit-year px-2.5 py-1 text-[10px] font-semibold bg-neutral-800 hover:bg-neutral-700 text-neutral-300 rounded border border-neutral-700 transition" data-id="${year.id}">Edit</button>
                </td>
            `;
            tableBody.appendChild(tr);
        });
        
        // Add click listener to Edit buttons
        document.querySelectorAll('.btn-edit-year').forEach(btn => {
            btn.addEventListener('click', () => {
                const yearId = btn.getAttribute('data-id');
                const selected = data.find(y => y.id === yearId);
                if (selected) {
                    showAlYearForm(selected);
                }
            });
        });
    } catch (e) {
        console.error(e);
    }
}

const alYearFormContainer = document.getElementById('alYearFormContainer');
const alYearForm = document.getElementById('alYearForm');
const btnCreateAlYear = document.getElementById('btnCreateAlYear');
const btnCancelAlYearForm = document.getElementById('btnCancelAlYearForm');

function showAlYearForm(selected = null) {
    alYearFormContainer.classList.remove('hidden');
    
    if (selected) {
        document.getElementById('alYearFormTitle').textContent = "Edit A/L Year Details";
        document.getElementById('alYearIdInput').value = selected.id;
        document.getElementById('alYearName').value = selected.name;
        document.getElementById('alYearExamYear').value = selected.exam_year;
        document.getElementById('alYearStatus').value = selected.status;
    } else {
        document.getElementById('alYearFormTitle').textContent = "Add A/L Year Batch";
        alYearForm.reset();
        document.getElementById('alYearIdInput').value = '';
    }
}

btnCreateAlYear.addEventListener('click', () => showAlYearForm(null));
btnCancelAlYearForm.addEventListener('click', () => alYearFormContainer.classList.add('hidden'));

alYearForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('alYearIdInput').value;
    const name = document.getElementById('alYearName').value.trim();
    const examYear = parseInt(document.getElementById('alYearExamYear').value, 10);
    const status = document.getElementById('alYearStatus').value;
    
    try {
        if (id) {
            // Edit existing
            const { error } = await supabase
                .from('al_years')
                .update({ name, exam_year: examYear, status, updated_at: new Date() })
                .eq('id', id);
                
            if (error) throw error;
            logActivity(currentAdmin.id, 'al_year_edited', 'master_data', id, `Updated A/L Year batch: ${name} (Status: ${status})`);
        } else {
            // Create new
            const { data, error } = await supabase
                .from('al_years')
                .insert([{ name, exam_year: examYear, status, created_by_admin_id: currentAdmin.id }])
                .select()
                .single();
                
            if (error) throw error;
            logActivity(currentAdmin.id, 'al_year_created', 'master_data', data.id, `Created new A/L Year batch: ${name}`);
        }
        
        alYearFormContainer.classList.add('hidden');
        initAlYears();
        updateGlobalCounters();
    } catch (err) {
        console.error(err);
        alert("Failed to save A/L year. Duplicate check or db issue.");
    }
});


// ==========================================
// VIEW CONTROLLER 3: PAPER CATEGORIES
// ==========================================
async function initPaperCategories() {
    const tableBody = document.getElementById('categoriesTableBody');
    tableBody.innerHTML = '<tr><td colspan="6" class="px-6 py-4 text-center text-neutral-500">Loading paper categories...</td></tr>';
    
    // Load Active A/L Years into form dropdown
    const { data: years } = await supabase.from('al_years').select('*').eq('status', 'active');
    const selectYear = document.getElementById('categoryAlYear');
    selectYear.innerHTML = '<option value="" disabled selected>Select A/L Year...</option>';
    if (years) {
        years.forEach(y => {
            selectYear.innerHTML += `<option value="${y.id}">${y.name}</option>`;
        });
    }

    try {
        const { data, error } = await supabase
            .from('paper_categories')
            .select('*, al_years(name)')
            .order('created_at', { ascending: false });
            
        if (error) throw error;
        
        tableBody.innerHTML = '';
        if (data.length === 0) {
            tableBody.innerHTML = '<tr><td colspan="6" class="px-6 py-8 text-center text-neutral-500">No Paper Categories created yet. Click "Add Category" to begin.</td></tr>';
            return;
        }
        
        data.forEach(cat => {
            const tr = document.createElement('tr');
            tr.className = 'hover:bg-neutral-950 transition border-b border-neutral-950';
            
            const badge = cat.status === 'active'
                ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-950 text-emerald-400 border border-emerald-800">Active</span>'
                : '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-neutral-800 text-neutral-500 border border-neutral-700">Inactive</span>';
                
            const targetDate = `${cat.year}-${String(cat.month).padStart(2, '0')}` + (cat.day ? `-${String(cat.day).padStart(2, '0')}` : '');
            
            tr.innerHTML = `
                <td class="px-6 py-3 font-semibold text-neutral-300">${cat.al_years ? cat.al_years.name : 'Unknown'}</td>
                <td class="px-6 py-3 font-bold text-white">${cat.name}</td>
                <td class="px-6 py-3 font-mono text-neutral-400">${targetDate}</td>
                <td class="px-6 py-3 font-mono text-neutral-300">${cat.total_paper_count}</td>
                <td class="px-6 py-3">${badge}</td>
                <td class="px-6 py-3 text-right">
                    <button class="btn-edit-category px-2.5 py-1 text-[10px] font-semibold bg-neutral-800 hover:bg-neutral-700 text-neutral-300 rounded border border-neutral-700 transition" data-id="${cat.id}">Edit</button>
                </td>
            `;
            tableBody.appendChild(tr);
        });
        
        document.querySelectorAll('.btn-edit-category').forEach(btn => {
            btn.addEventListener('click', () => {
                const catId = btn.getAttribute('data-id');
                const selected = data.find(c => c.id === catId);
                if (selected) showCategoryForm(selected);
            });
        });
    } catch (e) {
        console.error(e);
    }
}

const categoryFormContainer = document.getElementById('categoryFormContainer');
const categoryForm = document.getElementById('categoryForm');
const btnCreateCategory = document.getElementById('btnCreateCategory');
const btnCancelCategoryForm = document.getElementById('btnCancelCategoryForm');

function showCategoryForm(selected = null) {
    categoryFormContainer.classList.remove('hidden');
    
    if (selected) {
        document.getElementById('categoryFormTitle').textContent = "Edit Paper Category (Month/Day Only)";
        document.getElementById('categoryIdInput').value = selected.id;
        document.getElementById('categoryAlYear').value = selected.al_year_id;
        document.getElementById('categoryAlYear').disabled = true; // Lock al year
        document.getElementById('categoryName').value = selected.name;
        document.getElementById('categoryName').disabled = true; // Lock name
        document.getElementById('categoryTotalPapersGroup').classList.add('hidden'); // Total papers only on creation
        document.getElementById('categoryYear').value = selected.year;
        document.getElementById('categoryMonth').value = selected.month;
        document.getElementById('categoryDay').value = selected.day || '';
        document.getElementById('categoryStatus').value = selected.status;
    } else {
        document.getElementById('categoryFormTitle').textContent = "Create Paper Category & Generate Papers";
        categoryForm.reset();
        document.getElementById('categoryIdInput').value = '';
        document.getElementById('categoryAlYear').disabled = false;
        document.getElementById('categoryName').disabled = false;
        document.getElementById('categoryTotalPapersGroup').classList.remove('hidden');
        
        // Pre-fill current year
        document.getElementById('categoryYear').value = new Date().getFullYear();
        document.getElementById('categoryMonth').value = new Date().getMonth() + 1;
    }
}

btnCreateCategory.addEventListener('click', () => showCategoryForm(null));
btnCancelCategoryForm.addEventListener('click', () => categoryFormContainer.classList.add('hidden'));

categoryForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('categoryIdInput').value;
    const alYearId = document.getElementById('categoryAlYear').value;
    const name = document.getElementById('categoryName').value.trim();
    const totalPapersInput = document.getElementById('categoryTotalPapers').value;
    const totalPapers = totalPapersInput ? parseInt(totalPapersInput, 10) : 0;
    const year = parseInt(document.getElementById('categoryYear').value, 10);
    const month = parseInt(document.getElementById('categoryMonth').value, 10);
    const dayVal = document.getElementById('categoryDay').value;
    const day = dayVal ? parseInt(dayVal, 10) : null;
    const status = document.getElementById('categoryStatus').value;
    
    try {
        if (id) {
            // Edit Category (limited fields)
            const { error } = await supabase
                .from('paper_categories')
                .update({ year, month, day, status, updated_at: new Date() })
                .eq('id', id);
                
            if (error) throw error;
            logActivity(currentAdmin.id, 'paper_category_edited', 'master_data', id, `Edited category details for: ${name}`);
        } else {
            // Create & Auto Generate Paper Items
            if (totalPapers < 1 || totalPapers > 100) {
                alert("Paper count must be between 1 and 100.");
                return;
            }
            
            // 1. Insert Category
            const { data: newCat, error: catError } = await supabase
                .from('paper_categories')
                .insert([{
                    al_year_id: alYearId,
                    name,
                    total_paper_count: totalPapers,
                    year,
                    month,
                    day,
                    status
                }])
                .select()
                .single();
                
            if (catError) throw catError;
            
            // 2. Generate paper items array (e.g. 1 to N)
            const itemsToInsert = [];
            for (let i = 1; i <= totalPapers; i++) {
                const numStr = String(i).padStart(2, '0');
                itemsToInsert.push({
                    al_year_id: alYearId,
                    category_id: newCat.id,
                    paper_number: i,
                    display_name: `${name} ${numStr}`,
                    paper_year: year,
                    paper_month: month,
                    paper_day: day,
                    status: 'active'
                });
            }
            
            // 3. Batch insert paper items
            const { error: batchError } = await supabase
                .from('paper_items')
                .insert(itemsToInsert);
                
            if (batchError) throw batchError;
            
            logActivity(currentAdmin.id, 'paper_category_created', 'master_data', newCat.id, `Created category "${name}" and auto-generated ${totalPapers} paper numbers.`);
        }
        
        categoryFormContainer.classList.add('hidden');
        initPaperCategories();
    } catch (err) {
        console.error(err);
        alert("Failed to save paper category. Please check duplicate name or DB errors.");
    }
});


// ==========================================
// VIEW CONTROLLER 4: PAPER ITEMS / NUMBERS
// ==========================================
let paperItemsCached = [];

async function initPaperItems() {
    const tableBody = document.getElementById('paperItemsTableBody');
    tableBody.innerHTML = '<tr><td colspan="6" class="px-6 py-4 text-center text-neutral-500">Loading paper numbers...</td></tr>';
    
    // Load dropdown filters if not already filled
    const yearsFilter = document.getElementById('filterItemAlYear');
    const categoriesFilter = document.getElementById('filterItemCategory');
    
    // Load active A/L years
    const { data: years } = await supabase.from('al_years').select('*').eq('status', 'active');
    yearsFilter.innerHTML = '<option value="">All A/L Years</option>';
    if (years) years.forEach(y => yearsFilter.innerHTML += `<option value="${y.id}">${y.name}</option>`);

    // Load active categories
    const { data: categories } = await supabase.from('paper_categories').select('*').eq('status', 'active');
    categoriesFilter.innerHTML = '<option value="">All Categories</option>';
    if (categories) categories.forEach(c => categoriesFilter.innerHTML += `<option value="${c.id}">${c.name}</option>`);

    try {
        const { data, error } = await supabase
            .from('paper_items')
            .select('*, al_years(name), paper_categories(name)')
            .order('al_year_id', { ascending: true })
            .order('category_id', { ascending: true })
            .order('paper_number', { ascending: true });
            
        if (error) throw error;
        
        paperItemsCached = data || [];
        renderFilteredPaperItems();
    } catch (e) {
        console.error(e);
    }
}

// Add filter listeners
document.getElementById('filterItemAlYear').addEventListener('change', renderFilteredPaperItems);
document.getElementById('filterItemCategory').addEventListener('change', renderFilteredPaperItems);

function renderFilteredPaperItems() {
    const tableBody = document.getElementById('paperItemsTableBody');
    const filterYear = document.getElementById('filterItemAlYear').value;
    const filterCat = document.getElementById('filterItemCategory').value;
    
    let filtered = paperItemsCached;
    if (filterYear) filtered = filtered.filter(item => item.al_year_id === filterYear);
    if (filterCat) filtered = filtered.filter(item => item.category_id === filterCat);
    
    tableBody.innerHTML = '';
    if (filtered.length === 0) {
        tableBody.innerHTML = '<tr><td colspan="6" class="px-6 py-8 text-center text-neutral-500">No paper numbers found matching filters.</td></tr>';
        return;
    }
    
    filtered.forEach(item => {
        const tr = document.createElement('tr');
        tr.className = 'hover:bg-neutral-950 transition border-b border-neutral-950';
        
        let badge = '';
        if (item.status === 'active') {
            badge = '<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-950 text-emerald-400 border border-emerald-800">Active</span>';
        } else if (item.status === 'archived') {
            badge = '<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-blue-950 text-blue-400 border border-blue-800">Archived</span>';
        } else {
            badge = '<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-neutral-800 text-neutral-500 border border-neutral-700">Inactive</span>';
        }
        
        const monthGroup = `${getMonthName(item.paper_month)} ${item.paper_year}`;
        
        tr.innerHTML = `
            <td class="px-6 py-3 font-semibold text-neutral-300">${item.paper_categories ? item.paper_categories.name : 'Unknown'}</td>
            <td class="px-6 py-3 font-mono text-neutral-400">${String(item.paper_number).padStart(2, '0')}</td>
            <td class="px-6 py-3 font-bold text-white">${item.display_name}</td>
            <td class="px-6 py-3 text-neutral-400 font-medium">${monthGroup}</td>
            <td class="px-6 py-3">${badge}</td>
            <td class="px-6 py-3 text-right">
                <button class="btn-edit-item px-2.5 py-1 text-[10px] font-semibold bg-neutral-800 hover:bg-neutral-700 text-neutral-300 rounded border border-neutral-700 transition" data-id="${item.id}">Edit</button>
            </td>
        `;
        tableBody.appendChild(tr);
    });
    
    document.querySelectorAll('.btn-edit-item').forEach(btn => {
        btn.addEventListener('click', () => {
            const itemId = btn.getAttribute('data-id');
            const selected = paperItemsCached.find(i => i.id === itemId);
            if (selected) showPaperItemForm(selected);
        });
    });
}

const paperItemFormContainer = document.getElementById('paperItemFormContainer');
const paperItemForm = document.getElementById('paperItemForm');
const btnCancelPaperItemForm = document.getElementById('btnCancelPaperItemForm');

function showPaperItemForm(item) {
    paperItemFormContainer.classList.remove('hidden');
    document.getElementById('paperItemIdInput').value = item.id;
    document.getElementById('paperItemName').value = item.display_name;
    document.getElementById('paperItemYear').value = item.paper_year;
    document.getElementById('paperItemMonth').value = item.paper_month;
    document.getElementById('paperItemDay').value = item.paper_day || '';
    document.getElementById('paperItemStatus').value = item.status;
}

btnCancelPaperItemForm.addEventListener('click', () => paperItemFormContainer.classList.add('hidden'));

paperItemForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('paperItemIdInput').value;
    const display_name = document.getElementById('paperItemName').value.trim();
    const paper_year = parseInt(document.getElementById('paperItemYear').value, 10);
    const paper_month = parseInt(document.getElementById('paperItemMonth').value, 10);
    const dayVal = document.getElementById('paperItemDay').value;
    const paper_day = dayVal ? parseInt(dayVal, 10) : null;
    const status = document.getElementById('paperItemStatus').value;
    
    try {
        const { error } = await supabase
            .from('paper_items')
            .update({ display_name, paper_year, paper_month, paper_day, status, updated_at: new Date() })
            .eq('id', id);
            
        if (error) throw error;
        
        logActivity(currentAdmin.id, 'paper_item_edited', 'master_data', id, `Updated paper item details: ${display_name}`);
        
        paperItemFormContainer.classList.add('hidden');
        initPaperItems();
    } catch (err) {
        console.error(err);
        alert("Failed to edit paper item. Check constraints.");
    }
});


// ==========================================
// VIEW CONTROLLER 5: PAPER SESSIONS
// ==========================================
async function initPaperSessions() {
    const tableBody = document.getElementById('sessionsTableBody');
    tableBody.innerHTML = '<tr><td colspan="6" class="px-6 py-4 text-center text-neutral-500">Loading paper sessions...</td></tr>';
    
    // Load active A/L years into form
    const { data: years } = await supabase.from('al_years').select('*').eq('status', 'active');
    const formYear = document.getElementById('sessionAlYear');
    formYear.innerHTML = '<option value="" disabled selected>Select A/L Year...</option>';
    if (years) {
        years.forEach(y => formYear.innerHTML += `<option value="${y.id}">${y.name}</option>`);
    }

    try {
        const { data, error } = await supabase
            .from('paper_sessions')
            .select('*, al_years(name), paper_items(display_name)')
            .order('session_date', { ascending: false });
            
        if (error) throw error;
        
        tableBody.innerHTML = '';
        if (data.length === 0) {
            tableBody.innerHTML = '<tr><td colspan="6" class="px-6 py-8 text-center text-neutral-500">No active paper sessions created. Click "Create Paper Session" to configure.</td></tr>';
            return;
        }
        
        data.forEach(ses => {
            const tr = document.createElement('tr');
            tr.className = 'hover:bg-neutral-950 transition border-b border-neutral-950';
            
            let badge = '';
            if (ses.status === 'active') {
                badge = '<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-950 text-emerald-400 border border-emerald-800">Active</span>';
            } else if (ses.status === 'closed') {
                badge = '<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-red-950 text-red-400 border border-red-800">Closed</span>';
            } else {
                badge = '<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-neutral-800 text-neutral-500 border border-neutral-700">Archived</span>';
            }
            
            const times = (ses.start_time ? formatTime12Hour(ses.start_time) : '--') + ' to ' + (ses.end_time ? formatTime12Hour(ses.end_time) : '--');
            
            tr.innerHTML = `
                <td class="px-6 py-3 font-semibold text-neutral-300">${ses.al_years ? ses.al_years.name : 'Unknown'}</td>
                <td class="px-6 py-3 font-bold text-white">${ses.paper_items ? ses.paper_items.display_name : `Paper ${ses.paper_item_id}`}</td>
                <td class="px-6 py-3 text-neutral-400 font-medium">${formatDate(ses.session_date)} <span class="text-[10px] text-neutral-500 font-normal">(${times})</span></td>
                <td class="px-6 py-3 text-neutral-300">${ses.allow_late_marking ? 'Yes' : 'No'}</td>
                <td class="px-6 py-3">${badge}</td>
                <td class="px-6 py-3 text-right">
                    <button class="btn-edit-session px-2.5 py-1 text-[10px] font-semibold bg-neutral-800 hover:bg-neutral-700 text-neutral-300 rounded border border-neutral-700 transition" data-id="${ses.id}">Edit</button>
                </td>
            `;
            tableBody.appendChild(tr);
        });
        
        document.querySelectorAll('.btn-edit-session').forEach(btn => {
            btn.addEventListener('click', () => {
                const sesId = btn.getAttribute('data-id');
                const selected = data.find(s => s.id === sesId);
                if (selected) showSessionForm(selected);
            });
        });
    } catch (e) {
        console.error(e);
    }
}

// Session form cascade listeners
document.getElementById('sessionAlYear').addEventListener('change', async (e) => {
    const alYearId = e.target.value;
    const catSelect = document.getElementById('sessionCategory');
    catSelect.innerHTML = '<option value="" disabled selected>Loading...</option>';
    
    // Load categories
    const { data: cats } = await supabase.from('paper_categories').select('*').eq('al_year_id', alYearId).eq('status', 'active');
    catSelect.innerHTML = '<option value="" disabled selected>Select category...</option>';
    if (cats) {
        cats.forEach(c => catSelect.innerHTML += `<option value="${c.id}">${c.name}</option>`);
    }
});

document.getElementById('sessionCategory').addEventListener('change', async (e) => {
    const catId = e.target.value;
    const itemSelect = document.getElementById('sessionPaperItem');
    itemSelect.innerHTML = '<option value="" disabled selected>Loading...</option>';
    
    // Load paper items
    const { data: items } = await supabase.from('paper_items').select('*').eq('category_id', catId).eq('status', 'active');
    itemSelect.innerHTML = '<option value="" disabled selected>Select paper item...</option>';
    if (items) {
        items.forEach(i => itemSelect.innerHTML += `<option value="${i.id}">${i.display_name}</option>`);
    }
});

const sessionFormContainer = document.getElementById('sessionFormContainer');
const sessionForm = document.getElementById('sessionForm');
const btnCreateSession = document.getElementById('btnCreateSession');
const btnCancelSessionForm = document.getElementById('btnCancelSessionForm');

async function showSessionForm(selected = null) {
    sessionFormContainer.classList.remove('hidden');
    
    if (selected) {
        document.getElementById('sessionFormTitle').textContent = "Edit Paper Session";
        document.getElementById('sessionIdInput').value = selected.id;
        
        // Populating nested selects
        document.getElementById('sessionAlYear').value = selected.al_year_id;
        
        // Trigger manual loading for category
        const catSelect = document.getElementById('sessionCategory');
        const { data: cats } = await supabase.from('paper_categories').select('*').eq('al_year_id', selected.al_year_id).eq('status', 'active');
        catSelect.innerHTML = '<option value="" disabled>Select category...</option>';
        if (cats) cats.forEach(c => catSelect.innerHTML += `<option value="${c.id}">${c.name}</option>`);
        catSelect.value = selected.category_id;
        
        // Trigger manual loading for item
        const itemSelect = document.getElementById('sessionPaperItem');
        const { data: items } = await supabase.from('paper_items').select('*').eq('category_id', selected.category_id).eq('status', 'active');
        itemSelect.innerHTML = '<option value="" disabled>Select paper item...</option>';
        if (items) items.forEach(i => itemSelect.innerHTML += `<option value="${i.id}">${i.display_name}</option>`);
        itemSelect.value = selected.paper_item_id;
        
        document.getElementById('sessionDate').value = formatDate(selected.session_date);
        document.getElementById('sessionStartTime').value = selected.start_time || '';
        document.getElementById('sessionEndTime').value = selected.end_time || '';
        document.getElementById('sessionAllowLateMarking').checked = selected.allow_late_marking;
        document.getElementById('sessionStatus').value = selected.status;
    } else {
        document.getElementById('sessionFormTitle').textContent = "Create Active Paper Session";
        sessionForm.reset();
        document.getElementById('sessionIdInput').value = '';
        document.getElementById('sessionDate').value = formatDate(new Date());
    }
}

btnCreateSession.addEventListener('click', () => showSessionForm(null));
btnCancelSessionForm.addEventListener('click', () => sessionFormContainer.classList.add('hidden'));

sessionForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('sessionIdInput').value;
    const alYearId = document.getElementById('sessionAlYear').value;
    const categoryId = document.getElementById('sessionCategory').value;
    const paperItemId = document.getElementById('sessionPaperItem').value;
    const sessionDate = document.getElementById('sessionDate').value;
    const startTimeInput = document.getElementById('sessionStartTime').value;
    const endTimeInput = document.getElementById('sessionEndTime').value;
    const allowLate = document.getElementById('sessionAllowLateMarking').checked;
    const status = document.getElementById('sessionStatus').value;
    
    const start_time = startTimeInput ? startTimeInput : null;
    const end_time = endTimeInput ? endTimeInput : null;
    
    try {
        if (id) {
            const { error } = await supabase
                .from('paper_sessions')
                .update({ 
                    session_date: sessionDate, 
                    start_time, 
                    end_time, 
                    allow_late_marking: allowLate, 
                    status,
                    updated_at: new Date()
                })
                .eq('id', id);
                
            if (error) throw error;
            logActivity(currentAdmin.id, 'paper_session_edited', 'master_data', id, `Updated paper session for date: ${sessionDate}`);
        } else {
            // Check if active session already exists for same paper item on same date
            const { data: existing } = await supabase
                .from('paper_sessions')
                .select('*')
                .eq('paper_item_id', paperItemId)
                .eq('session_date', sessionDate)
                .eq('status', 'active')
                .maybeSingle();
                
            if (existing) {
                alert("An active session already exists for this paper item on this date.");
                return;
            }

            const { data, error } = await supabase
                .from('paper_sessions')
                .insert([{
                    al_year_id: alYearId,
                    category_id: categoryId,
                    paper_item_id: paperItemId,
                    session_date: sessionDate,
                    start_time,
                    end_time,
                    allow_late_marking: allowLate,
                    status,
                    created_by_admin_id: currentAdmin.id
                }])
                .select()
                .single();
                
            if (error) throw error;
            logActivity(currentAdmin.id, 'paper_session_created', 'master_data', data.id, `Created paper session for date: ${sessionDate}`);
        }
        
        sessionFormContainer.classList.add('hidden');
        initPaperSessions();
        updateGlobalCounters();
    } catch (err) {
        console.error(err);
        alert("Failed to save session. Check DB error.");
    }
});


// ==========================================
// VIEW CONTROLLER 6: ATTENDANCE MARKING
// ==========================================
let scannedStudent = null;
let currentMarksToday = [];

async function initAttendanceMarking() {
    document.getElementById('attendanceClassIdInput').focus();
    document.getElementById('scannedStudentCard').classList.add('hidden');
    document.getElementById('markingMessageArea').innerHTML = '';
    
    // Fill new student dialog dropdown
    const { data: years } = await supabase.from('al_years').select('*').eq('status', 'active');
    const modalSelect = document.getElementById('newStudentMarkingAlYear');
    modalSelect.innerHTML = '<option value="" disabled selected>Select A/L Year...</option>';
    if (years) years.forEach(y => modalSelect.innerHTML += `<option value="${y.id}">${y.name}</option>`);

    // Load recently marked list
    await loadTodayMarkedList();
}

// Today marked list (recent 10 records)
async function loadTodayMarkedList() {
    const listContainer = document.getElementById('markingRecentList');
    listContainer.innerHTML = '<p class="text-xs text-neutral-500 italic text-center py-4">Loading marks...</p>';
    
    try {
        const todayStr = formatDate(new Date());
        const { data, error } = await supabase
            .from('paper_attendance_records')
            .select('*, paper_items(display_name)')
            .eq('marked_date', todayStr)
            .eq('record_status', 'active')
            .order('created_at', { ascending: false })
            .limit(10);
            
        if (error) throw error;
        
        currentMarksToday = data || [];
        listContainer.innerHTML = '';
        
        if (currentMarksToday.length === 0) {
            listContainer.innerHTML = '<p class="text-xs text-neutral-600 italic text-center py-8">No papers marked yet in this session.</p>';
            return;
        }
        
        currentMarksToday.forEach(rec => {
            const div = document.createElement('div');
            div.className = "bg-neutral-950 border border-neutral-800/80 rounded-lg p-2.5 flex items-center justify-between text-xs";
            
            const badgeColor = rec.status === 'wrote_in_class' ? 'text-emerald-400 font-semibold' : 'text-amber-400 font-semibold';
            const shortCode = rec.status === 'wrote_in_class' ? 'W' : 'H';
            
            div.innerHTML = `
                <div class="space-y-0.5">
                    <div class="flex items-center gap-1.5">
                        <strong class="text-white">${rec.class_id}</strong>
                        <span class="text-[10px] text-neutral-500">${formatTime12Hour(rec.marked_time)}</span>
                    </div>
                    <div class="text-[10px] text-neutral-400 truncate max-w-[120px]">${rec.paper_items ? rec.paper_items.display_name : 'Paper'}</div>
                </div>
                <div class="${badgeColor} text-right text-xs">
                    ${shortCode}
                </div>
            `;
            listContainer.appendChild(div);
        });
        
        // Cache the first one as lastMarkedRecord for quick undo
        lastMarkedRecord = currentMarksToday[0] || null;
    } catch (e) {
        console.error(e);
    }
}

// Submitting a class ID
document.getElementById('attendanceInputForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = document.getElementById('attendanceClassIdInput');
    const classId = input.value.trim();
    if (!classId) return;
    
    await handleStudentScan(classId);
    
    // Clear & Focus input again
    input.value = '';
    input.focus();
});

async function handleStudentScan(classId) {
    document.getElementById('markingMessageArea').innerHTML = '';
    document.getElementById('scannedStudentCard').classList.add('hidden');
    
    try {
        // Query student (retrieve al year name)
        const { data: student, error } = await supabase
            .from('students')
            .select('*, al_years(name)')
            .eq('class_id', classId)
            .maybeSingle();
            
        if (error) throw error;
        
        if (student) {
            // Check if soft deleted
            if (student.account_status === 'deleted') {
                showScanAlert(`This Class ID belongs to a deleted student account.`, "danger", `
                    <button id="btnRestoreScanStudent" class="mt-2 px-3 py-1 bg-emerald-950 text-emerald-400 hover:bg-emerald-900 border border-emerald-900/40 rounded text-xs font-semibold" data-id="${student.id}">Restore Student</button>
                `);
                
                document.getElementById('btnRestoreScanStudent').addEventListener('click', async () => {
                    await restoreStudentAccount(student.id, student.class_id);
                    await handleStudentScan(classId); // re-scan
                });
                playSound('error');
                return;
            }
            
            // Student exists and is active/disabled
            scannedStudent = student;
            showScannedStudentCard(student);
        } else {
            // Unknown Class ID
            showNewStudentMarkingModal(classId);
        }
    } catch (err) {
        console.error(err);
        showScanAlert("Failed to fetch student details.", "danger");
        playSound('error');
    }
}

function showScanAlert(text, type, actionHtml = '') {
    const area = document.getElementById('markingMessageArea');
    let colorClass = type === 'success' ? 'bg-emerald-950/40 border-emerald-900/50 text-emerald-400' : 'bg-red-950/40 border-red-900/50 text-red-400';
    let icon = type === 'success' ? 'check-circle' : 'alert-circle';
    
    area.innerHTML = `
        <div class="p-3.5 border rounded-xl text-xs flex flex-col ${colorClass}">
            <div class="flex items-center gap-2">
                <i data-lucide="${icon}" class="w-4 h-4 shrink-0"></i>
                <span>${text}</span>
            </div>
            ${actionHtml}
        </div>
    `;
    lucide.createIcons();
}

// Show scanned card & load sessions
async function showScannedStudentCard(student) {
    const card = document.getElementById('scannedStudentCard');
    card.classList.remove('hidden');
    
    document.getElementById('scannedStudentName').textContent = student.name || 'Anonymous Student';
    document.getElementById('scannedClassId').textContent = student.class_id;
    document.getElementById('scannedAlYear').textContent = student.al_years ? student.al_years.name : 'Unknown';
    
    // Photo preview
    const avatar = document.getElementById('scannedStudentAvatar');
    if (student.photo_url) {
        avatar.innerHTML = `<img src="${student.photo_url}" class="w-full h-full object-cover">`;
    } else {
        avatar.innerHTML = student.name ? student.name.charAt(0).toUpperCase() : 'S';
    }
    
    // Profile Status
    const status = document.getElementById('scannedProfileStatus');
    status.textContent = student.profile_status.toUpperCase();
    status.className = "px-2 py-0.5 rounded-full text-[10px] font-semibold " + 
        (student.profile_status === 'approved' ? 'bg-emerald-950 text-emerald-400 border border-emerald-900' : 
         student.profile_status === 'pending' ? 'bg-amber-950 text-amber-400 border border-amber-900' : 'bg-neutral-800 text-neutral-400 border border-neutral-700');
         
    // Account Status
    const acc = document.getElementById('scannedAccountStatus');
    acc.textContent = student.account_status.toUpperCase();
    acc.className = "px-2.5 py-0.5 rounded-full text-xs font-semibold " +
        (student.account_status === 'active' ? 'bg-emerald-950 text-emerald-400 border border-emerald-800' : 'bg-red-950 text-red-400 border border-red-800');

    // Load active papers lists
    await loadMarkingSessions(student);
}

async function loadMarkingSessions(student) {
    const todayStr = formatDate(new Date());
    const todayContainer = document.getElementById('scannedTodaySessions');
    const missedContainer = document.getElementById('scannedMissedSessions');
    
    todayContainer.innerHTML = '<p class="text-xs text-neutral-500 italic py-1">Loading today\'s papers...</p>';
    missedContainer.innerHTML = '<p class="text-xs text-neutral-500 italic py-1">Loading missed papers...</p>';
    
    try {
        // 1. Fetch ALL sessions for student's A/L Year
        const { data: allSessions, error: sesError } = await supabase
            .from('paper_sessions')
            .select('*, paper_items(display_name)')
            .eq('al_year_id', student.al_year_id)
            .neq('status', 'archived'); // Active and Closed only
            
        if (sesError) throw sesError;
        
        // 2. Fetch already marked active papers for this student
        const { data: markedRecords, error: attError } = await supabase
            .from('paper_attendance_records')
            .select('paper_item_id, status')
            .eq('student_id', student.id)
            .eq('record_status', 'active');
            
        if (attError) throw attError;
        
        const markedItemIds = new Set(markedRecords.map(m => m.paper_item_id));

        // Group 1: Today's Active Sessions (Date is today, Status is active)
        const todaySessions = allSessions.filter(s => s.session_date === todayStr && s.status === 'active');
        
        // Group 2: Missed / Pending Sessions (Date is past OR Session is closed but allow_late_marking is true)
        // AND not marked yet.
        const missedSessions = allSessions.filter(s => {
            const isToday = s.session_date === todayStr;
            const isLateMarkable = s.allow_late_marking && (s.session_date < todayStr || s.status === 'closed');
            const isMarkable = s.status === 'active' || isLateMarkable;
            return !markedItemIds.has(s.paper_item_id) && (!isToday || s.status === 'closed') && isMarkable;
        });

        // Render Today
        todayContainer.innerHTML = '';
        if (todaySessions.length === 0) {
            todayContainer.innerHTML = '<p class="text-xs text-neutral-500 italic py-1">No active papers scheduled for today.</p>';
        } else {
            todaySessions.forEach(ses => {
                const isMarked = markedItemIds.has(ses.paper_item_id);
                todayContainer.appendChild(createSessionMarkingControls(ses, student, isMarked));
            });
        }

        // Render Missed
        missedContainer.innerHTML = '';
        if (missedSessions.length === 0) {
            missedContainer.innerHTML = '<p class="text-xs text-neutral-500 italic py-1">No missed or pending papers for this batch.</p>';
        } else {
            missedSessions.forEach(ses => {
                missedContainer.appendChild(createSessionMarkingControls(ses, student, false));
            });
        }
        
        lucide.createIcons();
    } catch (e) {
        console.error(e);
    }
}

function createSessionMarkingControls(session, student, isMarked) {
    const div = document.createElement('div');
    div.className = "bg-neutral-950 border border-neutral-800 p-3 rounded-xl flex flex-col justify-between gap-3";
    
    let info = `<span class="text-xs font-semibold text-white leading-tight">${session.paper_items.display_name}</span>`;
    if (session.session_date !== formatDate(new Date())) {
        info += `<span class="text-[9px] text-neutral-500">Original Date: ${formatDate(session.session_date)}</span>`;
    }
    
    if (isMarked) {
        div.innerHTML = `
            <div class="flex flex-col">${info}</div>
            <div class="bg-emerald-950/40 border border-emerald-900/50 text-emerald-400 text-center py-1.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1">
                <i data-lucide="check" class="w-4 h-4"></i> Already Marked
            </div>
        `;
    } else {
        div.innerHTML = `
            <div class="flex flex-col">${info}</div>
            <div class="grid grid-cols-2 gap-2">
                <button class="btn-mark-wrote bg-emerald-600 hover:bg-emerald-700 text-white font-medium py-1.5 px-2 rounded-lg text-[10px] transition" data-session="${session.id}" data-item="${session.paper_item_id}" data-cat="${session.category_id}">
                    ✓ පන්තියේදී ලිවීය
                </button>
                <button class="btn-mark-home bg-amber-600 hover:bg-amber-700 text-white font-medium py-1.5 px-2 rounded-lg text-[10px] transition" data-session="${session.id}" data-item="${session.paper_item_id}" data-cat="${session.category_id}">
                    ⌂ නිවසට රැගෙන ගියේය
                </button>
            </div>
        `;
        
        // Add events
        div.querySelector('.btn-mark-wrote').addEventListener('click', () => saveAttendance(student, session, 'wrote_in_class'));
        div.querySelector('.btn-mark-home').addEventListener('click', () => saveAttendance(student, session, 'took_home'));
    }
    
    return div;
}

async function saveAttendance(student, session, status) {
    const todayStr = formatDate(new Date());
    const timeStr = new Date().toTimeString().split(' ')[0]; // HH:MM:SS
    
    try {
        // Double check duplicate in JS first before inserting to avoid constraint triggers
        const { data: dupCheck } = await supabase
            .from('paper_attendance_records')
            .select('id, status')
            .eq('student_id', student.id)
            .eq('al_year_id', student.al_year_id)
            .eq('category_id', session.category_id)
            .eq('paper_item_id', session.paper_item_id)
            .eq('record_status', 'active')
            .maybeSingle();
            
        if (dupCheck) {
            showScanAlert(`This student already has a record for this paper.`, "danger", `
                <button id="btnViewDuplicateRecord" class="mt-2 px-3 py-1 bg-amber-950 text-amber-400 hover:bg-amber-900 border border-amber-900/40 rounded text-xs font-semibold">View Existing Record</button>
            `);
            
            document.getElementById('btnViewDuplicateRecord').addEventListener('click', () => {
                showStudentDetailModal(student.id, 'history');
            });
            playSound('duplicate');
            logActivity(currentAdmin.id, 'attendance_duplicate_attempt', 'attendance', student.id, `Blocked duplicate paper mark for student ${student.class_id} on paper ID ${session.paper_item_id}`);
            return;
        }

        // Insert attendance record
        const { data: record, error } = await supabase
            .from('paper_attendance_records')
            .insert([{
                student_id: student.id,
                class_id: student.class_id,
                al_year_id: student.al_year_id,
                category_id: session.category_id,
                paper_item_id: session.paper_item_id,
                paper_session_id: session.id,
                status: status,
                marked_date: todayStr,
                marked_time: timeStr,
                marked_by_admin_id: currentAdmin.id,
                mark_method: 'manual', // will override if qr scanner used
                record_status: 'active'
            }])
            .select('*, paper_items(display_name)')
            .single();
            
        if (error) throw error;
        
        playSound('success');
        showScanAlert(`Paper attendance successfully recorded! (${status === 'wrote_in_class' ? 'Wrote' : 'Took Home'})`, "success");
        
        // Hide card and clear input
        document.getElementById('scannedStudentCard').classList.add('hidden');
        document.getElementById('attendanceClassIdInput').focus();
        
        logActivity(currentAdmin.id, 'attendance_marked', 'attendance', record.id, `Marked paper ${record.paper_items.display_name} as ${status} for student ${student.class_id}`);
        
        // Refresh today marked list
        await loadTodayMarkedList();
    } catch (err) {
        console.error(err);
        showScanAlert("Failed to save attendance record.", "danger");
        playSound('error');
    }
}

// Undo Last Mark
document.getElementById('btnUndoLastMark').addEventListener('click', async () => {
    if (!lastMarkedRecord) {
        alert("No active marks found in this session to undo.");
        return;
    }
    
    const confirmUndo = confirm(`Are you sure you want to undo/void the last marked record for Class ID: ${lastMarkedRecord.class_id}?`);
    if (!confirmUndo) return;
    
    try {
        const { error } = await supabase
            .from('paper_attendance_records')
            .update({
                record_status: 'voided',
                void_reason: 'Undo last mark',
                voided_by_admin_id: currentAdmin.id,
                voided_at: new Date()
            })
            .eq('id', lastMarkedRecord.id);
            
        if (error) throw error;
        
        logActivity(currentAdmin.id, 'attendance_voided', 'attendance', lastMarkedRecord.id, `Undo last mark: Voided attendance record for Student Class ID ${lastMarkedRecord.class_id}`);
        
        alert("Last marked record successfully voided.");
        await loadTodayMarkedList();
    } catch (e) {
        console.error(e);
        alert("Failed to undo last mark.");
    }
});

// Unknown Class ID Registration Flow
const newStudentModal = document.getElementById('newStudentMarkingModal');

function showNewStudentMarkingModal(classId) {
    newStudentModal.classList.remove('hidden');
    document.getElementById('newStudentMarkingClassId').textContent = classId;
    document.getElementById('newStudentMarkingClassIdInput').value = classId;
    document.getElementById('newStudentMarkingName').value = '';
}

document.getElementById('newStudentMarkingForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const classId = document.getElementById('newStudentMarkingClassIdInput').value;
    const alYearId = document.getElementById('newStudentMarkingAlYear').value;
    const name = document.getElementById('newStudentMarkingName').value.trim();
    
    try {
        // Create student account
        const { data: newStudent, error } = await supabase
            .from('students')
            .insert([{
                class_id: classId,
                al_year_id: alYearId,
                name: name || null,
                profile_status: 'incomplete',
                account_status: 'active',
                edit_access: true,
                created_source: 'attendance_marking',
                created_by_admin_id: currentAdmin.id
            }])
            .select('*, al_years(name)')
            .single();
            
        if (error) throw error;
        
        newStudentModal.classList.add('hidden');
        
        logActivity(currentAdmin.id, 'student_created', 'student', newStudent.id, `Created incomplete student profile for Class ID ${classId} during marking`);
        
        // Immediately load student marking panel
        scannedStudent = newStudent;
        showScannedStudentCard(newStudent);
    } catch (err) {
        console.error(err);
        alert("Failed to auto-register student.");
    }
});

// Camera QR Scanner Toggle
document.getElementById('btnToggleQR').addEventListener('click', () => {
    const wrapper = document.getElementById('qrScannerWrapper');
    if (wrapper.classList.contains('hidden')) {
        startQRScanner();
    } else {
        stopQRScanner();
    }
});

document.getElementById('btnStopQR').addEventListener('click', stopQRScanner);

function startQRScanner() {
    const wrapper = document.getElementById('qrScannerWrapper');
    wrapper.classList.remove('hidden');
    
    qrScanner = new Html5Qrcode("qrScannerReader");
    
    qrScanner.start(
        { facingMode: "environment" },
        {
            fps: 10,
            qrbox: { width: 250, height: 250 }
        },
        async (decodedText, decodedResult) => {
            // Decoded QR text (we assume QR contains Class ID)
            const classId = decodedText.trim();
            if (classId) {
                stopQRScanner();
                await handleStudentScan(classId);
            }
        },
        (errorMessage) => {
            // parse errors, ignore
        }
    ).catch(err => {
        console.error("Camera start error: - admin.js:1876", err);
        alert("Could not open camera. Make sure permissions are granted.");
        stopQRScanner();
    });
}

function stopQRScanner() {
    const wrapper = document.getElementById('qrScannerWrapper');
    wrapper.classList.add('hidden');
    
    if (qrScanner) {
        qrScanner.stop().then(() => {
            qrScanner = null;
        }).catch(err => console.error(err));
    }
}


// ==========================================
// VIEW CONTROLLER 7: STUDENTS
// ==========================================
let studentsCached = [];

async function initStudents() {
    // Populate A/L Year dropdown in students filter
    const { data: years } = await supabase.from('al_years').select('*').eq('status', 'active');
    const filterSelect = document.getElementById('searchStudentAlYear');
    filterSelect.innerHTML = '<option value="">All A/L Years</option>';
    
    // Also fill modal year select dropdown
    const modalSelect = document.getElementById('modalAlYear');
    modalSelect.innerHTML = '<option value="" disabled>Select A/L Year...</option>';

    if (years) {
        years.forEach(y => {
            filterSelect.innerHTML += `<option value="${y.id}">${y.name}</option>`;
            modalSelect.innerHTML += `<option value="${y.id}">${y.name}</option>`;
        });
    }

    await loadStudentsList();
}

async function loadStudentsList() {
    const tableBody = document.getElementById('studentsTableBody');
    tableBody.innerHTML = '<tr><td colspan="7" class="px-6 py-4 text-center text-neutral-500">Loading student accounts...</td></tr>';
    
    try {
        const { data, error } = await supabase
            .from('students')
            .select('*, al_years(name)')
            .neq('account_status', 'deleted') // ignore soft-deleted students in list
            .order('class_id', { ascending: true });
            
        if (error) throw error;
        
        studentsCached = data || [];
        renderFilteredStudents();
    } catch (e) {
        console.error(e);
    }
}

// Listeners for filters
document.getElementById('searchStudentQuery').addEventListener('input', renderFilteredStudents);
document.getElementById('searchStudentAlYear').addEventListener('change', renderFilteredStudents);
document.getElementById('searchStudentProfileStatus').addEventListener('change', renderFilteredStudents);

function renderFilteredStudents() {
    const tableBody = document.getElementById('studentsTableBody');
    const query = document.getElementById('searchStudentQuery').value.toLowerCase().trim();
    const filterYear = document.getElementById('searchStudentAlYear').value;
    const filterProfile = document.getElementById('searchStudentProfileStatus').value;
    
    let filtered = studentsCached;
    
    if (query) {
        filtered = filtered.filter(s => {
            const name = s.name ? s.name.toLowerCase() : '';
            const phone = s.phone ? s.phone.toLowerCase() : '';
            const email = s.email ? s.email.toLowerCase() : '';
            const nic = s.nic ? s.nic.toLowerCase() : '';
            const classId = s.class_id.toLowerCase();
            return name.includes(query) || phone.includes(query) || email.includes(query) || nic.includes(query) || classId.includes(query);
        });
    }
    
    if (filterYear) filtered = filtered.filter(s => s.al_year_id === filterYear);
    if (filterProfile) filtered = filtered.filter(s => s.profile_status === filterProfile);
    
    tableBody.innerHTML = '';
    if (filtered.length === 0) {
        tableBody.innerHTML = '<tr><td colspan="7" class="px-6 py-8 text-center text-neutral-500">No students found matching current filters.</td></tr>';
        return;
    }
    
    filtered.forEach(s => {
        const tr = document.createElement('tr');
        tr.className = 'hover:bg-neutral-950 transition border-b border-neutral-950';
        
        // Profile status badge
        let profileBadge = '';
        if (s.profile_status === 'approved') {
            profileBadge = '<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-950 text-emerald-400 border border-emerald-900">Approved</span>';
        } else if (s.profile_status === 'pending') {
            profileBadge = '<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-950 text-amber-400 border border-amber-900">Pending</span>';
        } else {
            profileBadge = '<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-neutral-800 text-neutral-400 border border-neutral-700">Incomplete</span>';
        }
        
        // Edit Access checkbox/toggle display
        const accessToggle = s.edit_access
            ? `<button class="btn-toggle-access px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-950 hover:bg-emerald-900 text-emerald-400 border border-emerald-800" data-id="${s.id}" data-val="false">Allowed</button>`
            : `<button class="btn-toggle-access px-2 py-0.5 rounded text-[10px] font-bold bg-neutral-800 hover:bg-neutral-700 text-neutral-400 border border-neutral-700" data-id="${s.id}" data-val="true">Locked</button>`;
            
        tr.innerHTML = `
            <td class="px-6 py-3 font-mono font-bold text-white">${s.class_id}</td>
            <td class="px-6 py-3 text-neutral-300 font-medium">${s.name || '<span class="italic text-neutral-600">Incomplete</span>'}</td>
            <td class="px-6 py-3 text-neutral-400 font-mono">${s.phone || '--'}</td>
            <td class="px-6 py-3 text-neutral-300 font-semibold">${s.al_years ? s.al_years.name : 'Unknown'}</td>
            <td class="px-6 py-3">${profileBadge}</td>
            <td class="px-6 py-3">${accessToggle}</td>
            <td class="px-6 py-3 text-right space-x-1.5">
                <button class="btn-view-student px-2 py-1 text-[10px] font-semibold bg-neutral-800 hover:bg-neutral-700 text-brand-500 rounded border border-neutral-700 transition" data-id="${s.id}">View/Edit</button>
                <button class="btn-delete-student px-2 py-1 text-[10px] font-semibold bg-red-950/40 hover:bg-red-900 border border-red-900/40 text-red-400 rounded transition" data-id="${s.id}">Delete</button>
            </td>
        `;
        tableBody.appendChild(tr);
    });
    
    // Wire Toggle Edit Access
    document.querySelectorAll('.btn-toggle-access').forEach(btn => {
        btn.addEventListener('click', async () => {
            const sid = btn.getAttribute('data-id');
            const targetVal = btn.getAttribute('data-val') === 'true';
            await updateStudentEditAccess(sid, targetVal);
        });
    });
    
    // Wire View/Edit Details Dialog
    document.querySelectorAll('.btn-view-student').forEach(btn => {
        btn.addEventListener('click', () => {
            const sid = btn.getAttribute('data-id');
            showStudentDetailModal(sid);
        });
    });
    
    // Wire Soft Delete student
    document.querySelectorAll('.btn-delete-student').forEach(btn => {
        btn.addEventListener('click', () => {
            const sid = btn.getAttribute('data-id');
            const stu = studentsCached.find(s => s.id === sid);
            if (stu) {
                softDeleteStudent(stu);
            }
        });
    });
}

async function updateStudentEditAccess(studentId, isAllowed) {
    try {
        const { error } = await supabase
            .from('students')
            .update({ edit_access: isAllowed })
            .eq('id', studentId);
            
        if (error) throw error;
        
        logActivity(currentAdmin.id, 'student_edit_access_toggled', 'student', studentId, `${isAllowed ? 'Enabled' : 'Disabled'} profile edit access for student ID ${studentId}`);
        await loadStudentsList();
    } catch (e) {
        console.error(e);
    }
}

// Soft Delete Student Account
async function softDeleteStudent(student) {
    const reason = prompt(`Specify delete reason for Student (Class ID: ${student.class_id}, Name: ${student.name || 'Anonymous'}):`);
    if (reason === null) return; // cancel
    if (!reason.trim()) {
        alert("A delete reason is recommended.");
        return;
    }
    
    try {
        const { error } = await supabase
            .from('students')
            .update({
                account_status: 'deleted',
                deleted_by_admin_id: currentAdmin.id,
                deleted_at: new Date(),
                delete_reason: reason
            })
            .eq('id', student.id);
            
        if (error) throw error;
        
        logActivity(currentAdmin.id, 'student_deleted', 'student', student.id, `Soft-deleted student account ${student.class_id}. Reason: ${reason}`);
        
        alert("Student account soft-deleted successfully.");
        await loadStudentsList();
    } catch (e) {
        console.error(e);
        alert("Failed to delete student account.");
    }
}

// Student Detail Modal (tabs details, history, corrections)
const studentModal = document.getElementById('studentDetailModal');
let modalSelectedStudentId = null;

async function showStudentDetailModal(studentId, initialTab = 'details') {
    modalSelectedStudentId = studentId;
    studentModal.classList.remove('hidden');
    
    // Set initial tab layout
    document.querySelectorAll('.modal-tab').forEach(t => {
        if (t.getAttribute('data-tab') === initialTab) {
            t.className = "modal-tab px-4 py-2.5 text-xs font-semibold border-b-2 border-brand-500 text-white";
        } else {
            t.className = "modal-tab px-4 py-2.5 text-xs font-semibold border-b-2 border-transparent text-neutral-400 hover:text-white";
        }
    });
    document.querySelectorAll('.modal-tab-panel').forEach(p => p.classList.add('hidden'));
    document.getElementById(`student-tab-${initialTab}`).classList.remove('hidden');

    await refreshModalData();
}

async function refreshModalData() {
    if (!modalSelectedStudentId) return;
    
    try {
        // Fetch student detail row
        const { data: student, error } = await supabase
            .from('students')
            .select('*, al_years(name)')
            .eq('id', modalSelectedStudentId)
            .single();
            
        if (error) throw error;
        
        // Modal Header Meta info
        document.getElementById('studentModalTitle').textContent = student.name || 'Anonymous Student';
        document.getElementById('studentModalMeta').textContent = `Class ID: ${student.class_id} | Batch: ${student.al_years ? student.al_years.name : 'Unknown'}`;

        // Populate details form fields
        document.getElementById('modalStudentId').value = student.id;
        document.getElementById('modalClassId').value = student.class_id;
        document.getElementById('modalAlYear').value = student.al_year_id;
        document.getElementById('modalName').value = student.name || '';
        document.getElementById('modalPhone').value = student.phone || '';
        document.getElementById('modalEmail').value = student.email || '';
        document.getElementById('modalNic').value = student.nic || '';
        document.getElementById('modalBirthday').value = student.birthday || '';
        document.getElementById('modalAccountStatus').value = student.account_status;

        // Image Preview
        const preview = document.getElementById('modalPhotoPreview');
        if (student.photo_url) {
            preview.innerHTML = `<img src="${student.photo_url}" class="w-full h-full object-cover">`;
        } else {
            preview.innerHTML = `<i data-lucide="image" class="w-5 h-5"></i>`;
        }

        // Load and populate paper history tab
        await loadModalStudentHistory(student);
        
        // Load and populate corrections logs tab
        await loadModalStudentCorrections(student.id);
        
        // Wire student report export button click
        document.getElementById('btnModalStudentReport').onclick = () => exportStudentWiseReport(student);
        
        lucide.createIcons();
    } catch (e) {
        console.error(e);
    }
}

// Modal Detail photo input preview helper
document.getElementById('modalPhotoInput').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (file) {
        if (file.size > 1024 * 1024) {
            alert("File is too large! Maximum 1MB allowed.");
            e.target.value = '';
            return;
        }
        const reader = new FileReader();
        reader.onload = function(evt) {
            document.getElementById('modalPhotoPreview').innerHTML = `<img src="${evt.target.result}" class="w-full h-full object-cover">`;
        };
        reader.readAsDataURL(file);
    }
});

// Submit modal student details edit form
document.getElementById('studentModalForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('modalStudentId').value;
    const class_id = document.getElementById('modalClassId').value.trim();
    const al_year_id = document.getElementById('modalAlYear').value;
    const name = document.getElementById('modalName').value.trim();
    const phone = document.getElementById('modalPhone').value.trim();
    const email = document.getElementById('modalEmail').value.trim();
    const nic = document.getElementById('modalNic').value.trim();
    const birthday = document.getElementById('modalBirthday').value;
    const account_status = document.getElementById('modalAccountStatus').value;
    
    // Retrieve photo base64
    let photo_url = null;
    const file = document.getElementById('modalPhotoInput').files[0];
    if (file) {
        photo_url = await convertFileToBase64(file);
    }

    try {
        const updateData = {
            class_id,
            al_year_id,
            name: name || null,
            phone: phone || null,
            email: email || null,
            nic: nic || null,
            birthday: birthday || null,
            account_status,
            updated_at: new Date()
        };
        if (photo_url) updateData.photo_url = photo_url;
        
        // Auto mark profile as approved if details are filled by admin
        if (name && phone && email) {
            updateData.profile_status = 'approved';
        }

        const { error } = await supabase
            .from('students')
            .update(updateData)
            .eq('id', id);
            
        if (error) throw error;
        
        logActivity(currentAdmin.id, 'student_edited', 'student', id, `Admin updated profile details for student Class ID ${class_id}`);
        
        alert("Student profile updated successfully.");
        document.getElementById('modalPhotoInput').value = '';
        await refreshModalData();
        await loadStudentsList();
    } catch (err) {
        console.error(err);
        alert("Failed to edit student details. Check unique Class ID requirements.");
    }
});

// Photo Base64 convert promise
function convertFileToBase64(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onload = () => resolve(reader.result);
        reader.onerror = error => reject(error);
    });
}

// Create new student from modal dialog (Admin click "Create Student Account")
document.getElementById('btnCreateStudent').addEventListener('click', async () => {
    const classId = prompt("Enter Student Class ID:");
    if (!classId) return;
    
    const { data: check } = await supabase.from('students').select('id, account_status').eq('class_id', classId.trim()).maybeSingle();
    if (check) {
        if (check.account_status === 'deleted') {
            alert("This Class ID belongs to a deleted student account. You must restore it from the 'Deleted Students' panel first.");
        } else {
            alert("This Class ID is already registered in the system.");
        }
        return;
    }
    
    // Choose active AL year
    const { data: years } = await supabase.from('al_years').select('*').eq('status', 'active');
    if (!years || years.length === 0) {
        alert("No active A/L Years found. Configure them first.");
        return;
    }
    
    const options = years.map((y, idx) => `${idx + 1}. ${y.name}`).join("\n");
    const choice = prompt(`Select A/L Year (Type number 1 to ${years.length}):\n${options}`);
    if (!choice) return;
    
    const idx = parseInt(choice, 10) - 1;
    const year = years[idx];
    if (!year) {
        alert("Invalid selection.");
        return;
    }
    
    try {
        const { data, error } = await supabase
            .from('students')
            .insert([{
                class_id: classId.trim(),
                al_year_id: year.id,
                profile_status: 'incomplete',
                account_status: 'active',
                edit_access: true,
                created_source: 'admin',
                created_by_admin_id: currentAdmin.id
            }])
            .select()
            .single();
            
        if (error) throw error;
        
        logActivity(currentAdmin.id, 'student_created', 'student', data.id, `Admin created student account Class ID ${classId.trim()}`);
        
        alert("Student account successfully created.");
        await loadStudentsList();
        showStudentDetailModal(data.id);
    } catch (e) {
        console.error(e);
    }
});


// ==========================================
// VIEW CONTROLLER 8: PROFILE REQUESTS
// ==========================================
let requestsCached = [];

async function initProfileRequests() {
    const tableBody = document.getElementById('profileRequestsTableBody');
    tableBody.innerHTML = '<tr><td colspan="6" class="px-6 py-4 text-center text-neutral-500">Loading pending requests...</td></tr>';
    
    try {
        const { data, error } = await supabase
            .from('profile_update_requests')
            .select('*, students(*)')
            .eq('status', 'pending')
            .order('created_at', { ascending: true });
            
        if (error) throw error;
        
        requestsCached = data || [];
        tableBody.innerHTML = '';
        
        if (requestsCached.length === 0) {
            tableBody.innerHTML = '<tr><td colspan="6" class="px-6 py-8 text-center text-neutral-500">No pending profile update requests.</td></tr>';
            return;
        }
        
        requestsCached.forEach(req => {
            const tr = document.createElement('tr');
            tr.className = 'hover:bg-neutral-950 transition border-b border-neutral-950';
            
            tr.innerHTML = `
                <td class="px-6 py-3 font-mono text-neutral-400">${formatDateTime(req.created_at)}</td>
                <td class="px-6 py-3 font-mono font-bold text-white">${req.students ? req.students.class_id : 'Unknown'}</td>
                <td class="px-6 py-3 text-neutral-400">${req.students ? req.students.name || '<span class="italic">Empty</span>' : '--'}</td>
                <td class="px-6 py-3 font-semibold text-neutral-200">${req.name}</td>
                <td class="px-6 py-3 text-neutral-300 font-mono">${req.phone}</td>
                <td class="px-6 py-3 text-right">
                    <button class="btn-review-request px-2.5 py-1 text-[10px] font-semibold bg-brand-500 hover:bg-brand-600 text-white rounded shadow transition" data-id="${req.id}">Review Request</button>
                </td>
            `;
            tableBody.appendChild(tr);
        });
        
        document.querySelectorAll('.btn-review-request').forEach(btn => {
            btn.addEventListener('click', () => {
                const reqId = btn.getAttribute('data-id');
                const req = requestsCached.find(r => r.id === reqId);
                if (req) showProfileRequestModal(req);
            });
        });
    } catch (e) {
        console.error(e);
    }
}

const requestModal = document.getElementById('profileRequestModal');

function showProfileRequestModal(req) {
    requestModal.classList.remove('hidden');
    document.getElementById('requestIdInput').value = req.id;
    document.getElementById('requestStudentIdInput').value = req.student_id;
    document.getElementById('requestRejectionReason').value = '';
    
    // Build Diff Comparison Table
    const diffBody = document.getElementById('profileRequestDiffBody');
    const stu = req.students;
    
    const fields = [
        { label: "Name", cur: stu.name || '', req: req.name },
        { label: "Email", cur: stu.email || '', req: req.email },
        { label: "Phone", cur: stu.phone || '', req: req.phone },
        { label: "NIC", cur: stu.nic || '', req: req.nic || '' },
        { label: "Birthday", cur: stu.birthday || '', req: req.birthday || '' }
    ];
    
    diffBody.innerHTML = fields.map(f => {
        const hasDiff = f.cur !== f.req;
        const color = hasDiff ? "text-amber-400 font-semibold bg-amber-950/10" : "text-neutral-400";
        return `
            <tr class="hover:bg-neutral-950 border-b border-neutral-900 ${hasDiff ? 'bg-amber-950/5' : ''}">
                <td class="px-4 py-2.5 font-bold uppercase text-[10px] text-neutral-500">${f.label}</td>
                <td class="px-4 py-2.5 text-neutral-400">${f.cur || '<span class="italic text-neutral-700">Empty</span>'}</td>
                <td class="px-4 py-2.5 ${color}">${f.req || '<span class="italic text-neutral-700">Empty</span>'}</td>
            </tr>
        `;
    }).join("");
    
    // Add Photo Diff Row if requested
    const photoDiff = `
        <tr class="hover:bg-neutral-950 border-b border-neutral-900">
            <td class="px-4 py-2.5 font-bold uppercase text-[10px] text-neutral-500">Photo</td>
            <td class="px-4 py-2.5">
                ${stu.photo_url ? `<img src="${stu.photo_url}" class="w-12 h-12 object-cover rounded border border-neutral-800">` : '<span class="italic text-neutral-700">Empty</span>'}
            </td>
            <td class="px-4 py-2.5">
                ${req.photo_url ? `<img src="${req.photo_url}" class="w-12 h-12 object-cover rounded border border-amber-500/40">` : '<span class="italic text-neutral-700">No Change / Empty</span>'}
            </td>
        </tr>
    `;
    diffBody.innerHTML += photoDiff;
}

// Approve request action
document.getElementById('btnApproveRequest').addEventListener('click', async () => {
    const reqId = document.getElementById('requestIdInput').value;
    const studentId = document.getElementById('requestStudentIdInput').value;
    const req = requestsCached.find(r => r.id === reqId);
    
    if (!req) return;
    
    try {
        // 1. Update Student Table with new details
        const updateData = {
            name: req.name,
            email: req.email,
            phone: req.phone,
            nic: req.nic || null,
            birthday: req.birthday || null,
            profile_status: 'approved',
            edit_access: false, // Lock edits after approval
            updated_at: new Date()
        };
        if (req.photo_url) updateData.photo_url = req.photo_url;

        const { error: stuError } = await supabase
            .from('students')
            .update(updateData)
            .eq('id', studentId);
            
        if (stuError) throw stuError;
        
        // 2. Set Request Status as Approved
        const { error: reqError } = await supabase
            .from('profile_update_requests')
            .update({
                status: 'approved',
                reviewed_by_admin_id: currentAdmin.id,
                reviewed_at: new Date()
            })
            .eq('id', reqId);
            
        if (reqError) throw reqError;
        
        logActivity(currentAdmin.id, 'profile_request_approved', 'student', reqId, `Approved profile update request for Student Class ID ${req.students.class_id}`);
        
        requestModal.classList.add('hidden');
        alert("Student profile changes successfully approved and saved.");
        
        // Refresh tables
        initProfileRequests();
        updateGlobalCounters();
    } catch (err) {
        console.error(err);
        alert("Failed to approve request.");
    }
});

// Reject request action
document.getElementById('btnRejectRequest').addEventListener('click', async () => {
    const reqId = document.getElementById('requestIdInput').value;
    const studentId = document.getElementById('requestStudentIdInput').value;
    const reason = document.getElementById('requestRejectionReason').value.trim();
    const req = requestsCached.find(r => r.id === reqId);
    
    if (!reason) {
        alert("Rejection reason is required to reject a request!");
        return;
    }
    
    try {
        // 1. Set Request Status as Rejected
        const { error: reqError } = await supabase
            .from('profile_update_requests')
            .update({
                status: 'rejected',
                rejection_reason: reason,
                reviewed_by_admin_id: currentAdmin.id,
                reviewed_at: new Date()
            })
            .eq('id', reqId);
            
        if (reqError) throw reqError;
        
        // 2. Set Student profile status back to incomplete (or reset to check edit access)
        const { error: stuError } = await supabase
            .from('students')
            .update({ profile_status: 'incomplete' })
            .eq('id', studentId);
            
        if (stuError) throw stuError;
        
        logActivity(currentAdmin.id, 'profile_request_rejected', 'student', reqId, `Rejected profile update request for Student Class ID ${req.students.class_id}. Reason: ${reason}`);
        
        requestModal.classList.add('hidden');
        alert("Request rejected. Student notified via portal.");
        
        initProfileRequests();
        updateGlobalCounters();
    } catch (err) {
        console.error(err);
        alert("Failed to reject request.");
    }
});


// ==========================================
// VIEW CONTROLLER 9: DELETED STUDENTS
// ==========================================
async function initDeletedStudents() {
    const tableBody = document.getElementById('deletedStudentsTableBody');
    tableBody.innerHTML = '<tr><td colspan="6" class="px-6 py-4 text-center text-neutral-500">Loading deleted accounts...</td></tr>';
    
    try {
        const { data, error } = await supabase
            .from('students')
            .select('*, admins!deleted_by_admin_id(name)') // Join deleted admin details
            .eq('account_status', 'deleted')
            .order('deleted_at', { ascending: false });
            
        if (error) throw error;
        
        tableBody.innerHTML = '';
        if (data.length === 0) {
            tableBody.innerHTML = '<tr><td colspan="6" class="px-6 py-8 text-center text-neutral-500">No soft-deleted student accounts.</td></tr>';
            return;
        }
        
        data.forEach(s => {
            const tr = document.createElement('tr');
            tr.className = 'hover:bg-neutral-950 transition border-b border-neutral-950';
            
            tr.innerHTML = `
                <td class="px-6 py-3 font-mono font-bold text-white">${s.class_id}</td>
                <td class="px-6 py-3 text-neutral-400">${s.name || '<span class="italic">Anonymous</span>'}</td>
                <td class="px-6 py-3 text-neutral-300 font-semibold">${s.admins ? s.admins.name : 'System'}</td>
                <td class="px-6 py-3 text-neutral-400 font-mono">${formatDateTime(s.deleted_at)}</td>
                <td class="px-6 py-3 text-neutral-400 italic">${s.delete_reason || 'No reason'}</td>
                <td class="px-6 py-3 text-right">
                    <button class="btn-restore-student px-2.5 py-1 text-[10px] font-semibold bg-emerald-950 hover:bg-emerald-900 border border-emerald-800 text-emerald-400 rounded transition" data-id="${s.id}" data-class="${s.class_id}">Restore</button>
                </td>
            `;
            tableBody.appendChild(tr);
        });
        
        document.querySelectorAll('.btn-restore-student').forEach(btn => {
            btn.addEventListener('click', async () => {
                const sid = btn.getAttribute('data-id');
                const classId = btn.getAttribute('data-class');
                await restoreStudentAccount(sid, classId);
                initDeletedStudents();
            });
        });
    } catch (e) {
        console.error(e);
    }
}

async function restoreStudentAccount(studentId, classId) {
    try {
        const { error } = await supabase
            .from('students')
            .update({
                account_status: 'active',
                deleted_by_admin_id: null,
                deleted_at: null,
                delete_reason: null
            })
            .eq('id', studentId);
            
        if (error) throw error;
        
        logActivity(currentAdmin.id, 'student_restored', 'student', studentId, `Restored deleted student account: ${classId}`);
        alert(`Student Account (Class ID: ${classId}) successfully restored.`);
    } catch (err) {
        console.error(err);
        alert("Failed to restore student account.");
    }
}


// ==========================================
// MODAL NESTED HELPERS (STUDENT HISTORY)
// ==========================================
let modalAttendanceCached = [];

async function loadModalStudentHistory(student) {
    const body = document.getElementById('modalStudentHistoryBody');
    body.innerHTML = '<tr><td colspan="5" class="px-4 py-3 text-center text-neutral-500">Loading paper history...</td></tr>';
    
    // Fill nested year and category dropdowns in Edit Correction Form
    const { data: years } = await supabase.from('al_years').select('*').eq('status', 'active');
    const correctYear = document.getElementById('correctAlYear');
    correctYear.innerHTML = '';
    if (years) years.forEach(y => correctYear.innerHTML += `<option value="${y.id}">${y.name}</option>`);

    const { data: cats } = await supabase.from('paper_categories').select('*').eq('status', 'active');
    const correctCat = document.getElementById('correctCategory');
    correctCat.innerHTML = '';
    if (cats) cats.forEach(c => correctCat.innerHTML += `<option value="${c.id}">${c.name}</option>`);

    try {
        const { data, error } = await supabase
            .from('paper_attendance_records')
            .select('*, paper_items(display_name), paper_categories(name)')
            .eq('student_id', student.id)
            .order('marked_date', { ascending: false })
            .order('marked_time', { ascending: false });
            
        if (error) throw error;
        
        modalAttendanceCached = data || [];
        body.innerHTML = '';
        
        if (modalAttendanceCached.length === 0) {
            body.innerHTML = '<tr><td colspan="5" class="px-4 py-6 text-center text-neutral-500">No attendance history records for this student.</td></tr>';
            return;
        }
        
        modalAttendanceCached.forEach(rec => {
            const tr = document.createElement('tr');
            tr.className = 'hover:bg-neutral-900 border-b border-neutral-900';
            
            const timeVal = formatDateTime(rec.marked_date + 'T' + rec.marked_time);
            
            let statusBadge = '';
            if (rec.record_status === 'voided') {
                statusBadge = `<span class="px-2 py-0.5 rounded text-[9px] font-bold bg-neutral-800 text-neutral-500 border border-neutral-700 line-through">Voided (${rec.status === 'wrote_in_class' ? 'W' : 'H'})</span>`;
            } else if (rec.status === 'wrote_in_class') {
                statusBadge = '<span class="px-2 py-0.5 rounded text-[9px] font-bold bg-emerald-950 text-emerald-400 border border-emerald-800">Wrote</span>';
            } else {
                statusBadge = '<span class="px-2 py-0.5 rounded text-[9px] font-bold bg-amber-950 text-amber-400 border border-amber-800">Took Home</span>';
            }
            
            const actions = rec.record_status === 'active'
                ? `<button class="btn-correct-record px-2 py-0.5 text-[10px] font-semibold bg-amber-950 hover:bg-amber-900 border border-amber-900/40 text-amber-400 rounded" data-id="${rec.id}">Correct</button>`
                : `<span class="text-[10px] text-neutral-600 italic">Voided</span>`;
                
            tr.innerHTML = `
                <td class="px-4 py-2 font-mono text-neutral-400">${timeVal}</td>
                <td class="px-4 py-2 text-neutral-300">${rec.paper_categories ? rec.paper_categories.name : ''}</td>
                <td class="px-4 py-2 font-semibold text-neutral-200">${rec.paper_items ? rec.paper_items.display_name : `Paper ${rec.paper_item_id}`}</td>
                <td class="px-4 py-2">${statusBadge}</td>
                <td class="px-4 py-2 text-right">${actions}</td>
            `;
            body.appendChild(tr);
        });
        
        document.querySelectorAll('.btn-correct-record').forEach(btn => {
            btn.addEventListener('click', () => {
                const recId = btn.getAttribute('data-id');
                const selected = modalAttendanceCached.find(r => r.id === recId);
                if (selected) showCorrectionModal(selected);
            });
        });
    } catch (e) {
        console.error(e);
    }
}

// Cascade listeners for correction modal selects
document.getElementById('correctAlYear').addEventListener('change', async (e) => {
    const alId = e.target.value;
    const catSelect = document.getElementById('correctCategory');
    catSelect.innerHTML = '<option value="" disabled>Loading...</option>';
    const { data: cats } = await supabase.from('paper_categories').select('*').eq('al_year_id', alId).eq('status', 'active');
    catSelect.innerHTML = '';
    if (cats) cats.forEach(c => catSelect.innerHTML += `<option value="${c.id}">${c.name}</option>`);
});

document.getElementById('correctCategory').addEventListener('change', async (e) => {
    const catId = e.target.value;
    const itemSelect = document.getElementById('correctPaperItem');
    itemSelect.innerHTML = '<option value="" disabled>Loading...</option>';
    const { data: items } = await supabase.from('paper_items').select('*').eq('category_id', catId).eq('status', 'active');
    itemSelect.innerHTML = '';
    if (items) items.forEach(i => itemSelect.innerHTML += `<option value="${i.id}">${i.display_name}</option>`);
});

// Show correction form modal
const correctionModal = document.getElementById('correctionModal');

async function showCorrectionModal(rec) {
    correctionModal.classList.remove('hidden');
    document.getElementById('correctionRecordId').value = rec.id;
    document.getElementById('correctionStudentId').value = rec.student_id;
    
    // Fill values
    document.getElementById('correctAlYear').value = rec.al_year_id;
    
    const catSelect = document.getElementById('correctCategory');
    const { data: cats } = await supabase.from('paper_categories').select('*').eq('al_year_id', rec.al_year_id).eq('status', 'active');
    catSelect.innerHTML = '';
    if (cats) cats.forEach(c => catSelect.innerHTML += `<option value="${c.id}">${c.name}</option>`);
    catSelect.value = rec.category_id;
    
    const itemSelect = document.getElementById('correctPaperItem');
    const { data: items } = await supabase.from('paper_items').select('*').eq('category_id', rec.category_id).eq('status', 'active');
    itemSelect.innerHTML = '';
    if (items) items.forEach(i => itemSelect.innerHTML += `<option value="${i.id}">${i.display_name}</option>`);
    itemSelect.value = rec.paper_item_id;

    document.getElementById('correctStatus').value = rec.status;
    document.getElementById('correctMarkedDate').value = formatDate(rec.marked_date);
    document.getElementById('correctMarkedTime').value = rec.marked_time;
    document.getElementById('correctReason').value = '';
}

// Void record action (de-activate attendance)
document.getElementById('btnVoidRecord').addEventListener('click', async () => {
    const recId = document.getElementById('correctionRecordId').value;
    const studentId = document.getElementById('correctionStudentId').value;
    const reason = document.getElementById('correctReason').value.trim();
    
    if (!reason) {
        alert("A void reason is required in the Correction Reason field!");
        return;
    }
    
    try {
        const { error } = await supabase
            .from('paper_attendance_records')
            .update({
                record_status: 'voided',
                void_reason: reason,
                voided_by_admin_id: currentAdmin.id,
                voided_at: new Date()
            })
            .eq('id', recId);
            
        if (error) throw error;
        
        logActivity(currentAdmin.id, 'attendance_voided', 'attendance', recId, `Voided paper attendance record. Reason: ${reason}`);
        
        correctionModal.classList.add('hidden');
        alert("Paper record successfully voided.");
        await refreshModalData();
    } catch (e) {
        console.error(e);
        alert("Failed to void record.");
    }
});

// Edit attendance correction form submit
document.getElementById('correctionForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('correctionRecordId').value;
    const studentId = document.getElementById('correctionStudentId').value;
    const al_year_id = document.getElementById('correctAlYear').value;
    const category_id = document.getElementById('correctCategory').value;
    const paper_item_id = document.getElementById('correctPaperItem').value;
    const status = document.getElementById('correctStatus').value;
    const marked_date = document.getElementById('correctMarkedDate').value;
    const marked_time = document.getElementById('correctMarkedTime').value;
    const reason = document.getElementById('correctReason').value.trim();
    
    // Check old values
    const old = modalAttendanceCached.find(r => r.id === id);
    if (!old) return;
    
    try {
        // Double check duplicate constraint first (if changing paper ID)
        if (old.paper_item_id !== paper_item_id) {
            const { data: dupCheck } = await supabase
                .from('paper_attendance_records')
                .select('id')
                .eq('student_id', studentId)
                .eq('al_year_id', al_year_id)
                .eq('category_id', category_id)
                .eq('paper_item_id', paper_item_id)
                .eq('record_status', 'active')
                .maybeSingle();
                
            if (dupCheck) {
                alert("Cannot change paper. Student already has an active record for the selected paper item.");
                return;
            }
        }
        
        // 1. Insert row in correction logs table
        const { error: logErr } = await supabase
            .from('attendance_correction_logs')
            .insert([{
                attendance_record_id: id,
                student_id: studentId,
                old_al_year_id: old.al_year_id,
                new_al_year_id: al_year_id,
                old_category_id: old.category_id,
                new_category_id: category_id,
                old_paper_item_id: old.paper_item_id,
                new_paper_item_id: paper_item_id,
                old_status: old.status,
                new_status: status,
                old_marked_date: old.marked_date,
                new_marked_date: marked_date,
                old_marked_time: old.marked_time,
                new_marked_time: marked_time,
                reason: reason,
                corrected_by_admin_id: currentAdmin.id
            }]);
            
        if (logErr) throw logErr;

        // 2. Update actual attendance record
        const { error: updateErr } = await supabase
            .from('paper_attendance_records')
            .update({
                al_year_id,
                category_id,
                paper_item_id,
                status,
                marked_date,
                marked_time,
                updated_at: new Date(),
                updated_by_admin_id: currentAdmin.id
            })
            .eq('id', id);
            
        if (updateErr) throw updateErr;
        
        logActivity(currentAdmin.id, 'attendance_edited', 'attendance', id, `Corrected paper record. Reason: ${reason}`);
        
        correctionModal.classList.add('hidden');
        alert("Attendance record corrected successfully.");
        await refreshModalData();
    } catch (err) {
        console.error(err);
        alert("Failed to edit attendance record.");
    }
});

// Load internal correction logs into student detail modal
async function loadModalStudentCorrections(studentId) {
    const body = document.getElementById('modalStudentCorrectionsBody');
    body.innerHTML = '<tr><td colspan="4" class="px-4 py-3 text-center text-neutral-500">Loading corrections...</td></tr>';
    
    try {
        const { data, error } = await supabase
            .from('attendance_correction_logs')
            .select('*, admins!corrected_by_admin_id(name), old_items:paper_items!old_paper_item_id(display_name), new_items:paper_items!new_paper_item_id(display_name)')
            .eq('student_id', studentId)
            .order('corrected_at', { ascending: false });
            
        if (error) throw error;
        
        body.innerHTML = '';
        if (data.length === 0) {
            body.innerHTML = '<tr><td colspan="4" class="px-4 py-6 text-center text-neutral-500">No correction history recorded for this student.</td></tr>';
            return;
        }
        
        data.forEach(log => {
            const tr = document.createElement('tr');
            tr.className = 'hover:bg-neutral-900 border-b border-neutral-900';
            
            // Build dynamic text of changed fields
            let changes = [];
            if (log.old_paper_item_id !== log.new_paper_item_id) {
                const oldName = log.old_items ? log.old_items.display_name : 'Old Paper';
                const newName = log.new_items ? log.new_items.display_name : 'New Paper';
                changes.push(`Paper: ${oldName} &rarr; ${newName}`);
            }
            if (log.old_status !== log.new_status) {
                changes.push(`Status: ${log.old_status === 'wrote_in_class' ? 'Wrote' : 'Home'} &rarr; ${log.new_status === 'wrote_in_class' ? 'Wrote' : 'Home'}`);
            }
            if (log.old_marked_date !== log.new_marked_date) {
                changes.push(`Date: ${log.old_marked_date} &rarr; ${log.new_marked_date}`);
            }
            
            const changesHTML = changes.length > 0 ? changes.join("<br>") : '<span class="text-neutral-600">None</span>';
            
            tr.innerHTML = `
                <td class="px-4 py-2 font-mono text-neutral-400">${formatDateTime(log.corrected_at)}</td>
                <td class="px-4 py-2 text-neutral-300 font-semibold">${log.admins ? log.admins.name : 'Unknown'}</td>
                <td class="px-4 py-2 text-neutral-400 text-[11px] leading-tight">${changesHTML}</td>
                <td class="px-4 py-2 text-neutral-300 italic">${log.reason}</td>
            `;
            body.appendChild(tr);
        });
    } catch (e) {
        console.error(e);
    }
}


// ==========================================
// VIEW CONTROLLER 10: REPORT BUILDERS
// ==========================================
let activeReportTab = 'custom';
let customReportQueryResults = [];
let missingReportQueryResults = [];

async function initReports() {
    // 1. Populate A/L Year select inputs
    const { data: years } = await supabase.from('al_years').select('*').eq('status', 'active').order('exam_year', { ascending: true });
    
    const selects = ['reportAlYear', 'missingReportAlYear', 'paperWiseAlYear'];
    selects.forEach(id => {
        const select = document.getElementById(id);
        select.innerHTML = '<option value="" disabled selected>Select A/L Year...</option>';
        if (years) {
            years.forEach(y => select.innerHTML += `<option value="${y.id}">${y.name}</option>`);
        }
    });

    // Populate saved templates list
    await loadSavedTemplates();
}

// Saved templates management
async function loadSavedTemplates() {
    const select = document.getElementById('reportTemplateSelect');
    select.innerHTML = '<option value="">-- Load Saved Template --</option>';
    
    try {
        const { data, error } = await supabase
            .from('report_templates')
            .select('*')
            .order('name', { ascending: true });
            
        if (error) throw error;
        
        data.forEach(t => {
            select.innerHTML += `<option value="${t.id}">${t.name}</option>`;
        });
        
        select.onchange = async (e) => {
            const templateId = e.target.value;
            const btnDel = document.getElementById('btnDeleteTemplate');
            if (!templateId) {
                btnDel.classList.add('hidden');
                return;
            }
            
            btnDel.classList.remove('hidden');
            
            // Load template preset details
            const tObj = data.find(item => item.id === templateId);
            if (tObj) {
                await loadTemplatePreset(tObj);
            }
        };
    } catch (e) {
        console.error(e);
    }
}

async function loadTemplatePreset(t) {
    try {
        document.getElementById('reportAlYear').value = t.al_year_id;
        
        // Trigger category load
        const catSelect = document.getElementById('reportCategory');
        const { data: cats } = await supabase.from('paper_categories').select('*').eq('al_year_id', t.al_year_id).eq('status', 'active');
        catSelect.innerHTML = '<option value="" disabled>Select category...</option>';
        if (cats) cats.forEach(c => catSelect.innerHTML += `<option value="${c.id}">${c.name}</option>`);
        catSelect.value = t.category_id;
        
        // Trigger paper checkbox loading
        await loadReportPaperCheckboxes(t.category_id);
        
        // Select checkmarks
        const paperNums = JSON.parse(t.selected_paper_numbers);
        const checks = document.querySelectorAll('.report-paper-check');
        checks.forEach(c => {
            const num = parseInt(c.getAttribute('data-num'), 10);
            c.checked = paperNums.includes(num);
        });
        
        document.getElementById('reportType').value = t.report_type;
    } catch (e) {
        console.error(e);
        alert("Failed to load preset details.");
    }
}

// Delete Report Preset template
document.getElementById('btnDeleteTemplate').addEventListener('click', async () => {
    const templateId = document.getElementById('reportTemplateSelect').value;
    if (!templateId) return;
    
    const confirmDel = confirm("Are you sure you want to delete this report template?");
    if (!confirmDel) return;
    
    try {
        const { error } = await supabase
            .from('report_templates')
            .delete()
            .eq('id', templateId);
            
        if (error) throw error;
        
        alert("Template successfully deleted.");
        document.getElementById('btnDeleteTemplate').classList.add('hidden');
        await loadSavedTemplates();
    } catch (e) {
        console.error(e);
    }
});

// Save Report template
document.getElementById('btnSaveTemplate').addEventListener('click', () => {
    const alYearId = document.getElementById('reportAlYear').value;
    const categoryId = document.getElementById('reportCategory').value;
    if (!alYearId || !categoryId) {
        alert("Please select A/L Year and Paper Category before saving a template.");
        return;
    }
    
    // Open template modal
    document.getElementById('saveTemplateModal').classList.remove('hidden');
    document.getElementById('templateName').value = '';
});

document.getElementById('saveTemplateForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('templateName').value.trim();
    const al_year_id = document.getElementById('reportAlYear').value;
    const category_id = document.getElementById('reportCategory').value;
    const report_type = document.getElementById('reportType').value;
    
    // Get checked paper numbers
    const checked = Array.from(document.querySelectorAll('.report-paper-check:checked')).map(c => parseInt(c.getAttribute('data-num'), 10));
    if (checked.length === 0) {
        alert("Please select at least one paper number to save in this template.");
        return;
    }
    
    try {
        const { error } = await supabase
            .from('report_templates')
            .insert([{
                name,
                al_year_id,
                category_id,
                selected_paper_numbers: JSON.stringify(checked),
                report_type,
                created_by_admin: currentAdmin.id
            }]);
            
        if (error) throw error;
        
        document.getElementById('saveTemplateModal').classList.add('hidden');
        alert("Report filter template saved successfully.");
        await loadSavedTemplates();
    } catch (err) {
        console.error(err);
        alert("Failed to save template.");
    }
});

// Cascade select category loaders for Report tab panels
const reportsCascades = [
    { year: 'reportAlYear', cat: 'reportCategory' },
    { year: 'missingReportAlYear', cat: 'missingReportCategory' },
    { year: 'paperWiseAlYear', cat: 'paperWiseCategory' }
];

reportsCascades.forEach(item => {
    document.getElementById(item.year).addEventListener('change', async (e) => {
        const yearId = e.target.value;
        const catSelect = document.getElementById(item.cat);
        catSelect.innerHTML = '<option value="" disabled selected>Loading...</option>';
        
        const { data: cats } = await supabase.from('paper_categories').select('*').eq('al_year_id', yearId).eq('status', 'active');
        catSelect.innerHTML = '<option value="" disabled selected>Select category...</option>';
        if (cats) cats.forEach(c => catSelect.innerHTML += `<option value="${c.id}">${c.name}</option>`);
    });
});

// Cascade select load paper checkboxes for Custom matrix report
document.getElementById('reportCategory').addEventListener('change', async (e) => {
    await loadReportPaperCheckboxes(e.target.value);
});

async function loadReportPaperCheckboxes(categoryId) {
    const container = document.getElementById('reportPaperCheckboxes');
    container.innerHTML = '<p class="text-xs text-neutral-500 italic col-span-full">Loading paper items...</p>';
    
    try {
        const { data: items, error } = await supabase
            .from('paper_items')
            .select('*')
            .eq('category_id', categoryId)
            .neq('status', 'inactive') // Active and Archived only
            .order('paper_number', { ascending: true });
            
        if (error) throw error;
        
        container.innerHTML = '';
        if (!items || items.length === 0) {
            container.innerHTML = '<p class="text-xs text-neutral-600 italic col-span-full text-center">No papers configured in this category.</p>';
            return;
        }
        
        // Group by Month (e.g. June 2026)
        const groups = {};
        items.forEach(item => {
            const key = `${getMonthName(item.paper_month)} ${item.paper_year}`;
            if (!groups[key]) groups[key] = [];
            groups[key].push(item);
        });
        
        Object.entries(groups).forEach(([monthTitle, paperItems]) => {
            const groupDiv = document.createElement('div');
            groupDiv.className = 'space-y-2 border-r border-neutral-900 last:border-r-0 pr-4';
            
            const monthHeader = document.createElement('div');
            monthHeader.className = 'flex items-center justify-between border-b border-neutral-900 pb-1.5 mb-2';
            monthHeader.innerHTML = `
                <span class="text-xs font-bold text-white font-outfit">${monthTitle}</span>
                <div class="flex gap-2 text-[9px] text-neutral-400">
                    <button type="button" class="btn-select-month font-semibold hover:text-white">All</button>
                    <span>|</span>
                    <button type="button" class="btn-clear-month font-semibold hover:text-white">Clear</button>
                </div>
            `;
            
            groupDiv.appendChild(monthHeader);
            
            // Checkboxes list
            paperItems.forEach(item => {
                const label = document.createElement('label');
                label.className = 'flex items-center gap-2 text-xs py-0.5 text-neutral-400 hover:text-neutral-200 cursor-pointer';
                label.innerHTML = `
                    <input type="checkbox" class="report-paper-check w-4 h-4 text-brand-500 bg-neutral-950 border-neutral-800 rounded focus:ring-brand-500" data-id="${item.id}" data-num="${item.paper_number}">
                    <span class="font-medium">${item.display_name}</span>
                `;
                groupDiv.appendChild(label);
            });
            
            // Wire Select Month / Clear Month click events
            monthHeader.querySelector('.btn-select-month').onclick = () => {
                groupDiv.querySelectorAll('.report-paper-check').forEach(chk => chk.checked = true);
            };
            monthHeader.querySelector('.btn-clear-month').onclick = () => {
                groupDiv.querySelectorAll('.report-paper-check').forEach(chk => chk.checked = false);
            };

            container.appendChild(groupDiv);
        });
    } catch (e) {
        console.error(e);
    }
}

// Master buttons for selecting / clearing all custom report checkboxes
document.getElementById('btnSelectAllPapers').addEventListener('click', () => {
    document.querySelectorAll('.report-paper-check').forEach(chk => chk.checked = true);
});
document.getElementById('btnClearAllPapers').addEventListener('click', () => {
    document.querySelectorAll('.report-paper-check').forEach(chk => chk.checked = false);
});


// Cascade select load paper checkboxes for Missing report
document.getElementById('missingReportCategory').addEventListener('change', async (e) => {
    const container = document.getElementById('missingReportPaperCheckboxes');
    container.innerHTML = '<p class="text-xs text-neutral-500 italic col-span-full">Loading papers...</p>';
    
    try {
        const { data: items } = await supabase
            .from('paper_items')
            .select('*')
            .eq('category_id', e.target.value)
            .neq('status', 'inactive')
            .order('paper_number', { ascending: true });
            
        container.innerHTML = '';
        if (!items || items.length === 0) {
            container.innerHTML = '<p class="text-xs text-neutral-600 italic col-span-full text-center">No papers found.</p>';
            return;
        }
        
        items.forEach(item => {
            const label = document.createElement('label');
            label.className = 'flex items-center gap-2 text-xs text-neutral-400 hover:text-neutral-200 cursor-pointer';
            label.innerHTML = `
                <input type="checkbox" class="missing-paper-check w-4 h-4 text-brand-500 bg-neutral-950 border-neutral-800 rounded focus:ring-brand-500" data-id="${item.id}">
                <span>${item.display_name}</span>
            `;
            container.appendChild(label);
        });
    } catch (err) {
        console.error(err);
    }
});


// Cascade select load paper items for Paper-wise report
document.getElementById('paperWiseCategory').addEventListener('change', async (e) => {
    const select = document.getElementById('paperWiseItem');
    select.innerHTML = '<option value="" disabled selected>Loading...</option>';
    
    try {
        const { data: items } = await supabase
            .from('paper_items')
            .select('*')
            .eq('category_id', e.target.value)
            .neq('status', 'inactive')
            .order('paper_number', { ascending: true });
            
        select.innerHTML = '<option value="" disabled selected>Select paper...</option>';
        if (items) {
            items.forEach(item => {
                select.innerHTML += `<option value="${item.id}">${item.display_name}</option>`;
            });
        }
    } catch (err) {
        console.error(err);
    }
});


// ==========================================
// TAB PANEL 1: SUBMIT MATRIX REPORT
// ==========================================
let currentReportHeaders = [];
let currentReportRows = [];
let currentReportMetadata = {};

document.getElementById('customReportForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    document.getElementById('reportOutputCard').classList.add('hidden');
    
    const alYearId = document.getElementById('reportAlYear').value;
    const categoryId = document.getElementById('reportCategory').value;
    const reportType = document.getElementById('reportType').value;
    const includeVoided = document.getElementById('reportIncludeVoided').checked;
    
    // Checked Paper checkboxes
    const checkedBoxes = Array.from(document.querySelectorAll('.report-paper-check:checked'));
    if (checkedBoxes.length === 0) {
        alert("Please select at least one paper number column to generate the report.");
        return;
    }
    
    const selectedItemIds = checkedBoxes.map(b => b.getAttribute('data-id'));
    const selectedNums = checkedBoxes.map(b => parseInt(b.getAttribute('data-num'), 10));
    
    // Sort paper numbers ascending
    const selectedPapersSorted = checkedBoxes
        .map(b => ({ id: b.getAttribute('data-id'), num: parseInt(b.getAttribute('data-num'), 10), name: b.parentElement.textContent.trim() }))
        .sort((a, b) => a.num - b.num);

    // Large columns warning show/hide
    const warning = document.getElementById('largeColumnsWarning');
    if (selectedPapersSorted.length > 10) {
        warning.classList.remove('hidden');
    } else {
        warning.classList.add('hidden');
    }

    try {
        // 1. Fetch Students
        const { data: students, error: stuError } = await supabase
            .from('students')
            .select('id, class_id, name, email, phone')
            .eq('al_year_id', alYearId)
            .neq('account_status', 'deleted')
            .order('class_id', { ascending: true });
            
        if (stuError) throw stuError;
        
        // 2. Fetch Attendance Records for selected papers and students
        let query = supabase
            .from('paper_attendance_records')
            .select('student_id, paper_item_id, status, marked_date')
            .in('paper_item_id', selectedItemIds);
            
        if (!includeVoided) {
            query = query.eq('record_status', 'active');
        }
        
        const { data: attendance, error: attError } = await query;
        if (attError) throw attError;

        // Group attendance by student_id and paper_item_id
        const attMap = {};
        if (attendance) {
            attendance.forEach(rec => {
                const key = `${rec.student_id}_${rec.paper_item_id}`;
                attMap[key] = rec;
            });
        }

        // Build Matrix Row Structure
        const headers = ["Class ID", "Name", "Email", "Phone", ...selectedPapersSorted.map(p => p.num)];
        let rows = [];
        
        let totalPossible = students.length * selectedPapersSorted.length;
        let totalMarked = 0;
        let totalWrote = 0;
        let totalHome = 0;
        
        students.forEach(student => {
            let row = [
                student.class_id,
                student.name || '(Anonymous)',
                student.email || '',
                student.phone || ''
            ];
            
            let hasWroteCol = false;
            let hasHomeCol = false;
            let hasMissingCol = false;
            
            selectedPapersSorted.forEach(paper => {
                const rec = attMap[`${student.id}_${paper.id}`];
                if (rec) {
                    totalMarked++;
                    if (rec.status === 'wrote_in_class') {
                        totalWrote++;
                        hasWroteCol = true;
                        row.push(reportType === 'home_only' ? '-' : `✓ ${rec.marked_date} (W)`);
                    } else if (rec.status === 'took_home') {
                        totalHome++;
                        hasHomeCol = true;
                        row.push(reportType === 'wrote_only' ? '-' : `✓ ${rec.marked_date} (H)`);
                    }
                } else {
                    hasMissingCol = true;
                    row.push('-');
                }
            });
            
            // Filter row based on Report Type
            let includeRow = true;
            if (reportType === 'wrote_only' && !hasWroteCol) includeRow = false;
            if (reportType === 'home_only' && !hasHomeCol) includeRow = false;
            if (reportType === 'missing_only' && !hasMissingCol) includeRow = false;
            
            if (includeRow) {
                rows.push(row);
            }
        });

        // Store globally for exports
        currentReportHeaders = ["Class ID", "Name", "Email", "Phone", ...selectedPapersSorted.map(p => p.name)];
        // Keep raw text clean of tick marks for CSV/Excel exports
        currentReportRows = rows.map(r => {
            return r.map((cell, idx) => {
                if (idx < 4) return cell;
                if (cell.includes('(W)')) return 'W';
                if (cell.includes('(H)')) return 'H';
                return '*';
            });
        });

        // Set metadata
        const alYearName = document.getElementById('reportAlYear').options[document.getElementById('reportAlYear').selectedIndex].text;
        const categoryName = document.getElementById('reportCategory').options[document.getElementById('reportCategory').selectedIndex].text;
        
        currentReportMetadata = {
            "A/L Year": alYearName,
            "Category": categoryName,
            "Report Type": reportType.replace('_', ' ').toUpperCase(),
            "Selected Papers": selectedPapersSorted.map(p => p.num).join(","),
            "Generated At": formatDate(new Date()) + ' ' + new Date().toLocaleTimeString(),
            "Generated By": currentAdmin.name
        };

        // Render Summary Cards
        const totalStudents = students.length;
        const missingCount = totalPossible - totalMarked;
        
        const summaryGrid = document.getElementById('reportSummaryCards');
        summaryGrid.innerHTML = `
            ${renderMiniSummaryCard("Total Students", totalStudents, "students in batch")}
            ${renderMiniSummaryCard("Papers Checked", selectedPapersSorted.length, "columns")}
            ${renderMiniSummaryCard("Possible Records", totalPossible, "student x papers")}
            ${renderMiniSummaryCard("Wrote in Class", totalWrote, "active marks")}
            ${renderMiniSummaryCard("Took Home", totalHome, "active marks")}
            ${renderMiniSummaryCard("Missing Papers", missingCount, "not marked yet")}
        `;

        // Render Matrix Table UI
        const mainTable = document.getElementById('reportMainTable');
        
        // Header
        let ths = `
            <th class="sticky left-0 bg-neutral-900 px-4 py-3 border-r border-neutral-800 text-white font-bold font-outfit" style="z-index: 10;">Class ID</th>
            <th class="sticky left-[90px] bg-neutral-900 px-4 py-3 border-r border-neutral-800 text-white font-bold font-outfit" style="z-index: 10;">Name</th>
            <th class="px-4 py-3 text-neutral-300 font-semibold border-b border-neutral-800">Email</th>
            <th class="px-4 py-3 text-neutral-300 font-semibold border-b border-neutral-800">Phone</th>
        `;
        selectedPapersSorted.forEach(p => {
            ths += `<th class="px-4 py-3 text-center text-neutral-300 font-mono border-b border-neutral-800">${p.num}</th>`;
        });
        
        let tbody = '';
        rows.forEach(row => {
            let cells = `
                <td class="sticky left-0 bg-neutral-950 font-bold font-mono px-4 py-2 border-r border-neutral-800 text-white">${row[0]}</td>
                <td class="sticky left-[90px] bg-neutral-950 font-semibold px-4 py-2 border-r border-neutral-800 text-neutral-300 truncate max-w-[150px]">${row[1]}</td>
                <td class="px-4 py-2 text-neutral-400 font-mono">${row[2]}</td>
                <td class="px-4 py-2 text-neutral-400 font-mono">${row[3]}</td>
            `;
            
            row.slice(4).forEach(cell => {
                let cellClass = "text-center font-mono text-[10px] ";
                if (cell.includes('(W)')) cellClass += "text-emerald-500 font-bold bg-emerald-950/10";
                else if (cell.includes('(H)')) cellClass += "text-amber-500 font-bold bg-amber-950/10";
                else cellClass += "text-neutral-600";
                
                cells += `<td class="px-4 py-2 border border-neutral-900 ${cellClass}">${cell}</td>`;
            });
            tbody += `<tr class="hover:bg-neutral-950 border-b border-neutral-900">${cells}</tr>`;
        });
        
        mainTable.innerHTML = `
            <thead>
                <tr class="bg-neutral-900 text-neutral-300 border-b border-neutral-800 uppercase tracking-wider">
                    ${ths}
                </tr>
            </thead>
            <tbody class="divide-y divide-neutral-900">
                ${tbody}
            </tbody>
        `;

        document.getElementById('reportOutputCard').classList.remove('hidden');
        document.getElementById('reportOutputTitle').textContent = `Custom Paper Attendance Matrix`;
        document.getElementById('reportOutputMeta').innerHTML = `A/L Year: <strong>${alYearName}</strong> | Category: <strong>${categoryName}</strong> | Columns: <strong>${selectedPapersSorted.length}</strong> | Rows: <strong>${rows.length}</strong>`;
        
        logActivity(currentAdmin.id, 'report_generated', 'reports', categoryId, `Generated matrix report for ${categoryName}`);
        
        lucide.createIcons();
    } catch (err) {
        console.error(err);
        alert("Failed to build matrix report.");
    }
});

function renderMiniSummaryCard(title, value, sub) {
    return `
        <div class="bg-neutral-950 border border-neutral-800/80 p-3 rounded-lg text-center">
            <div class="text-[10px] text-neutral-500 uppercase font-semibold">${title}</div>
            <div class="text-lg font-bold font-outfit text-white mt-0.5">${value}</div>
            <div class="text-[9px] text-neutral-600">${sub}</div>
        </div>
    `;
}


// ==========================================
// TAB PANEL 2: SUBMIT MISSING PAPERS REPORT
// ==========================================
document.getElementById('missingReportForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    document.getElementById('reportOutputCard').classList.add('hidden');
    
    const alYearId = document.getElementById('missingReportAlYear').value;
    const categoryId = document.getElementById('missingReportCategory').value;
    
    const checkedBoxes = Array.from(document.querySelectorAll('.missing-paper-check:checked'));
    if (checkedBoxes.length === 0) {
        alert("Please select at least one paper number check!");
        return;
    }
    
    const selectedIds = checkedBoxes.map(b => b.getAttribute('data-id'));
    const selectedPapersSorted = checkedBoxes
        .map(b => ({ id: b.getAttribute('data-id'), name: b.parentElement.textContent.trim() }))
        .sort((a, b) => a.name.localeCompare(b.name));

    try {
        // 1. Fetch Students
        const { data: students, error: stuError } = await supabase
            .from('students')
            .select('id, class_id, name, email, phone')
            .eq('al_year_id', alYearId)
            .neq('account_status', 'deleted');
            
        if (stuError) throw stuError;
        
        // 2. Fetch Attendance for selected papers
        const { data: attendance, error: attError } = await supabase
            .from('paper_attendance_records')
            .select('student_id, paper_item_id')
            .eq('record_status', 'active')
            .in('paper_item_id', selectedIds);
            
        if (attError) throw attError;
        
        // Map student marked papers
        const markedMap = {};
        if (attendance) {
            attendance.forEach(rec => {
                if (!markedMap[rec.student_id]) markedMap[rec.student_id] = new Set();
                markedMap[rec.student_id].add(rec.paper_item_id);
            });
        }

        // Filter students missing at least one
        const rows = [];
        students.forEach(s => {
            const studentMarked = markedMap[s.id] || new Set();
            const missing = [];
            
            selectedPapersSorted.forEach(p => {
                if (!studentMarked.has(p.id)) {
                    missing.push(p.name);
                }
            });
            
            if (missing.length > 0) {
                rows.push([
                    s.class_id,
                    s.name || '(Anonymous)',
                    s.phone || '--',
                    s.email || '--',
                    missing.join(", ")
                ]);
            }
        });

        // Set Globals for Export
        currentReportHeaders = ["Class ID", "Student Name", "Phone", "Email", "Missing Papers"];
        currentReportRows = rows;
        
        const alYearName = document.getElementById('missingReportAlYear').options[document.getElementById('missingReportAlYear').selectedIndex].text;
        const categoryName = document.getElementById('missingReportCategory').options[document.getElementById('missingReportCategory').selectedIndex].text;
        
        currentReportMetadata = {
            "A/L Year": alYearName,
            "Category": categoryName,
            "Report": "MISSING PAPERS LIST",
            "Generated At": formatDate(new Date()) + ' ' + new Date().toLocaleTimeString(),
            "Generated By": currentAdmin.name
        };

        // Render stats summary
        const summaryGrid = document.getElementById('reportSummaryCards');
        summaryGrid.innerHTML = `
            ${renderMiniSummaryCard("Total Students Checked", students.length, "batch")}
            ${renderMiniSummaryCard("Students Missing", rows.length, "needs follow-up")}
            ${renderMiniSummaryCard("Papers Checked", selectedPapersSorted.length, "columns")}
        `;

        // Render List Table UI
        const mainTable = document.getElementById('reportMainTable');
        mainTable.innerHTML = `
            <thead>
                <tr class="bg-neutral-900 text-neutral-300 border-b border-neutral-800 uppercase tracking-wider">
                    <th class="px-6 py-3">Class ID</th>
                    <th class="px-6 py-3">Student Name</th>
                    <th class="px-6 py-3">Phone</th>
                    <th class="px-6 py-3">Email</th>
                    <th class="px-6 py-3">Missing Papers</th>
                </tr>
            </thead>
            <tbody class="divide-y divide-neutral-900 bg-neutral-950">
                ${rows.map(r => `
                    <tr class="hover:bg-neutral-950 border-b border-neutral-900">
                        <td class="px-6 py-2.5 font-bold font-mono text-white">${r[0]}</td>
                        <td class="px-6 py-2.5 font-semibold text-neutral-300">${r[1]}</td>
                        <td class="px-6 py-2.5 font-mono text-neutral-400">${r[2]}</td>
                        <td class="px-6 py-2.5 font-mono text-neutral-400">${r[3]}</td>
                        <td class="px-6 py-2.5 text-red-400 font-medium">${r[4]}</td>
                    </tr>
                `).join("")}
            </tbody>
        `;

        document.getElementById('reportOutputCard').classList.remove('hidden');
        document.getElementById('reportOutputTitle').textContent = `Missing Papers Follow-Up Report`;
        document.getElementById('reportOutputMeta').innerHTML = `A/L Year: <strong>${alYearName}</strong> | Category: <strong>${categoryName}</strong> | Missing Count: <strong class="text-red-400">${rows.length}</strong>`;
        
        logActivity(currentAdmin.id, 'report_generated', 'reports', categoryId, `Generated missing paper report for ${categoryName}`);
    } catch (err) {
        console.error(err);
        alert("Failed to build missing report.");
    }
});


// ==========================================
// TAB PANEL 3: SUBMIT PAPER-WISE REPORT
// ==========================================
document.getElementById('paperWiseReportForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    document.getElementById('reportOutputCard').classList.add('hidden');
    
    const alYearId = document.getElementById('paperWiseAlYear').value;
    const categoryId = document.getElementById('paperWiseCategory').value;
    const paperItemId = document.getElementById('paperWiseItem').value;
    
    const paperName = document.getElementById('paperWiseItem').options[document.getElementById('paperWiseItem').selectedIndex].text;

    try {
        // 1. Fetch Students
        const { data: students, error: stuError } = await supabase
            .from('students')
            .select('id, class_id, name, email, phone')
            .eq('al_year_id', alYearId)
            .neq('account_status', 'deleted');
            
        if (stuError) throw stuError;
        
        // 2. Fetch Attendance for selected paper item
        const { data: attendance, error: attError } = await supabase
            .from('paper_attendance_records')
            .select('*, admins!marked_by_admin_id(name)')
            .eq('paper_item_id', paperItemId)
            .eq('record_status', 'active');
            
        if (attError) throw attError;
        
        const attMap = {};
        if (attendance) {
            attendance.forEach(rec => {
                attMap[rec.student_id] = rec;
            });
        }

        // Build list rows
        const rows = [];
        let totalWrote = 0;
        let totalHome = 0;
        let totalMissing = 0;
        
        students.forEach(s => {
            const rec = attMap[s.id];
            if (rec) {
                if (rec.status === 'wrote_in_class') totalWrote++;
                else totalHome++;
                
                rows.push([
                    s.class_id,
                    s.name || '(Anonymous)',
                    s.phone || '--',
                    rec.status === 'wrote_in_class' ? 'Wrote in Class (W)' : 'Took Home (H)',
                    rec.marked_date + ' ' + formatTime12Hour(rec.marked_time),
                    rec.admins ? rec.admins.name : 'Unknown'
                ]);
            } else {
                totalMissing++;
                rows.push([
                    s.class_id,
                    s.name || '(Anonymous)',
                    s.phone || '--',
                    'Missing (*)',
                    '--',
                    '--'
                ]);
            }
        });

        // Set globals for exports
        currentReportHeaders = ["Class ID", "Name", "Phone", "Status", "Marked At", "Marked By"];
        currentReportRows = rows;
        
        const alYearName = document.getElementById('paperWiseAlYear').options[document.getElementById('paperWiseAlYear').selectedIndex].text;
        const categoryName = document.getElementById('paperWiseCategory').options[document.getElementById('paperWiseCategory').selectedIndex].text;
        
        currentReportMetadata = {
            "A/L Year": alYearName,
            "Category": categoryName,
            "Paper Item": paperName,
            "Generated At": formatDate(new Date()) + ' ' + new Date().toLocaleTimeString(),
            "Generated By": currentAdmin.name
        };

        // Render summary
        const summaryGrid = document.getElementById('reportSummaryCards');
        summaryGrid.innerHTML = `
            ${renderMiniSummaryCard("Total Students", students.length, "batch size")}
            ${renderMiniSummaryCard("Total Marked", (totalWrote + totalHome), "marked papers")}
            ${renderMiniSummaryCard("Wrote in Class", totalWrote, "papers")}
            ${renderMiniSummaryCard("Took Home", totalHome, "papers")}
            ${renderMiniSummaryCard("Missing Papers", totalMissing, "needs papers")}
        `;

        // Render List Table UI
        const mainTable = document.getElementById('reportMainTable');
        mainTable.innerHTML = `
            <thead>
                <tr class="bg-neutral-900 text-neutral-300 border-b border-neutral-800 uppercase tracking-wider">
                    <th class="px-6 py-3">Class ID</th>
                    <th class="px-6 py-3">Student Name</th>
                    <th class="px-6 py-3">Phone</th>
                    <th class="px-6 py-3">Status</th>
                    <th class="px-6 py-3">Marked At</th>
                    <th class="px-6 py-3">Marked By</th>
                </tr>
            </thead>
            <tbody class="divide-y divide-neutral-900 bg-neutral-950">
                ${rows.map(r => {
                    let statusClass = "text-neutral-400";
                    if (r[3].includes('(W)')) statusClass = "text-emerald-400 font-bold bg-emerald-950/10 px-1.5 py-0.5 rounded";
                    else if (r[3].includes('(H)')) statusClass = "text-amber-400 font-bold bg-amber-950/10 px-1.5 py-0.5 rounded";
                    else statusClass = "text-red-400/90 font-medium italic";
                    
                    return `
                        <tr class="hover:bg-neutral-950 border-b border-neutral-900">
                            <td class="px-6 py-2.5 font-bold font-mono text-white">${r[0]}</td>
                            <td class="px-6 py-2.5 font-semibold text-neutral-300">${r[1]}</td>
                            <td class="px-6 py-2.5 font-mono text-neutral-400">${r[2]}</td>
                            <td class="px-6 py-2.5"><span class="${statusClass}">${r[3]}</span></td>
                            <td class="px-6 py-2.5 font-mono text-neutral-400">${r[4]}</td>
                            <td class="px-6 py-2.5 text-neutral-400">${r[5]}</td>
                        </tr>
                    `;
                }).join("")}
            </tbody>
        `;

        document.getElementById('reportOutputCard').classList.remove('hidden');
        document.getElementById('reportOutputTitle').textContent = `Paper-Wise Attendance Status`;
        document.getElementById('reportOutputMeta').innerHTML = `A/L Year: <strong>${alYearName}</strong> | Paper: <strong class="text-emerald-400">${paperName}</strong>`;
        
        logActivity(currentAdmin.id, 'report_generated', 'reports', paperItemId, `Generated paper-wise report for ${paperName}`);
    } catch (err) {
        console.error(err);
        alert("Failed to build paper report.");
    }
});


// ==========================================
// STUDENT-WISE REPORT EXPORT
// ==========================================
async function exportStudentWiseReport(student) {
    try {
        // Fetch student history including voided
        const { data: attendance, error } = await supabase
            .from('paper_attendance_records')
            .select('*, paper_items(display_name), paper_categories(name)')
            .eq('student_id', student.id)
            .order('marked_date', { ascending: false });
            
        if (error) throw error;
        
        // Export Student Report PDF
        const headers = ["Date", "Time", "Category", "Paper Number", "Status", "Record Status"];
        const rows = (attendance || []).map(rec => [
            formatDate(rec.marked_date),
            formatTime12Hour(rec.marked_time),
            rec.paper_categories ? rec.paper_categories.name : '',
            rec.paper_items ? rec.paper_items.display_name : `Paper ${rec.paper_item_id}`,
            rec.status === 'wrote_in_class' ? 'Wrote in Class' : 'Took Home',
            rec.record_status.toUpperCase()
        ]);
        
        const title = `Student Paper Report - Class ID: ${student.class_id}`;
        const meta = {
            "Student Name": student.name || 'Anonymous',
            "Email": student.email || '--',
            "Phone": student.phone || '--',
            "A/L Year": student.al_years ? student.al_years.name : '',
            "Generated Date": formatDate(new Date())
        };
        
        exportToPDF(title, headers, rows, `${student.class_id}_Paper_Report.pdf`, meta, false, false);
        logActivity(currentAdmin.id, 'report_exported', 'reports', student.id, `Exported student-wise paper report for Class ID ${student.class_id}`);
    } catch (e) {
        console.error(e);
        alert("Failed to export student report.");
    }
}


// ==========================================
// REPORT EXPORTS LISTENERS
// ==========================================
document.getElementById('btnExportExcel').addEventListener('click', () => {
    if (currentReportHeaders.length === 0) return;
    const cat = currentReportMetadata["Category"] || "Report";
    const filename = `${cat.replace(/\s+/g, '_')}_Report_${formatDate(new Date())}.xlsx`;
    exportToExcel("Report", currentReportHeaders, currentReportRows, filename, currentReportMetadata);
    
    logActivity(currentAdmin.id, 'report_exported', 'reports', null, `Exported custom report: ${filename} as Excel`);
});

document.getElementById('btnExportCSV').addEventListener('click', () => {
    if (currentReportHeaders.length === 0) return;
    const cat = currentReportMetadata["Category"] || "Report";
    const filename = `${cat.replace(/\s+/g, '_')}_Report_${formatDate(new Date())}.csv`;
    exportToCSV(currentReportHeaders, currentReportRows, filename);
    
    logActivity(currentAdmin.id, 'report_exported', 'reports', null, `Exported custom report: ${filename} as CSV`);
});

document.getElementById('btnPrintReport').addEventListener('click', () => {
    if (currentReportHeaders.length === 0) return;
    printData(document.getElementById('reportOutputTitle').textContent, currentReportHeaders, currentReportRows, currentReportMetadata);
    
    logActivity(currentAdmin.id, 'report_printed', 'reports', null, `Printed custom report`);
});

document.getElementById('btnExportPDF').addEventListener('click', () => {
    if (currentReportHeaders.length === 0) return;
    
    const cat = currentReportMetadata["Category"] || "Report";
    const filename = `${cat.replace(/\s+/g, '_')}_Report_${formatDate(new Date())}.pdf`;
    
    const paperSize = document.getElementById('exportPdfSize').value; // a4_portrait, a4_landscape, a3_landscape
    const density = document.getElementById('exportPdfDensity').value; // normal, compact
    
    const isLandscape = paperSize.includes('landscape');
    const isCompact = density === 'compact';
    
    exportToPDF(
        document.getElementById('reportOutputTitle').textContent,
        currentReportHeaders,
        currentReportRows,
        filename,
        currentReportMetadata,
        isLandscape,
        isCompact
    );
    
    logActivity(currentAdmin.id, 'report_exported', 'reports', null, `Exported custom report: ${filename} as PDF`);
});


// ==========================================
// VIEW CONTROLLER 11: ACTIVITY LOGS
// ==========================================
async function initActivityLogs() {
    const tableBody = document.getElementById('activityLogsTableBody');
    tableBody.innerHTML = '<tr><td colspan="6" class="px-6 py-4 text-center text-neutral-500">Loading audit logs...</td></tr>';
    
    try {
        const { data, error } = await supabase
            .from('activity_logs')
            .select('*, admins(name)')
            .order('created_at', { ascending: false })
            .limit(100); // capped for performance
            
        if (error) throw error;
        
        tableBody.innerHTML = '';
        if (data.length === 0) {
            tableBody.innerHTML = '<tr><td colspan="6" class="px-6 py-8 text-center text-neutral-500">No activity logs recorded in database.</td></tr>';
            return;
        }
        
        data.forEach(log => {
            const tr = document.createElement('tr');
            tr.className = 'hover:bg-neutral-950 transition border-b border-neutral-950';
            
            tr.innerHTML = `
                <td class="px-6 py-2.5 font-mono text-neutral-400">${formatDateTime(log.created_at)}</td>
                <td class="px-6 py-2.5 font-semibold text-neutral-300">${log.admins ? log.admins.name : 'System'}</td>
                <td class="px-6 py-2.5 font-mono text-[11px] text-emerald-400 font-bold">${log.action_type}</td>
                <td class="px-6 py-2.5 font-mono text-neutral-500">${log.module}</td>
                <td class="px-6 py-2.5 font-mono text-neutral-500">${log.target_id || '--'}</td>
                <td class="px-6 py-2.5 text-neutral-300 max-w-[250px] truncate" title="${log.description}">${log.description}</td>
            `;
            tableBody.appendChild(tr);
        });
    } catch (e) {
        console.error(e);
    }
}


// ==========================================
// VIEW CONTROLLER 12: ADMIN USERS (SUPER ADMIN)
// ==========================================
async function initAdminUsers() {
    const tableBody = document.getElementById('adminUsersTableBody');
    tableBody.innerHTML = '<tr><td colspan="5" class="px-6 py-4 text-center text-neutral-500">Loading admin accounts...</td></tr>';
    
    try {
        const { data, error } = await supabase
            .from('admins')
            .select('*')
            .order('name', { ascending: true });
            
        if (error) throw error;
        
        tableBody.innerHTML = '';
        data.forEach(u => {
            const tr = document.createElement('tr');
            tr.className = 'hover:bg-neutral-950 transition border-b border-neutral-950';
            
            const roleBadge = u.role === 'super_admin'
                ? '<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-purple-950 text-purple-400 border border-purple-800">Super Admin</span>'
                : '<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-neutral-800 text-neutral-300 border border-neutral-700">Admin</span>';
                
            const statusBadge = u.status === 'active'
                ? '<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-950 text-emerald-400 border border-emerald-800">Active</span>'
                : '<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-red-950 text-red-400 border border-red-800">Disabled</span>';
                
            tr.innerHTML = `
                <td class="px-6 py-3 font-bold text-white">${u.name}</td>
                <td class="px-6 py-3 font-mono text-neutral-300">${u.email}</td>
                <td class="px-6 py-3">${roleBadge}</td>
                <td class="px-6 py-3">${statusBadge}</td>
                <td class="px-6 py-3 text-right">
                    <button class="btn-edit-admin px-2.5 py-1 text-[10px] font-semibold bg-neutral-800 hover:bg-neutral-700 text-neutral-300 rounded border border-neutral-700 transition" data-id="${u.id}">Edit</button>
                </td>
            `;
            tableBody.appendChild(tr);
        });
        
        document.querySelectorAll('.btn-edit-admin').forEach(btn => {
            btn.addEventListener('click', () => {
                const uid = btn.getAttribute('data-id');
                const selected = data.find(user => user.id === uid);
                if (selected) showAdminUserForm(selected);
            });
        });
    } catch (e) {
        console.error(e);
    }
}

const adminUserFormContainer = document.getElementById('adminUserFormContainer');
const adminUserForm = document.getElementById('adminUserForm');
const btnCreateAdmin = document.getElementById('btnCreateAdmin');
const btnCancelAdminUserForm = document.getElementById('btnCancelAdminUserForm');

function showAdminUserForm(selected = null) {
    adminUserFormContainer.classList.remove('hidden');
    
    if (selected) {
        document.getElementById('adminUserFormTitle').textContent = "Edit Admin User Details";
        document.getElementById('adminUserIdInput').value = selected.id;
        document.getElementById('adminUserName').value = selected.name;
        document.getElementById('adminUserEmail').value = selected.email;
        document.getElementById('adminUserPasswordLabel').textContent = "New Password (Leave blank to keep current)";
        document.getElementById('adminUserPassword').required = false;
        document.getElementById('adminUserPassword').value = '';
        document.getElementById('adminUserRole').value = selected.role;
        document.getElementById('adminUserStatus').value = selected.status;
    } else {
        document.getElementById('adminUserFormTitle').textContent = "Add Admin User Account";
        adminUserForm.reset();
        document.getElementById('adminUserIdInput').value = '';
        document.getElementById('adminUserPasswordLabel').textContent = "Password *";
        document.getElementById('adminUserPassword').required = true;
    }
}

btnCreateAdmin.addEventListener('click', () => showAdminUserForm(null));
btnCancelAdminUserForm.addEventListener('click', () => adminUserFormContainer.classList.add('hidden'));

adminUserForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('adminUserIdInput').value;
    const name = document.getElementById('adminUserName').value.trim();
    const email = document.getElementById('adminUserEmail').value.trim();
    const password = document.getElementById('adminUserPassword').value;
    const role = document.getElementById('adminUserRole').value;
    const status = document.getElementById('adminUserStatus').value;
    
    try {
        if (id) {
            // Edit Admin
            const updateObj = { name, email, role, status, updated_at: new Date() };
            if (password) {
                updateObj.password_hash = hashPassword(password);
                updateObj.force_password_change = true; // Force user to change password on next login
            }
            
            const { error } = await supabase
                .from('admins')
                .update(updateObj)
                .eq('id', id);
                
            if (error) throw error;
            logActivity(currentAdmin.id, 'admin_account_edited', 'system', id, `Edited details for admin: ${name} (${role})`);
        } else {
            // Create Admin
            const password_hash = hashPassword(password);
            
            const { data, error } = await supabase
                .from('admins')
                .insert([{ name, email, password_hash, role, status }])
                .select()
                .single();
                
            if (error) throw error;
            logActivity(currentAdmin.id, 'admin_account_created', 'system', data.id, `Created admin account: ${name} (${role})`);
        }
        
        adminUserFormContainer.classList.add('hidden');
        initAdminUsers();
    } catch (err) {
        console.error(err);
        alert("Failed to save admin user. Email might be in use.");
    }
});


// ==========================================
// VIEW CONTROLLER 13: SYSTEM SETTINGS
// ==========================================
async function initSettings() {
    try {
        const { data, error } = await supabase.from('system_settings').select('*');
        if (error) throw error;
        
        const className = data.find(s => s.key === 'class_name');
        const allowSelf = data.find(s => s.key === 'allow_student_self_registration');
        
        if (className) document.getElementById('settingClassName').value = className.value;
        if (allowSelf) document.getElementById('settingAllowSelfReg').value = allowSelf.value;

        // Generate Student Portal Link and QR
        const portalUrl = new URL('index.html', window.location.href).href;
        document.getElementById('studentPortalLink').value = portalUrl;

        new QRious({
            element: document.getElementById('studentPortalQR'),
            value: portalUrl,
            size: 128,
            background: 'white',
            foreground: 'black',
            level: 'H'
        });

    } catch (e) {
        console.error(e);
    }
}

document.getElementById('settingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const className = document.getElementById('settingClassName').value.trim();
    const allowSelf = document.getElementById('settingAllowSelfReg').value;
    
    try {
        // Upsert both
        const { error: err1 } = await supabase
            .from('system_settings')
            .upsert({ key: 'class_name', value: className, updated_at: new Date() });
            
        const { error: err2 } = await supabase
            .from('system_settings')
            .upsert({ key: 'allow_student_self_registration', value: allowSelf, updated_at: new Date() });
            
        if (err1 || err2) throw (err1 || err2);
        
        logActivity(currentAdmin.id, 'settings_updated', 'system', null, `Updated system configurations`);
        
        alert("System settings saved successfully.");
        initSettings();
        await loadAdminPasskeys(); // Refresh passkey list
    } catch (err) {
        console.error(err);
        alert("Failed to save settings.");
    }
});

function copyStudentPortalLink() {
    const linkInput = document.getElementById('studentPortalLink');
    navigator.clipboard.writeText(linkInput.value).then(() => {
        alert('Student Portal link copied to clipboard!');
    }).catch(err => {
        alert('Failed to copy link.');
        console.error('Copy failed - admin.js:4056', err);
    });
}

function downloadStudentPortalQR() {
    const canvas = document.getElementById('studentPortalQR');
    const link = document.createElement('a');
    link.download = 'student-portal-qr.png';
    link.href = canvas.toDataURL('image/png');
    link.click();
}

// Passkey (WebAuthn) Logic
async function loadAdminPasskeys() {
    const listContainer = document.getElementById('passkeyList');
    listContainer.innerHTML = '<p class="text-xs text-neutral-500 italic text-center py-2">Loading registered keys...</p>';

    try {
        const { data, error } = await supabase
            .from('admin_passkeys')
            .select('*')
            .eq('admin_id', currentAdmin.id)
            .order('created_at', { ascending: false });

        if (error) throw error;

        if (!data || data.length === 0) {
            listContainer.innerHTML = '<p class="text-xs text-neutral-500 italic text-center py-2">No passkeys registered.</p>';
            return;
        }

        listContainer.innerHTML = '';
        data.forEach(key => {
            const div = document.createElement('div');
            div.className = 'flex items-center justify-between p-2.5 bg-neutral-950 border border-neutral-800 rounded-lg';
            div.innerHTML = `
                <div class="flex items-center gap-3">
                    <i data-lucide="key-round" class="w-4 h-4 text-blue-400"></i>
                    <div>
                        <span class="text-xs font-semibold text-white">${key.name || 'Unnamed Key'}</span>
                        <span class="block text-[10px] text-neutral-500">Added on ${formatDate(key.created_at)}</span>
                    </div>
                </div>
                <button class="btn-delete-passkey p-1.5 text-neutral-500 hover:text-red-400 rounded-lg hover:bg-neutral-800" data-id="${key.id}" title="Delete Passkey">
                    <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                </button>
            `;
            listContainer.appendChild(div);
        });

        lucide.createIcons();

        // Add event listeners for delete buttons
        document.querySelectorAll('.btn-delete-passkey').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                const keyId = e.currentTarget.getAttribute('data-id');
                if (confirm('Are you sure you want to delete this passkey?')) {
                    await supabase.from('admin_passkeys').delete().eq('id', keyId);
                    await loadAdminPasskeys();
                }
            });
        });

    } catch (err) {
        console.error('Failed to load passkeys: - admin.js:4120', err);
        listContainer.innerHTML = '<p class="text-xs text-red-500 italic text-center py-2">Error loading keys.</p>';
    }
}

async function handlePasskeyRegistration() {
    // This part would normally be fetched from a server endpoint
    const options = {
        challenge: window.crypto.getRandomValues(new Uint8Array(32)),
        rp: { name: 'PaperTrack Admin', id: window.location.hostname },
        user: { id: currentAdmin.id, name: currentAdmin.email, displayName: currentAdmin.name },
        pubKeyCredParams: [{ alg: -7, type: 'public-key' }, { alg: -257, type: 'public-key' }],
        authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required' },
        timeout: 60000,
        attestation: 'direct'
    };

    try {
        const attestation = await window.simpleWebAuthnBrowser.startRegistration(options);
        
        // In a real app, you'd send `attestation` to the server for verification.
        // Here, we'll skip server verification and save directly for demonstration.
        const keyName = prompt('Enter a name for this security key (e.g., "My Laptop Fingerprint"):', 'My Device');
        if (keyName === null) return; // User cancelled

        const { error } = await supabase.from('admin_passkeys').insert({
            admin_id: currentAdmin.id,
            credential_id: attestation.id,
            public_key: attestation.response.publicKey, // This is not how it's stored in production
            counter: attestation.response.counter,
            transports: attestation.response.transports,
            name: keyName
        });

        if (error) throw error;

        alert('Passkey registered successfully!');
        await loadAdminPasskeys();
    } catch (error) {
        console.error('Passkey registration failed: - admin.js:4159', error);
        alert(`Could not create passkey: ${error.message}`);
    }
}

async function handlePasskeyAuthentication() {
    const email = document.getElementById('loginEmail').value.trim();
    const errAlert = document.getElementById('loginError');
    const errText = document.getElementById('loginErrorText');
    errAlert.classList.add('hidden');

    function showLoginError(msg) {
        errText.textContent = msg;
        errAlert.classList.remove('hidden');
    }

    if (!email) {
        showLoginError("Please enter your email address to use a passkey.");
        return;
    }

    try {
        // 1. Get user from email to find their registered passkeys
        const { data: admin, error: adminError } = await supabase
            .from('admins')
            .select('*')
            .eq('email', email)
            .maybeSingle();

        if (adminError || !admin) {
            showLoginError("Account not found for this email.");
            return;
        }
        
        if (admin.status === 'disabled') {
            showLoginError("This admin account is disabled.");
            return;
        }

        // 2. Get passkeys for this user
        const { data: userPasskeys, error: passkeyError } = await supabase
            .from('admin_passkeys')
            .select('*')
            .eq('admin_id', admin.id);

        if (passkeyError || !userPasskeys || userPasskeys.length === 0) {
            showLoginError("No passkeys found for this account. Please use your password.");
            return;
        }

        // 3. Prepare options for authentication
        const options = {
            challenge: window.crypto.getRandomValues(new Uint8Array(32)),
            allowCredentials: userPasskeys.map(key => ({
                id: key.credential_id,
                type: 'public-key',
                transports: key.transports,
            })),
            userVerification: 'required',
            timeout: 60000,
        };

        // 4. Start authentication
        const assertion = await window.simpleWebAuthnBrowser.startAuthentication(options);

        // 5. "Verification" (client-side for demo) & Login
        // In a real app, `assertion` would be sent to a server for verification.
        // Here we just trust it and log the user in.
        localStorage.setItem('admin_session', JSON.stringify({ id: admin.id, name: admin.name, role: admin.role }));
        currentAdmin = admin;
        showAdminPortal();
        window.location.hash = '#/dashboard';
        logActivity(admin.id, 'admin_login_passkey', 'auth', admin.id, `Admin ${admin.name} logged in successfully with a passkey.`);

    } catch (error) {
        console.error('Passkey authentication failed: - admin.js:4234', error);
        showLoginError(`Passkey sign-in failed: ${error.message}`);
    }
}

// ==========================================
// VIEW CONTROLLER 14: BACKUP & RESTORE
// ==========================================
function initBackup() {
    document.getElementById('restoreFileInput').value = '';
}

// Export database tables
document.getElementById('btnExportBackup').addEventListener('click', async () => {
    const tables = [
        'admins', 'al_years', 'students', 'paper_categories', 'paper_items', 
        'paper_sessions', 'paper_attendance_records', 'profile_update_requests', 
        'attendance_correction_logs', 'activity_logs', 'report_templates', 'system_settings'
    ];
    
    const backupData = {};
    
    try {
        for (const tbl of tables) {
            const { data, error } = await supabase.from(tbl).select('*');
            if (error) throw error;
            backupData[tbl] = data || [];
        }
        
        const jsonContent = JSON.stringify(backupData, null, 2);
        const blob = new Blob([jsonContent], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        const dateStr = formatDate(new Date());
        
        link.setAttribute("href", url);
        link.setAttribute("download", `PaperTrack_Full_Backup_${dateStr}.json`);
        link.style.visibility = 'hidden';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        
        logActivity(currentAdmin.id, 'backup_exported', 'system', null, `Exported full database backup file.`);
        alert("Database backup JSON successfully compiled and downloaded.");
    } catch (e) {
        console.error(e);
        alert("Failed to compile database backup.");
    }
});

// Import database from JSON
document.getElementById('btnImportBackup').addEventListener('click', async () => {
    const fileInput = document.getElementById('restoreFileInput');
    const file = fileInput.files[0];
    if (!file) {
        alert("Please select a JSON backup file first.");
        return;
    }
    
    const confirmRestore = confirm("CAUTION: Restoring a backup will insert or overwrite rows in the database tables. Are you sure you want to proceed?");
    if (!confirmRestore) return;
    
    const reader = new FileReader();
    reader.onload = async function(e) {
        try {
            const data = JSON.parse(e.target.result);
            
            // Validate backup keys structure
            const requiredTables = ['admins', 'al_years', 'students', 'paper_categories'];
            for (const table of requiredTables) {
                if (!data[table]) {
                    throw new Error(`Missing required table array: ${table}`);
                }
            }
            
            // Loop through tables and upsert data
            // We order them by dependencies to respect foreign key constraints
            const tablesOrder = [
                'admins',
                'al_years',
                'students',
                'paper_categories',
                'paper_items',
                'paper_sessions',
                'paper_attendance_records',
                'profile_update_requests',
                'attendance_correction_logs',
                'activity_logs',
                'report_templates',
                'system_settings'
            ];
            
            for (const tbl of tablesOrder) {
                const rows = data[tbl];
                if (rows && rows.length > 0) {
                    console.log(`Restoring ${rows.length} rows for table ${tbl}... - admin.js:4329`);
                    // Supabase upsert will insert or update based on PRIMARY KEY (usually 'id' or 'key')
                    const { error } = await supabase.from(tbl).upsert(rows);
                    if (error) {
                        console.error(`Error restoring table ${tbl}: - admin.js:4333`, error);
                        throw new Error(`Failed restoring table ${tbl}: ${error.message}`);
                    }
                }
            }
            
            logActivity(currentAdmin.id, 'backup_restored', 'system', null, `Restored database state from backup file: ${file.name}`);
            
            alert("Database restore completed successfully! All tables imported/updated.");
            fileInput.value = '';
            
            // Refresh current view
            handleRoute();
        } catch (err) {
            console.error("Restore failed: - admin.js:4347", err);
            alert(`Restore failed: ${err.message || 'Invalid JSON format'}`);
        }
    };
    reader.readAsText(file);
});
