// Supabase Configuration
const SUPABASE_URL = "https://scyihkbokmutssiyzgkz.supabase.co";
const SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InNjeWloa2Jva211dHNzaXl6Z2t6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODIxMjYxNjcsImV4cCI6MjA5NzcwMjE2N30.vKACee558DLipINwmA58f3fATZkxV2ROWS2CId3Z0GM";

// Initialize the Supabase Client
// We assume supabase-js is loaded in the global window context via CDN.
if (!window.supabase) {
    console.error("Supabase SDK is not loaded. Make sure to include Supabase CDN in the HTML.");
}

export const supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
export { SUPABASE_URL, SUPABASE_KEY };
