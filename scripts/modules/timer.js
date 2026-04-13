// scripts/modules/timer.js

let timerInterval = null;
let onTimerEndCallback = null;

/**
 * Inicia un temporizador de cuenta regresiva.
 * @param {Date | string} endTime - La fecha y hora de finalización del temporizador.
 * @param {HTMLElement} displayElement - El elemento HTML donde se mostrará el tiempo restante.
 * @param {function} onEnd - Callback que se ejecuta cuando el temporizador llega a cero.
 */
export function startCountdown(endTime, displayElement, onEnd) {
    stopCountdown(); // Asegurarse de que no haya otro temporizador corriendo

    const finalTime = new Date(endTime).getTime();
    onTimerEndCallback = onEnd;

    timerInterval = setInterval(() => {
        const now = new Date().getTime();
        const distance = finalTime - now;

        if (distance < 0) {
            stopCountdown();
            displayElement.textContent = "00:00";
            if (onTimerEndCallback) {
                onTimerEndCallback();
            }
            return;
        }

        const minutes = Math.floor((distance % (1000 * 60 * 60)) / (1000 * 60));
        const seconds = Math.floor((distance % (1000 * 60)) / 1000);

        displayElement.textContent = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;

    }, 1000);
}

/**
 * Detiene el temporizador actual.
 */
export function stopCountdown() {
    clearInterval(timerInterval);
    timerInterval = null;
    onTimerEndCallback = null;
}
