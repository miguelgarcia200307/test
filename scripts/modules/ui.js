// scripts/modules/ui.js

/**
 * Muestra una notificación "toast" en la pantalla.
 * @param {string} message - El mensaje a mostrar.
 * @param {'success' | 'error' | 'info'} type - El tipo de toast.
 * @param {number} duration - La duración en milisegundos.
 */
export function showToast(message, type = 'info', duration = 3000) {
    const container = document.getElementById('toast-container');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;

    container.appendChild(toast);

    setTimeout(() => {
        toast.style.animation = 'slideOut 0.5s forwards';
        toast.addEventListener('animationend', () => {
            toast.remove();
        });
    }, duration);
}

/**
 * Cambia la pantalla activa, ocultando la anterior y mostrando la nueva.
 * @param {string} screenId - El ID del elemento de la pantalla a mostrar.
 */
export function navigateTo(screenId) {
    document.querySelectorAll('.screen').forEach(screen => {
        screen.classList.remove('active');
    });
    const targetScreen = document.getElementById(screenId);
    if (targetScreen) {
        targetScreen.classList.add('active');
    } else {
        console.error(`Screen with id "${screenId}" not found.`);
    }
}

/**
 * Muestra un modal.
 * @param {string} modalId - El ID del overlay del modal.
 */
export function showModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) {
        modal.style.display = 'flex';
    }
}

/**
 * Oculta un modal.
 * @param {string} modalId - El ID del overlay del modal.
 */
export function hideModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) {
        modal.style.display = 'none';
    }
}

/**
 * Renderiza un loader simple dentro de un contenedor.
 * @param {HTMLElement} container - El elemento donde se renderizará el loader.
 * @param {string} text - Texto opcional para mostrar con el loader.
 */
export function renderLoader(container, text = 'Cargando...') {
    container.innerHTML = `
        <div class="loader-container">
            <div class="loader"></div>
            <p>${text}</p>
        </div>
    `;
}

/**
 * Limpia el contenido de un elemento.
 * @param {HTMLElement} element 
 */
export function clearElement(element) {
    if (element) {
        element.innerHTML = '';
    }
}
