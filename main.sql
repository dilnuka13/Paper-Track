-- PaperTrack Database Schema (Supabase PostgreSQL)
-- Execute this SQL script in your Supabase SQL Editor.

-- Enable UUID extension if not enabled
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 1. ADMINS TABLE
CREATE TABLE IF NOT EXISTS admins (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('super_admin', 'admin')),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
    force_password_change BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- 2. A/L YEARS TABLE
CREATE TABLE IF NOT EXISTS al_years (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    exam_year INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
    created_by_admin_id UUID REFERENCES admins(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- 3. STUDENTS TABLE
CREATE TABLE IF NOT EXISTS students (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    class_id TEXT NOT NULL UNIQUE,
    name TEXT,
    email TEXT,
    phone TEXT,
    photo_url TEXT,
    birthday DATE,
    nic TEXT,
    al_year_id UUID REFERENCES al_years(id) ON DELETE RESTRICT,
    profile_status TEXT NOT NULL DEFAULT 'incomplete' CHECK (profile_status IN ('incomplete', 'pending', 'approved')),
    edit_access BOOLEAN NOT NULL DEFAULT true,
    account_status TEXT NOT NULL DEFAULT 'active' CHECK (account_status IN ('active', 'disabled', 'deleted')),
    created_source TEXT NOT NULL DEFAULT 'admin' CHECK (created_source IN ('admin', 'attendance_marking', 'student_portal')),
    created_by_admin_id UUID REFERENCES admins(id) ON DELETE SET NULL,
    deleted_by_admin_id UUID REFERENCES admins(id) ON DELETE SET NULL,
    deleted_at TIMESTAMPTZ,
    delete_reason TEXT,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- 4. PAPER CATEGORIES TABLE
CREATE TABLE IF NOT EXISTS paper_categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    al_year_id UUID REFERENCES al_years(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    total_paper_count INTEGER NOT NULL,
    year INTEGER NOT NULL,
    month INTEGER NOT NULL, -- 1 to 12
    day INTEGER, -- optional day
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- 5. PAPER ITEMS TABLE
CREATE TABLE IF NOT EXISTS paper_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    al_year_id UUID REFERENCES al_years(id) ON DELETE CASCADE,
    category_id UUID REFERENCES paper_categories(id) ON DELETE CASCADE,
    paper_number INTEGER NOT NULL,
    display_name TEXT NOT NULL,
    paper_year INTEGER NOT NULL,
    paper_month INTEGER NOT NULL,
    paper_day INTEGER,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'archived')),
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now(),
    UNIQUE (category_id, paper_number)
);

-- 6. PAPER SESSIONS TABLE
CREATE TABLE IF NOT EXISTS paper_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    al_year_id UUID REFERENCES al_years(id) ON DELETE CASCADE,
    category_id UUID REFERENCES paper_categories(id) ON DELETE CASCADE,
    paper_item_id UUID REFERENCES paper_items(id) ON DELETE CASCADE,
    session_date DATE NOT NULL,
    start_time TIME,
    end_time TIME,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'closed', 'archived')),
    allow_late_marking BOOLEAN NOT NULL DEFAULT true,
    created_by_admin_id UUID REFERENCES admins(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- 7. PAPER ATTENDANCE RECORDS TABLE
CREATE TABLE IF NOT EXISTS paper_attendance_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id UUID REFERENCES students(id) ON DELETE RESTRICT,
    class_id TEXT NOT NULL,
    al_year_id UUID REFERENCES al_years(id) ON DELETE RESTRICT,
    category_id UUID REFERENCES paper_categories(id) ON DELETE RESTRICT,
    paper_item_id UUID REFERENCES paper_items(id) ON DELETE RESTRICT,
    paper_session_id UUID REFERENCES paper_sessions(id) ON DELETE SET NULL,
    status TEXT NOT NULL CHECK (status IN ('wrote_in_class', 'took_home')),
    marked_date DATE NOT NULL,
    marked_time TIME NOT NULL,
    marked_by_admin_id UUID REFERENCES admins(id) ON DELETE SET NULL,
    mark_method TEXT NOT NULL CHECK (mark_method IN ('qr', 'barcode', 'manual')),
    notes TEXT,
    record_status TEXT NOT NULL DEFAULT 'active' CHECK (record_status IN ('active', 'voided')),
    void_reason TEXT,
    voided_by_admin_id UUID REFERENCES admins(id) ON DELETE SET NULL,
    voided_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now(),
    updated_by_admin_id UUID REFERENCES admins(id) ON DELETE SET NULL
);

-- UNIQUE CONSTRAINT FOR ACTIVE ATTENDANCE RECORDS
CREATE UNIQUE INDEX IF NOT EXISTS unique_active_attendance 
ON paper_attendance_records (student_id, al_year_id, category_id, paper_item_id) 
WHERE (record_status = 'active');

