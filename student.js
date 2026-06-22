import { supabase } from './config.js';
import { formatDate, formatDateTime, formatTime12Hour } from './utils.js';

// DOM Elements
const verifySection = document.getElementById('verifySection');
const dashboardSection = document.getElementById('dashboardSection');
const studentInfo = document.getElementById('studentInfo');
const logoutBtn = document.getElementById('logoutBtn');
const verifyForm = document.getElementById('verifyForm');
const verifyError = document.getElementById('verifyError');
const verifyErrorText = document.getElementById('verifyErrorText');
const classIdInput = document.getElementById('classIdInput');
const alYearSelect = document.getElementById('alYearSelect');

// Dashboard Elements
const activeStudentName = document.getElementById('activeStudentName');
const activeClassId = document.getElementById('activeClassId');
const dashboardStudentName = document.getElementById('dashboardStudentName');
const profileStatusBadge = document.getElementById('profileStatusBadge');
const dashboardClassId = document.getElementById('dashboardClassId');
const dashboardAlYear = document.getElementById('dashboardAlYear');
const countWrote = document.getElementById('countWrote');
const countHome = document.getElementById('countHome');
const statusNotificationArea = document.getElementById('statusNotificationArea');
const paperHistoryBody = document.getElementById('paperHistoryBody');
const paperSearchInput = document.getElementById('paperSearchInput');

// Profile Form Elements
const profileFormCard = document.getElementById('profileFormCard');
const profileLockedCard = document.getElementById('profileLockedCard');
const profileForm = document.getElementById('profileForm');
const profileFormError = document.getElementById('profileFormError');
const profileName = document.getElementById('profileName');
const profileEmail = document.getElementById('profileEmail');
const profilePhone = document.getElementById('profilePhone');
const profileNic = document.getElementById('profileNic');
const profileBirthday = document.getElementById('profileBirthday');
const profilePhoto = document.getElementById('profilePhoto');
const photoPreview = document.getElementById('photoPreview');

let currentStudent = null;
let allPapers = []; // Cached list of student's papers for filtering

// On Document Load
document.addEventListener('DOMContentLoaded', async () => {
    // Initialise Lucide Icons
    lucide.createIcons();
    
    // Load active A/L years
    await loadAlYears();
    
    // Check session
    checkSession();
});

// Load Active A/L Years
async function loadAlYears() {
    try {
        const { data, error } = await supabase
            .from('al_years')
            .select('*')
            .eq('status', 'active')
            .order('exam_year', { ascending: true });
            
        if (error) throw error;
        
        alYearSelect.innerHTML = '<option value="" disabled selected>Select A/L Year...</option>';
        data.forEach(year => {
            const opt = document.createElement('option');
            opt.value = year.id;
            opt.textContent = year.name;
            alYearSelect.appendChild(opt);
        });
    } catch (err) {
        console.error("Error loading A/L years:", err);
        showVerifyError("Failed to load A/L Years. Please refresh the page. (A/L වර්ෂ ලබා ගැනීමට අපොහොසත් විය.)");
    }
}

// Check Student Session
function checkSession() {
    const studentId = sessionStorage.getItem('student_id');
    if (studentId) {
        loadDashboard(studentId);
    } else {
        showVerification();
    }
}

// Show Verification Screen
function showVerification() {
    currentStudent = null;
    verifySection.classList.remove('hidden');
    dashboardSection.classList.add('hidden');
    studentInfo.classList.add('hidden');
    verifyForm.reset();
}

