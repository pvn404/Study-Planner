(() => {
    'use strict';

    const DB_NAME = 'study-flow-planner';
    const DB_VERSION = 1;
    const STORE_NAME = 'plans';
    const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
    const $ = (selector) => document.querySelector(selector);

    const elements = {
        planSelect: $('#plan-select'),
        plannerView: $('#planner-view'),
        emptyState: $('#empty-state'),
        planDialog: $('#plan-dialog'),
        addTopicsDialog: $('#add-topics-dialog'),
        topicFormList: $('#topic-form-list'),
        addTopicFormList: $('#add-topic-form-list'),
        topicList: $('#topic-list'),
        calendarDays: $('#calendar-days'),
        proofInput: $('#proof-file-input'),
        status: $('#status-message')
    };

    let database;
    let plans = [];
    let activePlanId = null;
    let selectedDate = dateKey(new Date());
    let calendarCursor = new Date();
    let pendingProof = null;
    let openGuideIds = new Set();

    function openDatabase() {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open(DB_NAME, DB_VERSION);
            request.onupgradeneeded = () => {
                const db = request.result;
                if (!db.objectStoreNames.contains(STORE_NAME)) {
                    db.createObjectStore(STORE_NAME, { keyPath: 'id' });
                }
            };
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error || new Error('Could not open browser storage.'));
        });
    }

    function storeRequest(mode, operation) {
        return new Promise((resolve, reject) => {
            const transaction = database.transaction(STORE_NAME, mode);
            const request = operation(transaction.objectStore(STORE_NAME));
            let result;
            request.onsuccess = () => {
                result = request.result;
            };
            request.onerror = () => reject(request.error || new Error('Could not save your plan.'));
            transaction.oncomplete = () => resolve(result);
            transaction.onerror = () => reject(transaction.error || new Error('Could not save your plan.'));
            transaction.onabort = () => reject(transaction.error || new Error('The storage operation was interrupted.'));
        });
    }

    const getAllPlans = () => storeRequest('readonly', store => store.getAll());
    const savePlan = plan => storeRequest('readwrite', store => store.put(plan));
    const removePlan = id => storeRequest('readwrite', store => store.delete(id));

    function dateKey(date) {
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    }

    function fromDateKey(key) {
        const [year, month, day] = key.split('-').map(Number);
        return new Date(year, month - 1, day);
    }

    function shiftDate(key, amount) {
        const date = fromDateKey(key);
        date.setDate(date.getDate() + amount);
        return dateKey(date);
    }

    function formatDate(key, options = { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) {
        return fromDateKey(key).toLocaleDateString(undefined, options);
    }

    function escapeHTML(value) {
        return String(value ?? '').replace(/[&<>"']/g, character => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        })[character]);
    }

    function newId() {
        return typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    }

    function activePlan() {
        return plans.find(plan => plan.id === activePlanId) || null;
    }

    function showStatus(message, isError = true) {
        elements.status.textContent = message;
        elements.status.style.color = isError ? '#ac5360' : '#39876d';
    }

    function render() {
        const plan = activePlan();
        const today = new Date();
        $('#today-label').textContent = today.toLocaleDateString(undefined, {
            weekday: 'long', month: 'long', day: 'numeric'
        });

        elements.planSelect.innerHTML = plans.length
            ? plans.map(item => `<option value="${escapeHTML(item.id)}" ${item.id === activePlanId ? 'selected' : ''}>${escapeHTML(item.title)}</option>`).join('')
            : '<option value="">No plans yet</option>';

        elements.emptyState.hidden = !!plan;
        elements.plannerView.hidden = !plan;
        $('#top-create-button').hidden = !plan;
        if (!plan) {
            $('#page-title').textContent = 'Your study space';
            return;
        }

        $('#page-title').textContent = plan.title;
        $('#focus-plan-title').textContent = plan.title;
        $('#focus-plan-exam').textContent = plan.examDate
            ? `Exam date · ${formatDate(plan.examDate, { month: 'short', day: 'numeric', year: 'numeric' })}`
            : `${plan.duration} study days`;
        $('#days-count').textContent = plan.duration;
        const endDate = shiftDate(plan.startDate, plan.duration - 1);
        $('#plan-dates').textContent = `${formatDate(plan.startDate, { month: 'short', day: 'numeric' })} – ${formatDate(endDate, { month: 'short', day: 'numeric' })}`;
        const subtopics = plan.topics.flatMap(topic => topic.subtopics || []);
        const completed = subtopics.filter(subtopic => subtopic.completedAt).length;
        const total = subtopics.length;
        const percentage = total ? Math.round(completed / total * 100) : 0;
        $('#progress-value').textContent = `${percentage}%`;
        $('#progress-count').textContent = `${completed} of ${total} ${total === 1 ? 'subtopic' : 'subtopics'} complete`;
        $('#progress-fill').style.width = `${percentage}%`;
        $('.progress-track').setAttribute('aria-valuenow', String(percentage));
        $('#remaining-count').textContent = total - completed;
        renderCalendar(plan);
        renderTopics(plan);
    }

    function renderCalendar(plan) {
        const year = calendarCursor.getFullYear();
        const month = calendarCursor.getMonth();
        $('#calendar-month').textContent = calendarCursor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

        const firstWeekday = new Date(year, month, 1).getDay();
        const daysInMonth = new Date(year, month + 1, 0).getDate();
        const slots = Math.ceil((firstWeekday + daysInMonth) / 7) * 7;
        const todayKey = dateKey(new Date());
        const counts = new Map();
        plan.topics.forEach(topic => {
            const current = counts.get(topic.date) || { total: 0, done: 0 };
            current.total += 1;
            if (topic.subtopics.length && topic.subtopics.every(subtopic => subtopic.completedAt)) current.done += 1;
            counts.set(topic.date, current);
        });

        let markup = '';
        for (let index = 0; index < slots; index += 1) {
            const dayNumber = index - firstWeekday + 1;
            const date = new Date(year, month, dayNumber);
            const key = dateKey(date);
            const inMonth = dayNumber >= 1 && dayNumber <= daysInMonth;
            const summary = counts.get(key);
            const classes = ['calendar-day'];
            if (!inMonth) classes.push('outside-month');
            if (key === selectedDate) classes.push('selected');
            if (key === todayKey) classes.push('today');
            const dots = summary ? `<span class="day-dots" aria-hidden="true">${Array.from({ length: Math.min(summary.total, 4) }, (_, dotIndex) => `<i class="day-dot ${dotIndex < summary.done ? 'done' : ''}"></i>`).join('')}</span>` : '';
            const label = `${formatDate(key, { weekday: 'long', month: 'long', day: 'numeric' })}${summary ? `, ${summary.total} topics planned, ${summary.done} with all subtopics complete` : ''}`;
            markup += `<button type="button" class="${classes.join(' ')}" data-date="${key}" aria-label="${escapeHTML(label)}" aria-pressed="${key === selectedDate}"><span class="day-number">${date.getDate()}</span>${dots}</button>`;
        }
        elements.calendarDays.innerHTML = markup;
    }

    function renderTopics(plan) {
        const topics = plan.topics.filter(topic => topic.date === selectedDate)
            .sort((a, b) => a.time.localeCompare(b.time));
        const inRange = selectedDate >= plan.startDate && selectedDate <= shiftDate(plan.startDate, plan.duration - 1);
        $('#add-topic-button').disabled = !inRange;
        $('#selected-date-heading').textContent = formatDate(selectedDate);
        $('#selected-date-subtitle').textContent = inRange
            ? `${topics.length} ${topics.length === 1 ? 'topic' : 'topics'} planned for this day`
            : 'This date is outside your plan dates. Select a date within the plan to assign topics.';

        if (!topics.length) {
            elements.topicList.innerHTML = `<div class="empty-day">No topics planned for this day yet. Add one whenever you are ready.</div>`;
            return;
        }

        elements.topicList.innerHTML = topics.map(topic => {
            const subtopics = topic.subtopics || [];
            const timeLabel = topic.time
                ? new Date(`2000-01-01T${topic.time}`).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
                : 'No time set';
            const menu = openGuideIds.has(topic.id) ? `
                <div class="topic-menu">
                    <section>
                        <h4 class="topic-menu-heading">Study guide</h4>
                        <div class="topic-content">${escapeHTML(topic.content || '')}</div>
                    </section>
                    <section>
                        <h4 class="topic-menu-heading">Subtopics · ${subtopics.filter(subtopic => subtopic.completedAt).length}/${subtopics.length} complete</h4>
                        ${subtopics.length ? `<div class="subtopic-list">${subtopics.map(subtopic => {
                            const completed = Boolean(subtopic.completedAt);
                            const completedLabel = completed ? new Date(subtopic.completedAt).toLocaleString([], {
                                month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit'
                            }) : '';
                            const proof = completed && subtopic.proofImage
                                ? `<div class="subtopic-proof"><img src="${subtopic.proofImage}" alt="Photo proof for ${escapeHTML(subtopic.title)}"><span>Completed ${escapeHTML(completedLabel)}<br><a href="${subtopic.proofImage}" download="study-proof-${escapeHTML(subtopic.id)}.jpg">Open photo proof</a></span></div>`
                                : completed
                                    ? `<div class="subtopic-proof">Completed ${escapeHTML(completedLabel)} · No photo saved</div>`
                                    : '';
                            return `<div class="subtopic-row ${completed ? 'completed' : ''}">
                                <label class="subtopic-heading">
                                    <input class="subtopic-check" type="checkbox" data-topic-id="${escapeHTML(topic.id)}" data-subtopic-id="${escapeHTML(subtopic.id)}" aria-label="Mark ${escapeHTML(subtopic.title)} complete" ${completed ? 'checked' : ''}>
                                    <span class="subtopic-title">${escapeHTML(subtopic.title)}</span>
                                </label>
                                ${proof}
                            </div>`;
                        }).join('')}</div>` : '<p class="subtopic-empty">No subtopics yet. Add smaller steps for this topic below.</p>'}
                        <form class="subtopic-add-form" data-topic-id="${escapeHTML(topic.id)}">
                            <input name="subtopicTitle" type="text" maxlength="120" placeholder="Add a subtopic or study task" aria-label="New subtopic" required>
                            <button type="submit">＋ Add subtopic</button>
                        </form>
                    </section>
                </div>` : '';
            return `<article class="topic-card">
                <div class="topic-main">
                    <div class="topic-title-row"><h3 class="topic-title">${escapeHTML(topic.title)}</h3>${topic.subject ? `<span class="subject-tag">${escapeHTML(topic.subject)}</span>` : ''}</div>
                    <div class="topic-meta"><span>◷ ${escapeHTML(timeLabel)}</span><span>Day ${topic.dayNumber} of ${plan.duration}</span><span>${subtopics.length} ${subtopics.length === 1 ? 'subtopic' : 'subtopics'}</span></div>
                </div>
                <div class="topic-actions"><button type="button" class="topic-action guide-toggle" data-topic-id="${escapeHTML(topic.id)}">${openGuideIds.has(topic.id) ? 'Close topic' : 'Open topic'}</button></div>
                ${menu}
            </article>`;
        }).join('');
    }

    function makeTopicRow(container, duration, topic = {}) {
        const row = document.createElement('div');
        row.className = 'topic-form-row';
        const currentDay = Math.max(1, Math.min(Number(topic.dayNumber) || 1, duration));
        const dayOptions = Array.from({ length: duration }, (_, index) =>
            `<option value="${index + 1}" ${index + 1 === currentDay ? 'selected' : ''}>Day ${index + 1}</option>`
        ).join('');
        row.innerHTML = `<div class="topic-form-top">
            <input name="topicTitle" type="text" maxlength="100" placeholder="Topic name *" value="${escapeHTML(topic.title || '')}" required aria-label="Topic name">
            <input name="subject" type="text" maxlength="50" placeholder="Subject" value="${escapeHTML(topic.subject || '')}" aria-label="Subject">
            <select name="dayNumber" aria-label="Plan day">${dayOptions}</select>
            <button type="button" class="remove-row" aria-label="Remove topic">×</button>
        </div>
        <div class="topic-form-top topic-extra-row">
            <input name="time" type="time" value="${escapeHTML(topic.time || '09:00')}" aria-label="Study time">
            <span class="time-label">Study time</span>
        </div>
        <textarea name="content" maxlength="5000" placeholder="Study guide / notes: key ideas, chapters, questions to practise..." aria-label="Study guide">${escapeHTML(topic.content || '')}</textarea>`;
        row.querySelector('.remove-row').addEventListener('click', () => {
            if (container.querySelectorAll('.topic-form-row').length > 1) row.remove();
            else row.querySelector('[name="topicTitle"]').value = '';
        });
        container.appendChild(row);
    }

    function readTopics(container, planStartDate, duration) {
        return Array.from(container.querySelectorAll('.topic-form-row')).map(row => {
            const dayNumber = Number(row.querySelector('[name="dayNumber"]').value);
            return {
                id: newId(),
                title: row.querySelector('[name="topicTitle"]').value.trim(),
                subject: row.querySelector('[name="subject"]').value.trim(),
                dayNumber,
                date: shiftDate(planStartDate, dayNumber - 1),
                time: row.querySelector('[name="time"]').value,
                content: row.querySelector('[name="content"]').value.trim(),
                subtopics: []
            };
        }).filter(topic => topic.title && topic.dayNumber >= 1 && topic.dayNumber <= duration);
    }

    function openCreateDialog() {
        const form = $('#plan-form');
        form.reset();
        $('#start-date').value = dateKey(new Date());
        $('#duration').value = 14;
        $('#form-error').textContent = '';
        elements.topicFormList.innerHTML = '';
        makeTopicRow(elements.topicFormList, 14);
        elements.planDialog.showModal();
    }

    function updateTopicDayOptions() {
        const duration = Math.max(1, Math.min(365, Number($('#duration').value) || 1));
        elements.topicFormList.querySelectorAll('select[name="dayNumber"]').forEach(select => {
            const selected = Math.min(Number(select.value) || 1, duration);
            select.innerHTML = Array.from({ length: duration }, (_, index) =>
                `<option value="${index + 1}" ${index + 1 === selected ? 'selected' : ''}>Day ${index + 1}</option>`
            ).join('');
        });
    }

    async function handleCreatePlan(event) {
        event.preventDefault();
        const title = $('#exam-title').value.trim();
        const startDate = $('#start-date').value;
        const duration = Number($('#duration').value);
        const examDate = $('#exam-date').value;
        const topics = readTopics(elements.topicFormList, startDate, duration);
        if (!title || !startDate || !Number.isInteger(duration) || duration < 1 || duration > 365) {
            $('#form-error').textContent = 'Enter a heading, start date, and a plan length between 1 and 365 days.';
            return;
        }
        if (examDate && examDate < startDate) {
            $('#form-error').textContent = 'The exam date cannot be before the plan start date.';
            return;
        }
        if (!topics.length) {
            $('#form-error').textContent = 'Add at least one topic with a name.';
            return;
        }
        const plan = { id: newId(), title, startDate, duration, examDate, topics, createdAt: new Date().toISOString() };
        try {
            await savePlan(plan);
            plans.push(plan);
            activePlanId = plan.id;
            selectedDate = startDate;
            calendarCursor = fromDateKey(startDate);
            openGuideIds.clear();
            elements.planDialog.close();
            showStatus('Your plan has been saved on this device.', false);
            render();
        } catch (error) {
            $('#form-error').textContent = `Could not save your plan: ${error.message}`;
        }
    }

    function openAddTopicsDialog() {
        const plan = activePlan();
        if (!plan) return;
        elements.addTopicFormList.innerHTML = '';
        $('#add-form-error').textContent = '';
        makeTopicRow(elements.addTopicFormList, plan.duration, { date: selectedDate });
        const offset = Math.round((fromDateKey(selectedDate) - fromDateKey(plan.startDate)) / 86400000);
        elements.addTopicFormList.querySelector('[name="dayNumber"]').value = String(Math.max(1, Math.min(plan.duration, offset + 1)));
        elements.addTopicsDialog.showModal();
    }

    async function handleAddTopics(event) {
        event.preventDefault();
        const plan = activePlan();
        if (!plan) return;
        const newTopics = readTopics(elements.addTopicFormList, plan.startDate, plan.duration);
        if (!newTopics.length) {
            $('#add-form-error').textContent = 'Add at least one topic with a name.';
            return;
        }
        try {
            plan.topics.push(...newTopics);
            await savePlan(plan);
            elements.addTopicsDialog.close();
            showStatus(`${newTopics.length} ${newTopics.length === 1 ? 'topic' : 'topics'} added to your plan.`, false);
            render();
        } catch (error) {
            plan.topics = plan.topics.filter(topic => !newTopics.some(item => item.id === topic.id));
            $('#add-form-error').textContent = `Could not save the topics: ${error.message}`;
        }
    }

    function imageToDataURL(file) {
        return new Promise((resolve, reject) => {
            if (!file || !file.type.startsWith('image/')) {
                reject(new Error('Choose an image file for your proof.'));
                return;
            }
            if (file.size > MAX_PHOTO_BYTES) {
                reject(new Error('Choose a photo smaller than 10 MB.'));
                return;
            }
            const reader = new FileReader();
            reader.onerror = () => reject(new Error('The photo could not be read.'));
            reader.onload = () => {
                const image = new Image();
                image.onerror = () => reject(new Error('The selected file is not a readable image.'));
                image.onload = () => {
                    const maxSide = 1280;
                    const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
                    const canvas = document.createElement('canvas');
                    canvas.width = Math.max(1, Math.round(image.width * scale));
                    canvas.height = Math.max(1, Math.round(image.height * scale));
                    const context = canvas.getContext('2d');
                    if (!context) {
                        reject(new Error('Photo processing is not available in this browser.'));
                        return;
                    }
                    context.drawImage(image, 0, 0, canvas.width, canvas.height);
                    resolve(canvas.toDataURL('image/jpeg', 0.78));
                };
                image.src = reader.result;
            };
            reader.readAsDataURL(file);
        });
    }

    async function handleProofSelection() {
        const file = elements.proofInput.files && elements.proofInput.files[0];
        const target = pendingProof;
        pendingProof = null;
        elements.proofInput.value = '';
        if (!file || !target) {
            render();
            return;
        }
        const plan = activePlan();
        const topic = plan && plan.topics.find(item => item.id === target.topicId);
        const subtopic = topic && topic.subtopics.find(item => item.id === target.subtopicId);
        if (!topic || !subtopic) return;
        showStatus('Saving your photo proof…', false);
        const previous = { completedAt: subtopic.completedAt, proofImage: subtopic.proofImage };
        try {
            subtopic.proofImage = await imageToDataURL(file);
            subtopic.completedAt = new Date().toISOString();
            await savePlan(plan);
            showStatus('Subtopic completed. Its photo, date, and time have been saved.', false);
        } catch (error) {
            Object.assign(subtopic, previous);
            showStatus(error.message);
        }
        render();
    }

    async function handleSubtopicCheck(event) {
        const checkbox = event.target.closest('.subtopic-check');
        if (!checkbox) return;
        const plan = activePlan();
        const topic = plan && plan.topics.find(item => item.id === checkbox.dataset.topicId);
        const subtopic = topic && topic.subtopics.find(item => item.id === checkbox.dataset.subtopicId);
        if (!topic || !subtopic) return;
        if (checkbox.checked) {
            pendingProof = { topicId: topic.id, subtopicId: subtopic.id };
            elements.proofInput.click();
            return;
        }
        if (!window.confirm('Uncheck this subtopic and remove its completion date and photo proof?')) {
            render();
            return;
        }
        const previous = { completedAt: subtopic.completedAt, proofImage: subtopic.proofImage };
        subtopic.completedAt = null;
        subtopic.proofImage = null;
        try {
            await savePlan(plan);
            showStatus('Subtopic marked as not complete. Its proof has been removed.', false);
        } catch (error) {
            Object.assign(subtopic, previous);
            showStatus(`Could not update this subtopic: ${error.message}`);
        }
        render();
    }

    async function handleAddSubtopic(event) {
        const form = event.target.closest('.subtopic-add-form');
        if (!form) return;
        event.preventDefault();
        const plan = activePlan();
        const topic = plan && plan.topics.find(item => item.id === form.dataset.topicId);
        const title = form.elements.subtopicTitle.value.trim();
        if (!plan || !topic || !title) return;
        const subtopic = { id: newId(), title, completedAt: null, proofImage: null };
        topic.subtopics.push(subtopic);
        try {
            await savePlan(plan);
            showStatus('Subtopic added.', false);
            render();
        } catch (error) {
            topic.subtopics = topic.subtopics.filter(item => item.id !== subtopic.id);
            showStatus(`Could not add the subtopic: ${error.message}`);
        }
    }

    function migrateLegacyTopicCompletions(plan) {
        let changed = false;
        plan.topics.forEach(topic => {
            if (!Array.isArray(topic.subtopics)) {
                topic.subtopics = [];
                changed = true;
            }
            if (topic.completedAt) {
                topic.subtopics.unshift({
                    id: newId(),
                    title: 'Previous completion',
                    completedAt: topic.completedAt,
                    proofImage: topic.proofImage || null
                });
                changed = true;
            }
            if ('completedAt' in topic || 'proofImage' in topic) {
                delete topic.completedAt;
                delete topic.proofImage;
                changed = true;
            }
        });
        return changed;
    }

    async function deleteActivePlan() {
        const plan = activePlan();
        if (!plan || !window.confirm(`Delete "${plan.title}" and all its subtopic progress and photo proof? This cannot be undone.`)) return;
        try {
            await removePlan(plan.id);
            plans = plans.filter(item => item.id !== plan.id);
            activePlanId = plans.length ? plans[0].id : null;
            selectedDate = activePlan() ? activePlan().startDate : dateKey(new Date());
            calendarCursor = fromDateKey(selectedDate);
            openGuideIds.clear();
            showStatus('Plan deleted.', false);
            render();
        } catch (error) {
            showStatus(`Could not delete the plan: ${error.message}`);
        }
    }

    function changeMonth(amount) {
        calendarCursor = new Date(calendarCursor.getFullYear(), calendarCursor.getMonth() + amount, 1);
        renderCalendar(activePlan());
    }

    function closeDialogFrom(event) {
        const button = event.target.closest('.close-dialog, .cancel-dialog');
        if (button) button.closest('dialog').close();
    }

    function addRowTo(container, duration) {
        makeTopicRow(container, duration);
    }

    function attachEvents() {
        $('#new-plan-button').addEventListener('click', openCreateDialog);
        $('#top-create-button').addEventListener('click', openCreateDialog);
        $('#empty-create-button').addEventListener('click', openCreateDialog);
        $('#plan-form').addEventListener('submit', handleCreatePlan);
        $('#add-topics-form').addEventListener('submit', handleAddTopics);
        $('#add-topic-row').addEventListener('click', () => addRowTo(elements.topicFormList, Math.max(1, Math.min(365, Number($('#duration').value) || 1))));
        $('#add-more-topic-row').addEventListener('click', () => addRowTo(elements.addTopicFormList, activePlan()?.duration || 1));
        $('#duration').addEventListener('input', updateTopicDayOptions);
        $('#add-topic-button').addEventListener('click', openAddTopicsDialog);
        $('#previous-month').addEventListener('click', () => changeMonth(-1));
        $('#next-month').addEventListener('click', () => changeMonth(1));
        $('#delete-plan-button').addEventListener('click', deleteActivePlan);
        elements.planSelect.addEventListener('change', () => {
            activePlanId = elements.planSelect.value || null;
            const plan = activePlan();
            if (plan) {
                selectedDate = plan.startDate;
                calendarCursor = fromDateKey(selectedDate);
            }
            openGuideIds.clear();
            render();
        });
        elements.calendarDays.addEventListener('click', event => {
            const button = event.target.closest('[data-date]');
            if (!button) return;
            selectedDate = button.dataset.date;
            renderCalendar(activePlan());
            renderTopics(activePlan());
        });
        elements.topicList.addEventListener('click', event => {
            const button = event.target.closest('.guide-toggle');
            if (!button) return;
            const { topicId } = button.dataset;
            if (openGuideIds.has(topicId)) openGuideIds.delete(topicId);
            else openGuideIds.add(topicId);
            renderTopics(activePlan());
        });
        elements.topicList.addEventListener('change', handleSubtopicCheck);
        elements.topicList.addEventListener('submit', handleAddSubtopic);
        elements.proofInput.addEventListener('change', handleProofSelection);
        document.addEventListener('click', closeDialogFrom);
    }

    async function init() {
        attachEvents();
        try {
            database = await openDatabase();
            plans = await getAllPlans();
            for (const plan of plans) {
                if (migrateLegacyTopicCompletions(plan)) await savePlan(plan);
            }
            plans.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
            activePlanId = plans.length ? plans[plans.length - 1].id : null;
            if (activePlan()) {
                selectedDate = activePlan().startDate;
                calendarCursor = fromDateKey(selectedDate);
            }
            render();
        } catch (error) {
            showStatus(`Browser storage is unavailable: ${error.message}. Try a current browser with site storage enabled.`);
        }
    }

    init();
})();
