// scripts/quiz.js
import { supabase } from './supabase-client.js';
import { showToast, showModal, hideModal } from './modules/ui.js';
import { startCountdown, stopCountdown } from './modules/timer.js';

document.addEventListener('DOMContentLoaded', async () => {
    const HINT_PENALTY = 0.2;
    const FIFTY_PENALTY = 0.3;

    const participantToken = sessionStorage.getItem('participantToken');
    if (!participantToken) {
        window.location.href = 'index.html';
        return;
    }

    const questionsContainer = document.getElementById('questions-container');
    const timerElement = document.getElementById('timer');
    const progressText = document.getElementById('progress-text');
    const progressBar = document.getElementById('progress-bar');
    const submitQuizBtn = document.getElementById('submit-quiz-btn');
    const hintBtn = document.getElementById('hint-btn');

    const summaryHintsUsedEl = document.getElementById('summary-hints-used');
    const summaryFiftyUsedEl = document.getElementById('summary-fifty-used');
    const summaryPenaltyEl = document.getElementById('summary-penalty');
    const summaryMaxGradeEl = document.getElementById('summary-max-grade');

    const helpConfirmMessageMainEl = document.getElementById('help-confirm-message-main');
    const helpConfirmMessageDetailEl = document.getElementById('help-confirm-message-detail');
    const helpConfirmAcceptBtn = document.getElementById('help-confirm-accept-btn');
    const helpConfirmCancelBtn = document.getElementById('help-confirm-cancel-btn');

    const submitPenaltyInfoEl = document.getElementById('submit-penalty-info');

    let quizData = null;
    let participantAttempt = null;
    let userAnswers = {};
    let hintUsesCount = 0;
    let fiftyFiftyUsesCount = 0;
    const usedHintQuestions = new Set();
    const usedFiftyQuestions = new Set();
    let pendingHelpAction = null; // { type: 'hint' | 'fifty', questionId }

    function calculatePenalty() {
        return hintUsesCount * HINT_PENALTY + fiftyFiftyUsesCount * FIFTY_PENALTY;
    }

    function formatNumber(value) {
        return value.toFixed(1).replace('.', ',');
    }

    function updateHelpSummary() {
        if (!summaryHintsUsedEl || !summaryFiftyUsedEl || !summaryPenaltyEl || !summaryMaxGradeEl) return;

        const penalty = calculatePenalty();
        const maxGrade = Math.max(0, 5 - penalty);

        summaryHintsUsedEl.textContent = hintUsesCount;
        summaryFiftyUsedEl.textContent = fiftyFiftyUsesCount;
        summaryPenaltyEl.textContent = formatNumber(penalty);
        summaryMaxGradeEl.textContent = formatNumber(maxGrade);

        if (submitPenaltyInfoEl) {
            submitPenaltyInfoEl.textContent = penalty > 0
                ? `Con las ayudas que llevas, se descontarán ${formatNumber(penalty)} puntos de tu nota final. Tu nota máxima posible ahora es ${formatNumber(maxGrade)} sobre 5.`
                : 'Aún no has usado ayudas, tu nota máxima posible sigue siendo 5,0 sobre 5.';
        }
    }

    // Cargar datos del quiz y del participante
    async function initializeQuiz() {
        const { data: quiz, error: quizError } = await supabase
            .from('quizzes')
            .select(`
                id,
                title,
                status,
                duration_minutes,
                start_at,
                end_at,
                allow_hints,
                allow_fifty_fifty,
                quiz_sessions ( is_live, started_at, ends_at ),
                questions ( id, question_text, question_type, order_index, hint_text, options (id, option_text, is_correct, order_index) )
            `)
            .or('status.eq.active')
            .limit(1)
            .single();

        if (quizError || !quiz) {
            showToast('No se pudo cargar el quiz activo.', 'error');
            window.location.href = 'index.html';
            return;
        }
        quizData = quiz;
        
        // Ordenar preguntas y opciones
        quizData.questions.sort((a, b) => a.order_index - b.order_index);
        quizData.questions.forEach(q => q.options.sort((a, b) => a.order_index - b.order_index));

        renderQuestions();
        startGlobalTimer();
        await loadOrCreateAttempt();
        updateProgress();
    }

    // Renderizar las preguntas en la UI
    function renderQuestions() {
        questionsContainer.innerHTML = '';
        quizData.questions.forEach((question, index) => {
            const questionCard = document.createElement('div');
            questionCard.className = 'question-card';
            questionCard.dataset.questionId = question.id;

            const optionsHtml = question.options.map(option => `
                <li>
                    <label class="option-label">
                        <input type="${question.question_type === 'multiple_choice' ? 'checkbox' : 'radio'}" name="question-${question.id}" value="${option.id}">
                        <span class="option-text">${option.option_text}</span>
                    </label>
                </li>
            `).join('');

            const hasHint = !!(quizData.allow_hints && question.hint_text && question.hint_text.trim().length > 0);
            const allowFifty = !!quizData.allow_fifty_fifty;

            questionCard.innerHTML = `
                <h3>${index + 1}. ${question.question_text}</h3>
                <ul class="options-list">${optionsHtml}</ul>
                <div class="question-tools">
                    ${hasHint ? `<button type="button" class="retro-button small question-hint-btn" data-question-id="${question.id}">Pista (-0.2)</button>` : ''}
                    ${allowFifty ? `<button type="button" class="retro-button secondary small question-fifty-btn" data-question-id="${question.id}">50/50 (-0.3)</button>` : ''}
                </div>
            `;
            questionsContainer.appendChild(questionCard);
        });

        questionsContainer.addEventListener('change', handleAnswerChange);

        questionsContainer.addEventListener('click', handleQuestionToolsClick);
    }

    // Iniciar el temporizador global
    function startGlobalTimer() {
        const session = Array.isArray(quizData.quiz_sessions) && quizData.quiz_sessions.length > 0
            ? quizData.quiz_sessions[0]
            : null;

        let endsRaw = null;
        if (session && session.is_live && session.ends_at) {
            endsRaw = session.ends_at;
        } else if (quizData.start_at && typeof quizData.duration_minutes === 'number') {
            const startDate = new Date(quizData.start_at);
            endsRaw = new Date(startDate.getTime() + quizData.duration_minutes * 60000).toISOString();
        }

        if (endsRaw) {
            startCountdown(endsRaw, timerElement, handleTimeUp);
        } else {
            timerElement.textContent = '--:--';
            showToast('El quiz todavía no ha comenzado o ya terminó. Espera la señal del administrador.', 'info');
        }
    }

    // Cargar o crear el intento del participante
    async function loadOrCreateAttempt() {
        const { data: participant, error: pError } = await supabase
            .from('participants')
            .select('id')
            .eq('session_token', participantToken)
            .single();

        if (pError || !participant) {
            console.error('Error loading participant by token:', pError);
            showToast('Error de autenticación de participante. Recarga la página o vuelve a registrarte.', 'error');
            return;
        }

        const { data: attempt, error: aError, status } = await supabase
            .from('attempts')
            .select('*')
            .eq('participant_id', participant.id)
            .maybeSingle();

        if (aError && status !== 406) {
            console.error('Error loading attempt:', aError);
            showToast('Error al cargar tu intento de quiz.', 'error');
        }

        if (attempt) {
            participantAttempt = attempt;
            userAnswers = attempt.answers_json || {};
            hintUsesCount = attempt.hint_uses || 0;
            fiftyFiftyUsesCount = attempt.fifty_fifty_uses || 0;
            restoreAnswers();
            updateHelpSummary();
        } else {
            const { data: newAttempt, error: naError } = await supabase
                .from('attempts')
                .insert({
                    quiz_id: quizData.id,
                    participant_id: participant.id,
                    answers_json: {}
                })
                .select()
                .single();

            if (naError || !newAttempt) {
                console.error('Error creating attempt:', naError);
                showToast('No se pudo iniciar tu intento de quiz. Recarga la página y vuelve a intentarlo.', 'error');
                return;
            }
            participantAttempt = newAttempt;
            updateHelpSummary();
        }
    }

    // Manejar el cambio de respuesta
    function handleAnswerChange(e) {
        const input = e.target;
        const questionCard = input.closest('.question-card');
        const questionId = questionCard.dataset.questionId;
        const questionType = quizData.questions.find(q => q.id == questionId).question_type;

        if (questionType === 'multiple_choice') {
            const checked = Array.from(questionCard.querySelectorAll('input:checked')).map(i => i.value);
            userAnswers[questionId] = checked;
        } else {
            userAnswers[questionId] = input.value;
        }
        
        saveAnswersDebounced();
        updateProgress();
    }

    // Manejar clics en botones de Pista y 50/50 por pregunta
    function handleQuestionToolsClick(e) {
        const hintBtnEl = e.target.closest('.question-hint-btn');
        const fiftyBtnEl = e.target.closest('.question-fifty-btn');

        if (hintBtnEl) {
            const qid = hintBtnEl.dataset.questionId;
            confirmHelpUse('hint', qid);
            return;
        }

        if (fiftyBtnEl) {
            const qid = fiftyBtnEl.dataset.questionId;
            confirmHelpUse('fifty', qid);
        }
    }

    function confirmHelpUse(type, questionId) {
        const q = quizData.questions.find(q => String(q.id) === String(questionId));
        if (!q) {
            showToast('No se encontró la pregunta seleccionada.', 'error');
            return;
        }

        if (type === 'hint') {
            if (!quizData.allow_hints || !q.hint_text || !q.hint_text.trim().length) {
                showToast('Esta pregunta no tiene pista disponible.', 'info');
                return;
            }
            if (usedHintQuestions.has(String(questionId))) {
                showToast('Ya usaste la pista en esta pregunta.', 'info');
                return;
            }
        } else if (type === 'fifty') {
            if (!quizData.allow_fifty_fifty) {
                showToast('La ayuda 50/50 no está disponible en este quiz.', 'info');
                return;
            }
            if (usedFiftyQuestions.has(String(questionId))) {
                showToast('Ya usaste 50/50 en esta pregunta.', 'info');
                return;
            }

            const options = q.options || [];
            const incorrectOptions = options.filter(o => !o.is_correct);
            if (options.length < 4 || incorrectOptions.length < 2) {
                showToast('50/50 no disponible: esta pregunta no tiene suficientes opciones incorrectas.', 'info');
                return;
            }
        }

        const currentPenalty = calculatePenalty();
        const cost = type === 'hint' ? HINT_PENALTY : FIFTY_PENALTY;
        const newPenalty = currentPenalty + cost;
        const currentMaxGrade = Math.max(0, 5 - currentPenalty);
        const newMaxGrade = Math.max(0, 5 - newPenalty);

        if (helpConfirmMessageMainEl && helpConfirmMessageDetailEl) {
            const helpLabel = type === 'hint' ? 'Pista' : '50/50';
            helpConfirmMessageMainEl.textContent = `Vas a usar una ayuda de tipo "${helpLabel}". Cada uso de esta ayuda descuenta ${formatNumber(cost)} puntos de tu nota final.`;

            if (currentPenalty > 0) {
                helpConfirmMessageDetailEl.textContent = `Hasta ahora llevas ${formatNumber(currentPenalty)} puntos de penalización y tu nota máxima posible es ${formatNumber(currentMaxGrade)} sobre 5. Si confirmas, la penalización será ${formatNumber(newPenalty)} y tu nota máxima bajará a ${formatNumber(newMaxGrade)} sobre 5.`;
            } else {
                helpConfirmMessageDetailEl.textContent = `Actualmente no tienes penalización: tu nota máxima posible es 5,0 sobre 5. Si confirmas, se aplicará una penalización de ${formatNumber(cost)} puntos y tu nota máxima pasará a ser ${formatNumber(newMaxGrade)} sobre 5.`;
            }
        }

        pendingHelpAction = { type, questionId: String(questionId) };
        showModal('help-confirm-modal');
    }

    function useHintForQuestion(questionId) {
        const q = quizData.questions.find(q => String(q.id) === String(questionId));
        if (!q || !q.hint_text || !quizData.allow_hints) {
            showToast('Esta pregunta no tiene pista disponible.', 'info');
            return;
        }

        if (usedHintQuestions.has(String(questionId))) {
            showToast('Ya usaste la pista en esta pregunta.', 'info');
        } else {
            usedHintQuestions.add(String(questionId));
            hintUsesCount += 1;
        }

        document.getElementById('hint-text-content').textContent = q.hint_text;
        showModal('hint-modal');
        updateHelpSummary();
    }

    function useFiftyForQuestion(questionId) {
        const q = quizData.questions.find(q => String(q.id) === String(questionId));
        if (!q || !quizData.allow_fifty_fifty) {
            showToast('La ayuda 50/50 no está disponible en este quiz.', 'info');
            return;
        }

        if (usedFiftyQuestions.has(String(questionId))) {
            showToast('Ya usaste 50/50 en esta pregunta.', 'info');
            return;
        }

        const questionCard = document.querySelector(`.question-card[data-question-id="${questionId}"]`);
        if (!questionCard) return;

        const options = q.options || [];
        const incorrectOptions = options.filter(o => !o.is_correct);
        if (options.length < 4 || incorrectOptions.length < 2) {
            showToast('50/50 no disponible: esta pregunta no tiene suficientes opciones incorrectas.', 'info');
            return;
        }

        // Elegir aleatoriamente dos opciones incorrectas para ocultar
        const shuffled = incorrectOptions.slice().sort(() => Math.random() - 0.5);
        const toRemove = shuffled.slice(0, 2);
        toRemove.forEach(opt => {
            const input = questionCard.querySelector(`input[value="${opt.id}"]`);
            if (input) {
                const li = input.closest('li');
                if (li) li.style.display = 'none';
            }
        });

        usedFiftyQuestions.add(String(questionId));
        fiftyFiftyUsesCount += 1;
        updateHelpSummary();
    }

    // Guardar respuestas en Supabase con debounce
    let debounceTimer;
    function saveAnswersDebounced() {
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(async () => {
            if (!participantAttempt) return;
            await supabase
                .from('attempts')
                .update({ answers_json: userAnswers })
                .eq('id', participantAttempt.id);
        }, 1500);
    }

    // Restaurar respuestas guardadas
    function restoreAnswers() {
        Object.keys(userAnswers).forEach(questionId => {
            const values = userAnswers[questionId];
            const questionCard = document.querySelector(`.question-card[data-question-id="${questionId}"]`);
            if (!questionCard) return;

            if (Array.isArray(values)) {
                values.forEach(value => {
                    const input = questionCard.querySelector(`input[value="${value}"]`);
                    if (input) input.checked = true;
                });
            } else {
                const input = questionCard.querySelector(`input[value="${values}"]`);
                if (input) input.checked = true;
            }
        });
    }

    // Actualizar progreso
    function updateProgress() {
        const answeredCount = Object.keys(userAnswers).length;
        const totalCount = quizData.questions.length;
        progressText.textContent = `${answeredCount}/${totalCount}`;
        progressBar.value = (answeredCount / totalCount) * 100;
    }

    // Manejar fin del tiempo
    function handleTimeUp() {
        showToast('¡Tiempo agotado! Enviando tus respuestas...', 'info');
        submitQuiz();
    }

    // Lógica de envío
    submitQuizBtn.addEventListener('click', () => {
        updateHelpSummary();
        showModal('confirm-modal');
    });
    document.getElementById('cancel-submit-btn').addEventListener('click', () => hideModal('confirm-modal'));
    document.getElementById('confirm-submit-btn').addEventListener('click', () => {
        hideModal('confirm-modal');
        submitQuiz();
    });

    async function submitQuiz() {
        submitQuizBtn.disabled = true;
        submitQuizBtn.textContent = 'Enviando...';
        stopCountdown();

        try {
            if (!participantAttempt) {
                showToast('No se pudo identificar tu intento. Recarga e inténtalo de nuevo.', 'error');
                submitQuizBtn.disabled = false;
                submitQuizBtn.textContent = 'Enviar Quiz';
                return;
            }
            await supabase
                .from('attempts')
                .update({ 
                    answers_json: userAnswers,
                    submitted_at: new Date().toISOString(),
                    hint_used: hintUsesCount > 0,
                    hint_uses: hintUsesCount,
                    fifty_fifty_uses: fiftyFiftyUsesCount
                })
                .eq('id', participantAttempt.id);

            sessionStorage.removeItem('participantToken');
            window.location.href = 'index.html#submitted'; // Redirigir a una pantalla de "enviado"
            
        } catch (error) {
            showToast('Error al enviar el quiz. Intenta de nuevo.', 'error');
            submitQuizBtn.disabled = false;
            submitQuizBtn.textContent = 'Enviar Quiz';
        }
    }

    // Lógica del botón general de pista: lleva a una pregunta con pista disponible
    hintBtn.addEventListener('click', () => {
        if (!quizData) {
            showToast('El quiz aún se está cargando, espera un momento.', 'info');
            return;
        }

        const hintButtons = Array.from(document.querySelectorAll('.question-hint-btn'));
        const targetBtn = hintButtons.find(btn => {
            const qid = btn.dataset.questionId;
            return !usedHintQuestions.has(String(qid));
        });

        if (!targetBtn) {
            showToast('Ya usaste todas las pistas disponibles o no hay pistas configuradas.', 'info');
            return;
        }

        const card = targetBtn.closest('.question-card');
        if (card) {
            card.scrollIntoView({ behavior: 'smooth', block: 'center' });
            card.classList.add('highlight-hint-card');
            setTimeout(() => card.classList.remove('highlight-hint-card'), 2500);
        }

        showToast('Te llevé a una pregunta con pista. Pulsa "Pista (-0.2)" en esa pregunta para ver la pista y aplicar la penalización.', 'info');
    });
    document.getElementById('close-hint-btn').addEventListener('click', () => hideModal('hint-modal'));

    if (helpConfirmAcceptBtn && helpConfirmCancelBtn) {
        helpConfirmAcceptBtn.addEventListener('click', () => {
            hideModal('help-confirm-modal');
            if (!pendingHelpAction) return;

            const { type, questionId } = pendingHelpAction;
            pendingHelpAction = null;

            if (type === 'hint') {
                useHintForQuestion(questionId);
            } else if (type === 'fifty') {
                useFiftyForQuestion(questionId);
            }
        });

        helpConfirmCancelBtn.addEventListener('click', () => {
            hideModal('help-confirm-modal');
            pendingHelpAction = null;
        });
    }

    // Inicializar
    initializeQuiz();

    // Listener para la visibilidad de la página (anti-trampa básico)
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') {
            showToast('¡No cambies de pestaña!', 'info');
        }
    });
});