// Verify Form Submit Handler
verifyForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    verifyError.classList.add('hidden');
    
    const classId = classIdInput.value.trim();
    const alYearId = alYearSelect.value;
    
    if (!classId || !alYearId) {
        showVerifyError("Please fill out all fields. (සියලුම තීරු පුරවන්න.)");
        return;
    }
    
    try {
        // Check if student exists (not soft deleted)
        const { data, error } = await supabase
            .from('students')
            .select('*, al_years(name)')
            .eq('class_id', classId)
            .neq('account_status', 'deleted')
            .maybeSingle();
            
        if (error) throw error;
        
        if (data) {
            // Existing Student found
            if (data.al_year_id !== alYearId) {
                // Class ID exists but for different A/L year
                showVerifyError(`Class ID ${classId} is registered under a different A/L year. (මෙම පන්ති අංකය වෙනත් වසරක් යටතේ ලියාපදිංචි වී ඇත.)`);
                return;
            }
            
            if (data.account_status === 'disabled') {
                showVerifyError("Your account is disabled. Contact instructor. (ඔබගේ ගිණුම අක්‍රීය කර ඇත. instructor අමතන්න.)");
                return;
            }
            
            // Success log in
            saveSession(data);
            loadDashboard(data.id);
        } else {
            // Unknown Class ID: Create new Student record
            // First check if this class ID was soft-deleted
            const { data: deletedData, error: delErr } = await supabase
                .from('students')
                .select('*')
                .eq('class_id', classId)
                .eq('account_status', 'deleted')
                .maybeSingle();
                
            if (delErr) throw delErr;
            if (deletedData) {
                showVerifyError("This Class ID belongs to a deleted student account. Please contact admin. (මෙම අංකය මකාදමන ලද ගිණුමකට අයත් වේ. instructor අමතන්න.)");
                return;
            }

            // Create new record
            const { data: newStudent, error: createError } = await supabase
                .from('students')
                .insert([{
                    class_id: classId,
                    al_year_id: alYearId,
                    profile_status: 'incomplete',
                    account_status: 'active',
                    edit_access: true,
                    created_source: 'student_portal'
                }])
                .select('*, al_years(name)')
                .single();
                
            if (createError) throw createError;
            
            saveSession(newStudent);
            loadDashboard(newStudent.id);
        }
    } catch (err) {
        console.error("Verification error:", err);
        showVerifyError("An error occurred. Please try again. (දෝෂයක් සිදු විය. නැවත උත්සාහ කරන්න.)");
    }
});

// Save Session details
function saveSession(student) {
    sessionStorage.setItem('student_id', student.id);
    sessionStorage.setItem('student_class_id', student.class_id);
    sessionStorage.setItem('student_al_year_id', student.al_year_id);
}

// Show Verification Error
function showVerifyError(msg) {
    verifyErrorText.textContent = msg;
    verifyError.classList.remove('hidden');
}

