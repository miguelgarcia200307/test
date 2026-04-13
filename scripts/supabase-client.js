// scripts/supabase-client.js
// Módulo ES que inicializa y exporta el cliente de Supabase

import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js/+esm";

// Configuración de tu proyecto Supabase
const SUPABASE_URL = "https://mvcumnpknotanpmgulfo.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_hdeBa-qgABFL9sOe1hZnZw_L7XthNcv";

// Validación sencilla en consola si faltan claves
if (!SUPABASE_URL) {
    console.error("[Supabase] Falta SUPABASE_URL en scripts/supabase-client.js");
}
if (!SUPABASE_ANON_KEY) {
    console.error("[Supabase] Falta SUPABASE_ANON_KEY en scripts/supabase-client.js");
}

// Cliente único de Supabase para toda la app
const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

export { supabase };

