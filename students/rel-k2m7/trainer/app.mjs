import { EXERCISES, TARGET_LABELS, TRAINER_MODULE } from './exercises.mjs';
import { assessAnswer } from './checker.mjs';
import {getProfile,progressKey,reportSession,flushOutbox,reportingStatus,hasReportingConsent,stopReporting} from './progress.mjs';

const PROFILE=getProfile();
const NAME=PROFILE==='ruslan'?'Руслан':'Елена';
const STORAGE_KEY=progressKey(PROFILE);
const BASE_SESSION_SIZE = 10;
const MAX_SESSION_SIZE = 12;
const MAX_DUE_REVIEWS = 2;
const REVIEW_INTERVALS = [1, 3, 7];

const $ = (id) => document.getElementById(id);
const exerciseById = Object.fromEntries(EXERCISES.map((exercise) => [exercise.id, exercise]));
const screens = ['homeScreen', 'trainingScreen', 'resultScreen'];
const typeLabels = {
  choice: 'Выбор формы', build: 'Собери предложение', translate: 'Перевод',
  correct: 'Исправь ошибку', question: 'Придумай вопрос', dialogue: 'Закончи диалог',
  contrast: 'Две ситуации',
};

const PRAISE_FIRST_TRY = [
  'Bravissima!', 'Ottimo lavoro!', 'Perfetto!', 'Proprio così!',
  'Esatto!', 'Ben fatto!', 'Molto bene!', 'Ottima risposta!',
];
const PRAISE_AFTER_RETRY = [
  'Bene, ora sì!', 'Brava, ci sei arrivata!', 'Ecco, così va bene!',
  'Ottimo, hai trovato la risposta!', 'Esatto, adesso è giusto!',
  'Molto bene, hai corretto la frase!',
];

function praiseFor(exercise, result) {
  // Consistent across page reloads, varied between exercises.
  const hash = [...exercise.id].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) >>> 0, 0);
  const variants = result.firstCorrect ? PRAISE_FIRST_TRY : PRAISE_AFTER_RETRY;
  const phrase=variants[hash % variants.length];return PROFILE==='ruslan'?phrase.replace('Bravissima','Bravissimo').replace('Brava,','Bravo,').replace('arrivata','arrivato'):phrase;
}

function emptyState() {
  return {
    schemaVersion: 1,
    lastSessionDate: null,
    completed: {},
    reviews: {},
    history: [],
    teacherReview: [],
    activeSession: null,
  };
}

let storageAvailable = true;
let state = loadState();
let selectedChoice = '';
let builtTokens = [];
let shuffledTokens = [];
let activeInputs = [];

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyState();
    const saved = JSON.parse(raw);
    if (!saved || typeof saved !== 'object' || Array.isArray(saved) || saved.schemaVersion !== 1) return emptyState();
    const clean = emptyState();
    clean.lastSessionDate = typeof saved.lastSessionDate === 'string' ? saved.lastSessionDate : null;
    clean.completed = saved.completed && typeof saved.completed === 'object' && !Array.isArray(saved.completed) ? saved.completed : {};
    clean.reviews = saved.reviews && typeof saved.reviews === 'object' && !Array.isArray(saved.reviews) ? saved.reviews : {};
    clean.history = Array.isArray(saved.history) ? saved.history : [];
    clean.teacherReview = Array.isArray(saved.teacherReview) ? saved.teacherReview : [];
    if (saved.activeSession && typeof saved.activeSession === 'object' && Array.isArray(saved.activeSession.queue)
      && saved.activeSession.results && typeof saved.activeSession.results === 'object') {
      clean.activeSession = saved.activeSession;
    }
    return clean;
  } catch (error) {
    storageAvailable = false;
    return emptyState();
  }
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (error) {
    storageAvailable = false;
    $('storageNotice').textContent = 'Локальное сохранение недоступно: прогресс сохранится только до закрытия страницы.';
  }
}

function localDate(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function addDays(dateString, days) {
  const date = new Date(`${dateString}T12:00:00`);
  date.setDate(date.getDate() + days);
  return localDate(date);
}

function shuffle(items) {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const next = Math.floor(Math.random() * (index + 1));
    [copy[index], copy[next]] = [copy[next], copy[index]];
  }
  return copy;
}