// Load Dashboard Screen
async function loadDashboard(studentId) {
    try {
        // 1. Fetch Student Details
        const { data: student, error: studentError } = await supabase
            .from('students')
            .select('*, al_years(name)')
            .eq('id', studentId)
            .neq('account_status', 'deleted')
            .maybeSingle();
            
        if (studentError) throw studentError;
        if (!student) {
            // Student deleted in the background
            logout();
            return;
        }
        
        currentStudent = student;
        
        // Show/Hide sections
        verifySection.classList.add('hidden');
        dashboardSection.classList.remove('hidden');
        studentInfo.classList.remove('hidden');
        
        // Populate Top Navbar details
        activeStudentName.textContent = student.name || 'Anonymous Student | ශිෂ්‍යයා';
        activeClassId.textContent = `Class ID: ${student.class_id}`;
        
        // Populate Student Header
        dashboardStudentName.textContent = student.name || 'Complete Your Profile | ඔබගේ විස්තර ඇතුලත් කරන්න';
        dashboardClassId.textContent = student.class_id;
        dashboardAlYear.textContent = student.al_years.name;
        
        // Profile status badge
        profileStatusBadge.textContent = student.profile_status.toUpperCase();
        profileStatusBadge.className = 'px-2.5 py-0.5 rounded-full text-xs font-semibold';
        if (student.profile_status === 'approved') {
            profileStatusBadge.classList.add('bg-emerald-950', 'text-emerald-400', 'border', 'border-emerald-800');
        } else if (student.profile_status === 'pending') {
            profileStatusBadge.classList.add('bg-amber-950', 'text-amber-400', 'border', 'border-amber-800');
        } else {
            profileStatusBadge.classList.add('bg-neutral-800', 'text-neutral-400', 'border', 'border-neutral-700');
        }
        
        // Set initials for avatar
        studentAvatar.textContent = student.name ? student.name.charAt(0).toUpperCase() : 'S';
        if (student.photo_url) {
            studentAvatar.innerHTML = `<img src="${student.photo_url}" class="w-full h-full object-cover rounded-full">`;
        } else {
            studentAvatar.innerHTML = student.name ? student.name.charAt(0).toUpperCase() : 'S';
        }
        
        // 2. Fetch Latest Profile Request Status
        const { data: request, error: reqError } = await supabase
            .from('profile_update_requests')
            .select('*')
            .eq('student_id', studentId)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();
            
        if (reqError) throw reqError;
        
        renderStatusNotifications(student, request);
        
        // 3. Render Profile Form (Disable if locked/pending)
        renderProfileForm(student, request);
        
        // 4. Fetch Paper Attendance History
        const { data: attendance, error: attError } = await supabase
            .from('paper_attendance_records')
            .select('*, paper_items(display_name), paper_categories(name)')
            .eq('student_id', studentId)
            .eq('record_status', 'active')
            .order('marked_date', { ascending: false })
            .order('marked_time', { ascending: false });
            
        if (attError) throw attError;
        
        allPapers = attendance || [];
        renderPaperHistory(allPapers);
        
        // Counts
        const wroteCount = allPapers.filter(p => p.status === 'wrote_in_class').length;
        const homeCount = allPapers.filter(p => p.status === 'took_home').length;
        countWrote.textContent = wroteCount;
        countHome.textContent = homeCount;
        
        lucide.createIcons();
    } catch (err) {
        console.error("Error loading student dashboard:", err);
        alert("Failed to load dashboard data. (දත්ත ලබා ගැනීමට අපොහොසත් විය.)");
    }
}

// Render status alerts
function renderStatusNotifications(student, request) {
    statusNotificationArea.innerHTML = '';
    statusNotificationArea.classList.add('hidden');
    
    if (student.profile_status === 'pending' || (request && request.status === 'pending')) {
        statusNotificationArea.innerHTML = `
            <div class="bg-amber-950/40 border border-amber-900/50 p-4 rounded-xl text-amber-400 text-sm flex items-start gap-3">
                <i data-lucide="clock" class="w-5 h-5 flex-shrink-0 mt-0.5"></i>
                <div>
                    <h5 class="font-semibold text-amber-300">Profile Update Pending Approval | අනුමැතිය සඳහා පොරොත්තුවෙන්</h5>
                    <p class="text-xs text-amber-400/90 mt-0.5">Your profile details have been submitted. They will be visible once approved by the instructor.</p>
                    <p class="text-[11px] text-amber-500 mt-1">ඔබගේ විස්තර යොමු කර ඇත.Instructor විසින් අනුමත කල පසු මෙහි දිස්වනු ඇත.</p>
                </div>
            </div>
        `;
        statusNotificationArea.classList.remove('hidden');
    } else if (request && request.status === 'rejected' && student.edit_access) {
        statusNotificationArea.innerHTML = `
            <div class="bg-red-950/40 border border-red-900/50 p-4 rounded-xl text-red-400 text-sm flex items-start gap-3">
                <i data-lucide="x-circle" class="w-5 h-5 flex-shrink-0 mt-0.5"></i>
                <div>
                    <h5 class="font-semibold text-red-300">Profile Update Rejected | විස්තර ප්‍රතික්ෂේප කර ඇත</h5>
                    <p class="text-xs text-red-400/90 mt-0.5"><strong>Reason:</strong> ${request.rejection_reason || 'No reason provided.'}</p>
                    <p class="text-xs text-red-400/90 mt-0.5">You can edit the form below and resubmit.</p>
                    <p class="text-[11px] text-red-500 mt-1">විස්තර ප්‍රතික්ෂේප කිරීමට හේතුව: ${request.rejection_reason || 'සඳහන් කර නැත.'} (කරුණාකර පහත පෝරමය නිවැරදි කර නැවත යොමු කරන්න.)</p>
                </div>
            </div>
        `;
        statusNotificationArea.classList.remove('hidden');
    }
}

