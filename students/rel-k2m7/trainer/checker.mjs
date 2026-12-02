export function normalizeAnswer(value) {
  return String(value)
    .normalize('NFC')
    .trim()
    .toLowerCase()
    .replace(/[’‘`´]/g, "'")
    .replace(/\s+/g, ' ')
    .replace(/\s+([,;:?!])/g, '$1')
    .replace(/\.$/, '');
}

export function sameAnswer(value, expected) {
  return normalizeAnswer(value) === normalizeAnswer(expected);
}

export function accentOnlyError(value, answers) {
  const withoutAccent = (text) => normalizeAnswer(text).replace(/[èé]/g, 'e');
  return answers.some((answer) => withoutAccent(value) === withoutAccent(answer) && !sameAnswer(value, answer));
}

function targetFamily(target) {
  return target.endsWith('singular') ? 'singular' : 'plural';
}

function targetKind(target) {
  if (target.includes('esserci')) return 'esserci';
  return 'essere';
}

function formInAnswer(value) {
  const normalized = ` ${normalizeAnswer(value).replace(/[.,;:?!]/g, ' ')} `;
  const forms = ["non ci sono", "non c'è", 'ci sono', "c'è", 'sono', 'è'];
  return forms.find((form) => normalized.includes(` ${form} `)) || '';
}

function formMatchesTarget(form, target) {
  if (!form) return false;
  const negative = target.startsWith('negative');
  const kind = targetKind(target);
  const family = targetFamily(target);
  if (kind === 'esserci' && family === 'singular') return negative ? form === "non c'è" : form === "c'è";
  if (kind === 'esserci' && family === 'plural') return negative ? form === 'non ci sono' : form === 'ci sono';
  if (kind === 'essere' && family === 'singular') return form === 'è';
  return form === 'sono';
}

export function detectTargetError(value, target) {
  const form = formInAnswer(value);
  return Boolean(form && !formMatchesTarget(form, target));
}

export function assessAnswer(exercise, answer) {
  if (exercise.type === 'contrast') {
    const correctParts = exercise.answers.map((answers, index) => answers.some((expected) => sameAnswer(answer[index], expected)));
    const accent = exercise.answers.some((answers, index) => accentOnlyError(answer[index], answers));
    const family = exercise.target.endsWith('singular') ? 'singular' : 'plural';
    const partTargets = [`esserci-${family}`, `essere-${family}`];
    const targetError = answer.some((part, index) => detectTargetError(part, partTargets[index]));
    return { correct: correctParts.every(Boolean), accent, targetError, correctParts };
  }

  const correct = exercise.answers.some((expected) => sameAnswer(answer, expected));
  const accent = !correct && accentOnlyError(answer, exercise.answers);
  let targetError = false;
  if (!correct && !accent) {
    targetError = exercise.type === 'choice' ? Boolean(answer) : detectTargetError(answer, exercise.target);
  }
  return { correct, accent, targetError };
}