function targetFamily(target) {
  if (target.includes('contrast')) return target.endsWith('singular') ? 'singular' : 'plural';
  if (target.includes('singular')) return 'singular';
  return 'plural';
}

function targetKind(target) {
  if (target.startsWith('contrast')) return 'contrast';
  if (target.includes('esserci')) return 'esserci';
  return 'essere';
}

function targetMatches(first, second) {
  if (first === second) return true;
  if (targetFamily(first) !== targetFamily(second)) return false;
  return first.startsWith('contrast') || second.startsWith('contrast');
}

function rankedPool(type, usedIds = new Set()) {
  return shuffle(EXERCISES.filter((exercise) => exercise.type === type && !usedIds.has(exercise.id)))
    .sort((first, second) => {
      const firstSeen = state.completed[first.id]?.timesSeen || 0;
      const secondSeen = state.completed[second.id]?.timesSeen || 0;
      return firstSeen - secondSeen || first.difficulty - second.difficulty;
    });
}

function dueTargets(includeAll = false) {
  const today = localDate();
  return Object.entries(state.reviews)
    .filter(([, review]) => includeAll || review.nextSession || review.dueDate <= today)
    .sort(([, first], [, second]) => (first.dueDate || '').localeCompare(second.dueDate || ''))
    .map(([target]) => target);
}

function findExerciseForTarget(target, usedIds) {
  const exact = shuffle(EXERCISES.filter((exercise) => exercise.target === target && !usedIds.has(exercise.id)));
  const related = shuffle(EXERCISES.filter((exercise) => targetMatches(exercise.target, target) && !usedIds.has(exercise.id)));
  const candidates = exact.length ? exact : related;
  return candidates.sort((first, second) => (state.completed[first.id]?.timesSeen || 0) - (state.completed[second.id]?.timesSeen || 0))[0];
}

function buildNormalQueue() {
  const used = new Set();
  const queue = [];
  const plan = ['choice', 'build', 'translate', 'correct', 'translate', 'question', 'build', 'dialogue', 'translate', 'contrast'];
  plan.forEach((type) => {
    const exercise = rankedPool(type, used)[0];
    if (exercise) {
      used.add(exercise.id);
      queue.push({ id: exercise.id, source: 'base' });
    }
  });

  dueTargets().slice(0, MAX_DUE_REVIEWS).forEach((target) => {
    const exercise = findExerciseForTarget(target, used);
    if (exercise && queue.length < MAX_SESSION_SIZE) {
      used.add(exercise.id);
      const position = Math.min(queue.length, 2 + Math.floor(Math.random() * Math.max(1, queue.length - 2)));
      queue.splice(position, 0, { id: exercise.id, source: 'due-review', reviewTarget: target });
    }
  });
  return queue;
}

function buildMoreQueue() {
  // Prefer questions not shown in the previous session. Old progress is kept.
  const previous = state.history[state.history.length - 1];
  const recentIds = Array.isArray(previous?.exerciseIds)
    ? previous.exerciseIds
    : EXERCISES.filter((exercise) => state.completed[exercise.id]?.lastSeen === localDate()).map((exercise) => exercise.id);
  const recent = new Set(recentIds);
  const used = new Set();
  const queue = [];
  const plan = ['translate', 'build', 'correct', 'question', 'translate', 'dialogue', 'contrast', 'translate', 'build', 'contrast'];

  function append(exercise) {
    if (!exercise || used.has(exercise.id)) return;
    used.add(exercise.id);
    queue.push({ id: exercise.id, source: 'base' });
  }

  plan.forEach((type) => {
    append(rankedPool(type, new Set([...used, ...recent]))[0]);
  });

  // Fill missing slots with other unfamiliar tasks, then recycle only if needed.
  while (queue.length < BASE_SESSION_SIZE) {
    const unseen = shuffle(EXERCISES.filter((exercise) => !used.has(exercise.id) && !recent.has(exercise.id)))
      .sort((first, second) => (state.completed[first.id]?.timesSeen || 0) - (state.completed[second.id]?.timesSeen || 0)
        || first.difficulty - second.difficulty);
    const fallback = unseen[0] || shuffle(EXERCISES.filter((exercise) => !used.has(exercise.id)))
      .sort((first, second) => (state.completed[first.id]?.timesSeen || 0) - (state.completed[second.id]?.timesSeen || 0))[0];
    if (!fallback) break;
    append(fallback);
  }
  return queue;
}