// Render Profile Form (Disable if locked or pending)
function renderProfileForm(student, request) {
    // If student has approved profile and edit_access is false, lock edits.
    // Or if profile is pending approval, lock edits.
    const isLocked = (!student.edit_access && student.profile_status === 'approved') || student.profile_status === 'pending';
    
    if (isLocked) {
        profileFormCard.classList.add('hidden');
        profileLockedCard.classList.remove('hidden');
        
        // Show locking message based on whether it is pending or approved
        const lockText = student.profile_status === 'pending'
            ? 'Your profile update request is waiting for admin approval.'
            : 'Your profile details are verified and approved.';
        const lockSinhala = student.profile_status === 'pending'
            ? 'ඔබගේ යාවත්කාලීන කිරීම් අනුමැතිය සඳහා පොරොත්තුවෙන් පවතී.'
            : 'ඔබගේ විස්තර දැනටමත් අනුමත කර ඇත.';
            
        profileLockedCard.querySelector('h4').textContent = student.profile_status === 'pending' ? 'Submission Locked' : 'Profile Approved';
        profileLockedCard.querySelector('p').textContent = lockSinhala;
        profileLockedCard.querySelectorAll('p')[1].textContent = lockText;
    } else {
        profileFormCard.classList.remove('hidden');
        profileLockedCard.classList.add('hidden');
        
        // Pre-fill form fields from student's current values
        profileName.value = student.name || '';
        profileEmail.value = student.email || '';
        profilePhone.value = student.phone || '';
        profileNic.value = student.nic || '';
        profileBirthday.value = student.birthday || '';
        
        // Render photo preview if any
        if (student.photo_url) {
            photoPreview.innerHTML = `<img src="${student.photo_url}" class="w-full h-full object-cover">`;
        } else {
            photoPreview.innerHTML = `<i data-lucide="image" class="w-5 h-5"></i>`;
        }
    }
}

// Photo Input Preview Helper
profilePhoto.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (file) {
        if (file.size > 1024 * 1024) {
            alert("File is too large! Maximum allowed size is 1MB. (ඡායාරූපය 1MB ට වඩා කුඩා විය යුතුය.)");
            profilePhoto.value = '';
            return;
        }
        
        const reader = new FileReader();
        reader.onload = function(evt) {
            photoPreview.innerHTML = `<img src="${evt.target.result}" class="w-full h-full object-cover">`;
        };
        reader.readAsDataURL(file);
    }
});

// Profile Form Submit Handler
profileForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    profileFormError.classList.add('hidden');
    
    const name = profileName.value.trim();
    const email = profileEmail.value.trim();
    const phone = profilePhone.value.trim();
    const nic = profileNic.value.trim();
    const birthday = profileBirthday.value;
    
    // Validate
    if (!name || !email || !phone) {
        showProfileError("Full Name, Email, and Phone are required! (නම, ඊමේල් සහ දුරකථන අංකය අනිවාර්ය වේ!)");
        return;
    }
    
    // Validate Phone format (simple check for Sri Lankan number: starts with 0 or +94 and contains 9-11 digits)
    const phoneRegex = /^(?:\+94|0)?[7-9]\d{8}$/;
    if (!phoneRegex.test(phone)) {
        showProfileError("Invalid Phone Number! e.g. 0771234567 (දුරකථන අංකය වැරදියි!)");
        return;
    }

    try {
        let photoBase64 = currentStudent.photo_url || null;
        
        const file = profilePhoto.files[0];
        if (file) {
            photoBase64 = await convertFileToBase64(file);
        }
        
        // 1. Insert Profile Request record
        const { error: reqError } = await supabase
            .from('profile_update_requests')
            .insert([{
                student_id: currentStudent.id,
                name: name,
                email: email,
                phone: phone,
                photo_url: photoBase64,
                birthday: birthday || null,
                nic: nic || null,
                status: 'pending'
            }]);
            
        if (reqError) throw reqError;
        
        // 2. Set student profile status to pending
        const { error: stuError } = await supabase
            .from('students')
            .update({ profile_status: 'pending' })
            .eq('id', currentStudent.id);
            
        if (stuError) throw stuError;
        
        // Reset file field
        profilePhoto.value = '';
        
        // Reload dashboard
        await loadDashboard(currentStudent.id);
    } catch (err) {
        console.error("Profile submission error:", err);
        showProfileError("Failed to submit details. Try again. (විස්තර යොමු කිරීමට අපොහොසත් විය.)");
    }
});

