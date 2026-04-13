// scripts/admin.js
import { supabase } from './supabase-client.js';
import { showToast, navigateTo, showModal, hideModal, renderLoader, clearElement } from './modules/ui.js';
import { signInAdmin, signOutAdmin, getSession, onAuthStateChange, isAdmin } from './modules/auth.js';
import { startCountdown as startDashboardCountdown, stopCountdown as stopDashboardCountdown } from './modules/timer.js';

document.addEventListener('DOMContentLoaded', () => {
    const loginScreen = document.getElementById('login-screen');
    const adminPanel = document.getElementById('admin-panel');
    const loginForm = document.getElementById('login-form');
    const logoutBtn = document.getElementById('logout-btn');
    const adminEmailSpan = document.getElementById('admin-email');
    const adminNav = document.getElementById('admin-nav');
    const mainContent = document.getElementById('admin-main-content');
    const adminModalOverlay = document.getElementById('admin-modal');

    let currentUser = null;
    let currentQuiz = null;
    let autoEndTimeoutId = null;

    // Cerrar modal al hacer clic fuera del contenido
    if (adminModalOverlay) {
        adminModalOverlay.addEventListener('click', (e) => {
            if (e.target === adminModalOverlay) {
                hideModal('admin-modal');
            }
        });
    }

    // --- AUTHENTICATION ---
    onAuthStateChange(async (event, session) => {
        if (event === 'SIGNED_IN' && session?.user) {
            const userIsAdmin = await isAdmin(session.user.id);
            if (userIsAdmin) {
                currentUser = session.user;
                setupAdminPanel();
            } else {
                showToast('Acceso denegado. No eres administrador.', 'error');
                await signOutAdmin();
            }
        } else if (event === 'SIGNED_OUT') {
            currentUser = null;
            showLoginPanel();
        }
    });

    loginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const email = document.getElementById('email').value;
        const password = document.getElementById('password').value;
        const { error } = await signInAdmin(email, password);
        if (error) {
            showToast(error.message, 'error');
        }
    });

    logoutBtn.addEventListener('click', async () => {
        await signOutAdmin();
    });

    function setupAdminPanel() {
        adminEmailSpan.textContent = currentUser.email;
        loginScreen.classList.remove('active');
        adminPanel.classList.add('active');
        navigateToView('dashboard');
    }

    function showLoginPanel() {
        adminPanel.classList.remove('active');
        loginScreen.classList.add('active');
    }

    // --- NAVIGATION ---
    adminNav.addEventListener('click', (e) => {
        if (e.target.matches('.nav-button')) {
            const view = e.target.dataset.view;
            navigateToView(view);
        }
    });

    function navigateToView(view) {
        document.querySelectorAll('.nav-button').forEach(btn => btn.classList.remove('active'));
        document.querySelector(`.nav-button[data-view="${view}"]`).classList.add('active');
        
        renderLoader(mainContent);

        switch (view) {
            case 'dashboard':
                renderDashboardView();
                break;
            case 'quizzes':
                renderQuizzesView();
                break;
            case 'questions':
                renderQuestionsView();
                break;
            case 'results':
                renderResultsView();
                break;
        }
    }

    // --- RENDER VIEWS ---

    // Dashboard View
    async function renderDashboardView() {
        // Reiniciar cualquier contador previo del dashboard
        stopDashboardCountdown();

        const template = document.getElementById('dashboard-view-template').content.cloneNode(true);
        mainContent.innerHTML = '';
        mainContent.appendChild(template);

        const { data, error } = await supabase
            .from('quizzes')
            .select(`*, quiz_sessions(*)`)
            .or('status.eq.ready,status.eq.active')
            .order('created_at', { ascending: false })
            .limit(1);

        const quiz = Array.isArray(data) && data.length > 0 ? data[0] : null;
        currentQuiz = quiz;
        const panel = document.getElementById('quiz-control-panel');
        if (error || !quiz) {
            panel.innerHTML = '<h3>No hay un quiz listo o activo.</h3>';
            return;
        }

        const sessionArray = Array.isArray(quiz.quiz_sessions) ? quiz.quiz_sessions : [];
        const session = sessionArray.length > 0 ? sessionArray[0] : {};
        const participantUrl = new URL('index.html', window.location.href);
        participantUrl.searchParams.set('quiz', quiz.public_slug);
        const linkPublico = participantUrl.toString();

        const statusLabels = {
            draft: 'Borrador',
            ready: 'Listo para lanzar',
            active: 'En progreso',
            finished: 'Finalizado',
            results_published: 'Resultados publicados',
        };

        const statusReadable = statusLabels[quiz.status] || quiz.status;

        // Intentar tomar fechas desde la sesión y, si no existen, desde el propio quiz
        const startedRaw = session.started_at || quiz.start_at || null;
        let endsRaw = session.ends_at || quiz.end_at || null;

        if (!endsRaw && startedRaw && typeof quiz.duration_minutes === 'number') {
            const startDate = new Date(startedRaw);
            endsRaw = new Date(startDate.getTime() + quiz.duration_minutes * 60000).toISOString();
        }

        const startedAt = startedRaw ? new Date(startedRaw).toLocaleString() : 'Aún no iniciado';
        const endsAt = endsRaw ? new Date(endsRaw).toLocaleString() : 'Sin tiempo definido';
        
        panel.innerHTML = `
            <div class="dashboard-header">
                <div class="dashboard-title-block">
                    <h3 class="dashboard-title">${quiz.title}</h3>
                    <p class="dashboard-subtitle">Duración: ${quiz.duration_minutes} min</p>
                </div>
                <div class="dashboard-status-block">
                    <span class="status-label">Estado actual</span>
                    <span class="status-pill status-${quiz.status}">${statusReadable}</span>
                </div>
            </div>
            <div class="control-grid dashboard-grid">
                <div class="control-item">
                    <h4>Acceso de participantes</h4>
                    <div class="public-link-group">
                        <input type="text" value="${linkPublico}" readonly>
                        <button id="copy-link-btn" class="retro-button small">Copiar</button>
                    </div>
                    <p class="field-helper">Comparte este link o muéstralo en pantalla.</p>
                </div>
                <div class="control-item">
                    <h4>Código QR</h4>
                    <div id="qr-code" class="qr-box-small"></div>
                    <div class="qr-actions">
                        <button id="view-qr-fullscreen-btn" class="retro-button small">Ver QR grande</button>
                        <button id="download-qr-btn" class="retro-button secondary small">Descargar</button>
                    </div>
                </div>
                <div class="control-item">
                    <h4>Sesión del quiz</h4>
                    <p class="data">Inicio: ${startedAt}</p>
                    <p class="data">Fin estimado: ${endsAt}</p>
                    <p class="data">Tiempo restante: <span id="dashboard-timer">--:--</span></p>
                </div>
            </div>
            <div class="control-actions">
                ${quiz.status === 'ready' ? '<button id="start-quiz-btn" class="retro-button primary">Iniciar Quiz</button>' : ''}
                ${quiz.status === 'active' ? '<button id="end-quiz-btn" class="retro-button secondary">Finalizar Quiz</button>' : ''}
                ${quiz.status === 'finished' ? '<button id="publish-results-btn" class="retro-button primary">Publicar Resultados</button>' : ''}
            </div>
        `;

        new QRCode(document.getElementById("qr-code"), {
            text: linkPublico,
            width: 128,
            height: 128,
        });

        // Event Listeners for dashboard
        document.getElementById('copy-link-btn')?.addEventListener('click', () => {
            navigator.clipboard.writeText(linkPublico).then(() => showToast('Link copiado!', 'success'));
        });

        document.getElementById('download-qr-btn')?.addEventListener('click', () => {
            const canvas = document.querySelector('#qr-code canvas');
            const link = document.createElement('a');
            link.download = `qr-quiz-${quiz.title}.png`;
            link.href = canvas.toDataURL('image/png');
            link.click();
        });

        document.getElementById('view-qr-fullscreen-btn')?.addEventListener('click', () => {
            const modal = document.getElementById('admin-modal');
            const modalContent = document.getElementById('admin-modal-content');
            if (!modal || !modalContent) return;

            modalContent.innerHTML = `
                <h2 class="glitch" data-text="Código QR del Quiz">Código QR del Quiz</h2>
                <p class="qr-modal-helper">Proyéctalo en pantalla o deja que los testers lo escaneen desde sus móviles.</p>
                <div id="qr-code-big" class="qr-box-large"></div>
                <div class="modal-actions">
                    <button type="button" id="close-qr-modal-btn" class="retro-button secondary">Cerrar</button>
                </div>
            `;

            showModal('admin-modal');

            const bigContainer = document.getElementById('qr-code-big');
            if (bigContainer) {
                bigContainer.innerHTML = '';
                new QRCode(bigContainer, {
                    text: linkPublico,
                    width: 260,
                    height: 260,
                });
            }

            const closeBtn = document.getElementById('close-qr-modal-btn');
            if (closeBtn) {
                closeBtn.addEventListener('click', () => {
                    hideModal('admin-modal');
                });
            }
        });

        document.getElementById('start-quiz-btn')?.addEventListener('click', startQuiz);
        document.getElementById('end-quiz-btn')?.addEventListener('click', endQuiz);
        document.getElementById('publish-results-btn')?.addEventListener('click', publishResults);

        // Iniciar cuenta regresiva visual en el Dashboard si hay fin definido
        const dashboardTimerEl = document.getElementById('dashboard-timer');
        if (dashboardTimerEl && endsRaw) {
            startDashboardCountdown(endsRaw, dashboardTimerEl, () => {
                dashboardTimerEl.textContent = '00:00';
            });
        } else if (dashboardTimerEl) {
            dashboardTimerEl.textContent = '--:--';
        }
    }

    // Quizzes View
    async function renderQuizzesView() {
        const template = document.getElementById('quizzes-view-template').content.cloneNode(true);
        mainContent.innerHTML = '';
        mainContent.appendChild(template);

        const addQuizBtn = document.getElementById('add-quiz-btn');
        const quizzesList = document.getElementById('quizzes-list');

        await loadAndRenderQuizzes(quizzesList);

        addQuizBtn.addEventListener('click', () => {
            openQuizFormModal({ mode: 'create', container: quizzesList });
        });
    }

    async function loadAndRenderQuizzes(container) {
        renderLoader(container, 'Cargando quizzes...');

        const { data, error } = await supabase
            .from('quizzes')
            .select('*')
            .order('created_at', { ascending: false });

        if (error) {
            console.error('Error loading quizzes:', error);
            container.innerHTML = '<p>Error al cargar los quizzes.</p>';
            return;
        }

        if (!data || data.length === 0) {
            container.innerHTML = '<p>No hay quizzes creados todavía.</p>';
            return;
        }

        const rowsHtml = data.map(q => `
            <tr data-id="${q.id}">
                <td>${q.title}</td>
            <td>${q.status}</td>
                <td>${q.duration_minutes} min</td>
                <td>${new Date(q.created_at).toLocaleString()}</td>
                <td>
                    <button class="retro-button small" data-action="edit">Editar</button>
                    <button class="retro-button secondary small" data-action="delete">Eliminar</button>
                </td>
            </tr>
        `).join('');

        container.innerHTML = `
            <table class="admin-table">
                <thead>
                    <tr>
                        <th>Título</th>
                        <th>Estado</th>
                        <th>Duración</th>
                        <th>Creado</th>
                        <th>Acciones</th>
                    </tr>
                </thead>
                <tbody>
                    ${rowsHtml}
                </tbody>
            </table>
        `;

        const tbody = container.querySelector('tbody');
        tbody.addEventListener('click', (e) => {
            const actionBtn = e.target.closest('button[data-action]');
            if (!actionBtn) return;

            const row = actionBtn.closest('tr');
            const quizId = row.dataset.id;
            const quiz = data.find(q => String(q.id) === String(quizId));
            if (!quiz) return;

            const action = actionBtn.dataset.action;
            if (action === 'edit') {
                openQuizFormModal({ mode: 'edit', quiz, container });
            } else if (action === 'delete') {
                deleteQuiz(quiz.id, container);
            }
        });
    }

    function openQuizFormModal({ mode, quiz = null, container }) {
        const modal = document.getElementById('admin-modal');
        const modalContent = document.getElementById('admin-modal-content');
        if (!modal || !modalContent) return;

        const isEdit = mode === 'edit';

        modalContent.innerHTML = `
            <h2 class="glitch" data-text="${isEdit ? 'Editar Quiz' : 'Nuevo Quiz'}">${isEdit ? 'Editar Quiz' : 'Nuevo Quiz'}</h2>
            <form id="quiz-form" class="quiz-form">
                <div class="form-group">
                    <label for="quiz-title">Título</label>
                    <input type="text" id="quiz-title" name="title" required value="${quiz ? quiz.title : ''}">
                </div>
                <div class="form-group">
                    <label>Ayudas opcionales</label>
                    <p class="field-helper">Activa si quieres permitir pistas y 50/50 en este quiz.</p>
                    <div class="options-container">
                        <label class="option-correct-toggle">
                            <input type="checkbox" id="quiz-allow-hints" name="allow_hints" ${quiz && quiz.allow_hints ? 'checked' : ''}>
                            <span>Permitir Pistas (-0.2 c/u)</span>
                        </label>
                        <label class="option-correct-toggle">
                            <input type="checkbox" id="quiz-allow-fifty" name="allow_fifty_fifty" ${quiz && quiz.allow_fifty_fifty ? 'checked' : ''}>
                            <span>Permitir 50/50 (-0.3 c/u)</span>
                        </label>
                    </div>
                </div>
                <div class="form-group">
                    <label for="quiz-description">Descripción</label>
                    <textarea id="quiz-description" name="description" rows="3">${quiz && quiz.description ? quiz.description : ''}</textarea>
                </div>
                <div class="form-group">
                    <label for="quiz-duration">Duración (minutos)</label>
                    <input type="number" id="quiz-duration" name="duration" min="1" max="180" required value="${quiz ? quiz.duration_minutes : 15}">
                </div>
                <div class="form-group">
                    <label for="quiz-status">Estado</label>
                    <select id="quiz-status" name="status">
                        <option value="draft" ${quiz && quiz.status === 'draft' ? 'selected' : ''}>Borrador</option>
                        <option value="ready" ${quiz && quiz.status === 'ready' ? 'selected' : ''}>Listo para lanzar</option>
                        <option value="active" ${quiz && quiz.status === 'active' ? 'selected' : ''}>Activo</option>
                        <option value="finished" ${quiz && quiz.status === 'finished' ? 'selected' : ''}>Finalizado</option>
                        <option value="results_published" ${quiz && quiz.status === 'results_published' ? 'selected' : ''}>Resultados publicados</option>
                    </select>
                </div>
                <div class="modal-actions">
                    <button type="submit" class="retro-button primary">${isEdit ? 'Guardar cambios' : 'Crear Quiz'}</button>
                    <button type="button" id="cancel-quiz-btn" class="retro-button secondary">Cancelar</button>
                </div>
            </form>
        `;

        showModal('admin-modal');

        const form = document.getElementById('quiz-form');
        const cancelBtn = document.getElementById('cancel-quiz-btn');

        cancelBtn.addEventListener('click', () => {
            hideModal('admin-modal');
        });

        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const formData = new FormData(form);
            const title = formData.get('title').toString().trim();
            const description = formData.get('description').toString().trim();
            const duration = parseInt(formData.get('duration'), 10) || 15;
            const status = formData.get('status').toString();
            const allowHints = formData.get('allow_hints') === 'on';
            const allowFifty = formData.get('allow_fifty_fifty') === 'on';

            if (!title) {
                showToast('El título es obligatorio.', 'error');
                return;
            }

            let error = null;
            if (isEdit && quiz) {
                const { error: updateError } = await supabase
                    .from('quizzes')
                    .update({
                        title,
                        description,
                        duration_minutes: duration,
                        status,
                        allow_hints: allowHints,
                        allow_fifty_fifty: allowFifty
                    })
                    .eq('id', quiz.id);
                error = updateError;
            } else {
                const { error: insertError } = await supabase
                    .from('quizzes')
                    .insert({
                        title,
                        description,
                        duration_minutes: duration,
                        status,
                        allow_hints: allowHints,
                        allow_fifty_fifty: allowFifty,
                        created_by: currentUser ? currentUser.id : null
                    });
                error = insertError;
            }

            if (error) {
                console.error('Error saving quiz:', error);
                showToast('Error al guardar el quiz.', 'error');
                return;
            }

            showToast(isEdit ? 'Quiz actualizado.' : 'Quiz creado.', 'success');
            hideModal('admin-modal');
            await loadAndRenderQuizzes(container);
        });
    }

    async function deleteQuiz(quizId, container) {
        const confirmed = window.confirm('¿Seguro que quieres eliminar este quiz? Esta acción no se puede deshacer.');
        if (!confirmed) return;

        const { error } = await supabase
            .from('quizzes')
            .delete()
            .eq('id', quizId);

        if (error) {
            console.error('Error deleting quiz:', error);
            showToast('Error al eliminar el quiz.', 'error');
            return;
        }

        showToast('Quiz eliminado.', 'success');
        await loadAndRenderQuizzes(container);
    }

    // Questions View
    async function renderQuestionsView() {
        const template = document.getElementById('questions-view-template').content.cloneNode(true);
        mainContent.innerHTML = '';
        mainContent.appendChild(template);

        const quizSelect = document.getElementById('quiz-select-for-questions');
        const addQuestionBtn = document.getElementById('add-question-btn');
        const questionsList = document.getElementById('questions-list');

        await loadQuizzesIntoSelect(quizSelect);

        if (!quizSelect.value) {
            questionsList.innerHTML = '<p>Primero crea un quiz en la pestaña "Quizzes".</p>';
            addQuestionBtn.disabled = true;
            return;
        }

        addQuestionBtn.disabled = false;

        let currentQuizId = quizSelect.value;
        await loadAndRenderQuestions(questionsList, currentQuizId);

        quizSelect.addEventListener('change', async () => {
            currentQuizId = quizSelect.value;
            if (!currentQuizId) {
                questionsList.innerHTML = '<p>Selecciona un quiz para ver sus preguntas.</p>';
                addQuestionBtn.disabled = true;
                return;
            }
            addQuestionBtn.disabled = false;
            await loadAndRenderQuestions(questionsList, currentQuizId);
        });

        addQuestionBtn.addEventListener('click', () => {
            if (!currentQuizId) {
                showToast('Selecciona un quiz primero.', 'error');
                return;
            }
            openQuestionFormModal({ mode: 'create', quizId: currentQuizId, container: questionsList });
        });
    }

    async function loadQuizzesIntoSelect(selectEl) {
        const { data, error } = await supabase
            .from('quizzes')
            .select('id, title')
            .order('created_at', { ascending: false });

        if (error) {
            console.error('Error loading quizzes for questions view:', error);
            selectEl.innerHTML = '<option value="">Error al cargar quizzes</option>';
            return;
        }

        if (!data || data.length === 0) {
            selectEl.innerHTML = '<option value="">No hay quizzes disponibles</option>';
            return;
        }

        selectEl.innerHTML = data
            .map(q => `<option value="${q.id}">${q.title}</option>`)
            .join('');
    }

    async function loadAndRenderQuestions(container, quizId) {
        renderLoader(container, 'Cargando preguntas...');

        const { data, error } = await supabase
            .from('questions')
            .select('*')
            .eq('quiz_id', quizId)
            .order('order_index', { ascending: true });

        if (error) {
            console.error('Error loading questions:', error);
            container.innerHTML = '<p>Error al cargar las preguntas.</p>';
            return;
        }

        if (!data || data.length === 0) {
            container.innerHTML = '<p>Este quiz aún no tiene preguntas.</p>';
            return;
        }

        const rowsHtml = data.map(q => `
            <tr data-id="${q.id}">
                <td>${q.order_index}</td>
                <td>${q.question_text}</td>
                <td>${q.question_type === 'multiple_choice' ? 'Múltiple' : 'Única'}</td>
                <td>
                    <button class="retro-button small" data-action="edit">Editar</button>
                    <button class="retro-button secondary small" data-action="delete">Eliminar</button>
                </td>
            </tr>
        `).join('');

        container.innerHTML = `
            <table class="admin-table">
                <thead>
                    <tr>
                        <th>#</th>
                        <th>Pregunta</th>
                        <th>Tipo</th>
                        <th>Acciones</th>
                    </tr>
                </thead>
                <tbody>
                    ${rowsHtml}
                </tbody>
            </table>
        `;

        const tbody = container.querySelector('tbody');
        tbody.addEventListener('click', (e) => {
            const actionBtn = e.target.closest('button[data-action]');
            if (!actionBtn) return;

            const row = actionBtn.closest('tr');
            const questionId = row.dataset.id;
            const question = data.find(q => String(q.id) === String(questionId));
            if (!question) return;

            const action = actionBtn.dataset.action;
            if (action === 'edit') {
                openQuestionFormModal({ mode: 'edit', question, quizId, container });
            } else if (action === 'delete') {
                deleteQuestion(question.id, container, quizId);
            }
        });
    }

    async function openQuestionFormModal({ mode, question = null, quizId, container }) {
        const modal = document.getElementById('admin-modal');
        const modalContent = document.getElementById('admin-modal-content');
        if (!modal || !modalContent) return;

        const isEdit = mode === 'edit';

        // Cargar opciones existentes si es edición
        let existingOptions = [];
        if (isEdit && question) {
            const { data: opts, error: optsError } = await supabase
                .from('options')
                .select('id, option_text, is_correct')
                .eq('question_id', question.id)
                .order('id', { ascending: true });

            if (!optsError && Array.isArray(opts)) {
                existingOptions = opts;
            } else if (optsError) {
                console.error('Error loading options for question:', optsError);
            }
        }

        modalContent.innerHTML = `
            <h2 class="glitch" data-text="${isEdit ? 'Editar Pregunta' : 'Nueva Pregunta'}">${isEdit ? 'Editar Pregunta' : 'Nueva Pregunta'}</h2>
            <form id="question-form" class="quiz-form">
                <div class="form-group">
                    <label for="question-text">Texto de la pregunta</label>
                    <textarea id="question-text" name="question_text" rows="3" required>${question ? question.question_text : ''}</textarea>
                </div>
                <div class="form-group">
                    <label for="question-hint">Pista para esta pregunta (opcional)</label>
                    <textarea id="question-hint" name="hint_text" rows="2" placeholder="Ej: Piensa en la pirámide de testing...">${question && question.hint_text ? question.hint_text : ''}</textarea>
                    <p class="field-helper">Si el participante usa la pista, se descontará 0.2 de la nota final.</p>
                </div>
                <div class="form-group">
                    <label for="question-type">Tipo de pregunta</label>
                    <select id="question-type" name="question_type">
                        <option value="single_choice" ${question && question.question_type === 'single_choice' ? 'selected' : ''}>Selección única</option>
                        <option value="multiple_choice" ${question && question.question_type === 'multiple_choice' ? 'selected' : ''}>Selección múltiple</option>
                    </select>
                </div>
                <div class="form-group">
                    <label>Opciones de respuesta</label>
                    <p class="field-helper">Añade las posibles respuestas y marca cuáles son correctas. Para selección única debe haber exactamente una opción correcta.</p>
                    <div id="options-container" class="options-container"></div>
                    <button type="button" id="add-option-btn" class="retro-button small">Añadir opción</button>
                </div>
                <div class="modal-actions">
                    <button type="submit" class="retro-button primary">${isEdit ? 'Guardar cambios' : 'Crear Pregunta'}</button>
                    <button type="button" id="cancel-question-btn" class="retro-button secondary">Cancelar</button>
                </div>
            </form>
        `;

        showModal('admin-modal');

        const form = document.getElementById('question-form');
        const cancelBtn = document.getElementById('cancel-question-btn');
        const optionsContainer = document.getElementById('options-container');
        const addOptionBtn = document.getElementById('add-option-btn');
        const questionTypeSelect = document.getElementById('question-type');

        function addOptionRow(option = { option_text: '', is_correct: false }) {
            const row = document.createElement('div');
            row.classList.add('option-row');

            const textInput = document.createElement('input');
            textInput.type = 'text';
            textInput.classList.add('option-text-input');
            textInput.placeholder = 'Texto de la opción';
            textInput.value = option.option_text || '';

            const correctLabel = document.createElement('label');
            correctLabel.classList.add('option-correct-toggle');
            const correctInput = document.createElement('input');
            correctInput.type = 'checkbox';
            correctInput.classList.add('option-correct-input');
            correctInput.checked = !!option.is_correct;
            const correctText = document.createElement('span');
            correctText.textContent = 'Correcta';
            correctLabel.appendChild(correctInput);
            correctLabel.appendChild(correctText);

            const removeBtn = document.createElement('button');
            removeBtn.type = 'button';
            removeBtn.textContent = 'X';
            removeBtn.classList.add('retro-button', 'small', 'option-remove-btn');
            removeBtn.addEventListener('click', () => {
                optionsContainer.removeChild(row);
            });

            row.appendChild(textInput);
            row.appendChild(correctLabel);
            row.appendChild(removeBtn);
            optionsContainer.appendChild(row);
        }

        // Inicializar opciones
        const initialOptions = existingOptions.length > 0
            ? existingOptions
            : [
                { option_text: '', is_correct: false },
                { option_text: '', is_correct: false },
                { option_text: '', is_correct: false },
                { option_text: '', is_correct: false },
            ];

        initialOptions.forEach(opt => addOptionRow(opt));

        addOptionBtn.addEventListener('click', () => {
            addOptionRow();
        });

        cancelBtn.addEventListener('click', () => {
            hideModal('admin-modal');
        });

        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const formData = new FormData(form);
            const questionText = formData.get('question_text').toString().trim();
            const questionType = formData.get('question_type').toString();
            const hintText = (formData.get('hint_text') || '').toString().trim();

            if (!questionText) {
                showToast('El texto de la pregunta es obligatorio.', 'error');
                return;
            }
            // Recoger opciones
            const optionRows = Array.from(optionsContainer.querySelectorAll('.option-row'));
            const options = optionRows.map(row => {
                const text = row.querySelector('.option-text-input')?.value.trim() || '';
                const isCorrect = !!row.querySelector('.option-correct-input')?.checked;
                return { option_text: text, is_correct: isCorrect };
            }).filter(opt => opt.option_text.length > 0);

            if (options.length < 2) {
                showToast('Añade al menos dos opciones con texto.', 'error');
                return;
            }

            const correctCount = options.filter(o => o.is_correct).length;
            if (correctCount === 0) {
                showToast('Debes marcar al menos una opción correcta.', 'error');
                return;
            }
            if (questionType === 'single_choice' && correctCount !== 1) {
                showToast('Para selección única debe haber exactamente una opción correcta.', 'error');
                return;
            }

            let questionId;

            if (isEdit && question) {
                const { error: updateError } = await supabase
                    .from('questions')
                    .update({
                        question_text: questionText,
                        question_type: questionType,
                        hint_text: hintText || null
                    })
                    .eq('id', question.id);

                if (updateError) {
                    console.error('Error saving question:', updateError);
                    showToast('Error al guardar la pregunta.', 'error');
                    return;
                }

                questionId = question.id;

                // Borrar opciones anteriores
                const { error: deleteOptsError } = await supabase
                    .from('options')
                    .delete()
                    .eq('question_id', questionId);

                if (deleteOptsError) {
                    console.error('Error deleting previous options:', deleteOptsError);
                }
            } else {
                // Calcular siguiente índice de orden
                const { data: existing, error: orderError } = await supabase
                    .from('questions')
                    .select('order_index')
                    .eq('quiz_id', quizId)
                    .order('order_index', { ascending: false })
                    .limit(1);

                if (orderError) {
                    console.error('Error calculating order_index:', orderError);
                }

                const nextOrder = existing && existing.length > 0
                    ? (existing[0].order_index || 0) + 1
                    : 1;

                const { data: insertedQuestion, error: insertError } = await supabase
                    .from('questions')
                    .insert({
                        quiz_id: quizId,
                        question_text: questionText,
                        question_type: questionType,
                        order_index: nextOrder
                    })
                    .select('id')
                    .single();

                if (insertError || !insertedQuestion) {
                    console.error('Error creating question:', insertError);
                    showToast('Error al crear la pregunta.', 'error');
                    return;
                }

                questionId = insertedQuestion.id;
            }

            // Insertar nuevas opciones
            const optionsPayload = options.map(opt => ({
                question_id: questionId,
                option_text: opt.option_text,
                is_correct: opt.is_correct
            }));

            const { error: optionsError } = await supabase
                .from('options')
                .insert(optionsPayload);

            if (optionsError) {
                console.error('Error saving options:', optionsError);
                showToast('Error al guardar las opciones de respuesta.', 'error');
                return;
            }

            showToast(isEdit ? 'Pregunta actualizada.' : 'Pregunta creada.', 'success');
            hideModal('admin-modal');
            await loadAndRenderQuestions(container, quizId);
        });
    }

    async function deleteQuestion(questionId, container, quizId) {
        const confirmed = window.confirm('¿Seguro que quieres eliminar esta pregunta?');
        if (!confirmed) return;

        // Eliminar primero las opciones asociadas para evitar problemas de FK
        const { error: optsError } = await supabase
            .from('options')
            .delete()
            .eq('question_id', questionId);

        if (optsError) {
            console.error('Error deleting question options:', optsError);
        }

        const { error } = await supabase
            .from('questions')
            .delete()
            .eq('id', questionId);

        if (error) {
            console.error('Error deleting question:', error);
            showToast('Error al eliminar la pregunta.', 'error');
            return;
        }

        showToast('Pregunta eliminada.', 'success');
        await loadAndRenderQuestions(container, quizId);
    }

    // Results View
    let lastResultsData = [];

    async function renderResultsView() {
        const template = document.getElementById('results-view-template').content.cloneNode(true);
        mainContent.innerHTML = '';
        mainContent.appendChild(template);

        const quizSelect = document.getElementById('quiz-select-for-results');
        const exportBtn = document.getElementById('export-csv-btn');
        const resultsTable = document.getElementById('results-table');

        await loadQuizzesIntoSelect(quizSelect);

        if (!quizSelect.value) {
            resultsTable.innerHTML = '<p>Primero crea un quiz en la pestaña "Quizzes".</p>';
            exportBtn.disabled = true;
            return;
        }

        let currentQuizId = quizSelect.value;
        await loadAndRenderResults(resultsTable, currentQuizId);
        exportBtn.disabled = lastResultsData.length === 0;

        quizSelect.addEventListener('change', async () => {
            currentQuizId = quizSelect.value;
            if (!currentQuizId) {
                resultsTable.innerHTML = '<p>Selecciona un quiz para ver resultados.</p>';
                exportBtn.disabled = true;
                return;
            }
            await loadAndRenderResults(resultsTable, currentQuizId);
            exportBtn.disabled = lastResultsData.length === 0;
        });

        exportBtn.addEventListener('click', () => {
            if (lastResultsData.length === 0) {
                showToast('No hay resultados para exportar.', 'info');
                return;
            }
            exportResultsToCsv(lastResultsData);
        });
    }

    async function loadAndRenderResults(container, quizId) {
        renderLoader(container, 'Cargando resultados...');

        const { data, error } = await supabase
            .from('attempts')
            .select(`
                id,
                answers_json,
                score,
                percentage,
                status_label,
                hint_used,
                hint_uses,
                fifty_fifty_uses,
                submitted_at,
                created_at,
                participants:participant_id ( full_name, document_number )
            `)
            .eq('quiz_id', quizId)
            .order('created_at', { ascending: true });

        if (error) {
            console.error('Error loading results:', error);
            container.innerHTML = '<p>Error al cargar los resultados.</p>';
            lastResultsData = [];
            return;
        }

        if (!data || data.length === 0) {
            container.innerHTML = '<p>Todavía no hay intentos registrados para este quiz.</p>';
            lastResultsData = [];
            return;
        }

        // Calcular puntuación/porcentaje/estado en memoria si faltan
        const enriched = await enrichAttemptsWithScores(quizId, data);
        // Ordenar por porcentaje descendente para ranking
        enriched.sort((a, b) => {
            const pa = typeof a.percentage === 'number' ? a.percentage : -1;
            const pb = typeof b.percentage === 'number' ? b.percentage : -1;
            return pb - pa;
        });

        lastResultsData = enriched;

        // Calcular métricas de resumen
        const totalIntentos = enriched.length;
        const intentosEnviados = enriched.filter(r => !!r.submitted_at).length;
        const promedioPorcentaje = enriched.reduce((acc, r) => acc + (typeof r.percentage === 'number' ? r.percentage : 0), 0) / (totalIntentos || 1);
        const promedioCalificacion = enriched.reduce((acc, r) => acc + (typeof r.grade === 'number' ? r.grade : 0), 0) / (totalIntentos || 1);
        const mejorCalificacion = enriched.reduce((max, r) => (typeof r.grade === 'number' && r.grade > max ? r.grade : max), 0);

        const rowsHtml = enriched.map((row, index) => {
            const name = row.participants?.full_name || 'Desconocido';
            const doc = row.participants?.document_number || '-';
            const pct = typeof row.percentage === 'number' ? `${row.percentage.toFixed(2)}%` : '-';
            const score = typeof row.score === 'number' ? row.score : '-';
            const grade = typeof row.grade === 'number' ? row.grade.toFixed(1) : '-';
            const status = row.status_label || '-';
            const hintCount = typeof row.hint_uses === 'number' ? row.hint_uses : 0;
            const fiftyCount = typeof row.fifty_fifty_uses === 'number' ? row.fifty_fifty_uses : 0;
            const submitted = row.submitted_at ? new Date(row.submitted_at).toLocaleString() : '-';

            let rankClass = '';
            if (index === 0) rankClass = 'rank-1';
            else if (index === 1) rankClass = 'rank-2';
            else if (index === 2) rankClass = 'rank-3';

            let statusClass = '';
            if (status === 'Tester Legendario') statusClass = 'badge-legendary';
            else if (status === 'Buen Tester') statusClass = 'badge-good';
            else if (status === 'En formación') statusClass = 'badge-training';
            else if (status === 'Novato QA') statusClass = 'badge-novice';

            const hintClass = hintCount > 0 ? 'chip-positive' : 'chip-neutral';

            const penaltyText = typeof row.total_penalty === 'number' ? `-${row.total_penalty.toFixed(2)}` : '-';

            return `
                <tr class="${rankClass}">
                    <td class="numeric" data-label="#">${index + 1}</td>
                    <td data-label="Nombre">${name}</td>
                    <td class="numeric" data-label="Documento">${doc}</td>
                    <td class="numeric" data-label="Puntuación">${score}</td>
                    <td class="numeric" data-label="Porcentaje">${pct}</td>
                    <td class="numeric" data-label="Calificación">${grade}</td>
                    <td data-label="Estado">${status ? `<span class=\"badge ${statusClass}\">${status}</span>` : '-'}</td>
                    <td class="numeric" data-label="Pistas">${hintCount}</td>
                    <td class="numeric" data-label="50/50">${fiftyCount}</td>
                    <td class="numeric" data-label="Penalización">${penaltyText}</td>
                    <td data-label="Enviado">${submitted}</td>
                </tr>
            `;
        }).join('');

        container.innerHTML = `
            <div class="results-summary-grid">
                <div class="summary-card">
                    <div class="summary-card-title">Participantes</div>
                    <div class="summary-card-value">${totalIntentos}</div>
                    <div class="summary-card-helper">Intentos registrados</div>
                </div>
                <div class="summary-card">
                    <div class="summary-card-title">Enviados</div>
                    <div class="summary-card-value">${intentosEnviados}</div>
                    <div class="summary-card-helper">Con formulario enviado</div>
                </div>
                <div class="summary-card">
                    <div class="summary-card-title">Promedio (%)</div>
                    <div class="summary-card-value">${promedioPorcentaje.toFixed(1)}%</div>
                    <div class="summary-card-helper">Sobre todas las preguntas</div>
                </div>
                <div class="summary-card">
                    <div class="summary-card-title">Promedio calificación</div>
                    <div class="summary-card-value">${promedioCalificacion.toFixed(1)}</div>
                    <div class="summary-card-helper">Escala 0 - 5</div>
                </div>
                <div class="summary-card">
                    <div class="summary-card-title">Mejor calificación</div>
                    <div class="summary-card-value">${mejorCalificacion.toFixed(1)}</div>
                    <div class="summary-card-helper">Máximo obtenido</div>
                </div>
            </div>
            <div class="results-table-wrapper">
                <table class="admin-table">
                    <thead>
                        <tr>
                            <th class="numeric">#</th>
                            <th>Nombre</th>
                            <th class="numeric">Documento</th>
                            <th class="numeric">Puntuación</th>
                            <th class="numeric">Porcentaje</th>
                            <th class="numeric">Calificación</th>
                            <th>Estado</th>
                            <th class="numeric">Pistas</th>
                            <th class="numeric">50/50</th>
                            <th class="numeric">Penalización</th>
                            <th>Enviado</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${rowsHtml}
                    </tbody>
                </table>
            </div>
        `;
    }

    async function enrichAttemptsWithScores(quizId, attempts) {
        const HINT_PENALTY = 0.2;
        const FIFTY_PENALTY = 0.3;
        // Si ya vienen con score/percentage, los usamos tal cual
        const allHaveScores = attempts.every(a => typeof a.score === 'number' && typeof a.percentage === 'number');
        if (allHaveScores) {
            return attempts;
        }

        const { data: questions, error } = await supabase
            .from('questions')
            .select('id, question_type, options (id, is_correct)')
            .eq('quiz_id', quizId);

        if (error || !questions || questions.length === 0) {
            console.error('Error loading questions/options for scoring:', error);
            return attempts;
        }

        const totalQuestions = questions.length;
        const qMap = new Map();
        questions.forEach(q => {
            const correctIds = (q.options || [])
                .filter(o => o.is_correct)
                .map(o => String(o.id));
            qMap.set(String(q.id), {
                type: q.question_type,
                correctIds,
            });
        });

        return attempts.map(att => {
            const answers = att.answers_json || {};
            let correctCount = 0;

            qMap.forEach((cfg, qid) => {
                const ans = answers[qid];
                if (ans === undefined || ans === null) return;

                const givenIds = Array.isArray(ans) ? ans.map(String) : [String(ans)];
                const correctIds = cfg.correctIds;

                if (givenIds.length === 0 || correctIds.length === 0) return;

                const givenSet = new Set(givenIds);
                const correctSet = new Set(correctIds);

                if (givenSet.size !== correctSet.size) return;

                let allMatch = true;
                correctSet.forEach(id => {
                    if (!givenSet.has(id)) allMatch = false;
                });

                if (allMatch) {
                    correctCount += 1;
                }
            });

            const percentage = totalQuestions > 0 ? (correctCount / totalQuestions) * 100 : null;

            // Calificación base de 0 a 5 según porcentaje
            let baseGrade = null;
            if (typeof percentage === 'number') {
                baseGrade = 5 * (percentage / 100);
                if (baseGrade < 0) baseGrade = 0;
                if (baseGrade > 5) baseGrade = 5;
            }
            let statusLabel = att.status_label || '';

            if (!statusLabel) {
                if (percentage === null) {
                    statusLabel = 'Sin datos';
                } else if (percentage >= 80) {
                    statusLabel = 'Tester Legendario';
                } else if (percentage >= 60) {
                    statusLabel = 'Buen Tester';
                } else if (percentage >= 40) {
                    statusLabel = 'En formación';
                } else {
                    statusLabel = 'Novato QA';
                }
            }

            const hintUses = typeof att.hint_uses === 'number' ? att.hint_uses : 0;
            const fiftyUses = typeof att.fifty_fifty_uses === 'number' ? att.fifty_fifty_uses : 0;
            const totalPenalty = (hintUses * HINT_PENALTY) + (fiftyUses * FIFTY_PENALTY);

            let finalGrade = baseGrade;
            if (typeof finalGrade === 'number') {
                finalGrade = finalGrade - totalPenalty;
                if (finalGrade < 0) finalGrade = 0;
                if (finalGrade > 5) finalGrade = 5;
            }

            return {
                ...att,
                // score = número de aciertos, grade = calificación 0..5 con decimales tras penalización
                score: typeof att.score === 'number' ? att.score : correctCount,
                grade: typeof att.grade === 'number' ? att.grade : finalGrade,
                percentage: typeof att.percentage === 'number' ? att.percentage : percentage,
                hint_uses: hintUses,
                fifty_fifty_uses: fiftyUses,
                total_penalty: totalPenalty,
                status_label: statusLabel,
            };
        });
    }

    function exportResultsToCsv(rows) {
        const headers = [
            'rank',
            'full_name',
            'document_number',
            'score',
            'percentage',
            'grade',
            'status_label',
            'hint_uses',
            'fifty_fifty_uses',
            'total_penalty',
            'submitted_at'
        ];

        const lines = [headers.join(',')];

        rows.forEach((row, index) => {
            const cols = [
                index + 1,
                escapeCsv(row.participants?.full_name || ''),
                escapeCsv(row.participants?.document_number || ''),
                row.score ?? '',
                row.percentage ?? '',
                row.grade ?? '',
                escapeCsv(row.status_label || ''),
                row.hint_uses ?? 0,
                row.fifty_fifty_uses ?? 0,
                row.total_penalty ?? 0,
                row.submitted_at || ''
            ];
            lines.push(cols.join(','));
        });

        const csvContent = lines.join('\n');
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `resultados-quiz-${Date.now()}.csv`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    }

    function escapeCsv(value) {
        const str = String(value ?? '');
        if (str.includes('"') || str.includes(',') || str.includes('\n')) {
            return '"' + str.replace(/"/g, '""') + '"';
        }
        return str;
    }

    // --- QUIZ CONTROL LOGIC ---
    
    async function startQuiz() {
        if (!currentQuiz) return;

        const startTime = new Date();
        const endTime = new Date(startTime.getTime() + currentQuiz.duration_minutes * 60000);

        // 1. Update quiz status to 'active'
        const { error: quizUpdateError } = await supabase
            .from('quizzes')
            .update({ status: 'active', start_at: startTime.toISOString(), end_at: endTime.toISOString() })
            .eq('id', currentQuiz.id);

        if (quizUpdateError) {
            showToast('Error al actualizar el estado del quiz.', 'error');
            return;
        }

        // 2. Create or update quiz session to trigger realtime
        const { error: sessionError } = await supabase
            .from('quiz_sessions')
            .upsert({ 
                quiz_id: currentQuiz.id, 
                is_live: true, 
                started_at: startTime.toISOString(),
                ends_at: endTime.toISOString(),
                updated_at: new Date().toISOString()
            }, { onConflict: 'quiz_id' });

        if (sessionError) {
            showToast('Error al iniciar la sesión del quiz.', 'error');
            // Revert quiz status if session fails?
            return;
        }

        // Actualizar estado local para que el temporizador automático funcione correctamente
        currentQuiz = {
            ...currentQuiz,
            status: 'active',
            start_at: startTime.toISOString(),
            end_at: endTime.toISOString(),
        };

        // Programar finalización automática en el cliente admin
        if (autoEndTimeoutId) {
            clearTimeout(autoEndTimeoutId);
        }
        const msUntilEnd = Math.max(0, endTime.getTime() - Date.now());
        autoEndTimeoutId = setTimeout(() => {
            // Solo intentar finalizar si el quiz sigue siendo el mismo
            if (currentQuiz && currentQuiz.id) {
                endQuiz();
            }
        }, msUntilEnd);

        showToast('¡El quiz ha comenzado!', 'success');
        navigateToView('dashboard');
    }

    async function endQuiz() {
        if (!currentQuiz) return;

        if (autoEndTimeoutId) {
            clearTimeout(autoEndTimeoutId);
            autoEndTimeoutId = null;
        }

        // 1. Update quiz status
        const { error: quizUpdateError } = await supabase
            .from('quizzes')
            .update({ status: 'finished', end_at: new Date().toISOString() })
            .eq('id', currentQuiz.id);
        
        if (quizUpdateError) {
            showToast('Error al finalizar el quiz.', 'error');
            return;
        }

        // 2. Update session
        const { error: sessionError } = await supabase
            .from('quiz_sessions')
            .update({ is_live: false, ends_at: new Date().toISOString() })
            .eq('quiz_id', currentQuiz.id);

        if (sessionError) {
            showToast('Error al finalizar la sesión.', 'error');
            return;
        }

        showToast('El quiz ha finalizado. Ahora puedes publicar los resultados.', 'success');
        navigateToView('dashboard');
        // Here you would trigger the calculation of scores and feedback
    }

    async function publishResults() {
        if (!currentQuiz) return;

        const { error } = await supabase
            .from('quizzes')
            .update({ status: 'results_published', results_published: true })
            .eq('id', currentQuiz.id);

        if (error) {
            showToast('Error al publicar los resultados.', 'error');
            return;
        }
        
        showToast('¡Resultados publicados!', 'success');
        navigateToView('dashboard');
    }


    // --- INITIAL CHECK ---
    (async () => {
        const { session } = await getSession();
        if (session?.user) {
            const userIsAdmin = await isAdmin(session.user.id);
            if (userIsAdmin) {
                currentUser = session.user;
                setupAdminPanel();
            } else {
                showLoginPanel();
                await signOutAdmin();
            }
        } else {
            showLoginPanel();
        }
    })();
});