function buildReviewQueue() {
  const targets = dueTargets(true);
  const used = new Set();
  const queue = [];
  targets.slice(0, 6).forEach((target) => {
    const exercise = findExerciseForTarget(target, used);
    if (exercise) {
      used.add(exercise.id);
      queue.push({ id: exercise.id, source: 'manual-review', reviewTarget: target });
    }
  });
  return queue;
}

function newSession(mode = 'normal') {
  const queue = mode === 'review' ? buildReviewQueue() : mode === 'more' ? buildMoreQueue() : buildNormalQueue();
  if (!queue.length) return false;
  state.activeSession = {
    id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    mode,
    moduleId: TRAINER_MODULE.id,
    startedAt: new Date().toISOString(),
    queue,
    index: 0,
    results: {},
    repeatsAdded: 0,
  };
  saveState();
  showScreen('trainingScreen');
  renderExercise();
  return true;
}

function showScreen(id) {
  screens.forEach((screenId) => { $(screenId).hidden = screenId !== id; });
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function currentEntry() {
  return state.activeSession?.queue[state.activeSession.index];
}

function currentExercise() {
  return exerciseById[currentEntry()?.id];
}

function currentResult() {
  const session = state.activeSession;
  if (!session) return null;
  const key = String(session.index);
  if (!session.results[key]) {
    session.results[key] = { attempts: 0, status: 'new', firstCorrect: false, everTargetError: false, answer: '' };
  }
  return session.results[key];
}

function readAnswer(exercise) {
  if (exercise.type === 'choice') return selectedChoice;
  if (exercise.type === 'build') return builtTokens.map((token) => token.value).join(' ');
  if (exercise.type === 'contrast') return activeInputs.map((input) => input.value.trim());
  return activeInputs[0]?.value.trim() || '';
}

function renderExercise() {
  const session = state.activeSession;
  const exercise = currentExercise();
  if (!session || !exercise) return;

  selectedChoice = '';
  builtTokens = [];
  shuffledTokens = exercise.tokens ? shuffle(exercise.tokens.map((value, index) => ({ value, index }))) : [];
  activeInputs = [];

  const position = session.index + 1;
  $('exercisePosition').textContent = `${position}/${session.queue.length}`;
  $('trainingBar').style.width = `${Math.round((session.index / session.queue.length) * 100)}%`;
  $('exerciseType').textContent = typeLabels[exercise.type];
  $('exerciseTitle').textContent = exercise.type === 'contrast' ? 'Сравни две ситуации' : typeLabels[exercise.type];
  $('exerciseInstruction').textContent = exercise.instruction;
  $('exercisePrompt').replaceChildren();
  if (exercise.type === 'contrast') {
    exercise.prompts.forEach((prompt) => {
      const paragraph = document.createElement('p');
      paragraph.textContent = prompt;
      $('exercisePrompt').append(paragraph);
    });
  } else {
    $('exercisePrompt').textContent = exercise.prompt;
  }
  $('feedback').hidden = true;
  $('feedback').className = 'feedback';
  $('hintButton').hidden = false;
  $('checkAnswer').hidden = false;
  $('nextExercise').hidden = true;
  $('exerciseWork').replaceChildren();

  if (exercise.type === 'choice') renderChoice(exercise);
  else if (exercise.type === 'build') renderBuilder(exercise);
  else renderTextInputs(exercise);

  const result = currentResult();
  if (result.status === 'retry') showRetryFeedback(exercise, result.lastAccent);
  if (['correct', 'revealed', 'accepted', 'teacher-review'].includes(result.status)) restoreCompletedExercise(exercise, result);
}

function renderChoice(exercise) {
  shuffle(exercise.options).forEach((option) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'choice-button';
    button.textContent = option;
    button.setAttribute('aria-pressed', 'false');
    button.addEventListener('click', () => {
      if (currentResult().status !== 'new' && currentResult().status !== 'retry') return;
      selectedChoice = option;
      document.querySelectorAll('.choice-button').forEach((item) => item.setAttribute('aria-pressed', String(item === button)));
    });
    $('exerciseWork').append(button);
  });
}