-- 8. PROFILE UPDATE REQUESTS TABLE
CREATE TABLE IF NOT EXISTS profile_update_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id UUID REFERENCES students(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT NOT NULL,
    photo_url TEXT,
    birthday DATE,
    nic TEXT,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    rejection_reason TEXT,
    reviewed_by_admin_id UUID REFERENCES admins(id) ON DELETE SET NULL,
    reviewed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- 9. ATTENDANCE CORRECTION LOGS TABLE
CREATE TABLE IF NOT EXISTS attendance_correction_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    attendance_record_id UUID REFERENCES paper_attendance_records(id) ON DELETE CASCADE,
    student_id UUID REFERENCES students(id) ON DELETE CASCADE,
    old_al_year_id UUID REFERENCES al_years(id) ON DELETE SET NULL,
    new_al_year_id UUID REFERENCES al_years(id) ON DELETE SET NULL,
    old_category_id UUID REFERENCES paper_categories(id) ON DELETE SET NULL,
    new_category_id UUID REFERENCES paper_categories(id) ON DELETE SET NULL,
    old_paper_item_id UUID REFERENCES paper_items(id) ON DELETE SET NULL,
    new_paper_item_id UUID REFERENCES paper_items(id) ON DELETE SET NULL,
    old_status TEXT,
    new_status TEXT,
    old_marked_date DATE,
    new_marked_date DATE,
    old_marked_time TIME,
    new_marked_time TIME,
    reason TEXT NOT NULL,
    corrected_by_admin_id UUID REFERENCES admins(id) ON DELETE SET NULL,
    corrected_at TIMESTAMPTZ DEFAULT now()
);

-- 10. ACTIVITY LOGS TABLE
CREATE TABLE IF NOT EXISTS activity_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    admin_id UUID REFERENCES admins(id) ON DELETE SET NULL,
    action_type TEXT NOT NULL,
    module TEXT NOT NULL,
    target_id TEXT,
    description TEXT NOT NULL,
    ip_address TEXT,
    user_agent TEXT,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- 11. REPORT TEMPLATES TABLE
CREATE TABLE IF NOT EXISTS report_templates (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    al_year_id UUID REFERENCES al_years(id) ON DELETE CASCADE,
    category_id UUID REFERENCES paper_categories(id) ON DELETE CASCADE,
    selected_paper_numbers TEXT NOT NULL, -- JSON array of numbers
    report_type TEXT NOT NULL,
    created_by_admin UUID REFERENCES admins(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- 12. SYSTEM SETTINGS TABLE
CREATE TABLE IF NOT EXISTS system_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- INDEXES FOR FASTER LOOKUPS
CREATE INDEX IF NOT EXISTS idx_students_class_id ON students(class_id);
CREATE INDEX IF NOT EXISTS idx_students_al_year ON students(al_year_id);
CREATE INDEX IF NOT EXISTS idx_students_status ON students(account_status);
CREATE INDEX IF NOT EXISTS idx_attendance_student ON paper_attendance_records(student_id);
CREATE INDEX IF NOT EXISTS idx_attendance_date ON paper_attendance_records(marked_date);
CREATE INDEX IF NOT EXISTS idx_attendance_status ON paper_attendance_records(status);
CREATE INDEX IF NOT EXISTS idx_paper_items_category ON paper_items(category_id);
CREATE INDEX IF NOT EXISTS idx_paper_sessions_date ON paper_sessions(session_date);

-- 13. ADMIN PASSKEYS (WEBAUTHN)
CREATE TABLE IF NOT EXISTS admin_passkeys (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    admin_id UUID NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
    credential_id TEXT NOT NULL UNIQUE,
    public_key TEXT NOT NULL,
    counter BIGINT NOT NULL,
    transports TEXT[], -- e.g. {'internal', 'usb', 'nfc', 'ble'}
    name TEXT,
    created_at TIMESTAMPTZ DEFAULT now(),
    last_used_at TIMESTAMPTZ
);

-- 14. ADMIN TWO-FACTOR AUTH (TOTP)
CREATE TABLE IF NOT EXISTS admin_two_factor (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    admin_id UUID NOT NULL UNIQUE REFERENCES admins(id) ON DELETE CASCADE,
    secret TEXT NOT NULL, -- Should be encrypted in a real app
    recovery_codes TEXT[], -- Should be hashed
    is_enabled BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- INDEXES FOR SECURITY TABLES
CREATE INDEX IF NOT EXISTS idx_admin_passkeys_admin_id ON admin_passkeys(admin_id);
CREATE INDEX IF NOT EXISTS idx_admin_two_factor_admin_id ON admin_two_factor(admin_id);

-- SEED DATA
-- Default password: admin123 (bcrypt hash: $2a$10$wO3.tK.C34lHSw9K4TzHNe7L1c8H7pBvq7vD9B4wS.t8mZpP7gq5C)
INSERT INTO admins (name, email, password_hash, role, status)
VALUES ('Super Admin', 'admin@example.com', '$2a$10$wO3.tK.C34lHSw9K4TzHNe7L1c8H7pBvq7vD9B4wS.t8mZpP7gq5C', 'super_admin', 'active')
ON CONFLICT (email) DO NOTHING;
-- Seed system settings
INSERT INTO system_settings (key, value) VALUES 
('class_name', 'Paper Class 2026'),
('allow_student_self_registration', 'true')
ON CONFLICT (key) DO NOTHING;