// Convert file to base64
function convertFileToBase64(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onload = () => resolve(reader.result);
        reader.onerror = error => reject(error);
    });
}

// Show Profile Form Error
function showProfileError(msg) {
    profileFormError.textContent = msg;
    profileFormError.classList.remove('hidden');
}

// Render Paper History Table
function renderPaperHistory(records) {
    paperHistoryBody.innerHTML = '';
    
    if (records.length === 0) {
        paperHistoryBody.innerHTML = `
            <tr>
                <td colspan="5" class="px-4 py-8 text-center text-neutral-500">
                    No paper history records found for your account.
                    <div class="text-[10px] text-neutral-600 mt-1">ලබාගත් ප්‍රශ්න පත්‍ර පිළිබඳ තොරතුරු නොමැත.</div>
                </td>
            </tr>
        `;
        return;
    }
    
    records.forEach(rec => {
        const tr = document.createElement('tr');
        tr.className = 'hover:bg-neutral-900/40 transition duration-150';
        
        // Status Column rendering details
        let statusBadge = '';
        if (rec.status === 'wrote_in_class') {
            statusBadge = `
                <span class="inline-flex flex-col items-end text-emerald-500 font-semibold leading-tight">
                    <span class="text-xs">Wrote in Class</span>
                    <span class="text-[10px] font-normal text-emerald-600/80">පන්තියේදී ලිවීය</span>
                </span>
            `;
        } else {
            statusBadge = `
                <span class="inline-flex flex-col items-end text-amber-500 font-semibold leading-tight">
                    <span class="text-xs">Took Home</span>
                    <span class="text-[10px] font-normal text-amber-600/80">නිවසට රැගෙන ගියේය</span>
                </span>
            `;
        }
        
        tr.innerHTML = `
            <td class="px-4 py-3 text-neutral-300 font-mono">${formatDate(rec.marked_date)}</td>
            <td class="px-4 py-3 text-neutral-400 font-mono">${formatTime12Hour(rec.marked_time)}</td>
            <td class="px-4 py-3 text-neutral-300 font-medium">${rec.paper_categories ? rec.paper_categories.name : ''}</td>
            <td class="px-4 py-3 text-neutral-400">${rec.paper_items ? rec.paper_items.display_name : `Paper ${rec.paper_item_id}`}</td>
            <td class="px-4 py-3 text-right">${statusBadge}</td>
        `;
        paperHistoryBody.appendChild(tr);
    });
}

// Paper Search Filter input listener
paperSearchInput.addEventListener('input', (e) => {
    const query = e.target.value.toLowerCase().trim();
    if (!query) {
        renderPaperHistory(allPapers);
        return;
    }
    
    const filtered = allPapers.filter(rec => {
        const cat = rec.paper_categories ? rec.paper_categories.name.toLowerCase() : '';
        const item = rec.paper_items ? rec.paper_items.display_name.toLowerCase() : '';
        const date = formatDate(rec.marked_date);
        const status = rec.status === 'wrote_in_class' ? 'wrote wrote_in_class පන්තියේදී ලිවීය' : 'took home took_home නිවසට රැගෙන ගියේය';
        
        return cat.includes(query) || item.includes(query) || date.includes(query) || status.includes(query);
    });
    
    renderPaperHistory(filtered);
});

// Logout Handler
logoutBtn.addEventListener('click', () => {
    logout();
});

function logout() {
    sessionStorage.removeItem('student_id');
    sessionStorage.removeItem('student_class_id');
    sessionStorage.removeItem('student_al_year_id');
    showVerification();
}