function renderBuilder() {
  const built = document.createElement('div');
  built.className = 'built-area token-row';
  built.setAttribute('aria-label', 'Собранное предложение');
  built.id = 'builtAnswer';
  const pool = document.createElement('div');
  pool.className = 'token-row';
  pool.id = 'tokenPool';
  $('exerciseWork').append(built, pool);

  const tools = document.createElement('div');
  tools.className = 'build-tools';
  const undo = document.createElement('button');
  undo.type = 'button';
  undo.textContent = 'Отменить последнее';
  undo.addEventListener('click', () => { builtTokens.pop(); updateBuilder(); });
  const clear = document.createElement('button');
  clear.type = 'button';
  clear.textContent = 'Очистить';
  clear.addEventListener('click', () => { builtTokens = []; updateBuilder(); });
  tools.append(undo, clear);
  $('exerciseWork').append(tools);
  updateBuilder();
}

function updateBuilder() {
  const built = $('builtAnswer');
  const pool = $('tokenPool');
  if (!built || !pool) return;
  built.replaceChildren();
  pool.replaceChildren();
  if (!builtTokens.length) {
    const placeholder = document.createElement('span');
    placeholder.textContent = 'Нажимай на слова по порядку…';
    placeholder.style.color = 'var(--muted)';
    built.append(placeholder);
  }
  builtTokens.forEach((token, position) => {
    const button = wordButton(token.value, () => { builtTokens.splice(position, 1); updateBuilder(); });
    built.append(button);
  });
  shuffledTokens.filter((token) => !builtTokens.some((used) => used.index === token.index)).forEach((token) => {
    pool.append(wordButton(token.value, () => { builtTokens.push(token); updateBuilder(); }));
  });
}

function wordButton(label, action) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'word-token';
  button.textContent = label;
  button.addEventListener('click', action);
  return button;
}

function renderTextInputs(exercise) {
  const count = exercise.type === 'contrast' ? 2 : 1;
  for (let index = 0; index < count; index += 1) {
    const fragment = $('textAnswerTemplate').content.cloneNode(true);
    const field = fragment.querySelector('.answer-field');
    const label = fragment.querySelector('label');
    const input = fragment.querySelector('textarea');
    label.textContent = count === 1 ? 'Твой ответ' : `Ситуация ${index === 0 ? 'A' : 'B'}`;
    input.setAttribute('aria-label', label.textContent);
    fragment.querySelectorAll('[data-char]').forEach((button) => {
      button.addEventListener('click', () => insertCharacter(input, button.dataset.char));
    });
    $('exerciseWork').append(field);
    activeInputs.push(input);
  }
}

function insertCharacter(input, character) {
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? input.value.length;
  input.setRangeText(character, start, end, 'end');
  input.focus();
}

function showFeedback(kind, title, body = '') {
  const feedback = $('feedback');
  feedback.className = `feedback${kind ? ` ${kind}` : ''}`;
  feedback.replaceChildren();
  const strong = document.createElement('strong');
  strong.textContent = title;
  feedback.append(strong);
  if (body) {
    const paragraph = document.createElement('p');
    paragraph.textContent = body;
    feedback.append(paragraph);
  }
  feedback.hidden = false;
}

function showRetryFeedback(exercise, accent = false) {
  if (accent) showFeedback('accent', 'Почти верно — проверь ударение.', 'È и e — разные слова. Нажми кнопку «è» под полем и попробуй ещё раз.');
  else showFeedback('error', 'Попробуй ещё раз.', exercise.hint);
}

function addModelAnswer(exercise) {
  const feedback = $('feedback');
  const model = document.createElement('p');
  model.className = 'model-answer';
  if (exercise.type === 'contrast') model.textContent = `Образец: A. ${exercise.answers[0][0]}  B. ${exercise.answers[1][0]}`;
  else model.textContent = `Образец: ${exercise.answers[0]}`;
  feedback.append(model);
  const explanation = document.createElement('p');
  explanation.textContent = exercise.explanation;
  feedback.append(explanation);
}

function isOpenExercise(exercise) {
  return !['choice', 'build'].includes(exercise.type);
}

