// scripts/main.js
import { supabase } from './supabase-client.js';
import { showToast, navigateTo } from './modules/ui.js';

document.addEventListener('DOMContentLoaded', () => {
    const enterQuizBtn = document.getElementById('enter-quiz-btn');
    const registerForm = document.getElementById('register-form');
    const backToWelcomeBtn = document.getElementById('back-to-welcome-btn');
    const waitingUserName = document.getElementById('waiting-user-name');

    let activeQuiz = null;
    let participant = null;
    let realtimeChannel = null;

    // Manejar ruta inicial según el hash de la URL (por ejemplo, #submitted)
    function handleInitialRoute() {
        const hash = window.location.hash;
        if (hash === '#submitted') {
            navigateTo('submitted-screen');
        }
    }

    // 1. Cargar el quiz activo al iniciar
    async function loadActiveQuiz() {
        const { data, error } = await supabase
            .from('quizzes')
            .select('id, title, description, status')
            .or('status.eq.ready,status.eq.active')
            .order('created_at', { ascending: false })
            .limit(1);

        const quiz = Array.isArray(data) && data.length > 0 ? data[0] : null;

        if (error || !quiz) {
            showToast('No hay un quiz activo en este momento.', 'info');
            enterQuizBtn.disabled = true;
            enterQuizBtn.textContent = 'Quiz no disponible';
        } else {
            activeQuiz = quiz;
            document.querySelector('#welcome-screen .glitch').textContent = activeQuiz.title;
            document.querySelector('#welcome-screen .quiz-description').textContent = activeQuiz.description;
        }
    }

    // 2. Navegación
    enterQuizBtn.addEventListener('click', () => navigateTo('register-screen'));
    backToWelcomeBtn.addEventListener('click', () => navigateTo('welcome-screen'));

    // 3. Manejo del formulario de registro
    registerForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!activeQuiz) {
            showToast('Error: No se pudo encontrar el quiz activo.', 'error');
            return;
        }

        const fullNameInput = document.getElementById('full-name');
        const documentNumberInput = document.getElementById('document-number');
        const fullName = fullNameInput.value.trim();
        const documentNumber = documentNumberInput.value.trim();

        if (!fullName || !documentNumber) {
            showToast('Por favor, completa todos los campos.', 'error');
            return;
        }

        // Deshabilitar botón para evitar doble envío
        const submitButton = registerForm.querySelector('button[type="submit"]');
        submitButton.disabled = true;
        submitButton.textContent = 'Registrando...';

        try {
            // Verificar si el participante ya está registrado para este quiz
            const { data: existingParticipant, error: attemptError } = await supabase
                .from('participants')
                .select('id, full_name, session_token')
                .eq('quiz_id', activeQuiz.id)
                .eq('document_number', documentNumber)
                .maybeSingle();

            if (attemptError) {
                console.warn('Error comprobando participante existente:', attemptError);
            }

            if (existingParticipant) {
                // Reutilizar el mismo participante y permitir reanudar
                participant = existingParticipant;
                sessionStorage.setItem('participantToken', participant.session_token);
                sessionStorage.setItem('participantName', participant.full_name);

                waitingUserName.textContent = participant.full_name;
                navigateTo('waiting-screen');
                listenForQuizStart();
                return;
            }

            // Registrar al nuevo participante
            const { data: newParticipant, error: registrationError } = await supabase
                .from('participants')
                .insert({
                    quiz_id: activeQuiz.id,
                    full_name: fullName,
                    document_number: documentNumber,
                })
                .select()
                .single();

            if (registrationError || !newParticipant) {
                throw registrationError || new Error('No se devolvió el participante creado');
            }

            participant = newParticipant;
            sessionStorage.setItem('participantToken', participant.session_token);
            sessionStorage.setItem('participantName', participant.full_name);
            
            waitingUserName.textContent = participant.full_name;
            navigateTo('waiting-screen');
            listenForQuizStart();

        } catch (error) {
            console.error('Error en el registro:', error);
            showToast('Error al registrar. Inténtalo de nuevo.', 'error');
        } finally {
            submitButton.disabled = false;
            submitButton.textContent = 'Registrarme y Esperar';
        }
    });

    // 4. Escuchar en tiempo real el inicio del quiz
    function listenForQuizStart() {
        if (realtimeChannel || !activeQuiz) return;

        realtimeChannel = supabase
            .channel(`quiz-session-${activeQuiz.id}`)
            .on('postgres_changes', {
                event: 'UPDATE',
                schema: 'public',
                table: 'quiz_sessions',
                filter: `quiz_id=eq.${activeQuiz.id}`
            }, payload => {
                const session = payload.new;
                if (session.is_live === true) {
                    // El quiz ha comenzado, redirigir a la página del quiz
                    window.location.href = 'quiz.html';
                }
            })
            .subscribe(status => {
                if (status === 'SUBSCRIBED') {
                    console.log('Conectado al canal de la sesión del quiz.');
                }
            });
        
        // Comprobar el estado actual en caso de que ya haya empezado
        checkCurrentQuizState();
    }

    async function checkCurrentQuizState() {
        if (!activeQuiz) return;
        const { data: session, error } = await supabase
            .from('quiz_sessions')
            .select('is_live')
            .eq('quiz_id', activeQuiz.id)
            .single();

        if (session && session.is_live) {
            window.location.href = 'quiz.html';
        }
    }

    // Inicializar la página
    loadActiveQuiz();
    handleInitialRoute();
});
