// scripts/modules/auth.js
import { supabase } from '../supabase-client.js';

/**
 * Maneja el inicio de sesión de un administrador.
 * @param {string} email - El email del administrador.
 * @param {string} password - La contraseña del administrador.
 * @returns {Promise<{user: object, error: object}>} - El usuario y/o un error.
 */
export async function signInAdmin(email, password) {
    const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password,
    });
    return { user: data?.user, error };
}

/**
 * Maneja el cierre de sesión del administrador.
 * @returns {Promise<{error: object}>} - Un posible error.
 */
export async function signOutAdmin() {
    const { error } = await supabase.auth.signOut();
    return { error };
}

/**
 * Obtiene la sesión actual del usuario.
 * Útil para verificar si el administrador ya ha iniciado sesión.
 * @returns {Promise<{session: object, error: object}>} - La sesión y/o un error.
 */
export async function getSession() {
    const { data, error } = await supabase.auth.getSession();
    return { session: data.session, error };
}

/**
 * Escucha los cambios en el estado de autenticación (login, logout).
 * @param {function} callback - La función a ejecutar cuando el estado cambia.
 */
export function onAuthStateChange(callback) {
    supabase.auth.onAuthStateChange((event, session) => {
        callback(event, session);
    });
}

/**
 * Verifica si el usuario autenticado es un administrador.
 * @param {string} userId - El ID del usuario.
 * @returns {Promise<boolean>} - True si es admin, false en caso contrario.
 */
export async function isAdmin(userId) {
    if (!userId) return false;
    try {
        const { data, error } = await supabase
            .from('profiles')
            .select('is_admin')
            .eq('id', userId)
            .single();

        if (error) {
            console.error('Error checking admin status:', error);
            return false;
        }
        return data?.is_admin === true;
    } catch (error) {
        console.error('Exception checking admin status:', error);
        return false;
    }
}