function addClassificationActions(exercise, result) {
  if (!isOpenExercise(exercise)) return;
  const actions = document.createElement('div');
  actions.className = 'feedback-actions';
  const accept = document.createElement('button');
  accept.type = 'button';
  accept.textContent = 'Мой вариант тоже правильный';
  accept.addEventListener('click', () => classifyUnlisted(exercise, result, 'accepted'));
  const teacher = document.createElement('button');
  teacher.type = 'button';
  teacher.textContent = 'Нужна проверка преподавателя';
  teacher.addEventListener('click', () => classifyUnlisted(exercise, result, 'teacher-review'));
  actions.append(accept, teacher);
  $('feedback').append(actions);
}

function classifyUnlisted(exercise, result, status) {
  result.status = status;
  result.everTargetError = false;
  removeRepeatFor(exercise.id);
  if (status === 'teacher-review') {
    state.teacherReview.push({ exerciseId: exercise.id, answer: result.answer, date: localDate() });
  }
  saveState();
  showFeedback('', status === 'accepted' ? 'Отмечено как корректный вариант.' : 'Сохранено для проверки преподавателем.', 'Этот ответ не будет записан как ошибка в essere / esserci.');
  addModelAnswer(exercise);
  $('nextExercise').hidden = false;
}

function scheduleInternalRepeat(exercise) {
  const session = state.activeSession;
  if (!session || session.repeatsAdded >= 2) return;
  if (session.queue.some((entry) => entry.repeatOf === exercise.id)) return;
  const desiredPosition = Math.min(session.queue.length, session.index + 2 + Math.floor(Math.random() * 3));
  const existingIndex = session.queue.findIndex((entry, index) => {
    const candidate = exerciseById[entry.id];
    return index > session.index && candidate && candidate.id !== exercise.id && targetMatches(candidate.target, exercise.target);
  });
  let repeatEntry;
  if (existingIndex > -1) {
    [repeatEntry] = session.queue.splice(existingIndex, 1);
    repeatEntry = { ...repeatEntry, originalSource: repeatEntry.source, addedForRepeat: false };
  } else {
    if (session.queue.length >= MAX_SESSION_SIZE) return;
    const used = new Set(session.queue.map((entry) => entry.id));
    const replacement = findExerciseForTarget(exercise.target, used);
    if (!replacement) return;
    repeatEntry = { id: replacement.id, addedForRepeat: true };
  }
  repeatEntry = { ...repeatEntry, source: 'internal-repeat', repeatOf: exercise.id, reviewTarget: exercise.target };
  const safePosition = Math.min(desiredPosition, session.queue.length);
  session.queue.splice(safePosition, 0, repeatEntry);
  session.repeatsAdded += 1;
}

function removeRepeatFor(exerciseId) {
  const session = state.activeSession;
  if (!session) return;
  let removed = false;
  session.queue = session.queue.flatMap((entry, index) => {
    if (index <= session.index || entry.repeatOf !== exerciseId) return [entry];
    removed = true;
    if (entry.addedForRepeat) return [];
    const restored = { ...entry, source: entry.originalSource || 'base' };
    delete restored.repeatOf;
    delete restored.reviewTarget;
    delete restored.originalSource;
    delete restored.addedForRepeat;
    return [restored];
  });
  if (removed) session.repeatsAdded = Math.max(0, session.repeatsAdded - 1);
}

function handleCheck() {
  const exercise = currentExercise();
  const result = currentResult();
  if (!exercise || !['new', 'retry'].includes(result.status)) return;
  const answer = readAnswer(exercise);
  const empty = Array.isArray(answer) ? answer.some((part) => !part) : !answer;
  if (empty) {
    showFeedback('accent', 'Сначала напиши или выбери ответ.', 'Можно воспользоваться подсказкой — она не покажет готовую фразу.');
    return;
  }

  const assessment = assessAnswer(exercise, answer);
  result.attempts += 1;
  result.answer = Array.isArray(answer) ? answer.join(' | ') : answer;

  if (assessment.correct) {
    result.status = 'correct';
    result.firstCorrect = result.attempts === 1;
    showFeedback('', praiseFor(exercise, result), exercise.explanation);
    $('hintButton').hidden = true;
    $('checkAnswer').hidden = true;
    $('nextExercise').hidden = false;
  } else if (result.attempts === 1) {
    result.status = 'retry';
    result.lastAccent = assessment.accent;
    if (assessment.targetError) {
      result.everTargetError = true;
      scheduleInternalRepeat(exercise);
    }
    showRetryFeedback(exercise, assessment.accent);
  } else {
    result.status = 'revealed';
    result.everTargetError = result.everTargetError || assessment.targetError;
    if (assessment.targetError) scheduleInternalRepeat(exercise);
    showFeedback('error', 'Посмотри образец и сравни со своим ответом.');
    addModelAnswer(exercise);
    addClassificationActions(exercise, result);
    $('hintButton').hidden = true;
    $('checkAnswer').hidden = true;
    $('nextExercise').hidden = false;
  }
  saveState();
}

function restoreCompletedExercise(exercise, result) {
  $('hintButton').hidden = true;
  $('checkAnswer').hidden = true;
  $('nextExercise').hidden = false;
  if (result.status === 'correct') showFeedback('', praiseFor(exercise, result), exercise.explanation);
  else if (result.status === 'accepted') showFeedback('', 'Отмечено как корректный вариант.', 'Этот ответ не записан как ошибка в essere / esserci.');
  else if (result.status === 'teacher-review') showFeedback('', 'Сохранено для проверки преподавателем.', 'Этот ответ не записан как ошибка в essere / esserci.');
  else {
    showFeedback('error', 'Посмотри образец и сравни со своим ответом.');
    addModelAnswer(exercise);
    addClassificationActions(exercise, result);
  }
}

function showHint() {
  const exercise = currentExercise();
  if (!exercise) return;
  const result=currentResult();if(result){result.hintUsed=true;saveState()}
  showFeedback('accent', 'Смысловая подсказка', exercise.hint);
}

function nextExercise() {
  const session = state.activeSession;
  if (!session) return;
  if (session.index >= session.queue.length - 1) finishSession();
  else {
    session.index += 1;
    saveState();
    renderExercise();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
}

function updateReview(target, outcome) {
  const today = localDate();
  const review = state.reviews[target] || { stage: -1, dueDate: today, nextSession: false, history: [] };
  if (outcome === 'error') {
    review.stage = -1;
    review.dueDate = today;
    review.nextSession = true;
  } else {
    review.stage = Math.min(review.stage + 1, REVIEW_INTERVALS.length - 1);
    review.dueDate = addDays(today, REVIEW_INTERVALS[review.stage]);
    review.nextSession = false;
  }
  review.lastResult = outcome;
  review.history = [...(review.history || []), { date: today, outcome }].slice(-12);
  state.reviews[target] = review;
}

function finishSession() {
  const session = state.activeSession;
  if (!session) return;
  const entries = session.queue.map((entry, index) => ({ entry, exercise: exerciseById[entry.id], result: session.results[String(index)] || {} }));
  const firstCorrect = entries.filter(({ result }) => result.firstCorrect).length;
  const targetErrors = new Set();

  entries.forEach(({ entry, exercise, result }) => {
    const record = state.completed[exercise.id] || { timesSeen: 0, firstTryCorrect: 0 };
    record.timesSeen += 1;
    record.firstTryCorrect += result.firstCorrect ? 1 : 0;
    record.lastSeen = localDate();
    record.lastResult = result.status || 'unknown';
    record.lastAttempts = result.attempts || 0;
    record.lastTargetError = Boolean(result.everTargetError);
    state.completed[exercise.id] = record;

    if (result.everTargetError && !['accepted', 'teacher-review'].includes(result.status)) {
      targetErrors.add(exercise.target);
      updateReview(exercise.target, 'error');
    } else if ((entry.source.includes('review') || entry.source === 'internal-repeat') && result.status === 'correct') {
      updateReview(entry.reviewTarget || exercise.target, 'success');
    }
  });

  const summary = {
    manualReview: entries.filter(({result})=>result.status==='teacher-review').length,
    hinted: entries.filter(({result})=>result.hintUsed).length,
    id: session.id,
    date: localDate(),
    completed: entries.length,
    firstCorrect,
    targets: [...targetErrors],
    mode: session.mode,
    exerciseIds: entries.map(({ exercise }) => exercise.id),
  };
  state.history = [...state.history, summary].slice(-30);
  state.lastSessionDate = summary.date;
  state.activeSession = null;
  saveState();
  renderResult(summary);
  reportSession(PROFILE,summary).then(sent=>{if(sent)$('resultReport').textContent='Отчёт передан Дарье.'}).catch(()=>{$('resultReport').textContent='Результат сохранён; отправим отчёт при следующем подключении.'});
}

function renderResult(summary) {
  $('resultTitle').textContent = summary.firstCorrect === summary.completed ? (PROFILE==='ruslan'?'Bravissimo, Ruslan!':'Bravissima, Elena!') : 'Complimenti, '+(PROFILE==='ruslan'?'Ruslan!':'Elena!');
  $('resultCompleted').textContent = summary.completed;
  $('resultFirstTry').textContent = summary.firstCorrect;
  $('resultLead').textContent = summary.firstCorrect === summary.completed
    ? 'Сегодня все ответы получились сразу. Следующее повторение появится по расписанию.'
    : `Тренировка завершена. Самостоятельно с первой попытки: ${summary.firstCorrect} из ${summary.completed}.`;
  const labels = summary.targets.map((target) => TARGET_LABELS[target] || target);
  $('resultFocus').replaceChildren();
  const strong = document.createElement('strong');
  strong.textContent = labels.length ? 'Стоит ещё повторить' : 'Что изменилось';
  const paragraph = document.createElement('p');
  paragraph.textContent = labels.length
    ? `${[...new Set(labels)].join(', ')}. Эти конструкции вернутся в новых ситуациях.`
    : 'Выполненные задания учтены. Следующая тренировка подберёт другие бытовые ситуации.';
  $('resultFocus').append(strong, paragraph);
  $('resultReport').textContent=reportingStatus(PROFILE);
  $('resultReview').disabled = dueTargets(true).length === 0;
  $('resultMore').disabled = EXERCISES.length < BASE_SESSION_SIZE;
  showScreen('resultScreen');
}

function openDialog(kind) {
  if (kind === 'rules') {
    $('dialogEyebrow').textContent = 'Короткие правила';
    $('dialogTitle').textContent = 'Смысл важнее артикля';
    $('dialogContent').innerHTML = `
      <div class="rule-card"><strong>ESSERE · è / sono</strong><p>Предмет или человек уже является темой разговора. Мы говорим, где он находится: <em>Le chiavi sono sul tavolo.</em></p></div>
      <div class="rule-card"><strong>ESSERCI · c’è / ci sono</strong><p>Мы сообщаем, кто или что имеется в месте: <em>Sul tavolo ci sono le chiavi.</em></p></div>
      <div class="rule-card"><strong>Важно</strong><p>Определённый артикль не выбирает конструкцию за нас. <em>In salotto ci sono i miei amici</em> — нормально, если мы сообщаем, кто там присутствует.</p></div>
      <div class="rule-card"><strong>Вопрос к себе</strong><p>Я сообщаю о наличии или указываю место уже обсуждаемого предмета?</p></div>`;
  } else {
    const sessions = state.history.length;
    const total = state.history.reduce((sum, item) => sum + item.completed, 0);
    const first = state.history.reduce((sum, item) => sum + item.firstCorrect, 0);
    const reviewCount = dueTargets(true).length;
    $('dialogEyebrow').textContent = 'Твой профиль · '+NAME;
    $('dialogTitle').textContent = 'Мой прогресс';
    $('dialogContent').innerHTML = `
      <div class="progress-list">
        <div class="progress-item"><strong>Тренировок завершено</strong><span>${sessions}</span></div>
        <div class="progress-item"><strong>Заданий выполнено</strong><span>${total}</span></div>
        <div class="progress-item"><strong>С первой попытки</strong><span>${first}</span></div>
        <div class="progress-item"><strong>Конструкций в повторении</strong><span>${reviewCount}</span></div>
      </div>
      <p class="storage-notice">Статистика не определяет уровень языка и не является оценкой.</p><p id="dialogReport" class="storage-notice"></p><button id="disableReport" type="button" class="secondary-button">Отключить будущие отчёты</button>`;
    $('dialogReport').textContent=reportingStatus(PROFILE);$('disableReport').hidden=!hasReportingConsent(PROFILE);$('disableReport').onclick=()=>{if(confirm('Отключить отправку будущих результатов Дарье? Местный прогресс сохранится.')){stopReporting(PROFILE);$('dialogReport').textContent=reportingStatus(PROFILE);$('disableReport').hidden=true;$('storageNotice').textContent=reportingStatus(PROFILE)}};
  }
  $('infoDialog').showModal();
}

function updateHome() {
  const hour = new Date().getHours();
  $('learnerName').textContent=NAME;
  $('storageNotice').textContent=reportingStatus(PROFILE);
  $('greeting').textContent = hour < 12 ? 'Buongiorno' : hour < 18 ? 'Buon pomeriggio' : 'Buonasera';
  $('resumeTraining').hidden = !state.activeSession;
  $('startTraining').textContent = state.activeSession ? 'Начать новую тренировку →' : 'Начать тренировку →';
  const allReviews = dueTargets(true).length;
  const reviewWord = allReviews % 10 === 1 && allReviews % 100 !== 11 ? 'конструкция ждёт'
    : [2, 3, 4].includes(allReviews % 10) && ![12, 13, 14].includes(allReviews % 100) ? 'конструкции ждут' : 'конструкций ждут';
  $('reviewCount').textContent = allReviews ? `${allReviews} ${reviewWord}` : 'Пока очередь пуста';
  const sessions = state.history.length;
  const sessionWord = sessions % 10 === 1 && sessions % 100 !== 11 ? 'тренировка'
    : [2, 3, 4].includes(sessions % 10) && ![12, 13, 14].includes(sessions % 100) ? 'тренировки' : 'тренировок';
  $('progressSummary').textContent = sessions ? `${sessions} ${sessionWord} · ${state.history.reduce((sum, item) => sum + item.completed, 0)} заданий` : 'Начнём с первой тренировки';
  if (!storageAvailable) $('storageNotice').textContent = 'Локальное сохранение недоступно: прогресс сохранится только до закрытия страницы.';
}

function goHome() {
  updateHome();
  showScreen('homeScreen');
}

$('startTraining').addEventListener('click', () => {
  if (state.activeSession && !window.confirm('Начать заново? Текущая незавершённая тренировка будет заменена.')) return;
  state.activeSession = null;
  newSession('normal');
});
$('resumeTraining').addEventListener('click', () => { showScreen('trainingScreen'); renderExercise(); });
$('reviewMistakes').addEventListener('click', () => {
  if (!dueTargets(true).length) {
    $('dialogEyebrow').textContent = 'Повторение';
    $('dialogTitle').textContent = 'Очередь пока пуста';
    $('dialogContent').innerHTML = '<div class="rule-card"><p>После трудного ответа здесь появится новое задание на ту же конструкцию. Начни обычную тренировку — приложение само запомнит, что стоит вернуть.</p></div>';
    $('infoDialog').showModal();
    return;
  }
  if (state.activeSession && !window.confirm('Начать повторение вместо текущей тренировки?')) return;
  state.activeSession = null;
  newSession('review');
});
$('showProgress').addEventListener('click', () => openDialog('progress'));
$('openProgress').addEventListener('click', () => openDialog('progress'));
$('showRules').addEventListener('click', () => openDialog('rules'));
$('openTrainingRules').addEventListener('click', () => openDialog('rules'));
$('closeDialog').addEventListener('click', () => $('infoDialog').close());
$('infoDialog').addEventListener('click', (event) => { if (event.target === $('infoDialog')) $('infoDialog').close(); });
$('exitTraining').addEventListener('click', goHome);
$('checkAnswer').addEventListener('click', handleCheck);
$('hintButton').addEventListener('click', showHint);
$('nextExercise').addEventListener('click', nextExercise);
$('resultHome').addEventListener('click', goHome);
$('resultReview').addEventListener('click', () => newSession('review'));
$('resultMore').addEventListener('click', () => newSession('more'));

updateHome();
flushOutbox(PROFILE).then(()=>{$('storageNotice').textContent=reportingStatus(PROFILE)}).catch(()=>{});
const view=new URL(location.href).searchParams.get('view');if(view==='progress')openDialog('progress');else if(view==='review')$('reviewMistakes').click();
if (state.activeSession && !state.activeSession.queue.every((entry) => exerciseById[entry.id])) {
  state.activeSession = null;
  saveState();
  updateHome();
}
